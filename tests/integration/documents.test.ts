import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getUsage, QuotaExceededError, reservePages } from "@/server/billing/quota";
import { db } from "@/server/db";
import { documents, jobs, webhookDeliveries } from "@/server/db/schema";
import { processDocument } from "@/server/documents/jobs";
import {
  approveDocument,
  createDocument,
  deleteDocument,
  getDocument,
  listAllDocuments,
  listDocuments,
  MAX_RUNS_PER_DOCUMENT,
  PROCESS_JOB,
  ReprocessLimitError,
  reprocessDocument,
  saveReview,
} from "@/server/documents/service";
import { drainQueue, liveJobs, recoverJobs } from "@/server/queue/queue";
import { env } from "@/server/env";
import { purgeHistory } from "@/server/retention";
import { putObject } from "@/server/storage";
import { createEndpoint } from "@/server/webhooks/service";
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

  it("does not take a saved line's origin for a change", async () => {
    const { organizationId, userId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    await drainWithRetries();
    const data = (await getDocument(organizationId, doc.id)).data!;
    await approveDocument(organizationId, doc.id, data, userId);
    const fromForm = { ...data, lineItems: data.lineItems.map((item, sourceIndex) => ({ ...item, sourceIndex })) };
    expect((await saveReview(organizationId, doc.id, fromForm)).reopened).toBe(false);
  });

  it("bounds the size of what is saved and copied to every webhook", async () => {
    const { organizationId, userId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    await drainWithRetries();
    const data = (await getDocument(organizationId, doc.id)).data!;
    const approve = (changes: object) => approveDocument(organizationId, doc.id, { ...data, ...changes }, userId);
    await expect(approve({ vendorName: "x".repeat(501) })).rejects.toThrow(/up to 500 characters/);
    await expect(approve({ lineItems: Array(501).fill(data.lineItems[0]) })).rejects.toThrow(/up to 500 line items/);
  });
});

describe("listing documents", () => {
  async function insertCopies(organizationId: string, filenames: string[]) {
    const doc = await upload(organizationId);
    await drainWithRetries();
    const row = await getDocument(organizationId, doc.id);
    await db()
      .insert(documents)
      .values(filenames.map((filename, i) => ({ ...row, id: `doc_${organizationId}_${i}`, filename })));
  }

  it("exports every document, past any page of the list", async () => {
    const { organizationId } = await createUserWithWorkspace();
    await insertCopies(
      organizationId,
      Array.from({ length: 1_100 }, (_, i) => `copy-${i}.pdf`),
    );
    const all = await listAllDocuments(organizationId, "needs_review");
    expect(new Set(all.map((d) => d.id)).size).toBe(1_101);
    expect(await listAllDocuments(organizationId, "approved")).toEqual([]);
  });

  it("searches file names, vendors and numbers literally, and nothing else", async () => {
    const { organizationId } = await createUserWithWorkspace();
    await insertCopies(organizationId, ["scan_001.pdf", "scanX001.pdf", "100%.pdf"]);
    const found = async (query: string) =>
      (await listDocuments(organizationId, { query })).rows.map((d) => d.filename).sort();
    expect(await found("scan_001")).toEqual(["scan_001.pdf"]);
    expect(await found("0%")).toEqual(["100%.pdf"]);
    expect(await found("finch")).toHaveLength(4);
    expect(await found("AF-2026")).toHaveLength(4);
    expect(await found("lineItems")).toEqual([]);
  });
});

describe("when something fails half way", () => {
  const trigger = (name: string, table: string) =>
    db().run(sql.raw(`CREATE TRIGGER ${name} BEFORE INSERT ON ${table} BEGIN SELECT RAISE(FAIL, 'disk full'); END`));
  afterEach(() => {
    for (const name of ["no_deliveries", "no_jobs"]) db().run(sql.raw(`DROP TRIGGER IF EXISTS ${name}`));
    vi.restoreAllMocks();
  });

  it("keeps a finished extraction when its webhook cannot be queued", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    await createEndpoint(organizationId, { url: "http://127.0.0.1:9/x", events: ["document.processed"], plan: "free" });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    trigger("no_deliveries", "webhook_deliveries");
    await processDocument(doc.id, 1, 3);
    expect(await getDocument(organizationId, doc.id)).toMatchObject({ status: "needs_review", error: null });
  });

  it("leaves no document behind when its job cannot be queued", async () => {
    const { organizationId } = await createUserWithWorkspace();
    trigger("no_jobs", "jobs");
    await expect(upload(organizationId)).rejects.toThrow();
    expect((await listDocuments(organizationId)).rows).toEqual([]);
    expect((await getUsage(organizationId)).used).toBe(0);
  });
});

describe("deleting a document", () => {
  const folder = (organizationId: string, id: string) => path.join(env().uploadsDir, organizationId, id);

  it.each([0, 5, 20, 50, 100])("removes its files when it is deleted %d ms into the reading", async (wait) => {
    const { organizationId } = await createUserWithWorkspace();
    const doc = await upload(organizationId);
    const run = processDocument(doc.id);
    await new Promise((resolve) => setTimeout(resolve, wait));
    await deleteDocument(organizationId, doc.id);
    await run.catch(() => undefined);
    expect(existsSync(folder(organizationId, doc.id))).toBe(false);
  });

  it("removes the copies of its data in the webhook log", async () => {
    const { organizationId } = await createUserWithWorkspace();
    await createEndpoint(organizationId, { url: "http://127.0.0.1:9/x", events: ["document.processed"], plan: "free" });
    const doc = await upload(organizationId);
    await processDocument(doc.id);
    const deliveries = () =>
      db().select().from(webhookDeliveries).where(eq(webhookDeliveries.organizationId, organizationId));
    expect(await deliveries()).toHaveLength(1);
    await deleteDocument(organizationId, doc.id);
    expect(await deliveries()).toHaveLength(0);
  });
});

describe("retention", () => {
  it("drops finished jobs and sent webhooks after 30 days, and nothing that is still to run", async () => {
    const { organizationId } = await createUserWithWorkspace();
    await createEndpoint(organizationId, { url: "http://127.0.0.1:9/x", events: ["document.processed"], plan: "free" });
    const doc = await upload(organizationId);
    await processDocument(doc.id);
    await db().update(webhookDeliveries).set({ status: "failed" });
    const finished = async () => (await db().select().from(jobs).where(eq(jobs.status, "succeeded"))).length;
    const waiting = async () => (await db().select().from(jobs).where(eq(jobs.status, "queued"))).length;
    const [before, queued] = [await finished(), await waiting()];
    expect(before).toBeGreaterThan(0);

    await purgeHistory(new Date(Date.now() + 29 * 86_400_000));
    expect(await finished()).toBe(before);
    await purgeHistory(new Date(Date.now() + 31 * 86_400_000));
    expect(await finished()).toBe(0);
    expect(await waiting()).toBe(queued);
    expect(await db().select().from(webhookDeliveries)).toHaveLength(0);
  });
});
