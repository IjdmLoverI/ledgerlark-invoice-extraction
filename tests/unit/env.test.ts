import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { env, resetEnv } from "@/server/env";

const KEYS = [
  "NODE_ENV",
  "NEXT_PHASE",
  "APP_URL",
  "BETTER_AUTH_SECRET",
  "DEV_MAILBOX_PUBLIC",
  "EMAIL_PROVIDER",
  "BILLING_PROVIDER",
  "FAKE_STRIPE_WEBHOOK_SECRET",
  "DEMO_MODE",
  "EXTRACTOR",
  "ANTHROPIC_API_KEY",
  "ALLOW_FAKE_BILLING",
] as const;
const SECRET = "a-real-deployment-secret-of-at-least-32-characters";

// Next types NODE_ENV as read-only; these tests switch it on purpose.
const vars = process.env as Record<string, string | undefined>;
let saved: Record<string, string | undefined> = {};

function setEnv(values: Partial<Record<(typeof KEYS)[number], string>>) {
  for (const key of KEYS) delete vars[key];
  Object.assign(vars, values);
  resetEnv();
}

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((key) => [key, vars[key]]));
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete vars[key];
    else vars[key] = value;
  }
  resetEnv();
});

describe("production configuration", () => {
  it("refuses to start without an explicit APP_URL, even when it would default to localhost", () => {
    setEnv({ NODE_ENV: "production", BETTER_AUTH_SECRET: SECRET });
    expect(() => env()).toThrow(/APP_URL is required/);
  });

  it("refuses to start without a real auth secret", () => {
    setEnv({ NODE_ENV: "production", APP_URL: "http://localhost:3203" });
    expect(() => env()).toThrow(/BETTER_AUTH_SECRET is required/);
    setEnv({
      NODE_ENV: "production",
      APP_URL: "https://ledgerlark.example",
      BETTER_AUTH_SECRET: "dev-only-secret-change-me-dev-only-secret-change-me",
    });
    expect(() => env()).toThrow(/BETTER_AUTH_SECRET is required/);
  });

  it("keeps the dev mailbox closed in production unless it is made public on purpose", () => {
    setEnv({ NODE_ENV: "production", APP_URL: "http://localhost:3203", BETTER_AUTH_SECRET: SECRET });
    expect(env().devMailboxEnabled).toBe(false);
    setEnv({
      NODE_ENV: "production",
      APP_URL: "http://localhost:3203",
      BETTER_AUTH_SECRET: SECRET,
      DEV_MAILBOX_PUBLIC: "true",
    });
    expect(env().devMailboxEnabled).toBe(true);
  });

  it("refuses to give away paid plans on a server that pays for a model", () => {
    const paid = {
      NODE_ENV: "production",
      APP_URL: "https://ledgerlark.example",
      BETTER_AUTH_SECRET: SECRET,
      ANTHROPIC_API_KEY: "test-key-never-used",
    };
    setEnv(paid);
    expect(() => env()).toThrow(/ALLOW_FAKE_BILLING/);
    setEnv({ ...paid, ALLOW_FAKE_BILLING: "true" });
    expect(env().extractor).toBe("anthropic");
    setEnv({ ...paid, DEMO_MODE: "true" });
    expect(env().extractor).toBe("demo");
  });

  it("starts a demo without a secret, on a random one that every server bundle shares", () => {
    setEnv({ NODE_ENV: "production", APP_URL: "http://localhost:3203", DEMO_MODE: "true" });
    const secret = env().authSecret;
    expect(secret.length).toBeGreaterThanOrEqual(32);
    resetEnv();
    expect(env().authSecret).toBe(secret);
  });

  it("does not demand runtime secrets while `next build` evaluates modules", () => {
    setEnv({ NODE_ENV: "production", NEXT_PHASE: "phase-production-build" });
    expect(() => env()).not.toThrow();
  });
});

describe("development configuration", () => {
  it("opens the dev mailbox and treats empty values from a copied .env.example as unset", () => {
    setEnv({ NODE_ENV: "development", BETTER_AUTH_SECRET: "", APP_URL: "" });
    expect(env().devMailboxEnabled).toBe(true);
    expect(env().appUrl).toBe("http://localhost:3203");
  });

  it("derives the fake billing signing secret from the auth secret instead of a published constant", () => {
    setEnv({ NODE_ENV: "development", BETTER_AUTH_SECRET: SECRET });
    const first = env().billing.webhookSecret;
    expect(first).toMatch(/^whsec_[0-9a-f]{40}$/);
    expect(first).not.toContain("demo");
    setEnv({ NODE_ENV: "development", BETTER_AUTH_SECRET: `${SECRET}-rotated` });
    expect(env().billing.webhookSecret).not.toBe(first);
  });
});
