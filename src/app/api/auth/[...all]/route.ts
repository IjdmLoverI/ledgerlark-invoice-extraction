import { toNextJsHandler } from "better-auth/next-js";
import { apiError } from "@/server/api/errors";
import { auth } from "@/server/auth/auth";
import { env } from "@/server/env";

/**
 * The app calls Better Auth in-process, from server actions with their own limits. Over HTTP only the links
 * in its emails are needed, and the page they end on when something is wrong with them.
 */
const EMAIL_LINKS = new Set(["/api/auth/verify-email", "/api/auth/magic-link/verify", "/api/auth/error"]);

const notFound = () => apiError(404, "not_found", "There is nothing here.");

export async function GET(request: Request) {
  if (env().demoMode || !EMAIL_LINKS.has(new URL(request.url).pathname)) return notFound();
  return toNextJsHandler(auth()).GET(request);
}

export async function POST() {
  return notFound();
}
