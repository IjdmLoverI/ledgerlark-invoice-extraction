import { QuotaExceededError } from "@/server/billing/quota";
import { UploadError } from "@/server/pipeline/intake";
import { apiError } from "./errors";

export const MAX_METADATA_KEYS = 20;

/** Parses the optional `metadata` form field: a JSON object of short strings. */
export function parseMetadata(raw: FormDataEntryValue | null): Record<string, string> | null | Error {
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") return new Error("metadata must be a JSON string");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return new Error("metadata is not valid JSON");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    return new Error("metadata must be a JSON object");
  const entries = Object.entries(parsed);
  if (entries.length > MAX_METADATA_KEYS) return new Error(`metadata can have at most ${MAX_METADATA_KEYS} keys`);
  const out: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (typeof value !== "string" || key.length > 40 || value.length > 500) {
      return new Error("metadata values must be strings (keys up to 40, values up to 500 characters)");
    }
    out[key] = value;
  }
  return out;
}

/** Maps upload and quota failures to API errors; anything else is rethrown. */
export function uploadErrorResponse(error: unknown) {
  if (error instanceof UploadError) return apiError(error.status, error.code, error.message);
  if (error instanceof QuotaExceededError)
    return apiError(402, "quota_exceeded", `${error.message} Upgrade your plan to continue.`);
  throw error;
}
