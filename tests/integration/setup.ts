import { afterAll } from "vitest";
import { resetRateLimits } from "@/server/api/rate-limit";
import { resetEnv } from "@/server/env";
import { terminateOcr } from "@/server/pipeline/text/ocr";
import { registerJobs } from "@/server/worker";

// Route handlers run against a temp SQLite file (see tests/support/db.ts) with demo providers.
Object.assign(process.env, {
  APP_URL: "http://localhost:3203",
  EXTRACTOR: "demo",
  BILLING_PROVIDER: "fake",
  EMAIL_PROVIDER: "dev",
  WEBHOOK_ALLOW_PRIVATE_URLS: "true",
  AUTH_RATE_LIMIT: "off",
});
resetEnv();
resetRateLimits();
registerJobs();

afterAll(async () => {
  await terminateOcr();
});
