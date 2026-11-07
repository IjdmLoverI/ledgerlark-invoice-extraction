"use server";

import { revalidatePath } from "next/cache";
import { requireContext, switchOrganization } from "@/server/auth/session";

export async function switchOrganizationAction(organizationId: string): Promise<void> {
  const ctx = await requireContext();
  await switchOrganization(ctx.user.id, ctx.sessionId, organizationId);
  revalidatePath("/app", "layout");
}
