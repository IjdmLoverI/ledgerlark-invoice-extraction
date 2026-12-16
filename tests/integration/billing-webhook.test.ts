import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/billing/webhook/route";
import { getUsage } from "@/server/billing/quota";
import { createUserWithWorkspace, withTempDatabase } from "../support/db";

const SECRET = "whsec_integration_secret";
withTempDatabase({ FAKE_STRIPE_WEBHOOK_SECRET: SECRET });

function request(payload: string, signature: string | null) {
  return new Request("http://localhost:3203/api/billing/webhook", {
    method: "POST",
    body: payload,
    headers: signature ? { "stripe-signature": signature, "content-type": "application/json" } : {},
  });
}

describe("POST /api/billing/webhook", () => {
  it("verifies the Stripe signature over the raw body and syncs the subscription", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const now = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({
      id: "evt_int_1",
      object: "event",
      type: "customer.subscription.created",
      created: now,
      data: {
        object: {
          id: "sub_int",
          object: "subscription",
          customer: "cus_int",
          status: "active",
          cancel_at_period_end: false,
          metadata: { organizationId },
          items: {
            data: [
              { price: { id: "price_fake_business" }, current_period_start: now, current_period_end: now + 2_592_000 },
            ],
          },
        },
      },
    });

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
});
