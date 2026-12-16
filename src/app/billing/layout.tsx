import { FlaskConical } from "lucide-react";

export const dynamic = "force-dynamic";

/** Stand-ins for Stripe-hosted pages, used only when BILLING_PROVIDER=fake. */
export default function FakeStripeLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#f3f4f8]">
      <p className="flex items-center justify-center gap-2 bg-lark-soft px-4 py-2 text-center text-xs text-warn">
        <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
        Simulated billing page. No payment details are collected and nothing is charged.
      </p>
      <main id="main" className="mx-auto max-w-4xl px-4 py-10">
        {children}
      </main>
    </div>
  );
}
