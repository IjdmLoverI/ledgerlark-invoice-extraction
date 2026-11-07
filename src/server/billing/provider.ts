import { and, eq } from "drizzle-orm";
import Stripe from "stripe";
import type { PaidPlanId } from "@/lib/plans";
import { db } from "@/server/db";
import { fakeCheckoutSessions } from "@/server/db/schema";
import { env } from "@/server/env";
import { newId } from "@/server/security/ids";

export type CheckoutInput = {
  organizationId: string;
  plan: PaidPlanId;
  email: string;
  customerId: string | null;
  successUrl: string;
  cancelUrl: string;
};

export interface BillingProvider {
  id: "stripe" | "fake";
  createCheckoutSession(input: CheckoutInput): Promise<{ url: string }>;
  createPortalSession(input: { customerId: string; returnUrl: string }): Promise<{ url: string }>;
}

let stripeClient: Stripe | null = null;

export function stripe(): Stripe {
  const key = env().billing.stripeSecretKey;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  stripeClient ??= new Stripe(key, { appInfo: { name: "Ledgerlark", version: "0.1.0" }, maxNetworkRetries: 2 });
  return stripeClient;
}

const stripeProvider: BillingProvider = {
  id: "stripe",
  async createCheckoutSession(input) {
    const session = await stripe().checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: env().billing.prices[input.plan], quantity: 1 }],
      ...(input.customerId ? { customer: input.customerId } : { customer_email: input.email }),
      client_reference_id: input.organizationId,
      metadata: { organizationId: input.organizationId, plan: input.plan },
      subscription_data: { metadata: { organizationId: input.organizationId } },
      allow_promotion_codes: true,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    });
    if (!session.url) throw new Error("Stripe did not return a Checkout URL");
    return { url: session.url };
  },
  async createPortalSession({ customerId, returnUrl }) {
    const session = await stripe().billingPortal.sessions.create({ customer: customerId, return_url: returnUrl });
    return { url: session.url };
  },
};

/** Demo provider: a local checkout page instead of Stripe; see ./fake.ts for the events it sends. */
const fakeProvider: BillingProvider = {
  id: "fake",
  async createCheckoutSession(input) {
    const id = newId("cs_fake");
    await db()
      .insert(fakeCheckoutSessions)
      .values({
        id,
        organizationId: input.organizationId,
        plan: input.plan,
        customerId: input.customerId ?? newId("cus_fake"),
        customerEmail: input.email,
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
      });
    return { url: `${env().appUrl}/billing/fake-checkout/${id}` };
  },
  async createPortalSession({ returnUrl }) {
    return { url: `${env().appUrl}/billing/fake-portal?return=${encodeURIComponent(returnUrl)}` };
  },
};

export function billingProvider(): BillingProvider {
  return env().billing.provider === "stripe" ? stripeProvider : fakeProvider;
}

export async function getFakeCheckoutSession(organizationId: string, id: string) {
  const [row] = await db()
    .select()
    .from(fakeCheckoutSessions)
    .where(and(eq(fakeCheckoutSessions.id, id), eq(fakeCheckoutSessions.organizationId, organizationId)));
  return row ?? null;
}
