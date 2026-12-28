import { createHmac, randomBytes } from "node:crypto";
import path from "node:path";
import { z } from "zod";

const bool = (fallback: boolean) =>
  z
    .enum(["true", "false", "1", "0", "on", "off"])
    .optional()
    .transform((v) => (v === undefined ? fallback : ["true", "1", "on"].includes(v)));

const DEV_AUTH_SECRET = "dev-only-secret-change-me-dev-only-secret-change-me";

function schema(isProd: boolean) {
  return z.object({
    APP_URL: z.url().default("http://localhost:3203"),
    DATABASE_URL: z.string().default("file:./.data/ledgerlark.db"),
    DATA_DIR: z.string().default("./.data"),
    BETTER_AUTH_SECRET: z.string().min(32).optional(),
    AUTH_RATE_LIMIT: bool(isProd),
    TRUSTED_PROXY_HOPS: z.coerce.number().int().min(1).max(5).default(1),

    DEMO_MODE: bool(false),
    DEMO_TTL_HOURS: z.coerce.number().min(1).max(168).default(24),

    EMAIL_PROVIDER: z.enum(["dev", "resend"]).default("dev"),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default("Ledgerlark <no-reply@ledgerlark.test>"),
    DEV_MAILBOX_PUBLIC: bool(false),

    EXTRACTOR: z.enum(["auto", "demo", "anthropic", "openai"]).default("auto"),
    ANTHROPIC_API_KEY: z.string().optional(),
    LLM_MODEL: z.string().default("claude-opus-5-5"),
    LLM_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("medium"),
    LLM_PRICE_INPUT: z.coerce.number().positive().optional(),
    LLM_PRICE_OUTPUT: z.coerce.number().positive().optional(),
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_MODEL: z.string().default("gpt-5.5"),

    BILLING_PROVIDER: z.enum(["fake", "stripe"]).default("fake"),
    ALLOW_FAKE_BILLING: bool(false),
    STRIPE_SECRET_KEY: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),
    STRIPE_PRICE_PRO: z.string().optional(),
    STRIPE_PRICE_BUSINESS: z.string().optional(),
    FAKE_STRIPE_WEBHOOK_SECRET: z.string().min(16).optional(),

    WEBHOOK_ALLOW_PRIVATE_URLS: bool(!isProd),
    QUEUE_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
    QUEUE_POLL_MS: z.coerce.number().int().min(50).default(750),
    MAX_UPLOAD_MB: z.coerce.number().min(1).max(50).default(10),
    MAX_PAGES_PER_DOCUMENT: z.coerce.number().int().min(1).max(200).default(20),
    OCR_LANG_PATH: z.string().optional(),
    OCR_CACHE_DIR: z.string().default("./.cache/tesseract"),
  });
}

export type Env = ReturnType<typeof readEnv>;

/** The simulated provider signs its own events; the key is per deployment, never a published constant. */
function fakeBillingSecret(authSecret: string): string {
  return `whsec_${createHmac("sha256", authSecret).update("ledgerlark:fake-billing-events").digest("hex").slice(0, 40)}`;
}

/** What a public demo must never do, whatever else is configured: call a paid API, charge a card or send email. */
const DEMO_OVERRIDES = { EXTRACTOR: "demo", BILLING_PROVIDER: "fake", EMAIL_PROVIDER: "dev" } as const;

