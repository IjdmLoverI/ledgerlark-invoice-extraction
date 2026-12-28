import type { Metadata } from "next";
import { PlanCards } from "@/components/plan-cards";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Pricing" };

const QUESTIONS = [
  {
    q: "What counts as a page?",
    a: "Each page of a PDF counts once; a photo or scan counts as one page. Pages are counted when a document is uploaded and given back if it cannot be processed at all.",
  },
  {
    q: "When does the quota reset?",
    a: "Paid plans reset with each billing period. Free workspaces reset on the first day of every month (UTC).",
  },
  {
    q: "How does billing work?",
    a: "Subscriptions run through Stripe Checkout and the Stripe Customer Portal, where you can switch plans, update cards or cancel. In this demo the checkout is simulated locally unless Stripe test keys are configured.",
  },
  {
    q: "Is there a contract?",
    a: "No. Plans are monthly and can be cancelled at any time; the plan stays active until the end of the paid period.",
  },
];

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
      <div className="max-w-2xl">
        <h1 className="font-display text-4xl font-semibold tracking-tight">Simple pricing by the page</h1>
        <p className="mt-4 text-lg text-body">
          Start free, upgrade when the paperwork grows. Every plan includes OCR, validation, the review screen, exports
          and the API.
        </p>
      </div>
      <div className="mt-12">
        <PlanCards demo={env().demoMode} />
      </div>
      <section aria-labelledby="pricing-faq" className="mx-auto mt-20 max-w-3xl">
        <h2 id="pricing-faq" className="font-display text-2xl font-semibold">
          Billing questions
        </h2>
        <dl className="mt-6 divide-y divide-line">
          {QUESTIONS.map((item) => (
            <div key={item.q} className="py-5">
              <dt className="font-semibold text-ink">{item.q}</dt>
              <dd className="mt-2 text-sm leading-relaxed text-body">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
