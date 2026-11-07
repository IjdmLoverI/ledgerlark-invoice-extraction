import { NextResponse } from "next/server";
import { authenticateRequest } from "@/server/api/auth";
import { apiError } from "@/server/api/errors";
import { toApiDocument } from "@/server/api/serialize";
import { DocumentNotFoundError, getDocument } from "@/server/documents/service";

export async function GET(request: Request, { params }: RouteContext<"/api/v1/documents/[id]">) {
  const auth = await authenticateRequest(request, "documents:read");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  try {
    return NextResponse.json(toApiDocument(await getDocument(auth.principal.organizationId, id)));
  } catch (error) {
    if (error instanceof DocumentNotFoundError)
      return apiError(404, "not_found", `No document ${id} in this workspace.`);
    throw error;
  }
}
