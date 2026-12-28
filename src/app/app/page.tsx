import { ArrowRight, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/app/auto-refresh";
import { StatusBadge } from "@/components/app/status-badge";
import { UploadDropzone } from "@/components/app/upload-dropzone";
import { SubmitButton } from "@/components/submit-button";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Meter } from "@/components/ui/progress";
import { formatMoney } from "@/lib/money";
import { PLANS } from "@/lib/plans";
import { requireContext } from "@/server/auth/session";
import { paidExtractionError } from "@/server/auth/verification";
import { documentStats, listDocuments } from "@/server/documents/service";
import { DemoGuide } from "@/components/app/demo-guide";
import { FEATURED_SAMPLE } from "@/server/demo/workspace";
import { env } from "@/server/env";
import { importSamplesAction } from "./actions";

export const metadata: Metadata = { title: "Dashboard" };

const dateFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export default async function DashboardPage({ searchParams }: PageProps<"/app">) {
  const ctx = await requireContext();
  const { welcome } = await searchParams;
  const [stats, recent] = await Promise.all([
    documentStats(ctx.organization.id),
    listDocuments(ctx.organization.id, { limit: 6 }),
  ]);
  const { usage, counts } = stats;
  const featured = env().demoMode
    ? (await listDocuments(ctx.organization.id, { status: "needs_review", query: FEATURED_SAMPLE, limit: 1 })).rows[0]
    : undefined;
  const unverified = paidExtractionError(ctx.user);
  const busy = counts.queued + counts.processing > 0;

  const tiles = [
    { label: "Needs review", value: counts.needs_review, href: "/app/documents?status=needs_review" },
    { label: "Approved", value: counts.approved, href: "/app/documents?status=approved" },
    { label: "In progress", value: counts.queued + counts.processing, href: "/app/documents?status=in_progress" },
    { label: "Failed", value: counts.failed, href: "/app/documents?status=failed" },
  ];

  return (
    <div className="space-y-8">
      <AutoRefresh active={busy} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{ctx.organization.name}</p>
          <h1 className="text-2xl font-semibold">
            {welcome ? `Welcome, ${ctx.user.name.split(" ")[0]}` : "Dashboard"}
          </h1>
        </div>
        <ButtonLink href="/app/documents" variant="secondary">
          All documents <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </ButtonLink>
      </div>

      {env().demoMode ? <DemoGuide scanId={featured?.id ?? null} approved={counts.approved} /> : null}

      <section aria-label="Document counts" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map((t) => (
          <Link
            key={t.label}
            href={t.href}
            className="rounded-xl border border-line bg-surface p-4 shadow-card hover:border-brand/50"
          >
            <p className="text-sm text-muted">{t.label}</p>
            <p className="mt-1 text-3xl font-semibold text-ink tabular">{t.value}</p>
          </Link>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader
            title="Upload documents"
            description="Each file is read, extracted and validated in the background."
          />
          <div className="p-5">
            <UploadDropzone
              maxMb={Math.round(env().limits.maxUploadBytes / 1024 / 1024)}
              disabled={usage.remaining === 0 || unverified !== null}
            />
            {unverified ? <p className="mt-2 text-sm text-warn">{unverified}</p> : null}
            {usage.remaining === 0 ? (
              <p className="mt-2 text-sm text-bad">
                You have used every page in this period.{" "}
                <Link href="/app/billing" className="font-medium underline">
                  Upgrade
                </Link>{" "}
                to keep going.
              </p>
            ) : null}
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Usage"
              description={`${PLANS[usage.plan].name} plan · resets ${usage.periodEnd.toISOString().slice(0, 10)}`}
            />
            <div className="space-y-3 p-5">
              <p className="flex items-baseline gap-1">
                <span className="text-3xl font-semibold text-ink tabular">{usage.used.toLocaleString("en-US")}</span>
                <span className="text-sm text-muted">of {usage.limit.toLocaleString("en-US")} pages</span>
              </p>
              <Meter value={usage.used} max={usage.limit} label="Pages used this period" />
              <Link href="/app/billing" className="inline-block text-sm font-medium text-brand hover:underline">
                {usage.plan === "free" ? "Compare plans" : "Manage subscription"}
              </Link>
            </div>
          </Card>
          {stats.total === 0 && !unverified ? (
            <Card className="border-brand/30 bg-brand-soft/40">
              <div className="p-5">
                <Sparkles className="h-5 w-5 text-brand" aria-hidden="true" />
                <h2 className="mt-2 font-semibold">No paperwork handy?</h2>
                <p className="mt-1 text-sm text-body">
                  Load 12 fictional invoices and receipts, including a skewed scan, to try the whole flow.
                </p>
                <form action={importSamplesAction} className="mt-4">
                  <SubmitButton variant="secondary" pendingLabel="Loading samples…">
                    Load sample documents
                  </SubmitButton>
                </form>
              </div>
            </Card>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader
          title="Recent documents"
          action={
            <Link href="/app/documents" className="text-sm font-medium text-brand hover:underline">
              View all
            </Link>
          }
        />
        {recent.rows.length === 0 ? (
          <p className="p-5 text-sm text-muted">Nothing yet. Upload a document or load the samples.</p>
        ) : (
          <ul className="divide-y divide-line">
            {recent.rows.map((doc) => (
              <li key={doc.id}>
                <Link
                  href={`/app/documents/${doc.id}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-paper"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">{doc.data?.vendorName ?? doc.filename}</span>
                    <span className="block truncate text-xs text-muted">
                      {doc.filename} · {dateFmt.format(doc.createdAt)}
                    </span>
                  </span>
                  <span className="text-sm text-ink tabular">
                    {doc.data?.total != null ? formatMoney(doc.data.total, doc.data.currency) : ""}
                  </span>
                  <StatusBadge status={doc.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
