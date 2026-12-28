import { and, desc, eq, inArray } from "drizzle-orm";
import { WEBHOOK_ENDPOINT_LIMIT } from "@/lib/plans";
import { takeToken } from "@/server/api/rate-limit";
import type { ApiDocument } from "@/server/api/schemas";
import { db } from "@/server/db";
import { webhookAttempts, webhookDeliveries, webhookEndpoints } from "@/server/db/schema";
import { env } from "@/server/env";
import { enqueue, liveJobs, runJobNow } from "@/server/queue/queue";
import { newId, randomBase62 } from "@/server/security/ids";
import { open, seal } from "@/server/security/secret-box";
import { checkWebhookUrl } from "./url-policy";

export const WEBHOOK_EVENTS = ["document.processed", "document.approved", "document.failed"] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number] | "webhook.test";

export const DELIVERY_JOB = "webhook.deliver";
export const MAX_DELIVERY_ATTEMPTS = 6;

export class WebhookError extends Error {}

export type WebhookEvent = {
  id: string;
  object: "event";
  type: WebhookEventType;
  created: number;
  data: Record<string, unknown>;
};

export async function listEndpoints(organizationId: string) {
  return db()
    .select({
      id: webhookEndpoints.id,
      url: webhookEndpoints.url,
      description: webhookEndpoints.description,
      events: webhookEndpoints.events,
      enabled: webhookEndpoints.enabled,
      createdAt: webhookEndpoints.createdAt,
    })
    .from(webhookEndpoints)
    .where(eq(webhookEndpoints.organizationId, organizationId))
    .orderBy(desc(webhookEndpoints.createdAt));
}

/** Every event is stored once per endpoint, so a public demo does not hand strangers the 100 of the Business plan. */
const DEMO_ENDPOINT_LIMIT = 5;

export function endpointLimit(plan: keyof typeof WEBHOOK_ENDPOINT_LIMIT): number {
  const limit = WEBHOOK_ENDPOINT_LIMIT[plan];
  return env().demoMode ? Math.min(limit, DEMO_ENDPOINT_LIMIT) : limit;
}

export async function createEndpoint(
  organizationId: string,
  input: { url: string; description?: string | null; events: string[]; plan: keyof typeof WEBHOOK_ENDPOINT_LIMIT },
) {
  const check = checkWebhookUrl(input.url, { allowPrivate: env().webhookAllowPrivateUrls });
  if (!check.ok) throw new WebhookError(check.reason);
  const events = input.events.filter((e): e is (typeof WEBHOOK_EVENTS)[number] =>
    (WEBHOOK_EVENTS as readonly string[]).includes(e),
  );
  if (events.length === 0) throw new WebhookError("Choose at least one event.");

  const existing = await listEndpoints(organizationId);
  const limit = endpointLimit(input.plan);
  if (existing.length >= limit) {
    const allows = `${limit} webhook endpoint${limit === 1 ? "" : "s"}`;
    throw new WebhookError(
      limit < WEBHOOK_ENDPOINT_LIMIT[input.plan]
        ? `This demo allows ${allows}.`
        : `Your plan allows ${allows}. Upgrade for more.`,
    );
  }

  const secret = `whsec_${randomBase62(32)}`;
  const id = newId("whe");
  await db()
    .insert(webhookEndpoints)
    .values({
      id,
      organizationId,
      url: check.url.toString(),
      description: input.description?.trim() || null,
      events,
      secretSealed: seal(secret),
    });
  return { id, secret };
}

async function endpointRow(organizationId: string, endpointId: string) {
  const [row] = await db()
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.id, endpointId), eq(webhookEndpoints.organizationId, organizationId)));
  if (!row) throw new WebhookError("Webhook endpoint not found.");
  return row;
}

export async function revealSecret(organizationId: string, endpointId: string): Promise<string> {
  return open((await endpointRow(organizationId, endpointId)).secretSealed);
}

export async function rotateSecret(organizationId: string, endpointId: string): Promise<string> {
  await endpointRow(organizationId, endpointId);
  const secret = `whsec_${randomBase62(32)}`;
  await db()
    .update(webhookEndpoints)
    .set({ secretSealed: seal(secret), updatedAt: new Date() })
    .where(eq(webhookEndpoints.id, endpointId));
  return secret;
}

export async function setEndpointEnabled(organizationId: string, endpointId: string, enabled: boolean) {
  await endpointRow(organizationId, endpointId);
  await db()
    .update(webhookEndpoints)
    .set({ enabled, updatedAt: new Date() })
    .where(eq(webhookEndpoints.id, endpointId));
}

export async function deleteEndpoint(organizationId: string, endpointId: string) {
  await endpointRow(organizationId, endpointId);
  await db().delete(webhookEndpoints).where(eq(webhookEndpoints.id, endpointId));
}

function buildEvent(type: WebhookEventType, data: Record<string, unknown>): WebhookEvent {
  return { id: newId("evt"), object: "event", type, created: Math.floor(Date.now() / 1000), data };
}

