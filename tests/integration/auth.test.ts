import { and, desc, eq, like } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { authenticateApiKey, createApiKey } from "@/server/api-keys/service";
import { auth } from "@/server/auth/auth";
import { db } from "@/server/db";
import { devEmails, member, organization, subscriptions, user } from "@/server/db/schema";
import { withTempDatabase } from "../support/db";

withTempDatabase();

const BASE = "http://localhost:3203/api/auth";
const PASSWORD = "correct-horse-battery";

/** Signs up as the server action does and returns headers that carry the session. */
async function signUp(name: string, email: string) {
  const response = await auth().api.signUpEmail({
    body: { name, email, password: PASSWORD, callbackURL: "/app" },
    asResponse: true,
  });
  expect(response.status).toBe(200);
  const [created] = await db().select().from(user).where(eq(user.email, email));
  const [membership] = await db().select().from(member).where(eq(member.userId, created!.id));
  return {
    id: created!.id,
    organizationId: membership!.organizationId,
    headers: new Headers({ cookie: response.headers.get("set-cookie")!.split(";")[0]! }),
  };
}

async function openLatestLink(email: string, subject: string): Promise<Response> {
  const [mail] = await db()
    .select()
    .from(devEmails)
    .where(and(eq(devEmails.to, email), like(devEmails.subject, `${subject}%`)))
    .orderBy(desc(devEmails.createdAt));
  return GET(new Request(mail!.text.match(/https?:\/\/\S+/)![0]));
}

const isVerified = async (id: string) => (await db().select().from(user).where(eq(user.id, id)))[0]!.emailVerified;

const rolesIn = async (organizationId: string, userId: string) =>
  (await db().select().from(member).where(eq(member.organizationId, organizationId)))
    .filter((m) => m.userId === userId)
    .map((m) => m.role);

describe("the /api/auth route", () => {
  it.each(["/get-session", "/organization/list", "/organization/list-invitations", "/ok"])(
    "answers 404 to GET %s",
    async (path) => {
      expect((await GET(new Request(BASE + path))).status).toBe(404);
    },
  );

  it("answers 404 to every POST", async () => {
    await signUp("Vic Tim", "victim@example.test");
    expect((await POST()).status).toBe(404);
  });
});

describe("accounts", () => {
  it("creates an owned workspace on the free plan at sign-up", async () => {
    const rosa = await signUp("Rosa Lind", "rosa@example.test");
    expect(await rolesIn(rosa.organizationId, rosa.id)).toEqual(["owner"]);
    const [org] = await db().select().from(organization).where(eq(organization.id, rosa.organizationId));
    expect(org!.name).toBe("Rosa's workspace");
    const [sub] = await db().select().from(subscriptions).where(eq(subscriptions.organizationId, org!.id));
    expect(sub!.plan).toBe("free");

    const mails = await db().select().from(devEmails).where(eq(devEmails.to, "rosa@example.test"));
    expect(mails.map((m) => m.subject)).toEqual(
      expect.arrayContaining([expect.stringContaining("Welcome"), expect.stringContaining("Confirm your email")]),
    );
    expect(await isVerified(rosa.id)).toBe(false);
  });

  it("signs in with the password and rejects a wrong one", async () => {
    await signUp("Ivo Marsh", "ivo@example.test");
    const good = await auth().api.signInEmail({
      body: { email: "ivo@example.test", password: PASSWORD },
      asResponse: true,
    });
    const session = await auth().api.getSession({
      headers: new Headers({ cookie: good.headers.get("set-cookie")!.split(";")[0]! }),
    });
    expect(session!.session.activeOrganizationId).toMatch(/^org_/);
    await expect(
      auth().api.signInEmail({ body: { email: "ivo@example.test", password: "wrong-password" } }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("signs a user in with the link from the dev mailbox", async () => {
    await auth().api.signInMagicLink({
      body: { email: "nadia@example.test", callbackURL: "/app" },
      headers: new Headers(),
    });
    const verified = await openLatestLink("nadia@example.test", "");
    expect([200, 302]).toContain(verified.status);
    expect(verified.headers.get("set-cookie")).toMatch(/session_token/);
  });
});

describe("invitations", () => {
  it("need a confirmed email to send, and hold free workspaces to 3 seats", async () => {
    const lea = await signUp("Lea Brandt", "lea@example.test");
    const invite = (email: string) =>
      auth().api.createInvitation({
        body: { email, role: "member", organizationId: lea.organizationId },
        headers: lea.headers,
      });

    // Someone who signed up with an address they do not own cannot plant invitations.
    await expect(invite("one@example.test")).rejects.toThrow(/Confirm your email address first/);
    expect([200, 302]).toContain((await openLatestLink("lea@example.test", "Confirm your email")).status);
    expect(await isVerified(lea.id)).toBe(true);

    await invite("one@example.test");
    await invite("two@example.test");
    await expect(invite("three@example.test")).rejects.toThrow(/The Free plan includes 3 people/);
  });

  it("cannot be accepted by someone who only signed up with the invited address", async () => {
    const owner = await signUp("Owner", "owner@corp.test");
    await openLatestLink("owner@corp.test", "Confirm your email");
    const invitation = await auth().api.createInvitation({
      body: { email: "bob@corp.test", role: "admin", organizationId: owner.organizationId },
      headers: owner.headers,
    });

    const bob = await signUp("Not Bob yet", "bob@corp.test");
    const accept = () => auth().api.acceptInvitation({ body: { invitationId: invitation.id }, headers: bob.headers });
    await expect(accept()).rejects.toMatchObject({ statusCode: 403 });
    expect(await rolesIn(owner.organizationId, bob.id)).toEqual([]);

    await openLatestLink("bob@corp.test", "Confirm your email");
    await accept();
    expect(await rolesIn(owner.organizationId, bob.id)).toEqual(["admin"]);

    // Removing a member revokes the API keys that member made, and no others.
    const key = (createdById: string) =>
      createApiKey(owner.organizationId, { name: "erp", scopes: ["documents:read"], createdById });
    const [removed, kept] = [await key(bob.id), await key(owner.id)];
    await auth().api.removeMember({
      body: { memberIdOrEmail: "bob@corp.test", organizationId: owner.organizationId },
      headers: owner.headers,
    });
    expect(await authenticateApiKey(removed.secret)).toBeNull();
    expect(await authenticateApiKey(kept.secret)).toMatchObject({ organizationId: owner.organizationId });
  });
});
