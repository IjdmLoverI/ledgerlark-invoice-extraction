import path from "node:path";
import { z } from "zod";

const bool = (fallback: boolean) =>
  z
    .enum(["true", "false", "1", "0", "on", "off"])
    .optional()
    .transform((v) => (v === undefined ? fallback : ["true", "1", "on"].includes(v)));

const DEV_AUTH_SECRET = "dev-only-secret-change-me-dev-only-secret-change-me";
const DEV_FAKE_STRIPE_SECRET = "whsec_ledgerlark_demo_local_only";

function schema(isProd: boolean) {
  return z.object({
    APP_URL: z.url().default("http://localhost:3203"),
    DATABASE_URL: z.string().default("file:./.data/ledgerlark.db"),
    DATA_DIR: z.string().default("./.data"),
    BETTER_AUTH_SECRET: z.string().min(32).optional(),
    AUTH_RATE_LIMIT: bool(isProd),

    EMAIL_PROVIDER: z.enum(["dev", "resend"]).default("dev"),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default("Ledgerlark <no-reply@ledgerlark.test>"),
    DEV_MAILBOX_PUBLIC: bool(false),

    EXTRACTOR: z.enum(["auto", "demo", "anthropic", "openai"]).default("auto"),
    ANTHROPIC_API_KEY: z.string().optional(),
    LLM_MODEL: z.string().default("claude-opus-5-5"),
    LLM_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("medium"),
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_MODEL: z.string().default("gpt-5.5"),

    BILLING_PROVIDER: z.enum(["fake", "stripe"]).default("fake"),
    STRIPE_SECRET_KEY: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),
    STRIPE_PRICE_PRO: z.string().optional(),
    STRIPE_PRICE_BUSINESS: z.string().optional(),
    FAKE_STRIPE_WEBHOOK_SECRET: z.string().default(DEV_FAKE_STRIPE_SECRET),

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

function readEnv() {
  const isProd = process.env.NODE_ENV === "production";
  const raw = schema(isProd).parse(process.env);

  // Production builds still run the demo locally; only a real deployment must set a secret.
  const deployed = isProd && !raw.APP_URL.startsWith("http://localhost");
  if (deployed && !raw.BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET is required outside localhost");
  }

  const extractor =
    raw.EXTRACTOR !== "auto"
      ? raw.EXTRACTOR
      : raw.ANTHROPIC_API_KEY
        ? "anthropic"
        : raw.OPENAI_API_KEY
          ? "openai"
          : "demo";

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
    authSecret: raw.BETTER_AUTH_SECRET ?? DEV_AUTH_SECRET,
    authRateLimit: raw.AUTH_RATE_LIMIT,
    email: { provider: raw.EMAIL_PROVIDER, resendApiKey: raw.RESEND_API_KEY, from: raw.EMAIL_FROM },
    // The dev mailbox shows every sign-in link, so a deployed site only exposes it on purpose.
    devMailboxEnabled: raw.EMAIL_PROVIDER === "dev" && (!deployed || raw.DEV_MAILBOX_PUBLIC),
    extractor,
    anthropic: { apiKey: raw.ANTHROPIC_API_KEY, model: raw.LLM_MODEL, effort: raw.LLM_EFFORT },
    openai: { apiKey: raw.OPENAI_API_KEY, model: raw.OPENAI_MODEL },
    billing: {
      provider: raw.BILLING_PROVIDER,
      stripeSecretKey: raw.STRIPE_SECRET_KEY,
      webhookSecret: raw.BILLING_PROVIDER === "stripe" ? raw.STRIPE_WEBHOOK_SECRET! : raw.FAKE_STRIPE_WEBHOOK_SECRET,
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
