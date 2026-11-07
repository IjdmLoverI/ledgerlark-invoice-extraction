import { eq } from "drizzle-orm";
import { extractionToData } from "@/lib/invoice";
import { validateInvoice } from "@/lib/validation";
import { toApiDocument } from "@/server/api/serialize";
import { releasePages, releaseReservation } from "@/server/billing/quota";
import { db } from "@/server/db";
import { documentLayouts, documents } from "@/server/db/schema";
import type { AcceptedMime } from "@/server/pipeline/intake";
import { runPipeline } from "@/server/pipeline/process";
import { defineJob, PermanentJobError } from "@/server/queue/queue";
import { getObject, pageImageKey, putObject } from "@/server/storage";
import { emitEvent } from "@/server/webhooks/service";
import { PROCESS_JOB, type ProcessJobPayload } from "./service";

async function loadDocument(documentId: string) {
  const [doc] = await db().select().from(documents).where(eq(documents.id, documentId));
  return doc ?? null;
}

export async function processDocument(documentId: string, attempt = 1, maxAttempts = 1): Promise<void> {
  const doc = await loadDocument(documentId);
  if (!doc) throw new PermanentJobError(`Document ${documentId} no longer exists`);

  await db().update(documents).set({ status: "processing", updatedAt: new Date() }).where(eq(documents.id, doc.id));
  try {
    const bytes = await getObject(doc.storageKey);
    const result = await runPipeline(bytes, doc.mimeType as AcceptedMime);

    for (const preview of result.previews) {
      const key = pageImageKey(
        doc.organizationId,
        doc.id,
        preview.page,
        preview.contentType === "image/jpeg" ? "jpg" : "png",
      );
      await putObject(key, preview.bytes);
      const info = result.layout.pages.find((p) => p.index === preview.page);
      if (info) info.preview = { key, contentType: preview.contentType };
    }

    const data = extractionToData(result.extraction);
    const now = new Date();
    await db()
      .insert(documentLayouts)
      .values({ documentId: doc.id, layout: result.layout })
      .onConflictDoUpdate({ target: documentLayouts.documentId, set: { layout: result.layout, createdAt: now } });
    const [updated] = await db()
      .update(documents)
      .set({
        status: "needs_review",
        extraction: result.extraction,
        data,
        validation: validateInvoice(data),
        error: null,
        processedAt: now,
        updatedAt: now,
      })
      .where(eq(documents.id, doc.id))
      .returning();
    await emitEvent(doc.organizationId, "document.processed", { document: toApiDocument(updated!) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const willRetry = attempt < maxAttempts && !(error as { permanent?: boolean }).permanent;
    await db()
      .update(documents)
      .set({
        status: willRetry ? "queued" : "failed",
        error: willRetry ? `Attempt ${attempt} failed, retrying: ${message}` : message,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, doc.id));
    throw error;
  }
}

async function markFailed({ documentId, usageId }: ProcessJobPayload, error: Error) {
  const doc = await loadDocument(documentId);
  if (!doc) return;
  let current = doc;
  // A job given up after its worker died never reached processDocument's own error handling.
  if (doc.status === "queued" || doc.status === "processing") {
    const [updated] = await db()
      .update(documents)
      .set({ status: "failed", error: error.message, updatedAt: new Date() })
      .where(eq(documents.id, doc.id))
      .returning();
    if (updated) current = updated;
  }
  // Refund the run that failed. Jobs queued before runs carried their reservation fall back
  // to refunding the document, but only if it never produced an extraction.
  if (usageId) await releaseReservation(usageId);
  else if (!doc.processedAt) await releasePages(doc.id);
  await emitEvent(doc.organizationId, "document.failed", { document: toApiDocument(current) });
}

export function registerDocumentJobs() {
  defineJob<ProcessJobPayload>(PROCESS_JOB, {
    backoffMs: (attempt) => 3_000 * 3 ** (attempt - 1),
    run: ({ documentId }, ctx) => processDocument(documentId, ctx.attempt, ctx.maxAttempts),
    onFailed: (payload, error) => markFailed(payload, error),
  });
}
