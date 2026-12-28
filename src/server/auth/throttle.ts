import { isIPv6 } from "node:net";
import { takeToken } from "@/server/api/rate-limit";
import { env } from "@/server/env";

type Rule = { capacity: number; perSeconds: number };

/**
 * Limits for the sign-in, magic-link and sign-up server actions, and for a public demo. They call Better Auth's
 * API in-process, which skips its HTTP rate limiter, so the actions apply their own: per
 * client address, and per email address so rotating addresses does not help against one
 * account or one inbox.
 */
const RULES: Record<string, { ip: Rule; email?: Rule; everyone?: Rule }> = {
  "sign-in": { ip: { capacity: 10, perSeconds: 60 }, email: { capacity: 5, perSeconds: 300 } },
  "magic-link": { ip: { capacity: 5, perSeconds: 60 }, email: { capacity: 3, perSeconds: 600 } },
  "sign-up": { ip: { capacity: 5, perSeconds: 600 } },
  // Past a fixed number of workspaces the oldest are deleted, so one crowd must not push everybody else out.
  "demo-workspace": { ip: { capacity: 10, perSeconds: 600 }, everyone: { capacity: 100, perSeconds: 3600 } },
  "demo-upload": { ip: { capacity: 20, perSeconds: 3600 } },
  "verification-email": { ip: { capacity: 5, perSeconds: 600 }, email: { capacity: 3, perSeconds: 600 } },
};

export type ThrottledAuthAction =
  "sign-in" | "magic-link" | "sign-up" | "verification-email" | "demo-workspace" | "demo-upload";

/**
 * The hop the outermost trusted proxy added; without a proxy, Next fills the header from the
 * socket. Behind two proxies (a CDN and a load balancer) the last hop is the CDN, the same for
 * everyone, so TRUSTED_PROXY_HOPS says how many entries from the right to look.
 */
export function clientAddress(headers: Headers, trustedHops = env().proxyHops): string {
  const hops = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops.at(-Math.min(trustedHops, Math.max(1, hops.length))) ?? headers.get("x-real-ip")?.trim() ?? "unknown";
}

/** One IPv6 customer gets a /64 or more, so its addresses count as one. IPv4 addresses stay as they are. */
export function network(address: string): string {
  if (!isIPv6(address)) return address;
  if (address.includes(".")) return address.slice(address.lastIndexOf(":") + 1);
  const [head = "", tail] = address.toLowerCase().split("%")[0]!.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const after = tail ? tail.split(":") : [];
    while (groups.length + after.length < 8) groups.push("0");
    groups.push(...after);
  }
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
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

  const byAddress = take(`ip:${network(address)}`, rules.ip);
  if (!byAddress.ok) return byAddress.retryAfter;
  if (email && rules.email) {
    const byEmail = take(`email:${email.toLowerCase()}`, rules.email);
    if (!byEmail.ok) return byEmail.retryAfter;
  }
  if (rules.everyone) {
    const byEveryone = take("everyone", rules.everyone);
    if (!byEveryone.ok) return byEveryone.retryAfter;
  }
  return 0;
}

/** A message when this visitor of a public demo has uploaded enough for now, otherwise null. */
export function demoUploadLimit(headers: Headers): string | null {
  if (!env().demoMode) return null;
  const wait = throttleAuth("demo-upload", { address: clientAddress(headers) });
  return wait > 0
    ? `The demo takes a limited number of uploads. Try again in ${Math.ceil(wait / 60)} min, or use the samples.`
    : null;
}

export function tooManyAttempts(seconds: number): string {
  return `Too many attempts. Try again in ${seconds} second${seconds === 1 ? "" : "s"}.`;
}
