import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { jobs } from "@/server/db/schema";
import {
  defineJob,
  drainQueue,
  enqueue,
  liveJobs,
  PermanentJobError,
  recoverJobs,
  runJobNow,
} from "@/server/queue/queue";
import { withTempDatabase } from "../support/db";

withTempDatabase();

const job = async (id: string) => (await db().select().from(jobs).where(eq(jobs.id, id)))[0]!;

describe("job queue", () => {
  it("runs jobs and records success", async () => {
    const seen: unknown[] = [];
    defineJob<{ n: number }>("test.ok", { run: async (payload) => void seen.push(payload.n) });
    const id = await enqueue("test.ok", { n: 7 });
    expect(await drainQueue()).toBe(1);
    expect(seen).toEqual([7]);
    expect(await job(id)).toMatchObject({ status: "succeeded", attempts: 1, lastError: null });
  });

  it("retries with backoff, then gives up and calls onFailed once", async () => {
    let calls = 0;
    const failed: string[] = [];
    defineJob("test.flaky", {
      backoffMs: () => 0,
      run: async () => {
        calls++;
        throw new Error(`boom ${calls}`);
      },
      onFailed: async (_p, error) => void failed.push(error.message),
    });
    const id = await enqueue("test.flaky", {}, { maxAttempts: 3 });
    await drainQueue();
    expect(calls).toBe(3);
    expect(failed).toEqual(["boom 3"]);
    expect(await job(id)).toMatchObject({ status: "failed", attempts: 3, lastError: "boom 3" });
  });

  it("schedules the retry in the future instead of spinning", async () => {
    defineJob("test.later", {
      backoffMs: () => 60_000,
      run: async () => {
        throw new Error("not yet");
      },
    });
    const id = await enqueue("test.later", {}, { maxAttempts: 2 });
    expect(await drainQueue()).toBe(1);
    const row = await job(id);
    expect(row.status).toBe("queued");
    expect(row.runAt.getTime()).toBeGreaterThan(Date.now() + 50_000);
  });

  it("does not retry permanent errors", async () => {
    let calls = 0;
    defineJob("test.permanent", {
      run: async () => {
        calls++;
        throw new PermanentJobError("bad input");
      },
    });
    const id = await enqueue("test.permanent", {}, { maxAttempts: 5 });
    await drainQueue();
    expect(calls).toBe(1);
    expect((await job(id)).status).toBe("failed");
  });

  it("runs higher priority jobs first", async () => {
    const order: string[] = [];
    defineJob<{ name: string }>("test.order", { run: async ({ name }) => void order.push(name) });
    await enqueue("test.order", { name: "normal" });
    await enqueue("test.order", { name: "priority" }, { priority: 10 });
    await drainQueue();
    expect(order).toEqual(["priority", "normal"]);
  });

  it("takes back a job left running by a process that restarted a minute ago", async () => {
    const seen: string[] = [];
    defineJob<{ name: string }>("test.crash", { run: async ({ name }) => void seen.push(name) });
    const id = await enqueue("test.crash", { name: "after restart" }, { maxAttempts: 3 });
    const lockedAt = new Date(Date.now() - 60_000);
    await db().update(jobs).set({ status: "running", attempts: 1, lockedAt }).where(eq(jobs.id, id));

    // At boot every running row is orphaned, however recent its lock.
    expect(await recoverJobs({ lockedBefore: new Date() })).toBe(1);
    expect(await job(id)).toMatchObject({ status: "queued", lockedAt: null });
    await drainQueue();
    expect(seen).toEqual(["after restart"]);
    expect(await job(id)).toMatchObject({ status: "succeeded", attempts: 2 });
  });

  it("fails a recovered job that was already on its last attempt, so a crashing input stops", async () => {
    const failed: string[] = [];
    let calls = 0;
    defineJob("test.killer", {
      run: async () => void calls++,
      onFailed: async (_p, error) => void failed.push(error.message),
    });
    const id = await enqueue("test.killer", {}, { maxAttempts: 2 });
    await db()
      .update(jobs)
      .set({ status: "running", attempts: 2, lockedAt: new Date(Date.now() - 1_000) })
      .where(eq(jobs.id, id));

    await recoverJobs({ lockedBefore: new Date() });
    expect(await job(id)).toMatchObject({ status: "failed" });
    expect(failed).toEqual(["The worker stopped while running this job."]);
    await drainQueue();
    expect(calls).toBe(0);
  });

  it("finds live jobs by payload and can pull a delayed one forward", async () => {
    defineJob("test.delayed", { run: async () => undefined });
    const id = await enqueue("test.delayed", { key: "k-1" }, { delayMs: 60_000 });
    expect((await liveJobs("test.delayed", "key", "k-1")).map((j) => j.id)).toEqual([id]);
    expect(await liveJobs("test.delayed", "key", "k-2")).toEqual([]);
    expect(await drainQueue()).toBe(0);
    await runJobNow(id);
    expect(await drainQueue()).toBe(1);
    expect(await liveJobs("test.delayed", "key", "k-1")).toEqual([]);
  });

  it("fails jobs nobody handles", async () => {
    const id = await enqueue("test.unknown", {});
    await drainQueue();
    expect(await job(id)).toMatchObject({ status: "failed" });
  });
});
