import { readFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getUsage } from "@/server/billing/quota";
import { db } from "@/server/db";
import { documents, jobs } from "@/server/db/schema";
import { createDocument, getDocument, PROCESS_JOB, reprocessDocument } from "@/server/documents/service";
import { drainQueue, liveJobs, recoverJobs } from "@/server/queue/queue";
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
