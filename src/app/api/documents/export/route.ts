import { apiError } from "@/server/api/errors";
import { getContext } from "@/server/auth/session";
import { EXPORT_FORMATS, type ExportFormat, exportDocuments } from "@/server/documents/export";
import { getDocumentsByIds, listAllDocuments } from "@/server/documents/service";
import { contentDisposition } from "@/server/http";

const MAX_SELECTION = 1000;

/** GET /api/documents/export?format=csv&ids=doc_1,doc_2 (or &status=all; approved documents by default). */
export async function GET(request: Request) {
  const ctx = await getContext();
  if (!ctx) return apiError(401, "unauthorized", "Sign in first.");
  const params = new URL(request.url).searchParams;
  const format = params.get("format") as ExportFormat | null;
  if (!format || !EXPORT_FORMATS.includes(format)) {
    return apiError(400, "invalid_format", `format must be one of ${EXPORT_FORMATS.join(", ")}.`);
  }

  const ids = (params.get("ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length > MAX_SELECTION) {
    return apiError(400, "too_many_ids", `Select up to ${MAX_SELECTION} documents, or export all approved ones.`);
  }
  const docs = ids.length
    ? await getDocumentsByIds(ctx.organization.id, ids)
    : await listAllDocuments(ctx.organization.id, params.get("status") === "all" ? "all" : "approved");

  const file = await exportDocuments(docs, format);
  return new Response(typeof file.body === "string" ? file.body : new Uint8Array(file.body), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": contentDisposition("attachment", file.filename),
      "Cache-Control": "no-store",
    },
  });
}
