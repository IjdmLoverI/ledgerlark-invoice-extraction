import Link from "next/link";
import { Logo } from "@/components/logo";
import { OpenDemoButton } from "@/components/open-demo-button";
import { ButtonLink } from "@/components/ui/button";
import { env } from "@/server/env";

// The calls to action depend on how this server is configured, not on how it was built.
export const dynamic = "force-dynamic";

const NAV = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/docs/api", label: "API docs" },
];

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  const { demoMode, devMailboxEnabled } = env();
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <p className="bg-ink px-4 py-1.5 text-center text-xs text-white/85">
        Ledgerlark is a fictional product built as a portfolio demo. Sample documents and companies are invented.
      </p>
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo />
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-md px-3 py-2 text-sm text-body hover:bg-sunken hover:text-ink"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ButtonLink href="/sign-in" variant="ghost" size="sm">
              Sign in
            </ButtonLink>
            {demoMode ? (
              <OpenDemoButton size="sm">Open the demo</OpenDemoButton>
            ) : (
              <ButtonLink href="/sign-up" size="sm">
                Start free
              </ButtonLink>
            )}
          </div>
        </div>
        <nav aria-label="Main (mobile)" className="flex gap-1 overflow-x-auto px-3 pb-2 md:hidden">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="shrink-0 rounded-md px-3 py-1.5 text-sm text-body hover:bg-sunken"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div className="space-y-3">
            <Logo />
            <p className="max-w-xs text-sm text-muted">
              Invoice and receipt extraction with a human in the loop. A demo product; no real customers.
            </p>
          </div>
          <FooterColumn
            title="Product"
            links={[
              ["/#features", "Features"],
              ["/pricing", "Pricing"],
              demoMode ? ["/sign-in", "Open the demo"] : ["/sign-up", "Create account"],
            ]}
          />
          <FooterColumn
            title="Developers"
            links={[
              ["/docs/api", "API reference"],
              ["/api/v1/openapi.json", "OpenAPI spec"],
              ["/docs/api#webhooks", "Webhooks"],
            ]}
          />
          <FooterColumn
            title="Demo"
            links={[
              ["/sign-in", "Sign in"],
              // Closed on production servers, where the link would lead to a 404.
              ...(devMailboxEnabled ? [["/dev/mailbox", "Dev mailbox"] as [string, string]] : []),
            ]}
          />
        </div>
        <p className="border-t border-line px-4 py-4 text-center text-xs text-muted">
          © 2026 Ledgerlark demo. MIT licensed source.
        </p>
      </footer>
    </div>
  );
}

function FooterColumn({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <h2 className="text-sm font-semibold">{title}</h2>
      <ul className="mt-3 space-y-2 text-sm">
        {links.map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="text-muted hover:text-ink">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
