# Ledgerlark

Invoice and receipt extraction for finance teams: upload PDFs, photos or scans, review the extracted fields beside the original with every value highlighted at its source, approve, and export to CSV, XLSX or JSON. A developer API with scoped keys and signed webhooks, organisations with roles, and Stripe subscriptions with page quotas.

> Ledgerlark is a fictional product built as a portfolio project. All companies, people and documents in it are invented.

![Review screen: the invoice with highlighted source boxes beside the editable fields](docs/screenshots/review.png)

## Screenshots

|                                                                                   |                                                                    |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![Landing page](docs/screenshots/landing.png)                                     | ![Pricing](docs/screenshots/pricing.png)                           |
| ![Dashboard](docs/screenshots/dashboard.png)                                      | ![Documents list with bulk export](docs/screenshots/documents.png) |
| ![Review of a skewed, noisy scan read with OCR](docs/screenshots/review-scan.png) | ![API keys](docs/screenshots/api-keys.png)                         |
| ![Webhook endpoints and delivery log](docs/screenshots/webhooks.png)              | ![Simulated Stripe Checkout](docs/screenshots/checkout.png)        |
| ![Billing after upgrading](docs/screenshots/billing.png)                          |                                                                    |

## Features

**Pipeline**

- Upload PDF, PNG or JPG (type checked by magic bytes, size and page limits) from the dashboard or the API.
- Text from the PDF text layer (pdf.js) or OCR (tesseract.js, local wasm, automatic deskew) for images and scanned PDFs.
- Extraction into a strict Zod schema: vendor, invoice number, issue and due dates, currency, subtotal, tax, total, line items, VAT ID and IBAN, each with a confidence and the box it was read from.
- Extractors: **Claude** (structured outputs, default `claude-opus-5-5`), **OpenAI** (Responses API) or a **deterministic rule-based demo extractor** that needs no keys and is labelled as such.
- Validation: line items against the subtotal, subtotal + tax against the total, line arithmetic, tax rate, date sanity, IBAN checksum, VAT ID format.
- A durable in-process job queue with priorities, retries with backoff and crash recovery.

**Review**

- The page preview next to the form; focusing a field highlights its source, clicking a box focuses the field. Zoom, multi-page documents.
- Low-confidence values flagged, edits tracked, validation re-run on every keystroke.
- Keyboard shortcuts: `Alt+↓/↑` between fields, `Ctrl+S` save, `Ctrl+Enter` approve and open the next document, `?` for the list.
- Bulk export of selected or all approved documents: CSV (per document or per line item), two-sheet XLSX, JSON.

**Developers**

- API keys: shown once, stored as a keyed hash, scoped (`documents:read`, `documents:write`), revocable, rate limited.
- `POST /api/v1/documents`, `GET /api/v1/documents`, `GET /api/v1/documents/:id`; an OpenAPI 3.1 spec at `/api/v1/openapi.json` and a docs page at `/docs/api`.
- `document.processed`, `document.approved` and `document.failed` webhooks, HMAC-SHA256 signed, up to 6 delivery attempts (5 retries with backoff, about 43 minutes), with a delivery log, redelivery and test events. A local receiver (`npm run webhook:receiver`, port 3213) for trying it out.

**Accounts and billing**

- Better Auth: email + password with email confirmation, and magic links; in demo mode email goes to a dev mailbox page. API keys, webhooks and invitations need a confirmed address.
- Organisations with owners, admins and members, invitations by email, several workspaces per user.
- Plans Free / Pro / Business with monthly page quotas and a usage meter. Stripe Checkout, Customer Portal and a signature-verified webhook handler; a fake provider simulates Checkout and the Portal locally and sends correctly signed events through the same handler, in-process (the public webhook route only exists with real Stripe).

## Architecture

