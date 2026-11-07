import { and, eq, gte, lt, sum } from "drizzle-orm";
import { PLANS, type PlanId } from "@/lib/plans";
import { db } from "@/server/db";
import { subscriptions, usageRecords } from "@/server/db/schema";
import { newId } from "@/server/security/ids";

/** Statuses that keep paid features on. past_due gets the grace period Stripe's dunning gives. */
const ENTITLED = new Set(["active", "trialing", "past_due"]);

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

export function effectivePlan(sub: SubscriptionState | null): PlanId {
  if (!sub || !ENTITLED.has(sub.status)) return "free";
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

async function pagesUsed(organizationId: string, start: Date, end: Date): Promise<number> {
  const [row] = await db()
    .select({ pages: sum(usageRecords.pages) })
    .from(usageRecords)
    .where(
      and(
        eq(usageRecords.organizationId, organizationId),
        gte(usageRecords.createdAt, start),
        lt(usageRecords.createdAt, end),
      ),
    );
  return Number(row?.pages ?? 0);
}

export async function getUsage(organizationId: string, now = new Date()): Promise<Usage> {
  const sub = await getSubscription(organizationId);
  const plan = effectivePlan(sub);
  const { start, end } = usagePeriod(sub, now);
  const used = await pagesUsed(organizationId, start, end);
  const limit = PLANS[plan].pagesPerMonth;
  return { plan, used, limit, remaining: Math.max(0, limit - used), periodStart: start, periodEnd: end };
}

/**
 * Checks the quota and records the pages in one step. The SQLite driver is synchronous,
 * so no I/O happens between the check and the insert in this single-process setup; on
 * Postgres wrap both in a transaction that locks the subscription row.
 */
export async function reservePages(
  organizationId: string,
  documentId: string,
  pages: number,
  now = new Date(),
): Promise<Usage> {
  const usage = await getUsage(organizationId, now);
  if (usage.used + pages > usage.limit) throw new QuotaExceededError(usage.used, usage.limit, pages);
  await db()
    .insert(usageRecords)
    .values({ id: newId("use"), organizationId, documentId, pages, createdAt: now });
  return { ...usage, used: usage.used + pages, remaining: usage.remaining - pages };
}

/** Gives pages back when a document could not be processed at all. */
export async function releasePages(documentId: string): Promise<void> {
  await db().delete(usageRecords).where(eq(usageRecords.documentId, documentId));
}
