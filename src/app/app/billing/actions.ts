"use server";

import { redirect } from "next/navigation";
import { isPaidPlan, PLAN_IDS, type PaidPlanId } from "@/lib/plans";
import { requirePermission } from "@/server/auth/session";
import {
  applyFakePortalAction,
  cancelFakeCheckout,
  completeFakeCheckout,
  type FakePortalAction,
} from "@/server/billing/fake";
import { billingProvider } from "@/server/billing/provider";
import { effectivePlan, getSubscription } from "@/server/billing/quota";
import { env } from "@/server/env";

export async function startCheckoutAction(plan: PaidPlanId): Promise<void> {
  const ctx = await requirePermission("billing.manage");
  if (!PLAN_IDS.includes(plan) || !isPaidPlan(plan)) throw new Error("Unknown plan");
  const sub = await getSubscription(ctx.organization.id);
  // An existing subscriber changes plan in the portal, so they never end up with two subscriptions.
  if (sub?.customerId && effectivePlan(sub) !== "free") return openPortalAction();

  const base = env().appUrl;
  const { url } = await billingProvider().createCheckoutSession({
    organizationId: ctx.organization.id,
    plan,
    email: ctx.user.email,
    customerId: sub?.customerId ?? null,
    successUrl: `${base}/app/billing?checkout=success`,
    cancelUrl: `${base}/app/billing?checkout=canceled`,
  });
  redirect(url);
}

export async function openPortalAction(): Promise<void> {
  const ctx = await requirePermission("billing.manage");
  const sub = await getSubscription(ctx.organization.id);
  if (!sub?.customerId) throw new Error("This workspace has no billing account yet.");
  const { url } = await billingProvider().createPortalSession({
    customerId: sub.customerId,
    returnUrl: `${env().appUrl}/app/billing`,
  });
  redirect(url);
}

export async function completeFakeCheckoutAction(sessionId: string): Promise<void> {
  const ctx = await requirePermission("billing.manage");
  redirect(await completeFakeCheckout(ctx.organization.id, sessionId));
}

export async function cancelFakeCheckoutAction(sessionId: string): Promise<void> {
  const ctx = await requirePermission("billing.manage");
  redirect(await cancelFakeCheckout(ctx.organization.id, sessionId));
}

export async function fakePortalAction(action: FakePortalAction): Promise<void> {
  const ctx = await requirePermission("billing.manage");
  await applyFakePortalAction(ctx.organization.id, action);
  redirect("/billing/fake-portal?updated=1");
}
