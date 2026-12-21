import { defineConfig, devices } from "@playwright/test";
import { demoServer, serverEnv, startCommand, webhookReceiver } from "./playwright.config";

const DATA_DIR = "./.data/screenshots";
/** Empties the screenshot data directory, so the run's fixed account can be created every time. */
const reset = `node -e "process.getBuiltinModule('node:fs').rmSync('${DATA_DIR}', { recursive: true, force: true })"`;

/** `npm run screenshots` regenerates docs/screenshots/*.png from the demo and a fresh local account. */
export default defineConfig({
  testDir: "./tests/screenshots",
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 60_000 },
  reporter: "list",
  use: {
    baseURL: "http://localhost:3203",
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  webServer: [
    {
      command: `${reset} && ${startCommand}`,
      url: "http://localhost:3203",
      env: { ...serverEnv, DATABASE_URL: `file:${DATA_DIR}/ledgerlark.db`, DATA_DIR },
      // A running server would bring its own database; this run needs the empty one above.
      reuseExistingServer: false,
      timeout: 300_000,
    },
    demoServer,
    webhookReceiver,
  ],
});
