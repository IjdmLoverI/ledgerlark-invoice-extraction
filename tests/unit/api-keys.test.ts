import { describe, expect, it } from "vitest";
import { generateApiKey, hashApiKey, hasScope, looksLikeApiKey } from "@/server/api-keys/key-format";
import { takeToken } from "@/server/api/rate-limit";

const PEPPER = "pepper-for-tests";

describe("API key format and hashing", () => {
  it("generates prefixed high-entropy keys", () => {
    const key = generateApiKey(PEPPER);
    expect(key.secret).toMatch(/^llk_[0-9A-Za-z]{40}$/);
    expect(key.displayPrefix).toBe(key.secret.slice(0, 12));
    expect(looksLikeApiKey(key.secret)).toBe(true);
  });

  it("stores a deterministic keyed hash, never the key", () => {
    const key = generateApiKey(PEPPER);
    expect(key.hash).toBe(hashApiKey(key.secret, PEPPER));
    expect(key.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(key.hash).not.toContain(key.secret.slice(4));
  });

  it("depends on the pepper, so a leaked table alone cannot be checked offline", () => {
    const key = generateApiKey(PEPPER);
    expect(hashApiKey(key.secret, "another-pepper")).not.toBe(key.hash);
  });

  it("does not repeat", () => {
    const secrets = new Set(Array.from({ length: 200 }, () => generateApiKey(PEPPER).secret));
    expect(secrets.size).toBe(200);
  });

  it("rejects strings that are not keys", () => {
    expect(looksLikeApiKey("llk_short")).toBe(false);
    expect(looksLikeApiKey(`sk_${"a".repeat(40)}`)).toBe(false);
  });

  it("checks scopes", () => {
    expect(hasScope(["documents:read"], "documents:read")).toBe(true);
    expect(hasScope(["documents:read"], "documents:write")).toBe(false);
  });
});

describe("rate limiting", () => {
  it("allows a burst, then refills over time", () => {
    const now = 1_000_000;
    const opts = { capacity: 3, refillPerSecond: 1, now };
    expect(takeToken("k1", opts).ok).toBe(true);
    expect(takeToken("k1", opts).ok).toBe(true);
    expect(takeToken("k1", opts).ok).toBe(true);
    const blocked = takeToken("k1", opts);
    expect(blocked).toEqual({ ok: false, retryAfter: 1 });
    expect(takeToken("k1", { ...opts, now: now + 1000 }).ok).toBe(true);
  });
});
