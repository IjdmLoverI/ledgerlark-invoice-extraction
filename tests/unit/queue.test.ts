import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { jobs } from "@/server/db/schema";
import { defineJob, drainQueue, enqueue, PermanentJobError } from "@/server/queue/queue";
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

  it("fails jobs nobody handles", async () => {
    const id = await enqueue("test.unknown", {});
    await drainQueue();
    expect(await job(id)).toMatchObject({ status: "failed" });
  });
});