const DEMO_LIMIT_ERROR = "Not sent: the demo's hourly webhook limit was reached.";

/** Strangers choose the target in a public demo, so it sends few webhooks: 20 an hour each, 200 for everyone. */
function overDemoLimit(organizationId: string): boolean {
  if (!env().demoMode) return false;
  const take = (key: string, capacity: number) =>
    takeToken(`demo-webhook:${key}`, { capacity, refillPerSecond: capacity / 3600 }).ok;
  return !take(organizationId, 20) || !take("all", 200);
}

async function queueDelivery(
  organizationId: string,
  endpointId: string,
  event: WebhookEvent,
  documentId: string | null = null,
) {
  const id = newId("whd");
  const refused = overDemoLimit(organizationId);
  await db()
    .insert(webhookDeliveries)
    .values({
      id,
      endpointId,
      organizationId,
      eventId: event.id,
      eventType: event.type,
      documentId,
      // A refused delivery is only a line in the log: it keeps no payload and cannot be sent later.
      ...(refused
        ? { payload: "", status: "failed" as const, lastError: DEMO_LIMIT_ERROR }
        : { payload: JSON.stringify(event), nextAttemptAt: new Date() }),
    });
  if (!refused) await enqueue(DELIVERY_JOB, { deliveryId: id }, { maxAttempts: MAX_DELIVERY_ATTEMPTS });
  return id;
}

/** Fans an event out to every enabled endpoint of the organisation that subscribes to it. */
export async function emitEvent(
  organizationId: string,
  type: (typeof WEBHOOK_EVENTS)[number],
  data: { document: ApiDocument },
) {
  const endpoints = await db()
    .select({ id: webhookEndpoints.id, events: webhookEndpoints.events })
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.organizationId, organizationId), eq(webhookEndpoints.enabled, true)));
  const targets = endpoints.filter((e) => e.events.includes(type));
  if (targets.length === 0) return null;
  const event = buildEvent(type, data);
  for (const endpoint of targets) await queueDelivery(organizationId, endpoint.id, event, data.document.id);
  return event;
}

export async function sendTestEvent(organizationId: string, endpointId: string) {
  await endpointRow(organizationId, endpointId);
  const event = buildEvent("webhook.test", { message: "Test event from Ledgerlark. Your endpoint is reachable." });
  return queueDelivery(organizationId, endpointId, event);
}

export async function redeliver(organizationId: string, deliveryId: string) {
  const [delivery] = await db()
    .select()
    .from(webhookDeliveries)
    .where(and(eq(webhookDeliveries.id, deliveryId), eq(webhookDeliveries.organizationId, organizationId)));
  if (!delivery) throw new WebhookError("Delivery not found.");
  if (!delivery.payload) return;
  if (overDemoLimit(organizationId)) {
    await db()
      .update(webhookDeliveries)
      .set({ lastError: DEMO_LIMIT_ERROR })
      .where(eq(webhookDeliveries.id, deliveryId));
    return;
  }

  // One retry chain per delivery: reuse a waiting job instead of starting a second one beside it.
  const live = await liveJobs(DELIVERY_JOB, "deliveryId", deliveryId);
  if (live.some((job) => job.status === "running")) return;
  await db()
    .update(webhookDeliveries)
    .set({ status: "pending", nextAttemptAt: new Date() })
    .where(eq(webhookDeliveries.id, deliveryId));
  const waiting = live.find((job) => job.status === "queued");
  if (waiting) await runJobNow(waiting.id);
  else await enqueue(DELIVERY_JOB, { deliveryId }, { maxAttempts: MAX_DELIVERY_ATTEMPTS });
}

export async function listDeliveries(organizationId: string, { limit = 50 } = {}) {
  const deliveries = await db()
    .select({
      id: webhookDeliveries.id,
      endpointId: webhookDeliveries.endpointId,
      url: webhookEndpoints.url,
      eventId: webhookDeliveries.eventId,
      eventType: webhookDeliveries.eventType,
      status: webhookDeliveries.status,
      attempts: webhookDeliveries.attempts,
      lastStatusCode: webhookDeliveries.lastStatusCode,
      lastError: webhookDeliveries.lastError,
      lastDurationMs: webhookDeliveries.lastDurationMs,
      nextAttemptAt: webhookDeliveries.nextAttemptAt,
      createdAt: webhookDeliveries.createdAt,
      deliveredAt: webhookDeliveries.deliveredAt,
      payload: webhookDeliveries.payload,
    })
    .from(webhookDeliveries)
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(eq(webhookDeliveries.organizationId, organizationId))
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(limit);

  const ids = deliveries.map((d) => d.id);
  const attempts = ids.length
    ? await db()
        .select()
        .from(webhookAttempts)
        .where(inArray(webhookAttempts.deliveryId, ids))
        .orderBy(webhookAttempts.id)
    : [];
  return deliveries.map((d) => ({ ...d, attemptLog: attempts.filter((a) => a.deliveryId === d.id) }));
}
