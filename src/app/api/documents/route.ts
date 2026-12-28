import { NextResponse } from "next/server";
import { UPLOAD_BATCH_FILES, uploadBatchBytes } from "@/lib/uploads";
import { BodyTooLargeError, readFormDataWithin } from "@/server/api/body";
import { apiError } from "@/server/api/errors";
import { can } from "@/server/auth/permissions";
import { getContext } from "@/server/auth/session";
import { demoUploadLimit } from "@/server/auth/throttle";
import { paidExtractionError } from "@/server/auth/verification";
import { QuotaExceededError } from "@/server/billing/quota";
import { createDocument } from "@/server/documents/service";
import { env } from "@/server/env";
import { isSameOrigin } from "@/server/http";
import { UploadError } from "@/server/pipeline/intake";

/** Dashboard uploads (session cookie). The public API lives under /api/v1. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return apiError(403, "cross_origin", "Cross-site request refused.");
  const ctx = await getContext();
  if (!ctx) return apiError(401, "unauthorized", "Sign in first.");
  if (!can(ctx.role, "documents.upload")) return apiError(403, "forbidden", "Your role cannot upload.");
  const unverified = paidExtractionError(ctx.user);
  if (unverified) return apiError(403, "email_unverified", unverified);

  let form: FormData | null;
  try {
    form = await readFormDataWithin(request, uploadBatchBytes(env().limits.maxUploadBytes));
  } catch (error) {
    if (error instanceof BodyTooLargeError) return apiError(413, "too_large", "Upload fewer or smaller files at once.");
    form = null;
  }
  const files = (form?.getAll("files") ?? []).filter((f): f is File => f instanceof File);
  if (files.length === 0) return apiError(400, "missing_file", "Choose at least one file.");
  if (files.length > UPLOAD_BATCH_FILES) {
    return apiError(400, "too_many_files", `Upload up to ${UPLOAD_BATCH_FILES} files at a time.`);
  }

  const created: { id: string; filename: string }[] = [];
  const rejected: { filename: string; message: string }[] = [];
  for (const file of files) {
    const limited = demoUploadLimit(request.headers);
    if (limited) {
      rejected.push({ filename: file.name, message: limited });
      continue;
    }
    try {
      const doc = await createDocument({
        organizationId: ctx.organization.id,
        filename: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
        source: "upload",
        uploadedById: ctx.user.id,
      });
      created.push({ id: doc.id, filename: doc.filename });
    } catch (error) {
      if (error instanceof UploadError || error instanceof QuotaExceededError) {
        rejected.push({ filename: file.name, message: error.message });
      } else {
        throw error;
      }
    }
  }
  return NextResponse.json({ created, rejected }, { status: created.length ? 201 : 422 });
}
