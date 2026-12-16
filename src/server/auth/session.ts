import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/server/db";
import { member, organization, session as sessionTable, type OrgRole } from "@/server/db/schema";
import { auth } from "./auth";
import { type Action, can, ForbiddenError, toRole } from "./permissions";
import { createPersonalWorkspace } from "./workspace";

export type Membership = { id: string; name: string; slug: string; role: OrgRole };

export type AppContext = {
  user: { id: string; name: string; email: string; emailVerified: boolean };
  sessionId: string;
  organization: { id: string; name: string; slug: string };
  role: OrgRole;
  memberships: Membership[];
};

async function membershipsOf(userId: string): Promise<Membership[]> {
  const rows = await db()
    .select({ id: organization.id, name: organization.name, slug: organization.slug, role: member.role })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(eq(member.userId, userId))
    .orderBy(asc(member.createdAt));
  return rows.map((r) => ({ ...r, role: toRole(r.role) }));
}

/** The signed-in user and the workspace they are working in, or null. Cached per request. */
export const getContext = cache(async (): Promise<AppContext | null> => {
  const result = await auth().api.getSession({ headers: await headers() });
  if (!result) return null;
  const { user, session } = result;

  let memberships = await membershipsOf(user.id);
  if (memberships.length === 0) {
    await createPersonalWorkspace(user.id, user.name);
    memberships = await membershipsOf(user.id);
  }
  const active = memberships.find((m) => m.id === session.activeOrganizationId) ?? memberships[0]!;
  if (active.id !== session.activeOrganizationId) {
    await db().update(sessionTable).set({ activeOrganizationId: active.id }).where(eq(sessionTable.id, session.id));
  }
  return {
    user: { id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified },
    sessionId: session.id,
    organization: { id: active.id, name: active.name, slug: active.slug },
    role: active.role,
    memberships,
  };
});

export async function requireContext(): Promise<AppContext> {
  const ctx = await getContext();
  if (!ctx) redirect("/sign-in");
  return ctx;
}

export async function requirePermission(action: Action): Promise<AppContext> {
  const ctx = await requireContext();
  if (!can(ctx.role, action)) throw new ForbiddenError(action);
  return ctx;
}

export async function switchOrganization(userId: string, sessionId: string, organizationId: string): Promise<void> {
  const [row] = await db()
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.userId, userId), eq(member.organizationId, organizationId)));
  if (!row) throw new Error("You are not a member of that workspace.");
  await db().update(sessionTable).set({ activeOrganizationId: organizationId }).where(eq(sessionTable.id, sessionId));
}
