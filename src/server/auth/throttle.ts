import { takeToken } from "@/server/api/rate-limit";
import { env } from "@/server/env";

type Rule = { capacity: number; perSeconds: number };

/**
 * Limits for the sign-in, magic-link and sign-up server actions. They call Better Auth's
 * API in-process, which skips its HTTP rate limiter, so the actions apply their own: per
 * client address, and per email address so rotating addresses does not help against one
 * account or one inbox.
 */
const RULES: Record<string, { ip: Rule; email?: Rule }> = {
  "sign-in": { ip: { capacity: 10, perSeconds: 60 }, email: { capacity: 5, perSeconds: 300 } },
  "magic-link": { ip: { capacity: 5, perSeconds: 60 }, email: { capacity: 3, perSeconds: 600 } },
  "sign-up": { ip: { capacity: 5, perSeconds: 600 } },
  "verification-email": { ip: { capacity: 5, perSeconds: 600 }, email: { capacity: 3, perSeconds: 600 } },
};

export type ThrottledAuthAction = "sign-in" | "magic-link" | "sign-up" | "verification-email";

/** The hop the nearest proxy added; without a proxy, Next fills the header from the socket. */
export function clientAddress(headers: Headers): string {
  const hops = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops.at(-1) ?? headers.get("x-real-ip")?.trim() ?? "unknown";
}

/** Seconds to wait before trying again, or 0 when the attempt may go ahead. */
export function throttleAuth(
  action: ThrottledAuthAction,
  { address, email }: { address: string; email?: string },
  now = Date.now(),
): number {
  if (!env().authRateLimit) return 0;
  const rules = RULES[action]!;
  const take = (key: string, rule: Rule) =>
    takeToken(`auth:${action}:${key}`, {
      capacity: rule.capacity,
      refillPerSecond: rule.capacity / rule.perSeconds,
      now,
    });

  const byAddress = take(`ip:${address}`, rules.ip);
  if (!byAddress.ok) return byAddress.retryAfter;
  if (email && rules.email) {
    const byEmail = take(`email:${email.toLowerCase()}`, rules.email);
    if (!byEmail.ok) return byEmail.retryAfter;
  }
  return 0;
}

export function tooManyAttempts(seconds: number): string {
  return `Too many attempts. Try again in ${seconds} second${seconds === 1 ? "" : "s"}.`;
}
