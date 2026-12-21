import { toNextJsHandler } from "better-auth/next-js";
import { apiError } from "@/server/api/errors";
import { auth } from "@/server/auth/auth";
import { env } from "@/server/env";

/** The app signs people in through server actions. A public demo closes the rest: sign-up, email links, profile. */
function closedInDemo() {
  return env().demoMode ? apiError(404, "not_found", "Not available in the demo.") : null;
}

export async function GET(request: Request) {
  return closedInDemo() ?? toNextJsHandler(auth()).GET(request);
}

export async function POST(request: Request) {
  return closedInDemo() ?? toNextJsHandler(auth()).POST(request);
}
