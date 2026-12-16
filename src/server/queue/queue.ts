import { and, asc, desc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { jobs } from "@/server/db/schema";
import { env } from "@/server/env";
import { newId } from "@/server/security/ids";

export type JobContext = { jobId: string; attempt: number; maxAttempts: number };

export type JobDefinition<P> = {
  run: (payload: P, ctx: JobContext) => Promise<void>;
  /** Called once when the job gives up for good. */
  onFailed?: (payload: P, error: Error, ctx: JobContext) => Promise<void>;
  /** Delay before retry number `attempt` (1-based count of attempts already made). */
  backoffMs?: (attempt: number) => number;
};

/** Throw from a job to fail it without retrying. */
export class PermanentJobError extends Error {
  readonly permanent = true;
}

function isPermanent(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { permanent?: unknown }).permanent === true;
}

/** A lock this old, held by no job of this process, belongs to a process that died. */
const STALE_LOCK_MS = 10 * 60_000;
const SWEEP_EVERY_MS = 60_000;

type QueueState = {
  handlers: Map<string, JobDefinition<never>>;
  running: number;
  /** Ids of the jobs this process is executing right now. */
  inFlight: Set<string>;
  timer: ReturnType<typeof setTimeout> | null;
  dueAt: number;
  started: boolean;
  ticking: boolean;
  rerun: boolean;
  lastSweep: number;
};

const globalForQueue = globalThis as unknown as { __ledgerlarkQueue?: QueueState };
const state: QueueState = (globalForQueue.__ledgerlarkQueue ??= {
  handlers: new Map(),
  running: 0,
  inFlight: new Set(),
  timer: null,
  dueAt: 0,
  started: false,
  ticking: false,
  rerun: false,
  lastSweep: 0,
});

export function defineJob<P>(type: string, definition: JobDefinition<P>): void {
  state.handlers.set(type, definition as JobDefinition<never>);
}

export function defaultBackoff(attempt: number): number {
  return Math.min(5 * 60_000, 2_000 * 2 ** (attempt - 1));
}

export async function enqueue(
  type: string,
  payload: Record<string, unknown>,
  { delayMs = 0, maxAttempts = 3, priority = 0 }: { delayMs?: number; maxAttempts?: number; priority?: number } = {},
): Promise<string> {
  const id = newId("job");
  const now = new Date();
  await db()
    .insert(jobs)
    .values({
      id,
      type,
      payload,
      maxAttempts,
      priority,
      runAt: new Date(now.getTime() + delayMs),
      createdAt: now,
      updatedAt: now,
    });
  schedule(delayMs);
  return id;
}

async function claim() {
  const now = new Date();
  const ready = db()
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.status, "queued"), lte(jobs.runAt, now)))
    .orderBy(desc(jobs.priority), asc(jobs.runAt))
    .limit(1);
  const [job] = await db()
    .update(jobs)
    .set({ status: "running", attempts: sql`${jobs.attempts} + 1`, lockedAt: now, updatedAt: now })
    .where(and(eq(jobs.status, "queued"), inArray(jobs.id, ready)))
    .returning();
  return job ?? null;
}

type JobRow = typeof jobs.$inferSelect;

const contextOf = (job: JobRow): JobContext => ({ jobId: job.id, attempt: job.attempts, maxAttempts: job.maxAttempts });

async function giveUp(job: JobRow, error: Error): Promise<void> {
  const definition = state.handlers.get(job.type);
  if (definition?.onFailed) {
    await definition
      .onFailed(job.payload as never, error, contextOf(job))
      .catch((e) => console.error("[queue] onFailed threw", e));
  }
  console.warn(`[queue] job ${job.id} (${job.type}) failed: ${error.message}`);
}

async function execute(job: JobRow): Promise<void> {
  const definition = state.handlers.get(job.type);
  state.inFlight.add(job.id);
  try {
    if (!definition) throw new PermanentJobError(`No handler registered for job type "${job.type}"`);
    await definition.run(job.payload as never, contextOf(job));
    await db()
      .update(jobs)
      .set({ status: "succeeded", finishedAt: new Date(), updatedAt: new Date(), lastError: null, lockedAt: null })
      .where(eq(jobs.id, job.id));
  } catch (caught) {
    const error = caught instanceof Error ? caught : new Error(String(caught));
    const retry = !isPermanent(error) && job.attempts < job.maxAttempts;
    const delay = (definition?.backoffMs ?? defaultBackoff)(job.attempts);
    await db()
      .update(jobs)
      .set({
        status: retry ? "queued" : "failed",
        runAt: retry ? new Date(Date.now() + delay) : undefined,
        lastError: error.message.slice(0, 2000),
        lockedAt: null,
        updatedAt: new Date(),
        finishedAt: retry ? null : new Date(),
      })
      .where(eq(jobs.id, job.id));
    if (!retry) await giveUp(job, error);
  } finally {
    state.inFlight.delete(job.id);
  }
}

