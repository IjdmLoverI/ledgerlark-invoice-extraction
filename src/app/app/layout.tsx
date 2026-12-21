import { LogOut } from "lucide-react";
import Link from "next/link";
import { signOutAction } from "@/app/(auth)/actions";
import { MobileMenu } from "@/components/app/mobile-menu";
import { AppNav } from "@/components/app/nav";
import { OrgSwitcher } from "@/components/app/org-switcher";
import { VerifyEmailBanner } from "@/components/app/verify-email-banner";
import { Logo } from "@/components/logo";
import { Meter } from "@/components/ui/progress";
import { PLANS } from "@/lib/plans";
import { requireContext } from "@/server/auth/session";
import { getUsage } from "@/server/billing/quota";
import { demoFlags, env } from "@/server/env";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  const usage = await getUsage(ctx.organization.id);
  const demo = demoFlags();
  const demoParts = [
    demo.extractor && "rule-based extractor",
    demo.billing && "simulated billing",
    demo.email && "local mailbox",
  ].filter(Boolean);

  const account = (
    <div className="space-y-3">
      <div className="rounded-lg border border-line bg-paper p-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-ink">{PLANS[usage.plan].name} plan</span>
          <span className="tabular text-muted">
            {usage.used.toLocaleString("en-US")} / {usage.limit.toLocaleString("en-US")} pages
          </span>
        </div>
        <div className="mt-2">
          <Meter value={usage.used} max={usage.limit} label="Pages used this period" />
        </div>
        <Link href="/app/billing" className="mt-2 inline-block text-xs font-medium text-brand hover:underline">
          {usage.plan === "free" ? "Upgrade" : "Manage plan"}
        </Link>
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{ctx.user.name}</p>
          <p className="truncate text-xs text-muted">{ctx.user.email}</p>
        </div>
        <form action={signOutAction}>
          <button type="submit" className="rounded-md p-2 text-muted hover:bg-sunken hover:text-ink" title="Sign out">
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">Sign out</span>
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      {/* The column paints the full page height; the sidebar inside it stays one screen tall and sticky. */}
      <div className="hidden border-r border-line bg-surface lg:block">
        <aside className="sticky top-0 flex h-screen flex-col">
          <div className="px-5 pt-5">
            <Logo href="/app" />
          </div>
          <div className="mt-6 px-4">
            <OrgSwitcher current={ctx.organization.id} options={ctx.memberships} />
          </div>
          <div className="mt-4 flex-1 overflow-y-auto px-3">
            <AppNav />
          </div>
          <div className="border-t border-line p-4">{account}</div>
        </aside>
      </div>

      <header className="relative flex h-16 items-center justify-between border-b border-line bg-surface px-4 lg:hidden">
        <Logo href="/app" />
        <MobileMenu
          footer={
            <div className="space-y-3">
              <OrgSwitcher current={ctx.organization.id} options={ctx.memberships} />
              {account}
            </div>
          }
        />
      </header>

      <div className="min-w-0">
        {env().demoMode ? (
          <p className="border-b border-lark/30 bg-lark-soft px-4 py-2 text-center text-xs text-warn sm:px-8">
            <strong className="font-semibold">Your private demo workspace.</strong> It is deleted {env().demoTtlHours}{" "}
            hours after you opened it. Please do not upload real documents.
          </p>
        ) : demoParts.length ? (
          <p className="border-b border-lark/30 bg-lark-soft px-4 py-2 text-center text-xs text-warn sm:px-8">
            <strong className="font-semibold">Demo mode:</strong> {demoParts.join(", ")}. Configure keys in{" "}
            <code className="font-mono">.env</code> to use real providers.
          </p>
        ) : null}
        {ctx.user.emailVerified ? null : <VerifyEmailBanner email={ctx.user.email} />}
        <main id="main" className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
