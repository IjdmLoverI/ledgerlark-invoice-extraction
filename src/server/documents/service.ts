import { and, count, desc, eq, inArray, lt, or, type SQL, sql } from "drizzle-orm";
import { type InvoiceData, InvoiceDataSchema } from "@/lib/invoice";
import { validateInvoice } from "@/lib/validation";
import { toApiDocument } from "@/server/api/serialize";
import { chargedRuns, getUsage, releasePages, releaseReservation, reservePages } from "@/server/billing/quota";
import { db } from "@/server/db";
import { type DocumentStatus, documentLayouts, documents } from "@/server/db/schema";
import { inspectUpload } from "@/server/pipeline/intake";
import { enqueue, liveJobs } from "@/server/queue/queue";
import { newId } from "@/server/security/ids";
import { documentPrefix, putObject, removePrefix } from "@/server/storage";
import { emitEvent } from "@/server/webhooks/service";

export const PROCESS_JOB = "document.process";
export type ProcessJobPayload = { documentId: string; usageId?: string };

/** Extraction runs one document may use per billing period, the upload included. */
export const MAX_RUNS_PER_DOCUMENT = 5;
/** Business uploads jump the queue; re-runs wait behind everyone's fresh uploads. */
const PRIORITY = { business: 10, upload: 0, rerun: -10 } as const;

export type DocumentRow = typeof documents.$inferSelect;

export class DocumentNotFoundError extends Error {
  constructor() {
    super("Document not found.");
  }
}

export class InvalidReviewError extends Error {}

export class ReprocessLimitError extends Error {}

export class InvalidCursorError extends Error {
  constructor() {
    super("The cursor is not valid. Request the first page again without it.");
  }
}

/**
 * Cursors carry the last row's position (created time and id) rather than just its id, so a
 * page still continues in the right place after that row was deleted.
 */
function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(`${row.createdAt.getTime()}:${row.id}`).toString("base64url");
}

function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  const match = Buffer.from(cursor, "base64url")
    .toString("utf8")
    .match(/^(\d{1,15}):([\w-]{1,100})$/);
  if (!match) throw new InvalidCursorError();
  return { createdAt: new Date(Number(match[1])), id: match[2]! };
}

export type CreateDocumentInput = {
  organizationId: string;
  filename: string;
  bytes: Uint8Array;
  source: DocumentRow["source"];
  uploadedById?: string | null;
  apiKeyId?: string | null;
  metadata?: Record<string, string> | null;
};

/** Validates, meters and stores an upload, then queues it for processing. */
export async function createDocument(input: CreateDocumentInput): Promise<DocumentRow> {
  const inspected = await inspectUpload(input.filename, input.bytes);
  const id = newId("doc");
  const reservation = await reservePages(input.organizationId, id, inspected.pageCount);

  const storageKey = `${documentPrefix(input.organizationId, id)}/original.${inspected.extension}`;
  try {
    await putObject(storageKey, input.bytes);
    const now = new Date();
    const [row] = await db()
      .insert(documents)
      .values({
        id,
        organizationId: input.organizationId,
        uploadedById: input.uploadedById ?? null,
        apiKeyId: input.apiKeyId ?? null,
        source: input.source,
        filename: inspected.filename,
        mimeType: inspected.mimeType,
        sizeBytes: input.bytes.length,
        pageCount: inspected.pageCount,
        sha256: inspected.sha256,
        storageKey,
        status: "queued",
        metadata: input.metadata ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const payload: ProcessJobPayload = { documentId: id, usageId: reservation.recordId };
    await enqueue(PROCESS_JOB, payload, {
      maxAttempts: 3,
      priority: reservation.plan === "business" ? PRIORITY.business : PRIORITY.upload,
    });
    return row!;
  } catch (error) {
    await db().delete(documents).where(eq(documents.id, id));
    await releasePages(id);
    await removePrefix(documentPrefix(input.organizationId, id)).catch(() => undefined);
    throw error;
  }
}

export async function getDocument(organizationId: string, id: string): Promise<DocumentRow> {
  const [row] = await db()
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.organizationId, organizationId)));
  if (!row) throw new DocumentNotFoundError();
  return row;
}

