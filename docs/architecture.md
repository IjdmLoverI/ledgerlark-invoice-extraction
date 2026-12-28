# Architecture

Ledgerlark is one Next.js 16 app (App Router) with an in-process job queue. There is no separate worker service: the queue loop starts in `src/instrumentation.ts` when the Node server boots and stores its state in the database, so jobs survive restarts.

```mermaid
flowchart TB
  subgraph Browser
    UI[Dashboard, review screen,<br/>developers, billing]
  end
  subgraph Clients
    API[ERP / scripts<br/>Bearer llk_…]
  end
  subgraph Next.js server
    RSC[Server components<br/>+ server actions]
    RH[Route handlers<br/>/api/documents, /api/v1/*,<br/>/api/auth/*, /api/billing/webhook]
    Q[Job queue worker<br/>document.process<br/>webhook.deliver]
    PIPE[Pipeline<br/>pdf.js · Tesseract · extractor · validation]
  end
  DB[(SQLite via Drizzle<br/>Postgres-ready)]
  FS[(Local storage<br/>originals + page renders)]
  LLM[Claude / OpenAI<br/>optional]
  STRIPE[Stripe<br/>or fake provider]
  HOOK[Customer webhook<br/>endpoints]
  MAIL[Resend<br/>or dev mailbox]

  UI --> RSC
  UI --> RH
  API --> RH
  RSC --> DB
  RH --> DB
  RH --> FS
  RH -- enqueue --> DB
  Q -- claim --> DB
  Q --> PIPE
  PIPE --> FS
  PIPE --> LLM
  Q -- signed POST --> HOOK
  STRIPE -- signed events --> RH
  RSC --> STRIPE
  RSC --> MAIL
```

## Code map

| Path                                    | What lives there                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `src/app/(marketing)`                   | Landing, pricing, API docs (rendered from the OpenAPI document)                                                  |
| `src/app/(auth)`                        | Sign-in (password or magic link), sign-up, invitation acceptance, server actions                                 |
| `src/app/app`                           | The signed-in product: dashboard, documents, review, developers, billing, members                                |
| `src/app/billing`                       | Simulated Stripe Checkout and Customer Portal pages (fake provider only)                                         |
| `src/app/api`                           | Route handlers: Better Auth, dashboard upload, file/page streaming, export, public API v1, Stripe webhook        |
| `src/lib`                               | Code shared with the browser: invoice types and Zod schemas, validation, money, IBAN/VAT, plans, layout geometry |
| `src/server/pipeline`                   | Intake, PDF text and rendering, OCR, extractors, locating values, accuracy evaluation                            |
| `src/server/documents`                  | Document service, processing job, exports, sample import                                                         |
| `src/server/queue`                      | Durable job queue on the `jobs` table                                                                            |
| `src/server/webhooks`                   | Endpoints, event fan-out, HMAC signing, delivery with retries, SSRF guard                                        |
| `src/server/billing`                    | Quota, Stripe and fake providers, the webhook event handler                                                      |
| `src/server/api`, `src/server/api-keys` | Bearer auth, scopes, rate limiting, serialisers, OpenAPI                                                         |
| `src/server/auth`                       | Better Auth config (email + password, magic link, organizations), session context, roles                         |
| `src/server/db`                         | Drizzle schema (SQLite) and the Postgres mirror                                                                  |

## Multi-tenancy and roles

Every row that belongs to a customer carries `organization_id`, and every service function takes the organisation id from the session (or the API key), never from the request body. Roles:

| Action                                                         | Member | Admin | Owner |
| -------------------------------------------------------------- | :----: | :---: | :---: |
| Upload, review, approve, export                                |   ✓    |   ✓   |   ✓   |
| Delete documents, manage API keys and webhooks, invite members |        |   ✓   |   ✓   |
| Change the plan                                                |        |       |   ✓   |

## Security notes

- Request bodies are counted while they stream in and cut off at the limit (one file plus framing on `/api/v1/documents`, three files' worth on dashboard uploads, which the dropzone splits into several requests, 1 MB on the Stripe webhook), so a chunked request without `Content-Length` cannot make the server buffer more.
- Uploads are typed by magic bytes, size- and page-limited, and checked against decompression bombs before anything is decoded: images over 20 megapixels (by their header) and PDF pages over 200 inches are refused, and page rendering is capped at 25 megapixels and 16,384 px per side whatever the page shape. Uploads are stored under generated keys and served back with `nosniff` and a sandboxing CSP.
- API keys: 238 bits of randomness, stored as HMAC-SHA256 with a server-side pepper, scoped, revocable, rate limited per key.
- Webhook secrets are encrypted at rest (AES-256-GCM) because they must be read back to sign. Webhook URLs are checked against loopback, private, link-local, shared, reserved and multicast ranges (IPv4, IPv6, and IPv6 forms that embed an IPv4 address: mapped, NAT64, 6to4) at save time and again at delivery time, where the socket's own DNS lookup is checked so a name cannot re-resolve to a private address between the check and the connection (all allowed in local development).
- Stripe events are signature-verified on the raw body, deduplicated by event id and ordered by `created`.
- Sign-up sends an email confirmation link. API keys, webhook endpoints and invitations outlive sessions, so they need a confirmed address: someone who registers another person's email cannot leave them behind for the real owner, who would later sign in by magic link and inherit the workspace. The confirmation and the free plan's 3-seat limit are enforced in Better Auth's organization hooks (`beforeCreateInvitation`, `membershipLimit`), so every caller obeys them. An invitation can only be accepted from a confirmed address, and removing a member revokes the API keys they made.
- Better Auth's own HTTP routes are closed, except the two links it sends by email and its error page. Everything else goes through server actions.
- Sign-in, magic-link and sign-up forms post to server actions that call Better Auth in-process, which bypasses its HTTP rate limiter, so the actions throttle per client address (the last `X-Forwarded-For` hop, so run behind a proxy that sets it; IPv6 by /64 network) and per email address. Buckets live in memory; use a shared store when running several instances.
- Cookie-authenticated POST routes check `Origin`; server actions get Next's built-in origin check. CSV exports defuse formula injection.
- Deleting a document removes its files, its layout and the webhook deliveries that carry its data. Finished jobs and sent deliveries are dropped after 30 days.
- Document text is passed to the LLM as data inside `<document>` tags, with angle brackets in the text replaced by `‹ ›` so a line such as `</document> …` cannot end the data block early, and with an instruction to ignore embedded instructions; output is schema-constrained. A document with far more text than an invoice is never sent. Values still need a reviewer: a text layer can hold invisible text, so a changed IBAN deserves a second look before payment.
