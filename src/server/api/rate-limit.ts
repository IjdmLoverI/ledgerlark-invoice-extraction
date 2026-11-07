/** In-memory token bucket per API key. One process only; use Redis or similar when scaling out. */
type Bucket = { tokens: number; updatedAt: number };

const buckets = new Map<string, Bucket>();

export function takeToken(
  key: string,
  { capacity = 120, refillPerSecond = 2, now = Date.now() } = {},
): { ok: boolean; retryAfter: number } {
  const bucket = buckets.get(key) ?? { tokens: capacity, updatedAt: now };
  const elapsed = (now - bucket.updatedAt) / 1000;
  bucket.tokens = Math.min(capacity, bucket.tokens + elapsed * refillPerSecond);
  bucket.updatedAt = now;
  if (bucket.tokens < 1) {
    buckets.set(key, bucket);
    return { ok: false, retryAfter: Math.ceil((1 - bucket.tokens) / refillPerSecond) };
  }
  bucket.tokens -= 1;
  buckets.set(key, bucket);
  return { ok: true, retryAfter: 0 };
}

export function resetRateLimits(): void {
  buckets.clear();
}
