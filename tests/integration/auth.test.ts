import { desc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { db } from "@/server/db";
import { devEmails, member, organization, subscriptions, user } from "@/server/db/schema";
import { withTempDatabase } from "../support/db";

withTempDatabase();

const BASE = "http://localhost:3203/api/auth";
const json = (body: unknown) => ({
  method: "POST",
  body: JSON.stringify(body),
  headers: { "content-type": "application/json", origin: "http://localhost:3203" },
});

describe("Better Auth route handler", () => {
  it("signs up with email and password and creates an owned workspace on the free plan", async () => {
    const res = await POST(
      new Request(
        `${BASE}/sign-up/email`,
        json({ name: "Rosa Lind", email: "rosa@example.test", password: "correct-horse-battery" }),
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/session_token/);

    const [created] = await db().select().from(user).where(eq(user.email, "rosa@example.test"));
    const memberships = await db().select().from(member).where(eq(member.userId, created!.id));
    expect(memberships).toHaveLength(1);
    expect(memberships[0]!.role).toBe("owner");
    const [org] = await db().select().from(organization).where(eq(organization.id, memberships[0]!.organizationId));
    expect(org!.name).toBe("Rosa's workspace");
    const [sub] = await db().select().from(subscriptions).where(eq(subscriptions.organizationId, org!.id));
    expect(sub!.plan).toBe("free");

    const [welcome] = await db().select().from(devEmails).where(eq(devEmails.to, "rosa@example.test"));
    expect(welcome!.subject).toContain("Welcome");
  });

  it("signs in with the password and rejects a wrong one", async () => {
    await POST(
      new Request(
        `${BASE}/sign-up/email`,
        json({ name: "Ivo Marsh", email: "ivo@example.test", password: "a-long-password-1" }),
      ),
    );
    const good = await POST(
      new Request(`${BASE}/sign-in/email`, json({ email: "ivo@example.test", password: "a-long-password-1" })),
    );
    expect(good.status).toBe(200);
    const session = await GET(
      new Request(`${BASE}/get-session`, { headers: { cookie: good.headers.get("set-cookie")!.split(";")[0]! } }),
    );
    expect((await session.json()).session.activeOrganizationId).toMatch(/^org_/);

    const bad = await POST(
      new Request(`${BASE}/sign-in/email`, json({ email: "ivo@example.test", password: "wrong-password" })),
    );
    expect(bad.status).toBe(401);
  });

  it("sends a magic link to the dev mailbox that signs the user in", async () => {
    const sent = await POST(
      new Request(`${BASE}/sign-in/magic-link`, json({ email: "nadia@example.test", callbackURL: "/app" })),
    );
    expect(sent.status).toBe(200);
    const [mail] = await db()
      .select()
      .from(devEmails)
      .where(eq(devEmails.to, "nadia@example.test"))
      .orderBy(desc(devEmails.createdAt));
    const link = mail!.text.match(/https?:\/\/\S+/)![0];
    expect(link).toContain("/api/auth/magic-link/verify");

    const verified = await GET(new Request(link, { headers: { origin: "http://localhost:3203" } }));
    expect([200, 302]).toContain(verified.status);
    expect(verified.headers.get("set-cookie")).toMatch(/session_token/);
    const [created] = await db().select().from(user).where(eq(user.email, "nadia@example.test"));
    expect(created).toBeDefined();
  });
});
