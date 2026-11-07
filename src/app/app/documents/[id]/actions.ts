"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/server/auth/session";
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

export type ReviewResult = { ok: true } | { ok: false; error: string };

async function guarded(run: () => Promise<void>): Promise<ReviewResult> {
  try {
    await run();
    return { ok: true };
  } catch (error) {
    if (error instanceof InvalidReviewError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function saveReviewAction(documentId: string, data: unknown): Promise<ReviewResult> {
  const ctx = await requirePermission("documents.review");
  const result = await guarded(async () => {
    await saveReview(ctx.organization.id, documentId, data);
  });
  revalidatePath(`/app/documents/${documentId}`);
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
  try {
    await reprocessDocument(ctx.organization.id, documentId);
  } catch (error) {
    if (!(error instanceof QuotaExceededError || error instanceof ReprocessLimitError)) throw error;
    redirect(`/app/documents/${documentId}?retry_error=${encodeURIComponent(error.message)}`);
  }
  revalidatePath(`/app/documents/${documentId}`);
}

export async function deleteAction(documentId: string): Promise<void> {
  const ctx = await requirePermission("documents.delete");
  await deleteDocument(ctx.organization.id, documentId);
  revalidatePath("/app", "layout");
  redirect("/app/documents");
}
