import { Lock } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cancelFakeCheckoutAction, completeFakeCheckoutAction } from "@/app/app/billing/actions";
import { LogoMark } from "@/components/logo";
import { SubmitButton } from "@/components/submit-button";
import { PLANS, type PlanId } from "@/lib/plans";
import { requireContext } from "@/server/auth/session";
import { getFakeCheckoutSession } from "@/server/billing/provider";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Checkout (demo)" };

export default async function FakeCheckoutPage({ params }: PageProps<"/billing/fake-checkout/[id]">) {
  if (env().billing.provider !== "fake") notFound();
  const ctx = await requireContext();
  const { id } = await params;
  const session = await getFakeCheckoutSession(ctx.organization.id, id);
  if (!session) notFound();
  const plan = PLANS[session.plan as PlanId];

  return (
    <div className="grid overflow-hidden rounded-2xl bg-white shadow-pop md:grid-cols-2">
      <section className="bg-[#0b2f2c] p-8 text-white md:p-10">
        <div className="flex items-center gap-2">
          <LogoMark className="h-7 w-7" />
          <span className="font-semibold">Ledgerlark</span>
          <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase">
            Test mode
          </span>
        </div>
        <p className="mt-10 text-sm text-white/70">Subscribe to Ledgerlark {plan.name}</p>
        <p className="mt-1 flex items-baseline gap-2">
          <span className="text-4xl font-semibold">${plan.priceMonthly.toFixed(2)}</span>
          <span className="text-sm text-white/70">per month</span>
        </p>
        <ul className="mt-8 space-y-2 text-sm text-white/85">
          <li>{plan.pagesPerMonth.toLocaleString("en-US")} pages every month</li>
          {plan.features.slice(1).map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </section>
      <section className="p-8 md:p-10">
        <h1 className="text-xl font-semibold text-ink">Confirm subscription</h1>
        <dl className="mt-6 space-y-3 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Workspace</dt>
            <dd className="font-medium text-ink">{ctx.organization.name}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted">Billing email</dt>
            <dd className="font-medium text-ink">{session.customerEmail}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-line pt-3">
            <dt className="font-medium text-ink">Due today</dt>
            <dd className="font-semibold text-ink">${plan.priceMonthly.toFixed(2)}</dd>
          </div>
        </dl>
        <p className="mt-6 rounded-lg bg-sunken p-3 text-xs leading-relaxed text-body">
          This page stands in for Stripe Checkout. Confirming sends signed{" "}
          <code className="font-mono">checkout.session.completed</code> and{" "}
          <code className="font-mono">customer.subscription.created</code> events through the same webhook handler
          Stripe would call.
        </p>
        {session.status === "open" ? (
          <div className="mt-6 space-y-3">
            <form action={completeFakeCheckoutAction.bind(null, session.id)}>
              <SubmitButton size="lg" className="w-full" pendingLabel="Processing…">
                <Lock className="h-4 w-4" aria-hidden="true" /> Subscribe (simulated)
              </SubmitButton>
            </form>
            <form action={cancelFakeCheckoutAction.bind(null, session.id)}>
              <SubmitButton variant="ghost" className="w-full" pendingLabel="Canceling…">
                Cancel and go back
              </SubmitButton>
            </form>
          </div>
        ) : (
          <p className="mt-6 text-sm text-muted">This checkout session is {session.status}.</p>
        )}
      </section>
    </div>
  );
}