/** Wakes the loop after `delayMs`, unless it is already due to wake sooner. */
function schedule(delayMs: number): void {
  if (!state.started) return;
  const dueAt = Date.now() + Math.max(0, delayMs);
  if (state.timer && state.dueAt <= dueAt) return;
  if (state.timer) clearTimeout(state.timer);
  state.dueAt = dueAt;
  state.timer = setTimeout(() => void tick(), Math.max(0, delayMs));
}

async function tick(): Promise<void> {
  state.timer = null;
  if (state.ticking) {
    state.rerun = true;
    return;
  }
  state.ticking = true;
  const { concurrency, pollMs } = env().queue;
  try {
    if (Date.now() - state.lastSweep >= SWEEP_EVERY_MS) {
      state.lastSweep = Date.now();
      await recoverJobs({ lockedBefore: new Date(Date.now() - STALE_LOCK_MS) });
    }
    do {
      state.rerun = false;
      while (state.running < concurrency) {
        const job = await claim();
        if (!job) break;
        state.running++;
        void execute(job).finally(() => {
          state.running--;
          schedule(0);
        });
      }
    } while (state.rerun);
  } catch (error) {
    console.error("[queue] tick failed", error);
  } finally {
    state.ticking = false;
  }
  schedule(pollMs);
}

const LOST_WORKER = "The worker stopped while running this job.";

/**
 * Takes back jobs marked running that no job of this process holds: their worker died. A job
 * that still has attempts left runs again; one that was on its last attempt fails for good,
 * so an input that kills the process cannot crash it on every boot.
 */
export async function recoverJobs({ lockedBefore }: { lockedBefore: Date }): Promise<number> {
  const orphaned = (
    await db()
      .select()
      .from(jobs)
      .where(and(eq(jobs.status, "running"), lt(jobs.lockedAt, lockedBefore)))
  ).filter((job) => !state.inFlight.has(job.id));

  for (const job of orphaned) {
    const exhausted = job.attempts >= job.maxAttempts;
    const now = new Date();
    const [updated] = await db()
      .update(jobs)
      .set(
        exhausted
          ? { status: "failed", lastError: LOST_WORKER, lockedAt: null, finishedAt: now, updatedAt: now }
          : { status: "queued", lockedAt: null, runAt: now, updatedAt: now },
      )
      .where(and(eq(jobs.id, job.id), eq(jobs.status, "running")))
      .returning();
    if (updated && exhausted) await giveUp(updated, new Error(LOST_WORKER));
  }
  return orphaned.length;
}

/** Queued or running jobs of a type whose payload has `field` set to `value`. */
export async function liveJobs(type: string, field: string, value: unknown): Promise<JobRow[]> {
  const rows = await db()
    .select()
    .from(jobs)
    .where(and(eq(jobs.type, type), inArray(jobs.status, ["queued", "running"])));
  return rows.filter((row) => row.payload[field] === value);
}

/** Moves a queued job's next run to now. */
export async function runJobNow(id: string): Promise<void> {
  await db()
    .update(jobs)
    .set({ runAt: new Date(), updatedAt: new Date() })
    .where(and(eq(jobs.id, id), eq(jobs.status, "queued")));
  schedule(0);
}

export async function startQueue(): Promise<void> {
  if (state.started) return;
  state.started = true;
  // One in-process worker: anything still marked running at boot belonged to the previous process.
  const recovered = await recoverJobs({ lockedBefore: new Date() });
  if (recovered) console.info(`[queue] recovered ${recovered} job(s) left running by the previous process`);
  state.lastSweep = Date.now();
  schedule(0);
}

export function stopQueue(): void {
  state.started = false;
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
}

/**
 * Runs every job that is due right now, one at a time, until none are left.
 * Used by tests and scripts instead of the background loop.
 */
export async function drainQueue({ maxJobs = 100 } = {}): Promise<number> {
  let count = 0;
  while (count < maxJobs) {
    const job = await claim();
    if (!job) break;
    await execute(job);
    count++;
  }
  return count;
}
