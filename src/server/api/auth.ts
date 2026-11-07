import type { NextResponse } from "next/server";
import type { ApiKeyScope } from "@/server/api-keys/key-format";
import { type ApiPrincipal, authenticateApiKey } from "@/server/api-keys/service";
import { apiError } from "./errors";
import { takeToken } from "./rate-limit";

export type AuthResult = { ok: true; principal: ApiPrincipal } | { ok: false; response: NextResponse };

export async function authenticateRequest(request: Request, scope: ApiKeyScope): Promise<AuthResult> {
  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (!match) {
    return {
      ok: false,
      response: apiError(401, "unauthorized", "Send your API key as `Authorization: Bearer llk_...`.", {
        "WWW-Authenticate": "Bearer",
      }),
    };
  }
  const principal = await authenticateApiKey(match[1]!);
  if (!principal)
    return { ok: false, response: apiError(401, "invalid_api_key", "This API key is invalid or has been revoked.") };
  if (!principal.scopes.includes(scope)) {
    return { ok: false, response: apiError(403, "insufficient_scope", `This key lacks the ${scope} scope.`) };
  }
  const limit = takeToken(principal.keyId);
  if (!limit.ok) {
    return {
      ok: false,
      response: apiError(429, "rate_limited", "Too many requests. Slow down.", {
        "Retry-After": String(limit.retryAfter),
      }),
    };
  }
  return { ok: true, principal };
}
