import { defineConfig, devices } from "@playwright/test";
import { webServers } from "./playwright.config";

/** `npm run screenshots` regenerates docs/screenshots/*.png from a fresh demo workspace. */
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
  webServer: webServers,
});
