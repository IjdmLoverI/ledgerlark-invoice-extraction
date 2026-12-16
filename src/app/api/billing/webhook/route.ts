import { NextResponse } from "next/server";
import { receiveBillingWebhook } from "@/server/billing/events";

/** Stripe webhook endpoint. The raw body is needed for signature verification. */
export async function POST(request: Request) {
  const raw = await request.text();
  const result = await receiveBillingWebhook(raw, request.headers.get("stripe-signature"));
  return NextResponse.json(result.body, { status: result.status });
}
