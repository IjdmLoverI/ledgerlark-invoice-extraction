import { desc } from "drizzle-orm";
import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Logo } from "@/components/logo";
import { db } from "@/server/db";
import { devEmails } from "@/server/db/schema";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Dev mailbox", robots: { index: false } };
export const dynamic = "force-dynamic";

const fmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Demo-mode inbox: every email the app would have sent, newest first. */
export default async function DevMailboxPage() {
  if (!env().devMailboxEnabled) notFound();
  const mails = await db().select().from(devEmails).orderBy(desc(devEmails.createdAt)).limit(50);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Logo />
        <Link href="/sign-in" className="text-sm font-medium text-brand hover:underline">
          Back to sign in
        </Link>
      </header>
      <main id="main" className="mt-8">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Inbox className="h-6 w-6 text-brand" aria-hidden="true" /> Dev mailbox
        </h1>
        <p className="mt-1 text-sm text-muted">
          Demo mode stores outgoing email here instead of sending it (EMAIL_PROVIDER=dev). Set a mail provider to
          deliver real email.
        </p>
        {mails.length === 0 ? (
          <p className="mt-8 rounded-lg border border-dashed border-line-strong p-8 text-center text-sm text-muted">
            No emails yet.
          </p>
        ) : (
          <ul className="mt-6 space-y-3">
            {mails.map((mail, i) => (
              <li key={mail.id}>
                <details open={i === 0} className="rounded-xl border border-line bg-surface shadow-card">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                    <span className="min-w-0 flex-1 truncate font-medium text-ink">{mail.subject}</span>
                    <span className="text-sm text-muted">to {mail.to}</span>
                    <time className="text-xs text-muted tabular" dateTime={mail.createdAt.toISOString()}>
                      {fmt.format(mail.createdAt)}
                    </time>
                  </summary>
                  <div className="border-t border-line">
                    <ul className="space-y-1 px-5 py-3 text-sm">
                      {(mail.text.match(/https?:[/][/][^\s]+/g) ?? []).map((url) => (
                        <li key={url} className="break-all">
                          <span className="text-muted">Link: </span>
                          <a href={url} className="font-medium text-brand hover:underline" data-testid="mail-link">
                            {url}
                          </a>
                        </li>
                      ))}
                    </ul>
                    <iframe
                      title={`Email: ${mail.subject}`}
                      srcDoc={mail.html.replace("<html>", '<html><head><base target="_top"></head>')}
                      sandbox="allow-top-navigation-by-user-activation"
                      className="h-[420px] w-full rounded-b-xl border-t border-line"
                    />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
