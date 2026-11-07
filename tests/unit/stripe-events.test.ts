import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { receiveBillingWebhook } from "@/server/billing/events";
import { applyFakePortalAction, completeFakeCheckout } from "@/server/billing/fake";
import { billingProvider } from "@/server/billing/provider";
import { getSubscription, getUsage } from "@/server/billing/quota";
import { db } from "@/server/db";
import { billingEvents } from "@/server/db/schema";
import { createUserWithWorkspace, withTempDatabase } from "../support/db";

const SECRET = "whsec_unit_test_secret";
withTempDatabase({ BILLING_PROVIDER: "fake", FAKE_STRIPE_WEBHOOK_SECRET: SECRET });

let counter = 0;
function event(type: string, object: unknown, created = Math.floor(Date.now() / 1000)) {
  counter++;
  return {
    id: `evt_test_${counter}`,
    object: "event",
    api_version: "test",
    created,
    livemode: false,
    pending_webhooks: 1,
    request: null,
    type,
    data: { object },
  };
}

function subscription(orgId: string, overrides: Record<string, unknown> = {}) {
  const start = Math.floor(Date.now() / 1000);
  return {
    id: "sub_test_1",
    object: "subscription",
    customer: "cus_test_1",
    status: "active",
    cancel_at_period_end: false,
    metadata: { organizationId: orgId },
    items: {
      object: "list",
      data: [
        {
          id: "si_1",
          price: { id: "price_fake_pro" },
          current_period_start: start,
          current_period_end: start + 2_592_000,
        },
      ],
    },
    ...overrides,
  };
}

async function send(payload: unknown, secret = SECRET) {
  const body = JSON.stringify(payload);
  return receiveBillingWebhook(body, Stripe.webhooks.generateTestHeaderString({ payload: body, secret }));
}

describe("Stripe webhook handling", () => {
  it("rejects missing and wrong signatures", async () => {
    expect((await receiveBillingWebhook("{}", null)).status).toBe(400);
    const result = await send(event("customer.subscription.created", {}), "whsec_wrong");
    expect(result.status).toBe(400);
    expect(result.body.received).toBe(false);
  });

  it("links the customer on checkout.session.completed and activates the plan on subscription events", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const checkout = await send(
      event("checkout.session.completed", {
        id: "cs_1",
        object: "checkout.session",
        mode: "subscription",
        client_reference_id: organizationId,
        customer: "cus_test_1",
        subscription: "sub_test_1",
        metadata: {},
      }),
    );
    expect(checkout.body.outcome).toBe("linked_customer");
    expect((await getSubscription(organizationId))?.customerId).toBe("cus_test_1");

    const created = await send(event("customer.subscription.created", subscription(organizationId)));
    expect(created).toEqual({ status: 200, body: { received: true, outcome: "subscription_synced" } });
    const usage = await getUsage(organizationId);
    expect(usage).toMatchObject({ plan: "pro", limit: 1000 });
  });

  it("is idempotent for redelivered events", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const evt = event(
      "customer.subscription.created",
      subscription(organizationId, { id: "sub_dup", customer: "cus_dup" }),
    );
    expect((await send(evt)).body.outcome).toBe("subscription_synced");
    expect((await send(evt)).body.outcome).toBe("duplicate");
    expect(await db().select().from(billingEvents).where(eq(billingEvents.id, evt.id))).toHaveLength(1);
  });

  it("ignores events older than the last one applied", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const now = Math.floor(Date.now() / 1000);
    await send(
      event(
        "customer.subscription.updated",
        subscription(organizationId, {
          id: "sub_o",
          customer: "cus_o",
          items: {
            data: [{ price: { id: "price_fake_business" }, current_period_start: now, current_period_end: now + 100 }],
          },
        }),
        now,
      ),
    );
    const stale = await send(
      event(
        "customer.subscription.updated",
        subscription(organizationId, { id: "sub_o", customer: "cus_o" }),
        now - 60,
      ),
    );
    expect(stale.body.outcome).toBe("stale_event");
    expect((await getSubscription(organizationId))?.plan).toBe("business");
  });

  it("downgrades to free when the subscription is deleted", async () => {
    const { organizationId } = await createUserWithWorkspace();
    await send(
      event("customer.subscription.created", subscription(organizationId, { id: "sub_del", customer: "cus_del" })),
    );
    await send(
      event(
        "customer.subscription.deleted",
        subscription(organizationId, { id: "sub_del", customer: "cus_del", status: "canceled" }),
      ),
    );
    const sub = await getSubscription(organizationId);
    expect(sub?.status).toBe("canceled");
    expect((await getUsage(organizationId)).plan).toBe("free");
  });

  it("flags unknown prices and customers instead of guessing", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const unknownPrice = await send(
      event(
        "customer.subscription.created",
        subscription(organizationId, {
          id: "sub_x",
          items: { data: [{ price: { id: "price_other" }, current_period_start: 1, current_period_end: 2 }] },
        }),
      ),
    );
    expect(unknownPrice.body.outcome).toBe("unknown_price");
    const unknownCustomer = await send(
      event("customer.subscription.updated", subscription("", { metadata: {}, customer: "cus_nobody" })),
    );
    expect(unknownCustomer.body.outcome).toBe("unknown_customer");
  });
});

describe("fake billing provider", () => {
  it("runs checkout through signed events and the same handler", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const { url } = await billingProvider().createCheckoutSession({
      organizationId,
      plan: "business",
      email: "owner@example.test",
      customerId: null,
      successUrl: "http://localhost:3203/app/billing?checkout=success",
      cancelUrl: "http://localhost:3203/app/billing?checkout=canceled",
    });
    const sessionId = url.split("/").pop()!;
    expect(sessionId).toMatch(/^cs_fake_/);
    expect(await completeFakeCheckout(organizationId, sessionId)).toContain("checkout=success");
    expect(await getUsage(organizationId)).toMatchObject({ plan: "business", limit: 5000 });
    const seen = await db().select().from(billingEvents).where(eq(billingEvents.organizationId, organizationId));
    expect(seen.map((e) => e.type).sort()).toEqual(["checkout.session.completed", "customer.subscription.created"]);

    await applyFakePortalAction(organizationId, { kind: "switch", plan: "pro" });
    expect((await getUsage(organizationId)).plan).toBe("pro");
    await applyFakePortalAction(organizationId, { kind: "cancel_now" });
    expect((await getUsage(organizationId)).plan).toBe("free");
  });
});
