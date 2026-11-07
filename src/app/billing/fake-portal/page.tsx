import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fakePortalAction } from "@/app/app/billing/actions";
import { SubmitButton } from "@/components/submit-button";
import { Card, CardHeader } from "@/components/ui/card";
import { PLANS } from "@/lib/plans";
import { requireContext } from "@/server/auth/session";
import { effectivePlan, getSubscription } from "@/server/billing/quota";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Customer portal (demo)" };

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });

export default async function FakePortalPage({ searchParams }: PageProps<"/billing/fake-portal">) {
  if (env().billing.provider !== "fake") notFound();
  const ctx = await requireContext();
  const { updated } = await searchParams;
  const sub = await getSubscription(ctx.organization.id);
  const plan = effectivePlan(sub);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{ctx.organization.name}</p>
          <h1 className="text-2xl font-semibold">Manage your subscription</h1>
        </div>
        <Link href="/app/billing" className="text-sm font-medium text-brand hover:underline">
          ← Return to Ledgerlark
        </Link>
      </div>
      {updated ? (
        <p role="status" className="rounded-lg bg-ok-soft px-4 py-3 text-sm text-ok">
          Updated. A signed customer.subscription event was sent to the webhook handler.
        </p>
      ) : null}

      <Card>
        <CardHeader title="Current subscription" />
        <div className="space-y-2 p-5 text-sm">
          <p>
            <span className="text-muted">Plan:</span>{" "}
            <strong className="text-ink">{PLANS[sub?.plan ?? "free"].name}</strong> ({sub?.status ?? "none"})
          </p>
          {sub?.currentPeriodEnd ? (
            <p>
              <span className="text-muted">{sub.cancelAtPeriodEnd ? "Ends" : "Renews"}:</span>{" "}
              {day.format(sub.currentPeriodEnd)}
            </p>
          ) : null}
          <p className="text-muted">Entitled plan right now: {PLANS[plan].name}</p>
        </div>
      </Card>

      {sub?.subscriptionId && sub.status !== "canceled" ? (
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader title="Change plan" />
            <div className="flex flex-wrap gap-2 p-5">
              {(["pro", "business"] as const)
                .filter((p) => p !== sub.plan)
                .map((p) => (
                  <form key={p} action={fakePortalAction.bind(null, { kind: "switch", plan: p })}>
                    <SubmitButton variant="secondary">
                      Switch to {PLANS[p].name} (${PLANS[p].priceMonthly}/mo)
                    </SubmitButton>
                  </form>
                ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Cancel or test" description="Each button sends the event Stripe would send." />
            <div className="flex flex-wrap gap-2 p-5">
              {sub.cancelAtPeriodEnd ? (
                <form action={fakePortalAction.bind(null, { kind: "resume" })}>
                  <SubmitButton variant="secondary">Resume subscription</SubmitButton>
                </form>
              ) : (
                <form action={fakePortalAction.bind(null, { kind: "cancel_at_period_end" })}>
                  <SubmitButton variant="secondary">Cancel at period end</SubmitButton>
                </form>
              )}
              <form action={fakePortalAction.bind(null, { kind: "payment_failed" })}>
                <SubmitButton variant="ghost">Simulate failed payment</SubmitButton>
              </form>
              <form action={fakePortalAction.bind(null, { kind: "cancel_now" })}>
                <SubmitButton variant="danger">Cancel immediately</SubmitButton>
              </form>
            </div>
          </Card>
        </div>
      ) : (
        <p className="text-sm text-muted">
          There is no active subscription. Start one from{" "}
          <Link href="/app/billing" className="font-medium text-brand hover:underline">
            Billing
          </Link>
          .
        </p>
      )}
    </div>
  );
}
