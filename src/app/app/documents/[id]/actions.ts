"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
import { paidExtractionError } from "@/server/auth/verification";
import { QuotaExceededError } from "@/server/billing/quota";
import {
  approveDocument,
  deleteDocument,
  InvalidReviewError,
  reopenDocument,
  ReprocessLimitError,
  reprocessDocument,
  saveReview,
} from "@/server/documents/service";

export type ReviewResult = { ok: true; reopened?: boolean } | { ok: false; error: string };

async function guarded(run: () => Promise<void | { reopened: boolean }>): Promise<ReviewResult> {
  try {
    const outcome = await run();
    return { ok: true, reopened: outcome?.reopened ?? false };
  } catch (error) {
    if (error instanceof InvalidReviewError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function saveReviewAction(documentId: string, data: unknown): Promise<ReviewResult> {
  const ctx = await requirePermission("documents.review");
  const result = await guarded(async () => {
    const { reopened } = await saveReview(ctx.organization.id, documentId, data);
    return { reopened };
  });
  // A reopened document leaves the approved counts and lists too.
  if (result.ok && result.reopened) revalidatePath("/app", "layout");
  else revalidatePath(`/app/documents/${documentId}`);
  return result;
}

export async function approveAction(documentId: string, data: unknown): Promise<ReviewResult> {
  const ctx = await requirePermission("documents.review");
  const result = await guarded(async () => {
    await approveDocument(ctx.organization.id, documentId, data, ctx.user.id);
  });
  revalidatePath("/app", "layout");
  return result;
}

export async function reopenAction(documentId: string): Promise<void> {
  const ctx = await requirePermission("documents.review");
  await reopenDocument(ctx.organization.id, documentId);
  revalidatePath(`/app/documents/${documentId}`);
}

export async function reprocessAction(documentId: string): Promise<void> {
  const ctx = await requirePermission("documents.review");
  let problem = paidExtractionError(ctx.user);
  try {
    if (!problem) await reprocessDocument(ctx.organization.id, documentId);
  } catch (error) {
    if (!(error instanceof QuotaExceededError || error instanceof ReprocessLimitError)) throw error;
    problem = error.message;
  }
  if (problem) redirect(`/app/documents/${documentId}?retry_error=${encodeURIComponent(problem)}`);
  revalidatePath(`/app/documents/${documentId}`);
}

export async function deleteAction(documentId: string): Promise<void> {
  const ctx = await requirePermission("documents.delete");
  await deleteDocument(ctx.organization.id, documentId);
  revalidatePath("/app", "layout");
  redirect("/app/documents");
}