```mermaid
flowchart LR
  UI[Dashboard and review UI] --> APP
  API[API clients] -->|Bearer key| APP
  subgraph APP[Next.js 16 app]
    RH[Route handlers and server actions] --> Q[(Job queue in DB)]
    Q --> W[Worker]
    W --> T[pdf.js text / Tesseract OCR]
    T --> X[Extractor: Claude, OpenAI or rules]
    X --> V[Validation]
  end
  APP --> DB[(SQLite via Drizzle, Postgres-ready)]
  W -->|signed webhooks| HOOK[Customer endpoints]
  STRIPE[Stripe or fake provider] -->|signed events| RH
```

More: [architecture and security](docs/architecture.md), [extraction pipeline](docs/extraction.md), [billing](docs/billing.md), [moving to Postgres](docs/postgres.md).

**Stack:** Next.js 16.4 (App Router), React 19, TypeScript, Tailwind CSS 4, Drizzle ORM + SQLite (better-sqlite3), Better Auth, Zod 4, pdfjs-dist, tesseract.js, `@anthropic-ai/sdk`, `openai`, Stripe, ExcelJS, Vitest, Playwright + axe.

## Run locally

Requirements: Node 22.13+ (developed on Node 24).

```bash
npm ci
npm run dev            # http://localhost:3203
```

Sign up (any email; nothing is sent), then on the dashboard click **Load sample documents** to import the 12 bundled invoices and receipts. Or seed a ready-made account:

```bash
npm run seed           # demo@ledgerlark.test / demo-password-2026 (see .env.example)
```

To watch webhooks arrive, run the receiver in a second terminal and add `http://localhost:3213/webhooks` as an endpoint:

```bash
npm run webhook:receiver
```

A production server (`npm run build && npm run start`) refuses to start without `APP_URL` and `BETTER_AUTH_SECRET`, also on localhost; put both in `.env` first.

The SQLite database and uploads live in `.data/`, OCR language data is cached in `.cache/` (both gitignored). Delete `.data/` to start over.

## Demo mode and real providers

With an empty `.env` everything runs offline:

| Area       | Demo behaviour                                                                          | Real provider                                                       |
| ---------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Extraction | Rule-based extractor tuned to the bundled samples; each document shows "Demo extractor" | `ANTHROPIC_API_KEY` (Claude) or `OPENAI_API_KEY`                    |
| Billing    | Local checkout and portal pages; signed Stripe-style events                             | Stripe test keys and prices, see [docs/billing.md](docs/billing.md) |
| Email      | Stored and shown at `/dev/mailbox`                                                      | `EMAIL_PROVIDER=resend` + `RESEND_API_KEY`                          |
| OCR        | Always local (tesseract.js)                                                             | n/a                                                                 |

A banner in the app says which parts are simulated.

### Environment

