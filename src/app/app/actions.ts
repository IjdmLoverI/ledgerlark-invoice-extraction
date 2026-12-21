"use server";

import { APIError } from "better-auth/api";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth/auth";
import { requirePermission, requireContext, switchOrganization } from "@/server/auth/session";
import { clientAddress, throttleAuth, tooManyAttempts } from "@/server/auth/throttle";
import { copyDemoSamples } from "@/server/demo/workspace";
import { importSamples } from "@/server/documents/samples";
import { documentStats } from "@/server/documents/service";
import { env } from "@/server/env";

export async function switchOrganizationAction(organizationId: string): Promise<void> {
  const ctx = await requireContext();
  await switchOrganization(ctx.user.id, ctx.sessionId, organizationId);
  revalidatePath("/app", "layout");
}

export async function importSamplesAction(): Promise<void> {
  const ctx = await requirePermission("documents.upload");
  if (env().demoMode) {
    // Copies are cheap for the visitor but take disk space, so only an empty workspace gets one.
    const { total } = await documentStats(ctx.organization.id);
    if (total === 0) await copyDemoSamples(ctx.organization.id, ctx.user.id);
  } else await importSamples(ctx.organization.id, ctx.user.id);
  revalidatePath("/app", "layout");
  redirect("/app/documents");
}

export type ResendState = { ok?: string; error?: string } | undefined;

export async function resendVerificationAction(): Promise<ResendState> {
  const ctx = await requireContext();
  if (ctx.user.emailVerified) return { ok: "Your email address is already confirmed." };
  const requestHeaders = await headers();
  const wait = throttleAuth("verification-email", { address: clientAddress(requestHeaders), email: ctx.user.email });
  if (wait > 0) return { error: tooManyAttempts(wait) };
  try {
    await auth().api.sendVerificationEmail({
      body: { email: ctx.user.email, callbackURL: "/app?verified=1" },
      headers: requestHeaders,
    });
  } catch (error) {
    if (!(error instanceof APIError)) throw error;
    return { error: error.body?.message ?? error.message };
  }
  return { ok: `Sent a new link to ${ctx.user.email}.` };
}
