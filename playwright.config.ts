import { defineConfig, devices } from "@playwright/test";

const port = 3203;
const baseURL = `http://localhost:${port}`;
/** Set to test a demo that is already running, such as the Docker container, instead of starting one. */
const runningDemo = process.env.E2E_DEMO_URL;
export const demoURL = runningDemo ?? "http://localhost:3204";

/** The app runs as a production build against its own SQLite file, in demo mode. */
export const serverEnv = {
  APP_URL: baseURL,
  // `next start` is a production server: it needs a real secret, and the dev mailbox only opens on purpose.
  BETTER_AUTH_SECRET: "e2e-only-secret-not-used-anywhere-else-2026",
  DEV_MAILBOX_PUBLIC: "true",
  DATABASE_URL: "file:./.data/e2e/ledgerlark.db",
  DATA_DIR: "./.data/e2e",
  EXTRACTOR: "demo",
  BILLING_PROVIDER: "fake",
  EMAIL_PROVIDER: "dev",
  AUTH_RATE_LIMIT: "off",
  WEBHOOK_ALLOW_PRIVATE_URLS: "true",
  QUEUE_POLL_MS: "300",
};

export const startCommand = process.env.E2E_SKIP_BUILD ? "npm run start" : "npm run build && npm run start";

export const webhookReceiver = {
  command: "npm run webhook:receiver",
  url: "http://localhost:3213/health",
  reuseExistingServer: !process.env.CI,
  timeout: 60_000,
};

/** The same build as a public demo: no secret and no keys, only the flag. Starts after the app above has built. */
export const demoServer = {
  command: "npm run demo:template && npx next start -p 3204",
  url: `${demoURL}/healthz`,
  env: {
    APP_URL: demoURL,
    DEMO_MODE: "true",
    DATABASE_URL: "file:./.data/e2e-demo/ledgerlark.db",
    DATA_DIR: "./.data/e2e-demo",
    AUTH_RATE_LIMIT: "off",
  },
  reuseExistingServer: !process.env.CI,
  timeout: 180_000,
};

export const webServers = [
  {
    command: startCommand,
    url: baseURL,
    env: serverEnv,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
  demoServer,
  webhookReceiver,
];

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  projects: [
    {
      name: "desktop",
      testIgnore: "demo.spec.ts",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "demo",
      testMatch: "demo.spec.ts",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, baseURL: demoURL },
    },
  ],
  webServer: runningDemo ? [] : webServers,
});
