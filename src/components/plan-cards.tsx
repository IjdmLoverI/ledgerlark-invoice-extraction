import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { PLAN_IDS, PLANS, type PlanId } from "@/lib/plans";
import { OpenDemoButton } from "./open-demo-button";
import { ButtonLink } from "./ui/button";

export function PlanCards({
  currentPlan,
  renderAction,
  demo = false,
}: {
  currentPlan?: PlanId;
  renderAction?: (plan: PlanId) => ReactNode;
  /** A public demo has no sign-up; upgrading is tried from the demo workspace's billing page. */
  demo?: boolean;
}) {
  return (
    <ul className="grid gap-5 md:grid-cols-3">
      {PLAN_IDS.map((id) => {
        const plan = PLANS[id];
        const featured = id === "pro";
        const current = currentPlan === id;
        return (
          <li
            key={id}
            className={cn(
              "flex flex-col rounded-2xl border bg-surface p-6 shadow-card",
              featured ? "border-brand ring-1 ring-brand" : "border-line",
            )}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              {current ? (
                <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-strong">
                  Current plan
                </span>
              ) : featured ? (
                <span className="rounded-full bg-lark-soft px-2 py-0.5 text-xs font-medium text-warn">Most teams</span>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-muted">{plan.tagline}</p>
            <p className="mt-5 flex items-baseline gap-1">
              <span className="font-display text-4xl font-semibold text-ink">${plan.priceMonthly}</span>
              <span className="text-sm text-muted">/ month</span>
            </p>
            <p className="mt-1 text-sm font-medium text-ink">
              {plan.pagesPerMonth.toLocaleString("en-US")} pages included
            </p>
            <ul className="mt-5 flex-1 space-y-2.5 text-sm">
              {plan.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <div className="mt-6">
              {renderAction ? (
                renderAction(id)
              ) : demo ? (
                <OpenDemoButton variant={featured ? "primary" : "secondary"} wide>
                  Try it in the demo
                </OpenDemoButton>
              ) : (
                <ButtonLink href="/sign-up" variant={featured ? "primary" : "secondary"} className="w-full">
                  {id === "free" ? "Start free" : `Start with ${plan.name}`}
                </ButtonLink>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