export async function getLayout(documentId: string) {
  const [row] = await db().select().from(documentLayouts).where(eq(documentLayouts.documentId, documentId));
  return row?.layout ?? null;
}

export type ListOptions = {
  /** "in_progress" covers documents still queued as well as those being processed. */
  status?: DocumentStatus | "all" | "in_progress";
  query?: string;
  limit?: number;
  /** `nextCursor` of the previous page. */
  cursor?: string | null;
};

export async function listDocuments(
  organizationId: string,
  { status = "all", query, limit = 25, cursor }: ListOptions = {},
) {
  const conditions: SQL[] = [eq(documents.organizationId, organizationId)];
  if (status === "in_progress") conditions.push(inArray(documents.status, ["queued", "processing"]));
  else if (status !== "all") conditions.push(eq(documents.status, status));
  if (query?.trim()) {
    const q = `%${query.trim().replace(/[\\%_]/g, "\\$&")}%`;
    const matches = (value: SQL) => sql`${value} LIKE ${q} ESCAPE '\\'`;
    conditions.push(
      or(
        matches(sql`${documents.filename}`),
        matches(sql`json_extract(${documents.data}, '$.vendorName')`),
        matches(sql`json_extract(${documents.data}, '$.invoiceNumber')`),
      )!,
    );
  }
  if (cursor) {
    const anchor = decodeCursor(cursor);
    conditions.push(
      or(
        lt(documents.createdAt, anchor.createdAt),
        and(eq(documents.createdAt, anchor.createdAt), lt(documents.id, anchor.id)),
      )!,
    );
  }
  const rows = await db()
    .select()
    .from(documents)
    .where(and(...conditions))
    .orderBy(desc(documents.createdAt), desc(documents.id))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  return { rows: page, hasMore, nextCursor: hasMore ? encodeCursor(page[page.length - 1]!) : null };
}

/** Every document of the workspace with this status, newest first, without what an export does not use. */
export async function listAllDocuments(
  organizationId: string,
  status: NonNullable<ListOptions["status"]>,
): Promise<DocumentRow[]> {
  const all: DocumentRow[] = [];
  let cursor: string | null = null;
  do {
    const page = await listDocuments(organizationId, { status, cursor, limit: 500 });
    for (const row of page.rows) all.push({ ...row, extraction: null });
    cursor = page.nextCursor;
  } while (cursor);
  return all;
}

export async function getDocumentsByIds(organizationId: string, ids: string[]): Promise<DocumentRow[]> {
  if (ids.length === 0) return [];
  return db()
    .select()
    .from(documents)
    .where(and(eq(documents.organizationId, organizationId), inArray(documents.id, ids)))
    .orderBy(desc(documents.createdAt));
}

function parseReview(data: unknown): InvoiceData {
  const parsed = InvoiceDataSchema.safeParse(data);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new InvalidReviewError(first ? `${first.path.join(".")}: ${first.message}` : "Invalid data.");
  }
  return parsed.data;
}

/** JSON with object keys sorted, so two equal values compare equal whatever their key order. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/** Whether the reviewed values are the same; where a line came from is not one of them. */
function sameReview(stored: unknown, review: InvoiceData): boolean {
  const parsed = InvoiceDataSchema.safeParse(stored);
  const values = (data: InvoiceData) =>
    canonical({ ...data, lineItems: data.lineItems.map((item) => ({ ...item, sourceIndex: undefined })) });
  return parsed.success && values(parsed.data) === values(review);
}

/**
 * Saves reviewer edits. Changing the data of an approved document sends it back to review:
 * the approval (and the document.approved event integrations received) covered the old values.
 */
