import { readFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getUsage, QuotaExceededError, reservePages } from "@/server/billing/quota";
import { db } from "@/server/db";
import { documents, jobs } from "@/server/db/schema";
import {
  approveDocument,
  createDocument,
  getDocument,
  listDocuments,
  MAX_RUNS_PER_DOCUMENT,
  PROCESS_JOB,
  ReprocessLimitError,
  reprocessDocument,
  saveReview,
} from "@/server/documents/service";
import { drainQueue, liveJobs, recoverJobs } from "@/server/queue/queue";
import { putObject } from "@/server/storage";
import { createUserWithWorkspace, withTempDatabase } from "../support/db";

withTempDatabase();

const SAMPLE = path.resolve("samples/alder-finch-design-invoice.pdf");

async function upload(organizationId: string, filename = "alder.pdf") {
  return createDocument({ organizationId, filename, bytes: await readFile(SAMPLE), source: "upload" });
}

async function processJobOf(documentId: string) {
  const [job] = await liveJobs(PROCESS_JOB, "documentId", documentId);
  return job!;
}

describe("restart recovery", () => {
  it("lets Reprocess restart a document whose processing job was lost", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    const job = await processJobOf(doc.id);
    await db().update(jobs).set({ status: "failed" }).where(eq(jobs.id, job.id));
    await db().update(documents).set({ status: "processing" }).where(eq(documents.id, doc.id));

    await reprocessDocument(organizationId, doc.id);
    await drainQueue();
    expect((await getDocument(organizationId, doc.id)).status).toBe("needs_review");
  });

  it("leaves a document alone while its job is still queued", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    await reprocessDocument(organizationId, doc.id);
    expect(await liveJobs(PROCESS_JOB, "documentId", doc.id)).toHaveLength(1);
    await drainQueue();
  });

  it("fails the document and refunds it when the worker died on the last attempt", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    const job = await processJobOf(doc.id);
    await db()
      .update(jobs)
      .set({ status: "running", attempts: job.maxAttempts, lockedAt: new Date(Date.now() - 30_000) })
      .where(eq(jobs.id, job.id));
    await db().update(documents).set({ status: "processing" }).where(eq(documents.id, doc.id));

    await recoverJobs({ lockedBefore: new Date() });
    expect(await getDocument(organizationId, doc.id)).toMatchObject({
      status: "failed",
      error: "The worker stopped while running this job.",
    });
    expect((await getUsage(organizationId)).used).toBe(0);
  });
});

/** Runs queued jobs, retries included, until none are left. */
async function drainWithRetries() {
  for (let round = 0; round < 5; round++) {
    await db()
      .update(jobs)
      .set({ runAt: new Date(0) })
      .where(eq(jobs.status, "queued"));
    if ((await drainQueue()) === 0) return;
  }
}

describe("metering extraction runs", () => {
  it("charges every run, and refunds only the run that failed", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    await drainWithRetries();
    expect((await getUsage(organizationId)).used).toBe(1);

    // The re-run fails for good (the stored file is broken): only its own pages come back.
    const original = await readFile(SAMPLE);
    await putObject(doc.storageKey, new TextEncoder().encode("%PDF-1.7 broken"));
    await reprocessDocument(organizationId, doc.id);
    expect((await getUsage(organizationId)).used).toBe(2);
    await drainWithRetries();
    expect((await getDocument(organizationId, doc.id)).status).toBe("failed");
    expect((await getUsage(organizationId)).used).toBe(1);

    await putObject(doc.storageKey, original);
    await reprocessDocument(organizationId, doc.id);
    await drainWithRetries();
    expect((await getDocument(organizationId, doc.id)).status).toBe("needs_review");
    expect((await getUsage(organizationId)).used).toBe(2);
  });

  it("charges the retry of an upload whose first run failed and was refunded", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    const original = await readFile(SAMPLE);
    await putObject(doc.storageKey, new TextEncoder().encode("%PDF-1.7 broken"));
    await drainWithRetries();
    expect((await getUsage(organizationId)).used).toBe(0);

    await putObject(doc.storageKey, original);
    await reprocessDocument(organizationId, doc.id);
    await drainWithRetries();
    expect((await getDocument(organizationId, doc.id)).status).toBe("needs_review");
    expect((await getUsage(organizationId)).used).toBe(1);
  });

  it("refuses a re-run over the quota or past the per-document cap, and queues re-runs behind uploads", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    await drainWithRetries();

    await reprocessDocument(organizationId, doc.id);
    const [rerun] = await liveJobs(PROCESS_JOB, "documentId", doc.id);
    expect(rerun!.priority).toBeLessThan(0);
    await drainWithRetries();

    for (let run = 2; run < MAX_RUNS_PER_DOCUMENT; run++) {
      await reprocessDocument(organizationId, doc.id);
      await drainWithRetries();
    }
    await expect(reprocessDocument(organizationId, doc.id)).rejects.toBeInstanceOf(ReprocessLimitError);

    const other = await upload(organizationId, "other.pdf");
    await drainWithRetries();
    const { remaining } = await getUsage(organizationId);
    await reservePages(organizationId, "doc_filler", remaining);
    await expect(reprocessDocument(organizationId, other.id)).rejects.toBeInstanceOf(QuotaExceededError);
  });
});

describe("editing an approved document", () => {
  it("keeps the approval when nothing changed, and sends it back to review when the data changed", async () => {
    const { organizationId, userId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    await drainWithRetries();
    const data = (await getDocument(organizationId, doc.id)).data!;
    await approveDocument(organizationId, doc.id, data, userId);

    const unchanged = await saveReview(organizationId, doc.id, JSON.parse(JSON.stringify(data)));
    expect(unchanged.reopened).toBe(false);
    expect(unchanged.document).toMatchObject({ status: "approved", approvedById: userId });

    const edited = await saveReview(organizationId, doc.id, { ...data, total: 1 });
    expect(edited.reopened).toBe(true);
    expect(edited.document).toMatchObject({ status: "needs_review", approvedAt: null, approvedById: null });
    expect((await listDocuments(organizationId, { status: "approved" })).rows).toHaveLength(0);
  });
});
