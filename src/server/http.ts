import { env } from "@/server/env";

/** Rejects cross-site POSTs to cookie-authenticated routes. */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") !== "cross-site";
  return origin === env().appUrl || origin === new URL(request.url).origin;
}

export function contentDisposition(kind: "inline" | "attachment", filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * A post-sign-in destination limited to this app. Parsed the way browsers parse it, so
 * `/\evil.example` and `/<tab>/evil.example`, which become `//evil.example`, are refused.
 */
export function safeRedirectPath(value: unknown, appUrl: string, fallback = "/app"): string {
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  try {
    const base = new URL(appUrl);
    const url = new URL(value, base);
    return url.origin === base.origin ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch {
    return fallback;
  }
}
