import { eq, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { webhookAttempts, webhookDeliveries, webhookEndpoints } from "@/server/db/schema";
import { env } from "@/server/env";
import { defineJob, PermanentJobError } from "@/server/queue/queue";
import { open } from "@/server/security/secret-box";
import { DELIVERY_JOB } from "./service";
import { SIGNATURE_HEADER, signWebhook } from "./signature";
import { assertDeliverable } from "./url-policy";

/** Waits between attempts 1→2, 2→3, ...: about 45 minutes of retrying in total. */
export const RETRY_SCHEDULE_MS = [10_000, 30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000];
const TIMEOUT_MS = 10_000;

export function deliveryBackoff(attempt: number): number {
  return RETRY_SCHEDULE_MS[Math.min(attempt - 1, RETRY_SCHEDULE_MS.length - 1)]!;
}

type Outcome = { statusCode: number | null; error: string | null; snippet: string | null; durationMs: number };

async function post(url: URL, body: string, headers: Record<string, string>): Promise<Outcome> {
  const started = performance.now();
  try {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const snippet = (await response.text().catch(() => "")).slice(0, 500);
    return { statusCode: response.status, error: null, snippet, durationMs: Math.round(performance.now() - started) };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.name === "TimeoutError"
          ? `Timed out after ${TIMEOUT_MS / 1000}s`
          : error.message
        : String(error);
    return { statusCode: null, error: message, snippet: null, durationMs: Math.round(performance.now() - started) };
  }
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
    await assertDeliverable(url, { allowPrivate: env().webhookAllowPrivateUrls });
    outcome = await post(url, delivery.payload, {
      "Content-Type": "application/json",
      "User-Agent": "Ledgerlark-Webhooks/1.0",
      [SIGNATURE_HEADER]: signWebhook(open(endpoint.secretSealed), delivery.payload),
      "Ledgerlark-Event-Id": delivery.eventId,
      "Ledgerlark-Event-Type": delivery.eventType,
      "Ledgerlark-Delivery-Id": delivery.id,
      "Ledgerlark-Delivery-Attempt": String(number),
    });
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
