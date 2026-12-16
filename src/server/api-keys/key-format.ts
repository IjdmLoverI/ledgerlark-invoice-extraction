import { createHmac } from "node:crypto";
import { randomBase62 } from "@/server/security/ids";

export const API_KEY_SCOPES = ["documents:read", "documents:write"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

const KEY_PREFIX = "llk_";
const KEY_PATTERN = /^llk_[0-9A-Za-z]{40}$/;

export type GeneratedKey = {
  /** Shown to the user exactly once. */
  secret: string;
  /** Safe to store and display: identifies the key without revealing it. */
  displayPrefix: string;
  hash: string;
};

/**
 * Keys carry 238 bits of randomness, so a keyed SHA-256 is enough: no salt or slow
 * hash is needed, and the hash stays deterministic for an indexed lookup.
 */
export function hashApiKey(secret: string, pepper: string): string {
  return createHmac("sha256", pepper).update(secret).digest("hex");
}

export function generateApiKey(pepper: string): GeneratedKey {
  const secret = `${KEY_PREFIX}${randomBase62(40)}`;
  return { secret, displayPrefix: secret.slice(0, 12), hash: hashApiKey(secret, pepper) };
}

export function looksLikeApiKey(value: string): boolean {
  return KEY_PATTERN.test(value);
}

export function hasScope(granted: readonly string[], needed: ApiKeyScope): boolean {
  return granted.includes(needed);
}
