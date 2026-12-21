import { NextResponse } from "next/server";
import { authenticateRequest } from "@/server/api/auth";
import { BodyTooLargeError, readFormDataWithin } from "@/server/api/body";
import { apiError } from "@/server/api/errors";
import { toApiDocument } from "@/server/api/serialize";
import { parseMetadata, uploadErrorResponse } from "@/server/api/upload";
import { demoUploadLimit } from "@/server/auth/throttle";
import { DOCUMENT_STATUSES, type DocumentStatus } from "@/server/db/schema";
import { createDocument, InvalidCursorError, listDocuments } from "@/server/documents/service";
import { env } from "@/server/env";

export async function POST(request: Request) {
  const auth = await authenticateRequest(request, "documents:write");
  if (!auth.ok) return auth.response;

  if (!request.headers.get("content-type")?.includes("multipart/form-data")) {
    return apiError(415, "unsupported_media_type", "Send the file as multipart/form-data in a field named `file`.");
  }

  let form: FormData;
  try {
    // Room for the multipart framing and the metadata field around one file.
    form = await readFormDataWithin(request, env().limits.maxUploadBytes + 64 * 1024);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return apiError(413, "too_large", error.message);
    return apiError(400, "invalid_body", "Could not read the multipart body.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return apiError(400, "missing_file", "Add the document in a form field named `file`.");
  const metadata = parseMetadata(form.get("metadata"));
  if (metadata instanceof Error) return apiError(400, "invalid_metadata", metadata.message);
  const limited = demoUploadLimit(request.headers);
  if (limited) return apiError(429, "rate_limited", limited);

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
  let page: Awaited<ReturnType<typeof listDocuments>>;
  try {
    page = await listDocuments(auth.principal.organizationId, {
      limit,
      cursor: params.get("cursor"),
      status: (statusParam as DocumentStatus | null) ?? "all",
    });
  } catch (error) {
    if (error instanceof InvalidCursorError) return apiError(400, "invalid_cursor", error.message);
    throw error;
  }
  return NextResponse.json({
    object: "list",
    data: page.rows.map(toApiDocument),
    has_more: page.hasMore,
    next_cursor: page.nextCursor,
  });
}
