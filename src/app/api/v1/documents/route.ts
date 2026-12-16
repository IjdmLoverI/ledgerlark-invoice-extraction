import { NextResponse } from "next/server";
import { authenticateRequest } from "@/server/api/auth";
import { apiError } from "@/server/api/errors";
import { toApiDocument } from "@/server/api/serialize";
import { parseMetadata, uploadErrorResponse } from "@/server/api/upload";
import { DOCUMENT_STATUSES, type DocumentStatus } from "@/server/db/schema";
import { createDocument, listDocuments } from "@/server/documents/service";
import { env } from "@/server/env";

export async function POST(request: Request) {
  const auth = await authenticateRequest(request, "documents:write");
  if (!auth.ok) return auth.response;

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > env().limits.maxUploadBytes + 64 * 1024) {
    return apiError(413, "too_large", "The request body is larger than the upload limit.");
  }
  if (!request.headers.get("content-type")?.includes("multipart/form-data")) {
    return apiError(415, "unsupported_media_type", "Send the file as multipart/form-data in a field named `file`.");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return apiError(400, "invalid_body", "Could not read the multipart body.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return apiError(400, "missing_file", "Add the document in a form field named `file`.");
  const metadata = parseMetadata(form.get("metadata"));
  if (metadata instanceof Error) return apiError(400, "invalid_metadata", metadata.message);

  try {
    const doc = await createDocument({
      organizationId: auth.principal.organizationId,
      filename: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      source: "api",
      apiKeyId: auth.principal.keyId,
      metadata,
    });
    return NextResponse.json(toApiDocument(doc), {
      status: 202,
      headers: { Location: `${env().appUrl}/api/v1/documents/${doc.id}` },
    });
  } catch (error) {
    return uploadErrorResponse(error);
  }
}

export async function GET(request: Request) {
  const auth = await authenticateRequest(request, "documents:read");
  if (!auth.ok) return auth.response;

  const params = new URL(request.url).searchParams;
  const limit = Math.min(100, Math.max(1, Number(params.get("limit") ?? 25) || 25));
  const statusParam = params.get("status");
  if (statusParam && !(DOCUMENT_STATUSES as readonly string[]).includes(statusParam)) {
    return apiError(400, "invalid_status", `status must be one of ${DOCUMENT_STATUSES.join(", ")}.`);
  }
  const page = await listDocuments(auth.principal.organizationId, {
    limit,
    cursor: params.get("cursor"),
    status: (statusParam as DocumentStatus | null) ?? "all",
  });
  return NextResponse.json({
    object: "list",
    data: page.rows.map(toApiDocument),
    has_more: page.hasMore,
    next_cursor: page.nextCursor,
  });
}
