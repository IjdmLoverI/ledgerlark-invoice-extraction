import { randomBytes } from "node:crypto";
import { db } from "@/server/db";
import { member, organization, subscriptions } from "@/server/db/schema";
import { randomBase62 } from "@/server/security/ids";

export function slugify(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "workspace"}-${randomBytes(3).toString("hex")}`;
}

/** Every new user gets a workspace they own, on the free plan. */
export async function createPersonalWorkspace(userId: string, displayName: string): Promise<string> {
  const id = `org_${randomBase62(20)}`;
  const now = new Date();
  const first = displayName.trim().split(/\s+/)[0] || "My";
  const name = `${first}'s workspace`;
  await db()
    .insert(organization)
    .values({ id, name, slug: slugify(name), createdAt: now });
  await db()
    .insert(member)
    .values({ id: `mem_${randomBase62(20)}`, organizationId: id, userId, role: "owner", createdAt: now });
  await db().insert(subscriptions).values({ organizationId: id, plan: "free", status: "none", updatedAt: now });
  return id;
}
