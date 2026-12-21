import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { account, organization, user } from "@/server/db/schema";
import { randomBase62 } from "@/server/security/ids";
import { createPersonalWorkspace } from "./workspace";

/** Creates a confirmed user with a password and their own workspace, without the sign-up emails. */
export async function createPasswordUser(input: { name: string; email: string; password: string; workspace: string }) {
  const now = new Date();
  const userId = randomBase62(32);
  await db().insert(user).values({
    id: userId,
    name: input.name,
    email: input.email,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  await db()
    .insert(account)
    .values({
      id: randomBase62(32),
      accountId: userId,
      providerId: "credential",
      userId,
      password: await hashPassword(input.password),
      createdAt: now,
      updatedAt: now,
    });
  const organizationId = await createPersonalWorkspace(userId, input.name);
  await db().update(organization).set({ name: input.workspace }).where(eq(organization.id, organizationId));
  return { userId, organizationId };
}
