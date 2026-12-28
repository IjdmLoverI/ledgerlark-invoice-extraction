import { and, inArray, lt, ne } from "drizzle-orm";
import { db } from "@/server/db";
import { jobs, webhookDeliveries } from "@/server/db/schema";

const KEEP_MS = 30 * 24 * 60 * 60_000;
const EVERY_MS = 24 * 60 * 60_000;

/** Finished jobs and webhook deliveries are a log, and each delivery holds a copy of a document's data. */
export async function purgeHistory(now = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - KEEP_MS);
  await db()
    .delete(jobs)
    .where(and(inArray(jobs.status, ["succeeded", "failed"]), lt(jobs.updatedAt, cutoff)));
  await db()
    .delete(webhookDeliveries)
    .where(and(ne(webhookDeliveries.status, "pending"), lt(webhookDeliveries.createdAt, cutoff)));
}

/** Called once when the server boots. */
export async function startRetention(): Promise<void> {
  await purgeHistory();
  setInterval(() => {
    purgeHistory().catch((error) => console.error("[retention] cleanup failed", error));
  }, EVERY_MS).unref();
}
