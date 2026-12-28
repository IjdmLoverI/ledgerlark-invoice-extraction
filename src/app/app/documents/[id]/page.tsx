import { and, asc, eq, ne } from "drizzle-orm";
import { ArrowLeft, FileDown, RotateCcw, Sheet, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/app/auto-refresh";
import { ConfirmButton } from "@/components/app/confirm-button";
import { StatusBadge } from "@/components/app/status-badge";
import { ReviewWorkspace } from "@/components/review/review-workspace";
import { SubmitButton } from "@/components/submit-button";
import { Card } from "@/components/ui/card";
import { can } from "@/server/auth/permissions";
import { requireContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { documents } from "@/server/db/schema";
import { DocumentNotFoundError, getDocument, getLayout } from "@/server/documents/service";
import { deleteAction, reprocessAction } from "./actions";

export const metadata: Metadata = { title: "Review document" };

async function nextToReview(organizationId: string, currentId: string): Promise<string | null> {
  const [row] = await db()
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.organizationId, organizationId),
        eq(documents.status, "needs_review"),
        ne(documents.id, currentId),
      ),
    )
    .orderBy(asc(documents.createdAt))
    .limit(1);
  return row?.id ?? null;
}

const excelHref = (id: string) => `/api/documents/export?format=xlsx&ids=${encodeURIComponent(id)}`;

export default async function ReviewPage({ params, searchParams }: PageProps<"/app/documents/[id]">) {
  const ctx = await requireContext();
  const { id } = await params;
  const { approved, retry_error: retryError } = await searchParams;
  const doc = await getDocument(ctx.organization.id, id).catch((error) => {
    if (error instanceof DocumentNotFoundError) notFound();
    throw error;
  });
  const canReview = can(ctx.role, "documents.review");

  const header = (
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <Link
        href="/app/documents"
        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted hover:bg-sunken hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Documents
      </Link>
      <h1 className="min-w-0 truncate text-xl font-semibold">{doc.data?.vendorName ?? doc.filename}</h1>
      <StatusBadge status={doc.status} />
      <div className="ml-auto flex flex-wrap items-center gap-1">
        {doc.data ? (
          <a
            href={excelHref(doc.id)}
            download
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted hover:bg-sunken hover:text-ink"
          >
            <Sheet className="h-4 w-4" aria-hidden="true" /> Excel
          </a>
        ) : null}
        <a
          href={`/api/documents/${doc.id}/file`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted hover:bg-sunken hover:text-ink"
        >
          <FileDown className="h-4 w-4" aria-hidden="true" /> Original
        </a>
        {can(ctx.role, "documents.delete") ? (
          <ConfirmButton
            action={deleteAction.bind(null, doc.id)}
            question="Delete this document?"
            confirmLabel="Yes, delete"
            pendingLabel="Deleting…"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
          </ConfirmButton>
        ) : null}
      </div>
      {typeof approved === "string" ? (
        <p role="status" className="w-full rounded-md bg-ok-soft px-3 py-2 text-sm text-ok">
          Approved the previous document.{" "}
          <a href={excelHref(approved)} download className="font-medium underline">
            Download it as Excel
          </a>
          . Here is the next one waiting for review.
        </p>
      ) : null}
    </div>
  );

  if (doc.status === "queued" || doc.status === "processing") {
    return (
      <>
        <AutoRefresh active />
        {header}
        <Card className="p-10 text-center">
          <p className="text-lg font-semibold">Reading the document…</p>
          <p className="mt-2 text-sm text-muted">
            {doc.error ??
              "Text extraction, field extraction and validation usually take a few seconds. This page updates by itself."}
          </p>
        </Card>
      </>
    );
  }

  if (doc.status === "failed" || !doc.extraction || !doc.data) {
    return (
      <>
        {header}
        <Card className="p-10 text-center">
          <p className="text-lg font-semibold">This document could not be processed</p>
          <p className="mx-auto mt-2 max-w-lg text-sm text-muted">{doc.error ?? "No extraction is available."}</p>
          {canReview ? (
            <form action={reprocessAction.bind(null, doc.id)} className="mt-6">
              <SubmitButton variant="secondary">
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> Try again
              </SubmitButton>
              <p className="mt-2 text-xs text-muted">
                Uses {doc.pageCount} page{doc.pageCount === 1 ? "" : "s"} of your quota, given back if it fails again.
              </p>
            </form>
          ) : null}
          {typeof retryError === "string" ? (
            <p role="alert" className="mx-auto mt-4 max-w-lg rounded-md bg-bad-soft px-3 py-2 text-sm text-bad">
              {retryError}
            </p>
          ) : null}
        </Card>
      </>
    );
  }

  const layout = await getLayout(doc.id);
  const pages = (layout?.pages ?? []).map((p) => ({
    index: p.index,
    src: `/api/documents/${doc.id}/pages/${p.index + 1}`,
    aspect: p.height / p.width,
  }));

  return (
    <>
      {header}
      <ReviewWorkspace
        key={doc.id}
        documentId={doc.id}
        status={doc.status === "approved" ? "approved" : "needs_review"}
        data={doc.data}
        extraction={doc.extraction}
        pages={pages}
        nextId={await nextToReview(ctx.organization.id, doc.id)}
        canReview={canReview}
      />
    </>
  );
}
