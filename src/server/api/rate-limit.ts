/** In-memory token buckets. One process only; use Redis or similar when scaling out. */
type Bucket = { tokens: number; updatedAt: number };

const buckets = new Map<string, Bucket>();

// Keys include client-chosen values (addresses, emails), so idle buckets are dropped to bound memory.
const MAX_BUCKETS = 50_000;
const IDLE_MS = 60 * 60_000;

function prune(now: number): void {
  for (const [key, bucket] of buckets) {
    if (now - bucket.updatedAt > IDLE_MS) buckets.delete(key);
  }
}

export function takeToken(
  key: string,
  { capacity = 120, refillPerSecond = 2, now = Date.now() } = {},
): { ok: boolean; retryAfter: number } {
  if (buckets.size >= MAX_BUCKETS && !buckets.has(key)) prune(now);
  const bucket = buckets.get(key) ?? { tokens: capacity, updatedAt: now };
  const elapsed = Math.max(0, now - bucket.updatedAt) / 1000;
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
