# Running and configuring Ledgerlark

There are three ways to run the same code.

| How                                 | For                       | What is real                                                                                      |
| ----------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------- |
| `docker compose up`                 | Trying it, a public demo  | OCR, review, checks, exports, API. No accounts or email. See [demo hosting](demo-hosting.md)      |
| `npm run dev`                       | Development, full product | The same, plus sign-up, sign-in links and invitations through a local mailbox, a simulated Stripe |
| `npm run build` and `npm run start` | Production                | Whatever you configure below: Claude or OpenAI, Stripe, Resend                                    |

## Without Docker

Node 22.13 or newer (developed on Node 24).

```bash
npm ci
npm run dev            # http://localhost:3203
```

Sign up with any email (nothing is sent; messages appear at `/dev/mailbox`), then click **Load sample documents**. Or create a ready account:

```bash
npm run seed           # demo@ledgerlark.test / demo-password-2026, see .env.example
```

To watch webhooks arrive, start `npm run webhook:receiver` in a second terminal and add `http://localhost:3213/webhooks` as an endpoint.

A production server refuses to start without `APP_URL` and `BETTER_AUTH_SECRET`, also on localhost. The database and uploads live in `.data/`; delete it to start over. OCR language data is cached in `.cache/`.

## Real providers

With an empty `.env` everything runs offline. A banner in the app says which parts are simulated.

| Area       | Without keys                                                                            | Real provider                                          |
| ---------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Extraction | Rule-based extractor tuned to the bundled samples; each document shows "Demo extractor" | `ANTHROPIC_API_KEY` (Claude) or `OPENAI_API_KEY`       |
| Billing    | Local checkout and portal pages; signed Stripe-style events                             | Stripe test keys and prices, see [billing](billing.md) |
| Email      | Stored and shown at `/dev/mailbox`                                                      | `EMAIL_PROVIDER=resend` and `RESEND_API_KEY`           |
| OCR        | Always local (tesseract.js)                                                             | n/a                                                    |

## Environment

| Variable                                                                                  | Default                      | Purpose                                                                                                                                |
| ----------------------------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_URL`                                                                                 | `http://localhost:3203`      | Public URL (links in emails, Stripe redirects); required in production                                                                 |
| `DEMO_MODE`                                                                               | `false`                      | Public demo: private sample workspaces, no accounts, no paid providers even if keys are set                                            |
| `DEMO_TTL_HOURS`                                                                          | `24`                         | How long a demo workspace lives                                                                                                        |
| `DATABASE_URL`                                                                            | `file:./.data/ledgerlark.db` | SQLite file ([Postgres](postgres.md))                                                                                                  |
| `DATA_DIR`                                                                                | `./.data`                    | Uploads and page renders                                                                                                               |
| `BETTER_AUTH_SECRET`                                                                      | dev value                    | Session signing and key derivation; required in production, random per start in demo mode                                              |
| `EXTRACTOR`                                                                               | `auto`                       | `auto`, `demo`, `anthropic` or `openai`                                                                                                |
| `ANTHROPIC_API_KEY`                                                                       |                              | Enables Claude                                                                                                                         |
| `LLM_MODEL`                                                                               | `claude-opus-5-5`            | Any current Claude model, see [model choice](extraction.md#3-extractors-srcserverpipelineextract)                                      |
| `LLM_EFFORT`                                                                              | `medium`                     | `low` … `max`, for Claude and for OpenAI models that reason (`max` only where the model has it)                                        |
| `LLM_PRICE_INPUT`, `LLM_PRICE_OUTPUT`                                                     |                              | USD per million tokens of the configured model; adds a cost estimate to the log and to `npm run accuracy`                              |
| `OPENAI_API_KEY`, `OPENAI_MODEL`                                                          | `gpt-5.5`                    | Optional OpenAI extractor                                                                                                              |
| `BILLING_PROVIDER`                                                                        | `fake`                       | `fake` or `stripe`                                                                                                                     |
| `ALLOW_FAKE_BILLING`                                                                      | `false`                      | A production server with a paid model refuses to start on `fake` billing, which gives everyone a free paid plan, unless this is `true` |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_BUSINESS` |                              | Stripe test mode                                                                                                                       |
| `FAKE_STRIPE_WEBHOOK_SECRET`                                                              | derived from the auth secret | Signs the fake provider's in-process events (tests only)                                                                               |
| `EMAIL_PROVIDER`                                                                          | `dev`                        | `dev` or `resend`                                                                                                                      |
| `RESEND_API_KEY`, `EMAIL_FROM`                                                            |                              | Real email                                                                                                                             |
| `AUTH_RATE_LIMIT`                                                                         | `on` in production           | Rate limits on sign-in, magic links, sign-up, demo workspaces and demo uploads                                                         |
| `TRUSTED_PROXY_HOPS`                                                                      | `1`                          | Proxies in front of the app; the client address for rate limits is that many hops from the right                                       |
| `DEV_MAILBOX_PUBLIC`                                                                      | `false`                      | Expose `/dev/mailbox` on a production server (it shows sign-in links)                                                                  |
| `MAX_UPLOAD_MB`, `MAX_PAGES_PER_DOCUMENT`                                                 | `10`, `20`                   | Upload limits (5 and 5 in `docker-compose.yml`)                                                                                        |
| `QUEUE_CONCURRENCY`, `QUEUE_POLL_MS`                                                      | `2`, `750`                   | Worker tuning                                                                                                                          |
| `WEBHOOK_ALLOW_PRIVATE_URLS`                                                              | `true` in dev                | Allow localhost/private webhook targets                                                                                                |
| `OCR_CACHE_DIR`, `OCR_LANG_PATH`                                                          | `.cache/tesseract`           | OCR data                                                                                                                               |

Scripts read a few more: `SEED_EMAIL` and `SEED_PASSWORD` for `npm run seed` (the password is required anywhere but on localhost), `WEBHOOK_RECEIVER_PORT` (default `3213`) and `WEBHOOK_SECRET` for `npm run webhook:receiver`.

## Tests and tools

```bash
npm run lint && npm run format:check && npm run typecheck
npm test                 # Vitest: unit and integration
npx playwright install chromium   # once, or set PW_CHANNEL=chrome to use installed Chrome
npm run e2e              # builds, starts the app, a demo server and the webhook receiver, runs Playwright
npm run accuracy         # accuracy by field and by confidence, time and tokens, on samples/
npm run debug:layout -- samples/cafe-lumen-receipt.pdf   # the lines and columns the extractor sees
npm run screenshots      # regenerates docs/screenshots
```

- **Unit:** validation, money and identifier parsing, layout and value location, the demo extractor on every field of every sample, quota, webhook signing, API-key hashing and rate limiting, Stripe event handling, the Claude and OpenAI extractors with the network mocked, exports, the queue, the URL policy, and SQLite/Postgres schema parity.
- **Integration:** the public API, webhook delivery with a failing then succeeding receiver, the Stripe webhook route, sign-up, sign-in and magic link, demo workspaces (private copies, clean-up, limits) and the health check, all on a temporary SQLite database.
- **End to end:** sign up, upload, review with the keyboard, approve, CSV export; magic link; invitations; the simulated checkout and portal; API upload and a signed webhook; the public demo from landing page to Excel file, on a desktop and at 390 px; axe on the main pages.
