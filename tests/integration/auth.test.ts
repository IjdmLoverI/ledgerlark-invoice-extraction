import { and, desc, eq, like } from "drizzle-orm";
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

    const mails = await db().select().from(devEmails).where(eq(devEmails.to, "rosa@example.test"));
    expect(mails.map((m) => m.subject)).toEqual(
      expect.arrayContaining([expect.stringContaining("Welcome"), expect.stringContaining("Confirm your email")]),
    );
    expect(created!.emailVerified).toBe(false);
  });

  it("needs a confirmed email before inviting, and holds free workspaces to 3 seats on the plugin's own route", async () => {
    const signUp = await POST(
      new Request(
        `${BASE}/sign-up/email`,
        json({ name: "Lea Brandt", email: "lea@example.test", password: "a-long-password-2", callbackURL: "/app" }),
      ),
    );
    const cookie = signUp.headers.get("set-cookie")!.split(";")[0]!;
    const [created] = await db().select().from(user).where(eq(user.email, "lea@example.test"));
    const [membership] = await db().select().from(member).where(eq(member.userId, created!.id));
    const invite = (email: string) =>
      POST(
        new Request(`${BASE}/organization/invite-member`, {
          ...json({ email, role: "member", organizationId: membership!.organizationId }),
          headers: { "content-type": "application/json", origin: "http://localhost:3203", cookie },
        }),
      );

    // Someone who signed up with an address they do not own cannot plant invitations.
    const early = await invite("one@example.test");
    expect(early.status).toBe(403);
    expect((await early.json()).message).toContain("Confirm your email address first");

    const [mail] = await db()
      .select()
      .from(devEmails)
      .where(and(eq(devEmails.to, "lea@example.test"), like(devEmails.subject, "Confirm your email%")));
    const link = mail!.text.match(/https?:\/\/\S+/)![0];
    expect(link).toContain("/api/auth/verify-email");
    const confirmed = await GET(new Request(link));
    expect([200, 302]).toContain(confirmed.status);
    const [after] = await db().select().from(user).where(eq(user.id, created!.id));
    expect(after!.emailVerified).toBe(true);

    expect((await invite("one@example.test")).status).toBe(200);
    expect((await invite("two@example.test")).status).toBe(200);
    const over = await invite("three@example.test");
    expect(over.status).toBe(403);
    expect((await over.json()).message).toContain("The Free plan includes 3 people");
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
