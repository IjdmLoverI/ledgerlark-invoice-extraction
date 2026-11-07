"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission, requireContext, switchOrganization } from "@/server/auth/session";
import { importSamples } from "@/server/documents/samples";

export async function switchOrganizationAction(organizationId: string): Promise<void> {
  const ctx = await requireContext();
  await switchOrganization(ctx.user.id, ctx.sessionId, organizationId);
  revalidatePath("/app", "layout");
}

export async function importSamplesAction(): Promise<void> {
  const ctx = await requirePermission("documents.upload");
  await importSamples(ctx.organization.id, ctx.user.id);
  revalidatePath("/app", "layout");
  redirect("/app/documents");
}
