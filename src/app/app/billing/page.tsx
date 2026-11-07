import type { Metadata } from "next";
import { PlanCards } from "@/components/plan-cards";
import { SubmitButton } from "@/components/submit-button";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Meter } from "@/components/ui/progress";
import { isPaidPlan, PLANS, planRank } from "@/lib/plans";
import { can } from "@/server/auth/permissions";
import { requireContext } from "@/server/auth/session";
import { getSubscription, getUsage } from "@/server/billing/quota";
import { env } from "@/server/env";
import { openPortalAction, startCheckoutAction } from "./actions";

export const metadata: Metadata = { title: "Billing" };

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });

const STATUS: Record<string, [string, BadgeTone]> = {
  active: ["Active", "ok"],
  trialing: ["Trial", "info"],
  past_due: ["Payment failed", "bad"],
  canceled: ["Canceled", "neutral"],
  incomplete: ["Incomplete", "warn"],
  unpaid: ["Unpaid", "bad"],
  none: ["Free", "neutral"],
};

export default async function BillingPage({ searchParams }: PageProps<"/app/billing">) {
  const ctx = await requireContext();
  const { checkout } = await searchParams;
  const [usage, sub] = await Promise.all([getUsage(ctx.organization.id), getSubscription(ctx.organization.id)]);
  const manage = can(ctx.role, "billing.manage");
  const fake = env().billing.provider === "fake";
  const [statusLabel, statusTone] = STATUS[sub?.status ?? "none"] ?? STATUS.none!;
  const paid = isPaidPlan(usage.plan);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Billing</h1>
        <p className="mt-1 text-sm text-muted">
          {fake
            ? "Demo billing: checkout and the customer portal are simulated locally with signed Stripe-style events."
            : "Payments are handled by Stripe."}
        </p>
      </div>

      {checkout === "success" ? (
        <p role="status" className="rounded-lg bg-ok-soft px-4 py-3 text-sm text-ok">
          Thanks! Your subscription is active and the new page quota applies now.
        </p>
      ) : checkout === "canceled" ? (
        <p role="status" className="rounded-lg bg-sunken px-4 py-3 text-sm text-body">
          Checkout was canceled. Nothing changed.
        </p>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader title="Current plan" />
          <div className="space-y-3 p-5">
            <div className="flex items-center gap-2">
              <p className="text-2xl font-semibold text-ink" data-testid="current-plan">
                {PLANS[usage.plan].name}
              </p>
              {sub && sub.status !== "none" ? <Badge tone={statusTone}>{statusLabel}</Badge> : null}
            </div>
            <p className="text-sm text-body">
              {paid && sub?.currentPeriodEnd
                ? sub.cancelAtPeriodEnd
                  ? `Ends on ${day.format(sub.currentPeriodEnd)}; it will not renew.`
                  : `Renews on ${day.format(sub.currentPeriodEnd)} at $${PLANS[usage.plan].priceMonthly}/month.`
                : "Free forever, 50 pages a month."}
            </p>
            {manage && sub?.customerId ? (
              <form action={openPortalAction}>
                <SubmitButton variant="secondary" pendingLabel="Opening…">
                  Manage subscription
                </SubmitButton>
              </form>
            ) : null}
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Usage this period"
            description={`${day.format(usage.periodStart)} – ${day.format(usage.periodEnd)}`}
          />
          <div className="space-y-3 p-5">
            <p className="flex items-baseline gap-1">
              <span className="text-2xl font-semibold text-ink tabular" data-testid="usage-limit">
                {usage.used.toLocaleString("en-US")} / {usage.limit.toLocaleString("en-US")}
              </span>
              <span className="text-sm text-muted">pages</span>
            </p>
            <Meter value={usage.used} max={usage.limit} label="Pages used this period" />
            <p className="text-sm text-muted">
              {usage.remaining === 0
                ? "Uploads are paused until the next period or an upgrade."
                : `${usage.remaining.toLocaleString("en-US")} pages left.`}{" "}
              {paid
                ? "The count starts again with each billing period, including a new plan's first one."
                : "The count starts again on the 1st of each month (UTC)."}
            </p>
          </div>
        </Card>
      </div>

      <section aria-labelledby="plans-title" className="space-y-4">
        <h2 id="plans-title" className="text-lg font-semibold">
          Plans
        </h2>
        {!manage ? <p className="text-sm text-muted">Only the workspace owner can change the plan.</p> : null}
        <PlanCards
          currentPlan={usage.plan}
          renderAction={(plan) => {
            if (plan === usage.plan)
              return (
                <p className="flex h-10 items-center justify-center rounded-lg bg-sunken text-sm font-medium text-muted">
                  Your current plan
                </p>
              );
            if (!manage) return null;
            if (plan === "free") {
              return paid && sub?.customerId ? (
                <form action={openPortalAction}>
                  <SubmitButton variant="secondary" className="w-full" pendingLabel="Opening…">
                    Downgrade in portal
                  </SubmitButton>
                </form>
              ) : null;
            }
            if (paid && sub?.customerId) {
              return (
                <form action={openPortalAction}>
                  <SubmitButton variant="secondary" className="w-full" pendingLabel="Opening…">
                    Switch in portal
                  </SubmitButton>
                </form>
              );
            }
            return (
              <form action={startCheckoutAction.bind(null, plan)}>
                <SubmitButton
                  variant={planRank(plan) === 1 ? "primary" : "secondary"}
                  className="w-full"
                  pendingLabel="Starting checkout…"
                >
                  Upgrade to {PLANS[plan].name}
                </SubmitButton>
              </form>
            );
          }}
        />
      </section>
    </div>
  );
}
