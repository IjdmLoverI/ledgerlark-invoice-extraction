import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { magicLink, organization } from "better-auth/plugins";
import { asc, eq } from "drizzle-orm";
import { revokeKeysOf } from "@/server/api-keys/service";
import { db } from "@/server/db";
import * as schema from "@/server/db/schema";
import { sendEmail } from "@/server/email";
import { invitationEmail, magicLinkEmail, verificationEmail, welcomeEmail } from "@/server/email/templates";
import { env } from "@/server/env";
import { seatLimit, seatLimitMessage } from "./seats";
import { verifiedEmailError } from "./verification";
import { createPersonalWorkspace } from "./workspace";

function createAuth() {
  const config = env();
  return betterAuth({
    appName: "Ledgerlark",
    baseURL: config.appUrl,
    secret: config.authSecret,
    trustedOrigins: [config.appUrl],
    database: drizzleAdapter(db(), {
      provider: "sqlite",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        organization: schema.organization,
        member: schema.member,
        invitation: schema.invitation,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      autoSignIn: true,
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: false,
      expiresIn: 60 * 60 * 24,
      async sendVerificationEmail({ user, url }) {
        await sendEmail(verificationEmail(user.email, user.name, url));
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 14,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: { enabled: config.authRateLimit, window: 60, max: 100 },
    databaseHooks: {
      user: {
        create: {
          async after(created) {
            await createPersonalWorkspace(created.id, created.name);
            await sendEmail(welcomeEmail(created.email, created.name, `${config.appUrl}/app`));
          },
        },
      },
      session: {
        create: {
          // New sessions open the user's first workspace.
          async before(newSession) {
            const [first] = await db()
              .select({ organizationId: schema.member.organizationId })
              .from(schema.member)
              .where(eq(schema.member.userId, newSession.userId))
              .orderBy(asc(schema.member.createdAt))
              .limit(1);
            return { data: { ...newSession, activeOrganizationId: first?.organizationId ?? null } };
          },
        },
      },
    },
    plugins: [
      magicLink({
        expiresIn: 600,
        async sendMagicLink({ email, url }) {
          await sendEmail(magicLinkEmail(email, url));
        },
      }),
      organization({
        allowUserToCreateOrganization: true,
        organizationLimit: config.demoMode ? 2 : 10,
        creatorRole: "owner",
        invitationExpiresIn: 60 * 60 * 24 * 7,
        // An invitation belongs to whoever can read its address, not to whoever signs up with it.
        requireEmailVerificationOnInvitation: true,
        disableOrganizationDeletion: true,
        // Enforced here rather than in the members page action, so every caller of the plugin obeys them.
        membershipLimit: (_user, org) => seatLimit(org.id),
        organizationHooks: {
          async beforeCreateInvitation({ inviter, organization: org }) {
            const problem = verifiedEmailError(inviter) ?? (await seatLimitMessage(org.id));
            if (problem) throw new APIError("FORBIDDEN", { message: problem });
          },
          // A key works without its creator, so a colleague who left would keep reading every document.
          async afterRemoveMember({ member: removed, organization: org }) {
            await revokeKeysOf(org.id, removed.userId);
          },
        },
        async sendInvitationEmail({ id, email, organization: org, inviter }) {
          const url = `${config.appUrl}/accept-invite/${id}`;
          await sendEmail(invitationEmail(email, org.name, inviter.user.name, url));
        },
      }),
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { __ledgerlarkAuth?: { url: string; auth: Auth } };

/** Built on first use so importing a route module never opens the database. */
export function auth(): Auth {
  const url = env().databaseUrl;
  if (globalForAuth.__ledgerlarkAuth?.url !== url) {
    globalForAuth.__ledgerlarkAuth = { url, auth: createAuth() };
  }
  return globalForAuth.__ledgerlarkAuth.auth;
}
