import { Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/app/auto-refresh";
import { type DocumentListItem, DocumentsTable } from "@/components/app/documents-table";
import { UploadDropzone } from "@/components/app/upload-dropzone";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { requireContext } from "@/server/auth/session";
import { InvalidCursorError, type ListOptions, listDocuments } from "@/server/documents/service";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Documents" };

type Filter = NonNullable<ListOptions["status"]>;

const TABS: [Filter, string][] = [
  ["all", "All"],
  ["needs_review", "Needs review"],
  ["approved", "Approved"],
  ["in_progress", "In progress"],
  ["failed", "Failed"],
];

export default async function DocumentsPage({ searchParams }: PageProps<"/app/documents">) {
  const ctx = await requireContext();
  const params = await searchParams;
  const status: Filter = TABS.find(([value]) => value === params.status)?.[0] ?? "all";
  const query = typeof params.q === "string" ? params.q : "";
  const cursor = typeof params.cursor === "string" ? params.cursor : null;

  // A hand-edited or outdated cursor shows the first page rather than an error.
  const page = await listDocuments(ctx.organization.id, { status, query, cursor, limit: 50 }).catch((error) => {
    if (error instanceof InvalidCursorError) return listDocuments(ctx.organization.id, { status, query, limit: 50 });
    throw error;
  });
  const rows: DocumentListItem[] = page.rows.map((d) => ({
    id: d.id,
    filename: d.filename,
    status: d.status,
    vendorName: d.data?.vendorName ?? null,
    invoiceNumber: d.data?.invoiceNumber ?? null,
    issueDate: d.data?.issueDate ?? null,
    total: d.data?.total ?? null,
    currency: d.data?.currency ?? null,
    issues: d.validation?.issues.length ?? 0,
    createdAt: d.createdAt.toISOString(),
  }));
  const busy = page.rows.some((d) => d.status === "queued" || d.status === "processing");
  const tabHref = (value: string) => {
    const sp = new URLSearchParams();
    if (value !== "all") sp.set("status", value);
    if (query) sp.set("q", query);
    const qs = sp.toString();
    return `/app/documents${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <AutoRefresh active={busy} />
      <div>
        <h1 className="text-2xl font-semibold">Documents</h1>
        <p className="mt-1 text-sm text-muted">Review what was extracted, approve it, and export approved data.</p>
      </div>

      <details className="group rounded-xl border border-line bg-surface shadow-card">
        <summary className="cursor-pointer list-none px-5 py-3 text-sm font-medium text-ink">
          <span className="group-open:hidden">+ Upload more documents</span>
          <span className="hidden group-open:inline">− Hide upload</span>
        </summary>
        <div className="px-5 pb-5">
          <UploadDropzone maxMb={Math.round(env().limits.maxUploadBytes / 1024 / 1024)} />
        </div>
      </details>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <nav aria-label="Filter by status" className="flex flex-wrap gap-1">
            {TABS.map(([value, label]) => (
              <Link
                key={value}
                href={tabHref(value)}
                aria-current={status === value ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm",
                  status === value ? "bg-brand-soft font-medium text-brand-strong" : "text-body hover:bg-sunken",
                )}
              >
                {label}
              </Link>
            ))}
          </nav>
          <form className="flex items-center gap-2" role="search">
            {status !== "all" ? <input type="hidden" name="status" value={status} /> : null}
            <label htmlFor="q" className="sr-only">
              Search documents
            </label>
            <Input id="q" name="q" defaultValue={query} placeholder="Vendor, number, file…" className="h-9 w-56" />
            <Button type="submit" variant="secondary" size="sm" aria-label="Search">
              <Search className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>
        </div>
        {rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted">
            {query || status !== "all"
              ? "No documents match this filter."
              : "No documents yet. Upload one above or load the samples from the dashboard."}
          </p>
        ) : (
          <DocumentsTable rows={rows} />
        )}
        {page.nextCursor ? (
          <div className="border-t border-line px-5 py-3 text-right">
            <Link
              href={`${tabHref(status)}${tabHref(status).includes("?") ? "&" : "?"}cursor=${page.nextCursor}`}
              className="text-sm font-medium text-brand hover:underline"
            >
              Older documents →
            </Link>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