export async function saveReview(
  organizationId: string,
  id: string,
  data: unknown,
): Promise<{ document: DocumentRow; reopened: boolean }> {
  const doc = await getDocument(organizationId, id);
  if (doc.status !== "needs_review" && doc.status !== "approved") {
    throw new InvalidReviewError("This document has not finished processing.");
  }
  const review = parseReview(data);
  const reopened = doc.status === "approved" && !sameReview(doc.data, review);
  const [row] = await db()
    .update(documents)
    .set({
      data: review,
      validation: validateInvoice(review),
      updatedAt: new Date(),
      ...(reopened ? { status: "needs_review" as const, approvedAt: null, approvedById: null } : {}),
    })
    .where(eq(documents.id, doc.id))
    .returning();
  return { document: row!, reopened };
}

export async function approveDocument(
  organizationId: string,
  id: string,
  data: unknown,
  userId: string,
): Promise<DocumentRow> {
  const doc = await getDocument(organizationId, id);
  if (doc.status !== "needs_review" && doc.status !== "approved") {
    throw new InvalidReviewError("This document has not finished processing.");
  }
  const review = parseReview(data);
  const now = new Date();
  const [row] = await db()
    .update(documents)
    .set({
      data: review,
      validation: validateInvoice(review),
      status: "approved",
      approvedAt: now,
      approvedById: userId,
      updatedAt: now,
    })
    .where(eq(documents.id, doc.id))
    .returning();
  await emitEvent(organizationId, "document.approved", { document: toApiDocument(row!) });
  return row!;
}

export async function reopenDocument(organizationId: string, id: string): Promise<void> {
  const doc = await getDocument(organizationId, id);
  if (doc.status !== "approved") return;
  await db()
    .update(documents)
    .set({ status: "needs_review", approvedAt: null, approvedById: null, updatedAt: new Date() })
    .where(eq(documents.id, doc.id));
}

/**
 * Runs extraction again (for example after switching extractor). Every run is metered: it
 * reserves the document's pages again, and the queue refunds that reservation if the run fails.
 */
export async function reprocessDocument(organizationId: string, id: string): Promise<void> {
  const doc = await getDocument(organizationId, id);
  // Still in the queue: nothing to do. In progress without a job: the job was lost, so start over.
  if (
    (doc.status === "queued" || doc.status === "processing") &&
    (await liveJobs(PROCESS_JOB, "documentId", doc.id)).length > 0
  ) {
    return;
  }
  const { periodStart } = await getUsage(organizationId);
  if ((await chargedRuns(doc.id, periodStart)) >= MAX_RUNS_PER_DOCUMENT) {
    throw new ReprocessLimitError(
      `This document has been extracted ${MAX_RUNS_PER_DOCUMENT} times this billing period. Upload it again to start over.`,
    );
  }
  const reservation = await reservePages(organizationId, doc.id, doc.pageCount);
  try {
    await db()
      .update(documents)
      .set({ status: "queued", error: null, approvedAt: null, approvedById: null, updatedAt: new Date() })
      .where(eq(documents.id, doc.id));
    const payload: ProcessJobPayload = { documentId: doc.id, usageId: reservation.recordId };
    await enqueue(PROCESS_JOB, payload, { maxAttempts: 3, priority: PRIORITY.rerun });
  } catch (error) {
    await releaseReservation(reservation.recordId);
    throw error;
  }
}

/** Removes the document and its files; the database drops its layout and the webhook deliveries that carry its data. */
export async function deleteDocument(organizationId: string, id: string): Promise<void> {
  const doc = await getDocument(organizationId, id);
  await db().delete(documents).where(eq(documents.id, doc.id));
  await removePrefix(documentPrefix(organizationId, doc.id)).catch(() => undefined);
}

export async function documentStats(organizationId: string) {
  const rows = await db()
    .select({ status: documents.status, count: count() })
    .from(documents)
    .where(eq(documents.organizationId, organizationId))
    .groupBy(documents.status);
  const counts: Record<DocumentStatus, number> = { queued: 0, processing: 0, needs_review: 0, approved: 0, failed: 0 };
  let total = 0;
  for (const row of rows) {
    counts[row.status] = row.count;
    total += row.count;
  }
  const usage = await getUsage(organizationId);
  return { counts, total, usage };
}