function readEnv() {
  const isProd = process.env.NODE_ENV === "production";
  // `KEY=` lines copied from .env.example arrive as empty strings; treat them as unset.
  const source = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== ""));
  const parsed = schema(isProd).parse(source);
  const raw = parsed.DEMO_MODE ? { ...parsed, ...DEMO_OVERRIDES } : parsed;
  const demoMode = parsed.DEMO_MODE;

  // `next build` evaluates modules without the runtime configuration; the server checks it when it starts.
  const building = process.env.NEXT_PHASE === "phase-production-build";
  if (isProd && !building) {
    if (!source.APP_URL) throw new Error("APP_URL is required in production (the public URL of the app)");
    if (demoMode && !raw.BETTER_AUTH_SECRET) {
      // A demo starts without any configuration. Kept in process.env so every server bundle reads the same value;
      // a restart signs visitors out unless a secret is set.
      raw.BETTER_AUTH_SECRET = process.env.BETTER_AUTH_SECRET = randomBytes(36).toString("base64");
    }
    if (!raw.BETTER_AUTH_SECRET || raw.BETTER_AUTH_SECRET === DEV_AUTH_SECRET) {
      throw new Error("BETTER_AUTH_SECRET is required in production; generate one with `openssl rand -base64 48`");
    }
  }
  const authSecret = raw.BETTER_AUTH_SECRET ?? DEV_AUTH_SECRET;

  const extractor =
    raw.EXTRACTOR !== "auto"
      ? raw.EXTRACTOR
      : raw.ANTHROPIC_API_KEY
        ? "anthropic"
        : raw.OPENAI_API_KEY
          ? "openai"
          : "demo";
  if (isProd && !building && extractor !== "demo" && raw.BILLING_PROVIDER === "fake" && !raw.ALLOW_FAKE_BILLING) {
    throw new Error(
      "BILLING_PROVIDER=fake gives every user a free paid plan, and extraction runs on your API key. " +
        "Set up Stripe, or set ALLOW_FAKE_BILLING=true if only people you trust can sign up.",
    );
  }

  if (raw.BILLING_PROVIDER === "stripe") {
    for (const name of [
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "STRIPE_PRICE_PRO",
      "STRIPE_PRICE_BUSINESS",
    ] as const) {
      if (!raw[name]) throw new Error(`${name} is required when BILLING_PROVIDER=stripe`);
    }
    if (
      raw.STRIPE_SECRET_KEY &&
      !raw.STRIPE_SECRET_KEY.startsWith("sk_test_") &&
      !raw.STRIPE_SECRET_KEY.startsWith("rk_test_")
    ) {
      console.warn("[billing] STRIPE_SECRET_KEY is not a test key; make sure this is intended.");
    }
  }

  const dataDir = path.resolve(raw.DATA_DIR);
  return {
    isProd,
    appUrl: raw.APP_URL.replace(/\/$/, ""),
    databaseUrl: raw.DATABASE_URL,
    dataDir,
    uploadsDir: path.join(dataDir, "uploads"),
    authSecret,
    authRateLimit: raw.AUTH_RATE_LIMIT,
    proxyHops: raw.TRUSTED_PROXY_HOPS,
    demoMode,
    demoTtlHours: raw.DEMO_TTL_HOURS,
    email: { provider: raw.EMAIL_PROVIDER, resendApiKey: raw.RESEND_API_KEY, from: raw.EMAIL_FROM },
    // The dev mailbox shows every sign-in link, so a production server only exposes it on purpose,
    // and a public demo, where strangers share the server, never does.
    devMailboxEnabled: raw.EMAIL_PROVIDER === "dev" && !demoMode && (!isProd || raw.DEV_MAILBOX_PUBLIC),
    extractor,
    anthropic: { apiKey: raw.ANTHROPIC_API_KEY, model: raw.LLM_MODEL, effort: raw.LLM_EFFORT },
    openai: { apiKey: raw.OPENAI_API_KEY, model: raw.OPENAI_MODEL },
    /** USD per million tokens of the configured model. No prices are built in, because they change. */
    llmPrices:
      raw.LLM_PRICE_INPUT && raw.LLM_PRICE_OUTPUT ? { input: raw.LLM_PRICE_INPUT, output: raw.LLM_PRICE_OUTPUT } : null,
    billing: {
      provider: raw.BILLING_PROVIDER,
      stripeSecretKey: raw.STRIPE_SECRET_KEY,
      webhookSecret:
        raw.BILLING_PROVIDER === "stripe"
          ? raw.STRIPE_WEBHOOK_SECRET!
          : (raw.FAKE_STRIPE_WEBHOOK_SECRET ?? fakeBillingSecret(authSecret)),
      prices: {
        pro: raw.BILLING_PROVIDER === "stripe" ? raw.STRIPE_PRICE_PRO! : "price_fake_pro",
        business: raw.BILLING_PROVIDER === "stripe" ? raw.STRIPE_PRICE_BUSINESS! : "price_fake_business",
      },
    },
    webhookAllowPrivateUrls: raw.WEBHOOK_ALLOW_PRIVATE_URLS,
    queue: { concurrency: raw.QUEUE_CONCURRENCY, pollMs: raw.QUEUE_POLL_MS },
    limits: { maxUploadBytes: Math.round(raw.MAX_UPLOAD_MB * 1024 * 1024), maxPages: raw.MAX_PAGES_PER_DOCUMENT },
    ocr: {
      langPath: raw.OCR_LANG_PATH ?? path.resolve("node_modules/@tesseract.js-data/eng/4.0.0_best_int"),
      cacheDir: path.resolve(raw.OCR_CACHE_DIR),
    },
  } as const;
}

let cached: Env | null = null;

export function env(): Env {
  cached ??= readEnv();
  return cached;
}

/** Tests change process.env between cases; this drops the memoised copy. */
export function resetEnv(): void {
  cached = null;
}

export type DemoFlags = { extractor: boolean; billing: boolean; email: boolean };

export function demoFlags(): DemoFlags {
  const e = env();
  return {
    extractor: e.extractor === "demo",
    billing: e.billing.provider === "fake",
    email: e.email.provider === "dev",
  };
}
