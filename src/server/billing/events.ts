import { eq } from "drizzle-orm";
import Stripe from "stripe";
import type { PlanId } from "@/lib/plans";
import { db } from "@/server/db";
import { billingEvents, type SubscriptionStatus, subscriptions } from "@/server/db/schema";
import { env } from "@/server/env";

export type BillingProviderId = "stripe" | "fake";

export type WebhookResult = { status: number; body: { received: boolean; outcome?: string; error?: string } };

const SUBSCRIPTION_EVENTS = new Set([
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
]);

type PriceRef = { id: string; metadata?: Record<string, string> | null } | null | undefined;

/**
 * The plan a price belongs to: one of the configured prices, or any price (an older or a
 * yearly one) tagged with `metadata.plan` in Stripe, so changing STRIPE_PRICE_* later does not
 * orphan existing subscribers.
 */
export function planForPrice(price: PriceRef): PlanId | null {
  if (!price) return null;
  const { prices } = env().billing;
  if (price.id === prices.pro) return "pro";
  if (price.id === prices.business) return "business";
  const tagged = price.metadata?.plan;
  return tagged === "pro" || tagged === "business" ? tagged : null;
}

const STATUS_MAP: Record<string, SubscriptionStatus> = {
  active: "active",
  trialing: "trialing",
  past_due: "past_due",
  canceled: "canceled",
  incomplete: "incomplete",
  unpaid: "unpaid",
  incomplete_expired: "canceled",
  paused: "unpaid",
};

function mapStatus(status: Stripe.Subscription.Status): SubscriptionStatus {
  return STATUS_MAP[status] ?? "incomplete";
}

const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === "string" ? value : (value?.id ?? null);

async function orgForCustomer(customerId: string | null): Promise<string | null> {
  if (!customerId) return null;
  const [row] = await db()
    .select({ organizationId: subscriptions.organizationId })
    .from(subscriptions)
    .where(eq(subscriptions.customerId, customerId));
  return row?.organizationId ?? null;
}

async function upsertSubscription(organizationId: string, values: Partial<typeof subscriptions.$inferInsert>) {
  await db()
    .insert(subscriptions)
    .values({ organizationId, ...values, updatedAt: new Date() })
    .onConflictDoUpdate({ target: subscriptions.organizationId, set: { ...values, updatedAt: new Date() } });
}

async function applyCheckoutCompleted(
  session: Stripe.Checkout.Session,
  provider: BillingProviderId,
): Promise<[string, string | null]> {
  if (session.mode !== "subscription") return ["ignored_non_subscription", null];
  const organizationId = session.client_reference_id ?? session.metadata?.organizationId ?? null;
  if (!organizationId) return ["missing_organization", null];
  const subscriptionId = idOf(session.subscription);
  const [current] = await db().select().from(subscriptions).where(eq(subscriptions.organizationId, organizationId));
  await upsertSubscription(organizationId, {
    provider,
    customerId: idOf(session.customer),
    subscriptionId,
    // lastEventAt always describes the stored subscription; a new one starts without history.
    ...(current?.subscriptionId !== subscriptionId ? { lastEventAt: null } : {}),
  });
  return ["linked_customer", organizationId];
}

/**
 * Stripe stamps events in whole seconds and does not guarantee delivery order, so two events
 * of one subscription can share a timestamp and arrive the wrong way round. On a tie, refuse
 * the changes that can only be older: `created` is a subscription's first event, `canceled`
 * is final, and nothing returns to `incomplete`.
 */
function olderOnTie(type: string, current: SubscriptionStatus, next: SubscriptionStatus): boolean {
  if (type === "customer.subscription.created") return true;
  if (current === "canceled" && type !== "customer.subscription.deleted") return true;
  return next === "incomplete" && current !== "incomplete";
}

async function applySubscription(
  sub: Stripe.Subscription,
  eventType: string,
  eventCreated: Date,
  provider: BillingProviderId,
): Promise<[string, string | null]> {
  const deleted = eventType === "customer.subscription.deleted";
  const customerId = idOf(sub.customer);
  const organizationId = sub.metadata?.organizationId || (await orgForCustomer(customerId));
  if (!organizationId) return ["unknown_customer", null];

  const [current] = await db().select().from(subscriptions).where(eq(subscriptions.organizationId, organizationId));
  const status = deleted ? "canceled" : mapStatus(sub.status);
  // Stripe does not guarantee order; never let an older event overwrite a newer one.
  if (current?.lastEventAt) {
    if (current.lastEventAt > eventCreated) return ["stale_event", organizationId];
    const tie = current.lastEventAt.getTime() === eventCreated.getTime() && current.subscriptionId === sub.id;
    if (tie && olderOnTie(eventType, current.status, status)) return ["stale_event", organizationId];
  }
  if (current?.subscriptionId && current.subscriptionId !== sub.id && deleted)
    return ["other_subscription", organizationId];

  const item = sub.items.data[0];
  const priceId = item?.price.id ?? null;
  const plan = planForPrice(item?.price);
  const period = {
    status,
    provider,
    customerId,
    subscriptionId: sub.id,
    currentPeriodStart: item ? new Date(item.current_period_start * 1000) : null,
    currentPeriodEnd: item ? new Date(item.current_period_end * 1000) : null,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    lastEventAt: eventCreated,
  };
  if (!plan) {
    // A price this deployment cannot map must not freeze the subscription it already tracks:
    // renewals, failed payments and cancellations still apply, and the stored plan stays.
    if (current?.subscriptionId !== sub.id) return ["unknown_price", organizationId];
    await upsertSubscription(organizationId, period);
    return [deleted ? "subscription_canceled" : "status_synced_unknown_price", organizationId];
  }

  await upsertSubscription(organizationId, { ...period, plan, priceId });
  return [deleted ? "subscription_canceled" : "subscription_synced", organizationId];
}

/** Applies one verified event. Safe to call twice with the same event. */
export async function applyBillingEvent(event: Stripe.Event, provider: BillingProviderId): Promise<string> {
  const [seen] = await db().select({ id: billingEvents.id }).from(billingEvents).where(eq(billingEvents.id, event.id));
  if (seen) return "duplicate";

  const created = new Date(event.created * 1000);
  let outcome = "ignored";
  let organizationId: string | null = null;
  if (event.type === "checkout.session.completed") {
    [outcome, organizationId] = await applyCheckoutCompleted(event.data.object, provider);
  } else if (SUBSCRIPTION_EVENTS.has(event.type)) {
    const sub = event.data.object as Stripe.Subscription;
    [outcome, organizationId] = await applySubscription(sub, event.type, created, provider);
  }

  await db()
    .insert(billingEvents)
    .values({ id: event.id, type: event.type, provider, organizationId, eventCreatedAt: created, outcome })
    .onConflictDoNothing();
  return outcome;
}

/**
 * The single entry point for billing webhooks. Real Stripe deliveries reach it through
 * /api/billing/webhook; the fake provider calls it directly with events it signed
 * with the same scheme, so both paths go through signature verification.
 */
export async function receiveBillingWebhook(rawBody: string, signature: string | null): Promise<WebhookResult> {
  const { webhookSecret, provider } = env().billing;
  if (!signature) return { status: 400, body: { received: false, error: "Missing Stripe-Signature header" } };
  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (error) {
    return {
      status: 400,
      body: { received: false, error: error instanceof Error ? error.message : "Invalid signature" },
    };
  }
  const outcome = await applyBillingEvent(event, provider);
  return { status: 200, body: { received: true, outcome } };
}
