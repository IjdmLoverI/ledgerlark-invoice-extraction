"use server";

import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/server/auth/auth";
import { requirePermission, requireContext, switchOrganization } from "@/server/auth/session";
import { slugify } from "@/server/auth/workspace";
import { db } from "@/server/db";
import { organization } from "@/server/db/schema";
import { env } from "@/server/env";

export type FormState = { error?: string; ok?: string } | undefined;

function message(error: unknown): string {
  if (error instanceof APIError) return error.body?.message ?? error.message;
  throw error;
}

const Invite = z.object({ email: z.email("Enter a valid email address."), role: z.enum(["member", "admin"]) });

export async function inviteAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await requirePermission("members.manage");
  const parsed = Invite.safeParse({
    email: String(form.get("email") ?? "")
      .trim()
      .toLowerCase(),
    role: form.get("role"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  // Better Auth's beforeCreateInvitation hook checks the confirmed email and the plan's seats.
  try {
    await auth().api.createInvitation({
      body: { email: parsed.data.email, role: parsed.data.role, organizationId: ctx.organization.id },
      headers: await headers(),
    });
  } catch (error) {
    return { error: message(error) };
  }
  revalidatePath("/app/settings/members");
  return {
    ok: env().demoMode
      ? "Invitation created. This demo does not send email."
      : `Invitation sent to ${parsed.data.email}.`,
  };
}

export async function cancelInvitationAction(invitationId: string): Promise<void> {
  await requirePermission("members.manage");
  await auth().api.cancelInvitation({ body: { invitationId }, headers: await headers() });
  revalidatePath("/app/settings/members");
}

export async function updateRoleAction(memberId: string, role: "member" | "admin" | "owner"): Promise<FormState> {
  const ctx = await requirePermission("members.manage");
  try {
    await auth().api.updateMemberRole({
      body: { memberId, role, organizationId: ctx.organization.id },
      headers: await headers(),
    });
  } catch (error) {
    return { error: message(error) };
  }
  revalidatePath("/app/settings/members");
  return { ok: "Role updated." };
}

export async function removeMemberAction(memberId: string): Promise<FormState> {
  const ctx = await requirePermission("members.manage");
  try {
    await auth().api.removeMember({
      body: { memberIdOrEmail: memberId, organizationId: ctx.organization.id },
      headers: await headers(),
    });
  } catch (error) {
    return { error: message(error) };
  }
  revalidatePath("/app/settings/members");
  return { ok: "Member removed. API keys they created no longer work." };
}

export async function renameWorkspaceAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await requirePermission("members.manage");
  const name = String(form.get("name") ?? "").trim();
  if (!name || name.length > 80) return { error: "Use a name of 1 to 80 characters." };
  await db().update(organization).set({ name }).where(eq(organization.id, ctx.organization.id));
  revalidatePath("/app", "layout");
  return { ok: "Workspace renamed." };
}

export async function createWorkspaceAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireContext();
  const name = String(form.get("name") ?? "").trim();
  if (!name || name.length > 80) return { error: "Use a name of 1 to 80 characters." };
  let id: string;
  try {
    const created = await auth().api.createOrganization({
      body: { name, slug: slugify(name) },
      headers: await headers(),
    });
    if (!created) return { error: "Could not create the workspace." };
    id = created.id;
  } catch (error) {
    return { error: message(error) };
  }
  await switchOrganization(ctx.user.id, ctx.sessionId, id);
  revalidatePath("/app", "layout");
  redirect("/app");
}
