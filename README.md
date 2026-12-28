# Ledgerlark

Ledgerlark turns invoices and receipts into checked Excel data: it reads PDFs, photos and scans, shows every value next to the place it came from, and lets a bookkeeper correct, approve and export.

> A demo project by Kyrylo Buchynskyi, not client work. The product, the companies and all the documents in it are invented.

![A crooked scan with highlighted values beside the fields read from it](docs/screenshots/review-scan.png)

## Try it

You need Docker, nothing else. No keys, no accounts. In a clone of this repository run:

```bash
docker compose up
```

Open <http://localhost:3320> and click **Open the live demo**, or sign in with `demo@ledgerlark.test` / `demo-password-2026`. The first start builds the image and takes a few minutes; later starts take seconds.

Twelve sample documents are already loaded. Three things to try:

1. **Open the scan** on the dashboard. Click a field to see where it was read; change the total and watch the check react.
2. **Approve** it with `Ctrl+Enter`. The next document opens.
3. **Export to Excel.** One workbook with a sheet of invoices and a sheet of line items.

Port taken? Set another one: `LEDGERLARK_PORT=3321 docker compose up`. Remove everything with `docker compose down --rmi local`.

## What it does

- **Reads** PDF, PNG and JPG. Text comes from the PDF itself or from OCR on the server, which also straightens crooked scans.
- **Extracts** vendor, number, dates, currency, subtotal, tax, total, VAT ID, IBAN and line items, each with a confidence and its place on the page. A subtotal or tax that is calculated, not printed, has no place.
- **Checks** the sums, the tax rate, the dates, the IBAN and the VAT ID, and points to the field that is wrong.
- **Review screen** made for the keyboard, with uncertain values flagged and edits marked.
- **Exports** to Excel, CSV or JSON, for one document, a selection or everything approved.
- **API and webhooks:** scoped keys, an OpenAPI spec, signed events with retries and a delivery log.
- **Teams and plans:** workspaces, roles, invitations, page quotas and Stripe subscriptions.

|                                                         |                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------- |
| ![Dashboard](docs/screenshots/dashboard.png)            | ![Documents list with export](docs/screenshots/documents.png) |
| ![Review of a PDF invoice](docs/screenshots/review.png) | ![Webhook delivery log](docs/screenshots/webhooks.png)        |

## What is real and what is simulated

The demo runs offline. OCR, checks, review, exports, the API and webhooks are real. The extractor in the demo is a set of rules tuned to the bundled samples, so your own documents will come out worse. The demo never calls a paid service, even if it finds a key. Run outside demo mode, the app uses Claude or OpenAI when you give it an API key, and Stripe instead of the simulated checkout when you add its test keys.

Setup, keys and every variable: [configuration](docs/configuration.md). Putting the demo online: [demo hosting](docs/demo-hosting.md).

## How it works

```mermaid
flowchart LR
  U[Dashboard or API] --> Q[(Job queue in SQLite)]
  Q --> T[PDF text or OCR]
  T --> X[Extractor: Claude, OpenAI or rules]
  X --> V[Checks]
  V --> R[Human review]
  R --> E[Excel, CSV, JSON, webhooks]
```

One Next.js app with a queue inside it; no other services. More: [architecture and security](docs/architecture.md), [extraction](docs/extraction.md), [billing](docs/billing.md), [moving to Postgres](docs/postgres.md).

**Built with** Next.js 16, React 19, TypeScript, Tailwind CSS 4, SQLite with Drizzle, Better Auth, Zod, pdf.js, Tesseract, ExcelJS, Stripe, Vitest and Playwright.

## Tests

300 unit and integration tests cover the extraction of every sample, the checks, exports, quotas, billing events, the API and the demo's limits. 13 browser tests go through the product as a user does, on a desktop and at phone width, and check accessibility. `npm run accuracy` scores an extractor by field and by confidence, with its time and tokens. The rules get all 360 fields of the bundled samples right; they were tuned on them, so read that as a regression check and not as accuracy on your documents. With a real model instead of the rules, Claude Opus 5.5 and Sonnet 5.6 get all 360 right and Haiku 5.5 gets 359, for $0.001 to $0.03 per document: [numbers and limits](docs/extraction.md#claude-on-the-same-samples).

CI runs lint, types and all tests on every pull request, then builds the Docker demo and tests that too. Commands: [configuration](docs/configuration.md#tests-and-tools).

## Limits

- OCR reads English and works best on printed text. Handwriting is often missed.
- One process with SQLite and local files. For several servers it needs Postgres, shared storage and a shared rate limiter; the Postgres schema is ready, the switch is described but not made.
- A model reads the text that the PDF or OCR gives, not the page image. The confidence it reports is its own estimate.
- Claude has been run on the 12 samples only. The OpenAI and Stripe code is tested without a network, not against live accounts. Sending email through Resend has no test.

## License

MIT, see [LICENSE](LICENSE).
