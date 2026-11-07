import { eq } from "drizzle-orm";
import Stripe from "stripe";
import type { PaidPlanId } from "@/lib/plans";
import { db } from "@/server/db";
import { fakeCheckoutSessions } from "@/server/db/schema";
import { env } from "@/server/env";
import { newId } from "@/server/security/ids";
import { receiveBillingWebhook, type WebhookResult } from "./events";
import { getSubscription } from "./quota";

const PERIOD_SECONDS = 30 * 24 * 60 * 60;

type FakeSubscriptionInput = {
  subscriptionId: string;
  customerId: string;
  organizationId: string;
  plan: PaidPlanId;
  status: Stripe.Subscription.Status;
  periodStart: number;
  cancelAtPeriodEnd?: boolean;
};

/** A Stripe-shaped subscription with only the fields the webhook handler reads. */
function fakeSubscription(input: FakeSubscriptionInput) {
  const periodEnd = input.periodStart + PERIOD_SECONDS;
  const priceId = env().billing.prices[input.plan];
  return {
    id: input.subscriptionId,
    object: "subscription",
    customer: input.customerId,
    status: input.status,
    cancel_at_period_end: input.cancelAtPeriodEnd ?? false,
    created: input.periodStart,
    livemode: false,
    metadata: { organizationId: input.organizationId },
    items: {
      object: "list",
      has_more: false,
      url: `/v1/subscription_items?subscription=${input.subscriptionId}`,
      data: [
        {
          id: `si_fake_${input.subscriptionId.slice(-12)}`,
          object: "subscription_item",
          quantity: 1,
          current_period_start: input.periodStart,
          current_period_end: periodEnd,
          price: { id: priceId, object: "price", currency: "usd", recurring: { interval: "month" } },
        },
      ],
    },
  };
}

function fakeEvent(type: string, object: unknown) {
  return {
    id: newId("evt"),
    object: "event",
    api_version: "fake",
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type,
    data: { object },
  };
}

/** Signs an event the way Stripe does and hands it to the real webhook handler. */
export async function deliverFakeEvent(event: ReturnType<typeof fakeEvent>): Promise<WebhookResult> {
  const payload = JSON.stringify(event);
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: env().billing.webhookSecret });
  const result = await receiveBillingWebhook(payload, signature);
  if (result.status !== 200) throw new Error(`Fake billing event rejected: ${result.body.error}`);
  return result;
}

export async function completeFakeCheckout(organizationId: string, sessionId: string): Promise<string> {
  const [session] = await db().select().from(fakeCheckoutSessions).where(eq(fakeCheckoutSessions.id, sessionId));
  if (!session || session.organizationId !== organizationId) throw new Error("Checkout session not found.");
  if (session.status !== "open") return session.successUrl;

  const subscriptionId = newId("sub_fake");
  const now = Math.floor(Date.now() / 1000);
  await deliverFakeEvent(
    fakeEvent("checkout.session.completed", {
      id: session.id,
      object: "checkout.session",
      mode: "subscription",
      status: "complete",
      payment_status: "paid",
      client_reference_id: organizationId,
      customer: session.customerId,
      customer_email: session.customerEmail,
      subscription: subscriptionId,
      metadata: { organizationId, plan: session.plan },
    }),
  );
  await deliverFakeEvent(
    fakeEvent(
      "customer.subscription.created",
      fakeSubscription({
        subscriptionId,
        customerId: session.customerId,
        organizationId,
        plan: session.plan as PaidPlanId,
        status: "active",
        periodStart: now,
      }),
    ),
  );
  await db().update(fakeCheckoutSessions).set({ status: "complete" }).where(eq(fakeCheckoutSessions.id, session.id));
  return session.successUrl;
}

export async function cancelFakeCheckout(organizationId: string, sessionId: string): Promise<string> {
  const [session] = await db().select().from(fakeCheckoutSessions).where(eq(fakeCheckoutSessions.id, sessionId));
  if (!session || session.organizationId !== organizationId) throw new Error("Checkout session not found.");
  await db().update(fakeCheckoutSessions).set({ status: "expired" }).where(eq(fakeCheckoutSessions.id, session.id));
  return session.cancelUrl;
}

export type FakePortalAction =
  | { kind: "switch"; plan: PaidPlanId }
  | { kind: "cancel_at_period_end" }
  | { kind: "resume" }
  | { kind: "cancel_now" }
  | { kind: "payment_failed" };

/** What the Stripe Customer Portal would do, expressed as the events Stripe would send. */
export async function applyFakePortalAction(organizationId: string, action: FakePortalAction): Promise<void> {
  const sub = await getSubscription(organizationId);
  if (!sub?.subscriptionId || !sub.customerId || sub.provider !== "fake" || sub.plan === "free") {
    throw new Error("This workspace has no demo subscription to manage.");
  }
  const base = {
    subscriptionId: sub.subscriptionId,
    customerId: sub.customerId,
    organizationId,
    plan: sub.plan as PaidPlanId,
    status: "active" as Stripe.Subscription.Status,
    periodStart: Math.floor((sub.currentPeriodStart?.getTime() ?? Date.now()) / 1000),
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
  };
  switch (action.kind) {
    case "switch":
      await deliverFakeEvent(
        fakeEvent("customer.subscription.updated", fakeSubscription({ ...base, plan: action.plan })),
      );
      return;
    case "cancel_at_period_end":
      await deliverFakeEvent(
        fakeEvent("customer.subscription.updated", fakeSubscription({ ...base, cancelAtPeriodEnd: true })),
      );
      return;
    case "resume":
      await deliverFakeEvent(
        fakeEvent("customer.subscription.updated", fakeSubscription({ ...base, cancelAtPeriodEnd: false })),
      );
      return;
    case "payment_failed":
      await deliverFakeEvent(
        fakeEvent("customer.subscription.updated", fakeSubscription({ ...base, status: "past_due" })),
      );
      return;
    case "cancel_now":
      await deliverFakeEvent(
        fakeEvent("customer.subscription.deleted", fakeSubscription({ ...base, status: "canceled" })),
      );
      return;
  }
}