| Variable                                                                                  | Default                      | Purpose                                                                  |
| ----------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------ |
| `APP_URL`                                                                                 | `http://localhost:3203`      | Public URL (links in emails, Stripe redirects); required in production   |
| `DATABASE_URL`                                                                            | `file:./.data/ledgerlark.db` | SQLite file ([Postgres](docs/postgres.md))                               |
| `DATA_DIR`                                                                                | `./.data`                    | Uploads and page renders                                                 |
| `BETTER_AUTH_SECRET`                                                                      | dev value                    | Session signing and key derivation; required in production               |
| `EXTRACTOR`                                                                               | `auto`                       | `auto`, `demo`, `anthropic` or `openai`                                  |
| `ANTHROPIC_API_KEY`                                                                       |                              | Enables Claude                                                           |
| `LLM_MODEL`                                                                               | `claude-opus-5-5`            | Use `claude-sonnet-5-5` or `claude-haiku-5-5` for lower cost and latency |
| `LLM_EFFORT`                                                                              | `medium`                     | `low` … `max`                                                            |
| `OPENAI_API_KEY`, `OPENAI_MODEL`                                                          | `gpt-5.5`                    | Optional OpenAI extractor                                                |
| `BILLING_PROVIDER`                                                                        | `fake`                       | `fake` or `stripe`                                                       |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_BUSINESS` |                              | Stripe test mode                                                         |
| `FAKE_STRIPE_WEBHOOK_SECRET`                                                              | derived from the auth secret | Signs the fake provider's in-process events (tests only)                 |
| `EMAIL_PROVIDER`                                                                          | `dev`                        | `dev` or `resend`                                                        |
| `RESEND_API_KEY`, `EMAIL_FROM`                                                            |                              | Real email                                                               |
| `AUTH_RATE_LIMIT`                                                                         | `on` in production           | Rate limits on sign-in, magic links and sign-up                          |
| `DEV_MAILBOX_PUBLIC`                                                                      | `false`                      | Expose `/dev/mailbox` on a production server (it shows sign-in links)    |
| `MAX_UPLOAD_MB`, `MAX_PAGES_PER_DOCUMENT`                                                 | `10`, `20`                   | Upload limits                                                            |
| `QUEUE_CONCURRENCY`, `QUEUE_POLL_MS`                                                      | `2`, `750`                   | Worker tuning                                                            |
| `WEBHOOK_ALLOW_PRIVATE_URLS`                                                              | `true` in dev                | Allow localhost/private webhook targets                                  |
| `OCR_CACHE_DIR`, `OCR_LANG_PATH`                                                          | `.cache/tesseract`           | OCR data                                                                 |

Scripts read a few more: `SEED_EMAIL` and `SEED_PASSWORD` for `npm run seed`, and `WEBHOOK_RECEIVER_PORT` (default `3213`) and `WEBHOOK_SECRET` (to verify signatures from the start; the e2e tests set it over HTTP instead) for `npm run webhook:receiver`.

## Tests

```bash
npm run lint
npm run typecheck
npm test                 # Vitest: unit + integration
npm run accuracy         # field-level accuracy of the extractor on samples/
npm run debug:layout -- samples/cafe-lumen-receipt.pdf   # the lines and columns the extractor sees
npx playwright install chromium   # once, or set PW_CHANNEL=chrome to use installed Chrome
npm run e2e              # builds, starts the app and the webhook receiver, runs Playwright
npm run screenshots      # regenerates docs/screenshots from an empty .data/screenshots
```

- **Unit:** validation, money and identifier parsing, layout and value location, the demo extractor on every sample (accuracy floor), quota, webhook signing, API-key hashing and rate limiting, Stripe event handling (signatures, idempotency, ordering, the fake provider), the Claude and OpenAI extractors with the network mocked, exports (CSV injection, XLSX), the queue, the URL policy, and SQLite/Postgres schema parity.
- **Integration:** route handlers against a temporary SQLite database: the public API (upload, processing, retrieval, pagination, 401/402/403/404/415), webhook delivery with a failing then succeeding receiver, the Stripe webhook route, and Better Auth sign-up, sign-in and magic link.
- **End to end (Playwright):** sign up → upload → review with keyboard → approve → CSV export; magic-link sign-in through the dev mailbox; an owner invites a colleague who signs up and joins as a member; upgrade through the simulated checkout and portal; API key → API upload → signed webhook verified by the local receiver; axe (serious and critical) on the landing, pricing, API docs, dashboard and review pages.

## Project layout

```
src/app            routes: marketing, auth, the app, simulated Stripe pages, API
src/components     UI: review workspace, preview with highlights, tables, forms
src/lib            shared types, validation, money, plans
src/server         pipeline, queue, documents, webhooks, billing, auth, db
scripts            sample generator, accuracy report, seed, webhook receiver, layout debugger
samples            12 fictional documents with ground-truth JSON
tests              unit, integration, e2e, screenshots
drizzle, drizzle-pg  SQL migrations for SQLite and Postgres
```

## License

MIT, see [LICENSE](LICENSE).
