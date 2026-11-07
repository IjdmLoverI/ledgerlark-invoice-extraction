import { NextResponse } from "next/server";
import { receiveBillingWebhook } from "@/server/billing/events";
import { env } from "@/server/env";

/** Stripe webhook endpoint. The raw body is needed for signature verification. */
export async function POST(request: Request) {
  // The simulated provider hands its events to the handler in-process; nothing outside may post them.
  if (env().billing.provider !== "stripe") {
    return NextResponse.json({ received: false, error: "Not found" }, { status: 404 });
  }
  const raw = await request.text();
  const result = await receiveBillingWebhook(raw, request.headers.get("stripe-signature"));
  return NextResponse.json(result.body, { status: result.status });
}
