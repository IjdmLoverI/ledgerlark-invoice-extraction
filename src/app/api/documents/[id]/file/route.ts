import { apiError } from "@/server/api/errors";
import { getContext } from "@/server/auth/session";
import { DocumentNotFoundError, getDocument } from "@/server/documents/service";
import { contentDisposition } from "@/server/http";
import { getObject } from "@/server/storage";

export async function GET(_request: Request, { params }: RouteContext<"/api/documents/[id]/file">) {
  const ctx = await getContext();
  if (!ctx) return apiError(401, "unauthorized", "Sign in first.");
  const { id } = await params;
  try {
    const doc = await getDocument(ctx.organization.id, id);
    const body = await getObject(doc.storageKey);
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": doc.mimeType,
        "Content-Disposition": contentDisposition("inline", doc.filename),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    if (error instanceof DocumentNotFoundError) return apiError(404, "not_found", "Document not found.");
    throw error;
  }
}
