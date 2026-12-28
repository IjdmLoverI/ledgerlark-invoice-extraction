import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { auth } from "@/server/auth/auth";
import { db } from "@/server/db";
import { devEmails, documentLayouts, documents, member, user } from "@/server/db/schema";
import {
  copyDemoSamples,
  createDemoVisitor,
  DEMO_TEMPLATE_ID,
  FEATURED_SAMPLE,
  prepareDemoTemplate,
  purgeDemoVisitors,
  refillDemoWorkspace,
} from "@/server/demo/workspace";
import { sendEmail } from "@/server/email";
import { env } from "@/server/env";
import { drainQueue } from "@/server/queue/queue";
import { hasObject } from "@/server/storage";
import { createEndpoint, listDeliveries, redeliver, sendTestEvent } from "@/server/webhooks/service";
import { createUserWithWorkspace, withTempDatabase } from "../support/db";

withTempDatabase({
  DEMO_MODE: "true",
  // Keys left in the environment must not make a public demo spend money or send email.
  EXTRACTOR: "anthropic",
  ANTHROPIC_API_KEY: "test-key-never-used",
  BILLING_PROVIDER: "stripe",
  EMAIL_PROVIDER: "resend",
});

async function workspaceOf(email: string) {
  const [row] = await db()
    .select({ userId: user.id, organizationId: member.organizationId })
    .from(user)
    .innerJoin(member, eq(member.userId, user.id))
    .where(eq(user.email, email));
  return row!;
}

const documentsOf = (organizationId: string) =>
  db()
    .select({ doc: documents, layout: documentLayouts.layout })
    .from(documents)
    .leftJoin(documentLayouts, eq(documentLayouts.documentId, documents.id))
    .where(eq(documents.organizationId, organizationId));

describe("demo configuration", () => {
  it("ignores paid providers, whatever the environment says", () => {
    expect(env()).toMatchObject({
      extractor: "demo",
      billing: { provider: "fake" },
      email: { provider: "dev" },
      devMailboxEnabled: false,
    });
  });

  it("closes Better Auth's own routes and keeps no email", async () => {
    expect((await authPost()).status).toBe(404);
    expect((await authGet(new Request("http://localhost:3203/api/auth/verify-email?token=x"))).status).toBe(404);
    await sendEmail({ to: "someone@example.test", subject: "Hi", html: "Hi", text: "Hi" });
    expect(await db().select().from(devEmails)).toHaveLength(0);
  });
});

describe("demo workspaces", () => {
  it("queues the samples for a visitor who arrives before the template is ready", async () => {
    const { userId, organizationId } = await createUserWithWorkspace();
    await copyDemoSamples(organizationId, userId);
    const queued = await documentsOf(organizationId);
    expect(queued).toHaveLength(12);
    expect(queued.every((row) => row.doc.status === "queued")).toBe(true);
    await db().delete(documents).where(eq(documents.organizationId, organizationId));
  });

  describe("with the template ready", () => {
    beforeAll(async () => {
      await prepareDemoTemplate();
      await prepareDemoTemplate(); // a restart must not add the samples again
      await drainQueue({ maxJobs: 200 });
    }, 180_000);

    it("gives each visitor a private, processed copy they can sign in to", async () => {
      expect(await documentsOf(DEMO_TEMPLATE_ID)).toHaveLength(12);
      const first = await createDemoVisitor();
      const second = await createDemoVisitor();
      expect(first.email).not.toBe(second.email);
      expect((await auth().api.signInEmail({ body: first })).user.email).toBe(first.email);

      const mine = await workspaceOf(first.email);
      const theirs = await workspaceOf(second.email);
      const rows = await documentsOf(mine.organizationId);
      expect(rows).toHaveLength(12);
      expect(rows.filter((row) => row.doc.status === "approved")).toHaveLength(4);
      expect(rows.filter((row) => row.doc.status === "needs_review")).toHaveLength(8);
      const newest = rows.reduce((a, b) => (a.doc.createdAt > b.doc.createdAt ? a : b));
      expect(newest.doc.filename).toBe(FEATURED_SAMPLE);

      // Files belong to the copy, so deleting one visitor cannot break another.
      const keys = rows.flatMap((row) => [row.doc.storageKey, ...row.layout!.pages.map((p) => p.preview!.key)]);
      expect(keys.length).toBeGreaterThanOrEqual(24);
      for (const key of keys) {
        expect(key.startsWith(`${mine.organizationId}/`)).toBe(true);
        expect(await hasObject(key)).toBe(true);
      }

      // The oldest go first when there are too many.
      expect(await purgeDemoVisitors(new Date(), 1)).toBe(1);
      const left = [await documentsOf(mine.organizationId), await documentsOf(theirs.organizationId)];
      expect(left.map((l) => l.length).sort()).toEqual([0, 12]);
    });

    it("refills an empty workspace once, however many requests arrive together", async () => {
      const { userId, organizationId } = await createUserWithWorkspace();
      await Promise.all(Array.from({ length: 20 }, () => refillDemoWorkspace(organizationId, userId)));
      expect(await documentsOf(organizationId)).toHaveLength(12);
      await refillDemoWorkspace(organizationId, userId);
      expect(await documentsOf(organizationId)).toHaveLength(12);
    });

    it("deletes expired visitors with their files, and nobody else", async () => {
      const real = await createUserWithWorkspace("Real Customer");
      const visitor = await createDemoVisitor();
      const { organizationId } = await workspaceOf(visitor.email);
      const [row] = await documentsOf(organizationId);

      const almost = new Date(Date.now() + 23 * 3_600_000);
      await purgeDemoVisitors(almost);
      expect(await hasObject(row!.doc.storageKey)).toBe(true);

      await purgeDemoVisitors(new Date(Date.now() + 25 * 3_600_000));
      expect(await documentsOf(organizationId)).toHaveLength(0);
      expect(await hasObject(row!.doc.storageKey)).toBe(false);
      expect(await db().select().from(user).where(eq(user.email, visitor.email))).toHaveLength(0);
      expect(await db().select().from(user).where(eq(user.id, real.userId))).toHaveLength(1);
      expect(await documentsOf(DEMO_TEMPLATE_ID)).toHaveLength(12);
    });
  });

  it("stops sending webhooks after the hourly allowance and says so in the log", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const endpoint = await createEndpoint(organizationId, {
      url: "http://127.0.0.1:9/webhooks",
      events: ["document.processed"],
      plan: "free",
    });
    for (let i = 0; i < 21; i++) await sendTestEvent(organizationId, endpoint.id);
    const log = await listDeliveries(organizationId);
    expect(log.filter((d) => d.status === "pending")).toHaveLength(20);
    const refused = log.find((d) => d.status === "failed")!;
    expect(refused).toMatchObject({ payload: "", lastError: expect.stringMatching(/hourly webhook limit/) });
    await redeliver(organizationId, refused.id);
    expect((await listDeliveries(organizationId)).find((d) => d.id === refused.id)?.status).toBe("failed");

    const sent = log.find((d) => d.status === "pending")!;
    await redeliver(organizationId, sent.id);
    const after = await listDeliveries(organizationId);
    expect(after.find((d) => d.id === sent.id)?.lastError).toMatch(/hourly webhook limit/);
  });

  it("allows five webhook endpoints, also on the simulated Business plan", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const add = (n: number) =>
      createEndpoint(organizationId, {
        url: `http://127.0.0.1:9/${n}`,
        events: ["document.approved"],
        plan: "business",
      });
    for (let n = 0; n < 5; n++) await add(n);
    await expect(add(5)).rejects.toThrow("This demo allows 5 webhook endpoints.");
  });
});
