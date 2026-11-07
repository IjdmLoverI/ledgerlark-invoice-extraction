import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { eq, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { webhookAttempts, webhookDeliveries, webhookEndpoints } from "@/server/db/schema";
import { env } from "@/server/env";
import { defineJob, PermanentJobError } from "@/server/queue/queue";
import { open } from "@/server/security/secret-box";
import { DELIVERY_JOB } from "./service";
import { SIGNATURE_HEADER, signWebhook } from "./signature";
import { assertDeliverable, guardedLookup } from "./url-policy";

/** Waits between attempts 1→2, 2→3, ...: about 43 minutes of retrying in total. */
export const RETRY_SCHEDULE_MS = [10_000, 30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000];
const TIMEOUT_MS = 10_000;
const SNIPPET_CHARS = 500;
const SNIPPET_BYTES = 4096;

export function deliveryBackoff(attempt: number): number {
  return RETRY_SCHEDULE_MS[Math.min(attempt - 1, RETRY_SCHEDULE_MS.length - 1)]!;
}

type Outcome = { statusCode: number | null; error: string | null; snippet: string | null; durationMs: number };

/**
 * One POST, without following redirects. The socket resolves names through `guardedLookup`,
 * so it connects only to addresses that passed the private-range check.
 */
function post(url: URL, body: string, headers: Record<string, string>, allowPrivate: boolean): Promise<Outcome> {
  const started = performance.now();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (outcome: Omit<Outcome, "durationMs">) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...outcome, durationMs: Math.round(performance.now() - started) });
    };
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const request = send(
      url,
      {
        method: "POST",
        headers: { ...headers, "Content-Length": String(Buffer.byteLength(body)) },
        lookup: guardedLookup({ allowPrivate }),
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () =>
          finish({
            statusCode: response.statusCode ?? null,
            error: null,
            snippet: Buffer.concat(chunks).toString("utf8").slice(0, SNIPPET_CHARS),
          });
        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= SNIPPET_BYTES) {
            done();
            response.destroy();
          }
        });
        response.on("end", done);
        response.on("error", done);
      },
    );
    const timer = setTimeout(() => request.destroy(new Error(`Timed out after ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS);
    request.on("error", (error) => finish({ statusCode: null, error: error.message, snippet: null }));
    request.end(body);
  });
}

export async function deliverOnce(deliveryId: string, attempt: number, maxAttempts: number): Promise<boolean> {
  const [row] = await db()
    .select({ delivery: webhookDeliveries, endpoint: webhookEndpoints })
    .from(webhookDeliveries)
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(eq(webhookDeliveries.id, deliveryId));
  if (!row) throw new PermanentJobError("Delivery or endpoint no longer exists");
  const { delivery, endpoint } = row;
  if (delivery.status === "succeeded") return true;
  if (!endpoint.enabled) throw new PermanentJobError("Endpoint is disabled");

  const url = new URL(endpoint.url);
  // Redeliveries start a fresh job, so number attempts across the delivery's whole life.
  const number = delivery.attempts + 1;
  let outcome: Outcome;
  try {
    const allowPrivate = env().webhookAllowPrivateUrls;
    await assertDeliverable(url, { allowPrivate });
    outcome = await post(
      url,
      delivery.payload,
      {
        "Content-Type": "application/json",
        "User-Agent": "Ledgerlark-Webhooks/1.0",
        [SIGNATURE_HEADER]: signWebhook(open(endpoint.secretSealed), delivery.payload),
        "Ledgerlark-Event-Id": delivery.eventId,
        "Ledgerlark-Event-Type": delivery.eventType,
        "Ledgerlark-Delivery-Id": delivery.id,
        "Ledgerlark-Delivery-Attempt": String(number),
      },
      allowPrivate,
    );
  } catch (error) {
    outcome = {
      statusCode: null,
      error: error instanceof Error ? error.message : String(error),
      snippet: null,
      durationMs: 0,
    };
  }

  const ok = outcome.statusCode !== null && outcome.statusCode >= 200 && outcome.statusCode < 300;
  const finalAttempt = attempt >= maxAttempts;
  await db().insert(webhookAttempts).values({
    deliveryId,
    attempt: number,
    statusCode: outcome.statusCode,
    error: outcome.error,
    durationMs: outcome.durationMs,
    responseSnippet: outcome.snippet,
  });
  await db()
    .update(webhookDeliveries)
    .set({
      attempts: sql`${webhookDeliveries.attempts} + 1`,
      status: ok ? "succeeded" : finalAttempt ? "failed" : "pending",
      lastStatusCode: outcome.statusCode,
      lastError: ok ? null : (outcome.error ?? `HTTP ${outcome.statusCode}`),
      lastDurationMs: outcome.durationMs,
      deliveredAt: ok ? new Date() : null,
      nextAttemptAt: ok || finalAttempt ? null : new Date(Date.now() + deliveryBackoff(attempt)),
    })
    .where(eq(webhookDeliveries.id, deliveryId));
  return ok;
}

export function registerWebhookJobs() {
  defineJob<{ deliveryId: string }>(DELIVERY_JOB, {
    backoffMs: deliveryBackoff,
    async run({ deliveryId }, ctx) {
      const ok = await deliverOnce(deliveryId, ctx.attempt, ctx.maxAttempts);
      if (!ok) throw new Error("Endpoint did not answer with 2xx");
    },
    async onFailed({ deliveryId }) {
      await db()
        .update(webhookDeliveries)
        .set({ status: "failed", nextAttemptAt: null })
        .where(eq(webhookDeliveries.id, deliveryId));
    },
  });
}
