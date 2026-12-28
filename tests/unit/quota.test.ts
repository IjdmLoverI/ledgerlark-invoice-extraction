import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  effectivePlan,
  getUsage,
  QuotaExceededError,
  releasePages,
  reservePages,
  usagePeriod,
} from "@/server/billing/quota";
import { db } from "@/server/db";
import { subscriptions } from "@/server/db/schema";
import { createUserWithWorkspace, withTempDatabase } from "../support/db";

withTempDatabase();

const NOW = new Date("2026-11-07T12:00:00Z");

describe("quota", () => {
  it("meters free workspaces by calendar month", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const usage = await getUsage(organizationId, NOW);
    expect(usage).toMatchObject({ plan: "free", used: 0, limit: 50, remaining: 50 });
    expect(usage.periodStart.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(usage.periodEnd.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });

  it("reserves pages and refuses uploads beyond the limit", async () => {
    const { organizationId } = await createUserWithWorkspace();
    await reservePages(organizationId, "doc_a", 48, NOW);
    await expect(reservePages(organizationId, "doc_b", 3, NOW)).rejects.toBeInstanceOf(QuotaExceededError);
    const after = await reservePages(organizationId, "doc_c", 2, NOW);
    expect(after).toMatchObject({ used: 50, remaining: 0 });
    await expect(reservePages(organizationId, "doc_d", 1, NOW)).rejects.toThrow(/only 0 of 50/);
  });

  it("does not let parallel uploads share the last pages", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const results = await Promise.allSettled(
      ["doc_a", "doc_b", "doc_c"].map((id) => reservePages(organizationId, id, 40, NOW)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getUsage(organizationId, NOW)).used).toBe(40);
  });

  it("gives pages back for documents that could not be processed", async () => {
    const { organizationId } = await createUserWithWorkspace();
    await reservePages(organizationId, "doc_fail", 10, NOW);
    await releasePages("doc_fail");
    expect((await getUsage(organizationId, NOW)).used).toBe(0);
  });

  it("does not count last month's pages", async () => {
    const { organizationId } = await createUserWithWorkspace();
    await reservePages(organizationId, "doc_old", 40, new Date("2026-10-30T10:00:00Z"));
    expect((await getUsage(organizationId, NOW)).used).toBe(0);
  });

  it("uses the paid plan's limit and billing period while the subscription is entitled", async () => {
    const { organizationId } = await createUserWithWorkspace();
    await db()
      .update(subscriptions)
      .set({
        plan: "pro",
        status: "active",
        currentPeriodStart: new Date("2026-10-20T00:00:00Z"),
        currentPeriodEnd: new Date("2026-11-20T00:00:00Z"),
      })
      .where(eq(subscriptions.organizationId, organizationId));
    await reservePages(organizationId, "doc_p", 60, new Date("2026-10-25T00:00:00Z"));
    const usage = await getUsage(organizationId, NOW);
    expect(usage).toMatchObject({ plan: "pro", limit: 1000, used: 60 });
    expect(usage.periodStart.toISOString()).toBe("2026-10-20T00:00:00.000Z");
  });

  it("drops to free when the subscription is canceled or unpaid, but keeps past_due", () => {
    const base = {
      organizationId: "o",
      plan: "business" as const,
      provider: "fake" as const,
      customerId: null,
      subscriptionId: null,
      priceId: null,
      currentPeriodStart: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      lastEventAt: null,
      updatedAt: NOW,
    };
    expect(effectivePlan({ ...base, status: "active" })).toBe("business");
    expect(effectivePlan({ ...base, status: "past_due" })).toBe("business");
    expect(effectivePlan({ ...base, status: "canceled" })).toBe("free");
    expect(effectivePlan({ ...base, status: "unpaid" })).toBe("free");
    expect(effectivePlan(null)).toBe("free");
    expect(usagePeriod({ ...base, status: "canceled" }, NOW).start.toISOString()).toBe("2026-11-01T00:00:00.000Z");
  });

  it("lapses to free when a paid period ended days ago without a renewal event", () => {
    const sub = {
      organizationId: "o",
      plan: "pro" as const,
      status: "active" as const,
      provider: "stripe" as const,
      customerId: "cus",
      subscriptionId: "sub",
      priceId: "price",
      currentPeriodStart: new Date("2026-09-01T00:00:00Z"),
      currentPeriodEnd: new Date("2026-10-01T00:00:00Z"),
      cancelAtPeriodEnd: false,
      lastEventAt: null,
      updatedAt: NOW,
    };
    expect(effectivePlan(sub, new Date("2026-10-02T00:00:00Z"))).toBe("pro");
    expect(effectivePlan(sub, NOW)).toBe("free");
  });
});
