import { and, count, eq, gte, lt, sum } from "drizzle-orm";
import { PLANS, type PlanId } from "@/lib/plans";
import { type Db, db } from "@/server/db";
import { subscriptions, usageRecords } from "@/server/db/schema";
import { newId } from "@/server/security/ids";

/** Statuses that keep paid features on. past_due gets the grace period Stripe's dunning gives. */
const ENTITLED = new Set(["active", "trialing", "past_due"]);
/** Stripe retries webhooks for three days; a period that ended longer ago than that was not renewed. */
const RENEWAL_GRACE_MS = 3 * 24 * 60 * 60_000;

export class QuotaExceededError extends Error {
  constructor(
    readonly used: number,
    readonly limit: number,
    readonly requested: number,
  ) {
    super(
      `This upload needs ${requested} page${requested === 1 ? "" : "s"}, but only ${Math.max(0, limit - used)} of ${limit} are left this period.`,
    );
  }
}

export type SubscriptionState = typeof subscriptions.$inferSelect;

export async function getSubscription(organizationId: string): Promise<SubscriptionState | null> {
  const [row] = await db().select().from(subscriptions).where(eq(subscriptions.organizationId, organizationId));
  return row ?? null;
}

export function effectivePlan(sub: SubscriptionState | null, now = new Date()): PlanId {
  if (!sub || !ENTITLED.has(sub.status)) return "free";
  if (sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() + RENEWAL_GRACE_MS < now.getTime()) return "free";
  return sub.plan;
}

/** Paid plans meter by the billing period; free workspaces by calendar month (UTC). */
export function usagePeriod(sub: SubscriptionState | null, now = new Date()): { start: Date; end: Date } {
  if (sub && ENTITLED.has(sub.status) && sub.currentPeriodStart && sub.currentPeriodEnd && sub.currentPeriodEnd > now) {
    return { start: sub.currentPeriodStart, end: sub.currentPeriodEnd };
  }
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, end };
}

export type Usage = {
  plan: PlanId;
  used: number;
  limit: number;
  remaining: number;
  periodStart: Date;
  periodEnd: Date;
};

/** Reads without yielding, so a transaction can check the quota and write in one step. */
function readUsage(conn: Pick<Db, "select">, organizationId: string, now: Date): Usage {
  const sub = conn.select().from(subscriptions).where(eq(subscriptions.organizationId, organizationId)).get() ?? null;
  const plan = effectivePlan(sub, now);
  const { start, end } = usagePeriod(sub, now);
  const row = conn
    .select({ pages: sum(usageRecords.pages) })
    .from(usageRecords)
    .where(
      and(
        eq(usageRecords.organizationId, organizationId),
        gte(usageRecords.createdAt, start),
        lt(usageRecords.createdAt, end),
      ),
    )
    .get();
  const used = Number(row?.pages ?? 0);
  const limit = PLANS[plan].pagesPerMonth;
  return { plan, used, limit, remaining: Math.max(0, limit - used), periodStart: start, periodEnd: end };
}

export async function getUsage(organizationId: string, now = new Date()): Promise<Usage> {
  return readUsage(db(), organizationId, now);
}

export type Reservation = Usage & { recordId: string };

/** Checks the quota and records the pages in one transaction, so parallel uploads cannot share the last pages. */
export async function reservePages(
  organizationId: string,
  documentId: string,
  pages: number,
  now = new Date(),
): Promise<Reservation> {
  const recordId = newId("use");
  return db().transaction(
    (tx) => {
      const usage = readUsage(tx, organizationId, now);
      if (usage.used + pages > usage.limit) throw new QuotaExceededError(usage.used, usage.limit, pages);
      tx.insert(usageRecords).values({ id: recordId, organizationId, documentId, pages, createdAt: now }).run();
      return { ...usage, used: usage.used + pages, remaining: usage.remaining - pages, recordId };
    },
    { behavior: "immediate" },
  );
}

/** Gives back every page charged for a document, e.g. when its upload could not be stored. */
export async function releasePages(documentId: string): Promise<void> {
  await db().delete(usageRecords).where(eq(usageRecords.documentId, documentId));
}

/** Gives back one reservation: the run it paid for failed for good. */
export async function releaseReservation(recordId: string): Promise<void> {
  await db().delete(usageRecords).where(eq(usageRecords.id, recordId));
}

/** Extraction runs charged for a document since `since` (refunded runs are gone). */
export async function chargedRuns(documentId: string, since: Date): Promise<number> {
  const [row] = await db()
    .select({ runs: count() })
    .from(usageRecords)
    .where(and(eq(usageRecords.documentId, documentId), gte(usageRecords.createdAt, since)));
  return row?.runs ?? 0;
}
