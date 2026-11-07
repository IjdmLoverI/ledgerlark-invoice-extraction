import { NextResponse } from "next/server";
import { BodyTooLargeError, readBodyWithin } from "@/server/api/body";
import { receiveBillingWebhook } from "@/server/billing/events";
import { env } from "@/server/env";

/** Stripe events are a few kilobytes; anything near this is not one. */
const MAX_EVENT_BYTES = 1024 * 1024;

/** Stripe webhook endpoint. The raw body is needed for signature verification. */
export async function POST(request: Request) {
  // The simulated provider hands its events to the handler in-process; nothing outside may post them.
  if (env().billing.provider !== "stripe") {
    return NextResponse.json({ received: false, error: "Not found" }, { status: 404 });
  }
  let raw: string;
  try {
    raw = new TextDecoder().decode(await readBodyWithin(request, MAX_EVENT_BYTES));
  } catch (error) {
    if (error instanceof BodyTooLargeError) return NextResponse.json({ received: false }, { status: 413 });
    throw error;
  }
  const result = await receiveBillingWebhook(raw, request.headers.get("stripe-signature"));
  return NextResponse.json(result.body, { status: result.status });
}
