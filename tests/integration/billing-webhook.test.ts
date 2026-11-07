import Stripe from "stripe";
import { afterEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/billing/webhook/route";
import { getUsage } from "@/server/billing/quota";
import { env, resetEnv } from "@/server/env";
import { createUserWithWorkspace, withTempDatabase } from "../support/db";

const SECRET = "whsec_integration_secret";
withTempDatabase({
  BILLING_PROVIDER: "stripe",
  STRIPE_SECRET_KEY: "sk_test_integration",
  STRIPE_WEBHOOK_SECRET: SECRET,
  STRIPE_PRICE_PRO: "price_test_pro",
  STRIPE_PRICE_BUSINESS: "price_test_business",
});

function request(payload: string, signature: string | null) {
  return new Request("http://localhost:3203/api/billing/webhook", {
    method: "POST",
    body: payload,
    headers: signature ? { "stripe-signature": signature, "content-type": "application/json" } : {},
  });
}

function subscriptionCreated(id: string, organizationId: string, priceId: string) {
  const now = Math.floor(Date.now() / 1000);
  return JSON.stringify({
    id,
    object: "event",
    type: "customer.subscription.created",
    created: now,
    data: {
      object: {
        id: `sub_${id}`,
        object: "subscription",
        customer: `cus_${id}`,
        status: "active",
        cancel_at_period_end: false,
        metadata: { organizationId },
        items: { data: [{ price: { id: priceId }, current_period_start: now, current_period_end: now + 2_592_000 }] },
      },
    },
  });
}

afterEach(() => {
  process.env.BILLING_PROVIDER = "stripe";
  resetEnv();
});

describe("POST /api/billing/webhook", () => {
  it("verifies the Stripe signature over the raw body and syncs the subscription", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const payload = subscriptionCreated("evt_int_1", organizationId, "price_test_business");

    const ok = await POST(request(payload, Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET })));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ received: true, outcome: "subscription_synced" });
    expect((await getUsage(organizationId)).limit).toBe(5000);
  });

  it("rejects tampered bodies and missing signatures", async () => {
    const payload = JSON.stringify({
      id: "evt_int_2",
      object: "event",
      type: "customer.subscription.created",
      created: 1,
      data: { object: {} },
    });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    expect((await POST(request(payload.replace("evt_int_2", "evt_int_3"), signature))).status).toBe(400);
    expect((await POST(request(payload, null))).status).toBe(400);
  });

  it("is not routable with the simulated provider, even for a correctly signed event", async () => {
    process.env.BILLING_PROVIDER = "fake";
    resetEnv();
    const { organizationId } = await createUserWithWorkspace();
    const payload = subscriptionCreated("evt_int_4", organizationId, "price_fake_business");
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: env().billing.webhookSecret });

    const response = await POST(request(payload, signature));
    expect(response.status).toBe(404);
    expect((await getUsage(organizationId)).plan).toBe("free");
  });
});
