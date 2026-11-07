import { apiError } from "@/server/api/errors";
import { getContext } from "@/server/auth/session";
import { DocumentNotFoundError, getDocument, getLayout } from "@/server/documents/service";
import { getObject } from "@/server/storage";

/** Rendered page images for the review preview; boxes in the layout refer to these. */
export async function GET(_request: Request, { params }: RouteContext<"/api/documents/[id]/pages/[page]">) {
  const ctx = await getContext();
  if (!ctx) return apiError(401, "unauthorized", "Sign in first.");
  const { id, page } = await params;
  try {
    const doc = await getDocument(ctx.organization.id, id);
    const layout = await getLayout(doc.id);
    const info = layout?.pages.find((p) => p.index === Number(page) - 1);
    if (!info?.preview) return apiError(404, "not_found", "This page has no preview yet.");
    const body = await getObject(info.preview.key);
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": info.preview.contentType,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof DocumentNotFoundError) return apiError(404, "not_found", "Document not found.");
    throw error;
  }
}
