import { NextResponse } from "next/server";
import { apiError } from "@/server/api/errors";
import { can } from "@/server/auth/permissions";
import { getContext } from "@/server/auth/session";
import { QuotaExceededError } from "@/server/billing/quota";
import { createDocument } from "@/server/documents/service";
import { env } from "@/server/env";
import { isSameOrigin } from "@/server/http";
import { UploadError } from "@/server/pipeline/intake";

const MAX_FILES = 20;

/** Dashboard uploads (session cookie). The public API lives under /api/v1. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return apiError(403, "cross_origin", "Cross-site request refused.");
  const ctx = await getContext();
  if (!ctx) return apiError(401, "unauthorized", "Sign in first.");
  if (!can(ctx.role, "documents.upload")) return apiError(403, "forbidden", "Your role cannot upload.");

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > env().limits.maxUploadBytes * MAX_FILES) {
    return apiError(413, "too_large", "Upload fewer or smaller files at once.");
  }

  const form = await request.formData().catch(() => null);
  const files = (form?.getAll("files") ?? []).filter((f): f is File => f instanceof File);
  if (files.length === 0) return apiError(400, "missing_file", "Choose at least one file.");
  if (files.length > MAX_FILES) return apiError(400, "too_many_files", `Upload up to ${MAX_FILES} files at a time.`);

  const created: { id: string; filename: string }[] = [];
  const rejected: { filename: string; message: string }[] = [];
  for (const file of files) {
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
