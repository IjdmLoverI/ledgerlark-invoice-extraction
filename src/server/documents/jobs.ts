import { eq } from "drizzle-orm";
import { extractionToData, type TokenUsage } from "@/lib/invoice";
import { validateInvoice } from "@/lib/validation";
import { toApiDocument } from "@/server/api/serialize";
import { releasePages, releaseReservation } from "@/server/billing/quota";
import { db } from "@/server/db";
import { documentLayouts, documents } from "@/server/db/schema";
import type { AcceptedMime } from "@/server/pipeline/intake";
import { describeUsage } from "@/server/pipeline/extract/usage";
import { runPipeline } from "@/server/pipeline/process";
import { defineJob, PermanentJobError } from "@/server/queue/queue";
import { documentPrefix, getObject, pageImageKey, putObject, removePrefix } from "@/server/storage";
import { emitEvent } from "@/server/webhooks/service";
import { type DocumentRow, PROCESS_JOB, type ProcessJobPayload } from "./service";

async function loadDocument(documentId: string) {
  const [doc] = await db().select().from(documents).where(eq(documents.id, documentId));
  return doc ?? null;
}

/** Deleting a document while it is read leaves the pages written after that behind; this removes them. */
async function removeIfDeleted(doc: DocumentRow): Promise<boolean> {
  if (await loadDocument(doc.id)) return false;
  await removePrefix(documentPrefix(doc.organizationId, doc.id));
  return true;
}

export async function processDocument(documentId: string, attempt = 1, maxAttempts = 1): Promise<void> {
  const doc = await loadDocument(documentId);
  if (!doc) throw new PermanentJobError(`Document ${documentId} no longer exists`);

  let processed: DocumentRow | undefined;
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

    const { extractor, durationMs, usage } = result.extraction;
    if (usage) {
      console.info(`[extract] ${doc.id}: ${extractor.model}, ${durationMs} ms, ${describeUsage(usage)}`);
    }
    const data = extractionToData(result.extraction);
    const now = new Date();
    await db()
      .insert(documentLayouts)
      .values({ documentId: doc.id, layout: result.layout })
      .onConflictDoUpdate({ target: documentLayouts.documentId, set: { layout: result.layout, createdAt: now } });
    [processed] = await db()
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
  } catch (error) {
    if (await removeIfDeleted(doc)) return;
    const usage = (error as { usage?: TokenUsage }).usage;
    if (usage) console.info(`[extract] ${doc.id}: no result, ${describeUsage(usage)}`);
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
  if (!processed) {
    await removeIfDeleted(doc);
    return;
  }
  // The result is saved. A failure to announce it must not run, and pay for, the extraction again.
  await emitEvent(doc.organizationId, "document.processed", { document: toApiDocument(processed) }).catch((error) =>
    console.error(`[webhooks] could not queue document.processed for ${doc.id}`, error),
  );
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
