# Extraction pipeline

```mermaid
flowchart LR
  U[Upload<br/>dashboard or API] --> I[Intake<br/>magic bytes, size,<br/>page count, quota]
  I --> Q[(jobs table)]
  Q --> W[Queue worker]
  W --> T{PDF with<br/>text layer?}
  T -- yes --> P[pdf.js text items<br/>+ page renders]
  T -- no / image --> O[Tesseract OCR<br/>auto-deskew]
  P --> L[Layout<br/>lines, columns, boxes]
  O --> L
  L --> X{Extractor}
  X -- demo --> R[Rule-based]
  X -- anthropic --> C[Claude<br/>structured output]
  X -- openai --> G[OpenAI<br/>Responses API]
  R --> V[Validation]
  C --> V
  G --> V
  V --> S[(documents)]
  S --> H[document.processed<br/>webhooks]
```

## 1. Intake (`src/server/pipeline/intake.ts`)

- The type comes from the first bytes (`%PDF-`, PNG signature, JPEG SOI), not from the file name or the browser.
- Limits: `MAX_UPLOAD_MB` (default 10) and `MAX_PAGES_PER_DOCUMENT` (default 20). Encrypted or broken PDFs are refused with a clear message.
- Pages are reserved against the workspace quota before the file is stored.

## 2. Text with positions (`src/server/pipeline/text/`)

- **PDF text layer**: pdf.js (`pdfjs-dist` legacy build, in-process "fake worker"). Each text item becomes a token with a box normalised to the page (0–1, top-left origin).
- **OCR**: tesseract.js 7 with LSTM English data from the pinned `@tesseract.js-data/eng` package; the decompressed copy is cached in `.cache/tesseract` (gitignored). `rotateAuto` straightens skewed scans and the deskewed image becomes the review preview, so boxes line up. Specks (low-confidence punctuation and single characters) are dropped.
- PDFs with little or no text are rasterised with pdf.js + `@napi-rs/canvas` and sent through OCR.
- `buildLines` groups tokens into lines and splits each line into **segments** wherever the gap is wider than about two characters, which recovers table columns. OCR lines that Tesseract split across layout blocks are re-joined by row.

## 3. Extractors (`src/server/pipeline/extract/`)

| Extractor   | When                                               | Notes                                                                                                                                                                                                                                                                                                                       |
| ----------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `anthropic` | `ANTHROPIC_API_KEY` set (or `EXTRACTOR=anthropic`) | `client.beta.messages.parse` with a Zod schema (`output_config.format`), model `LLM_MODEL` (default `claude-opus-5-5`), `output_config.effort` from `LLM_EFFORT`, server-side refusal fallback (`fallbacks: "default"`) on models that support it. Refusals and 4xx errors are permanent; 429/5xx are retried by the queue. |
| `openai`    | `OPENAI_API_KEY` set and no Anthropic key          | Responses API with `zodTextFormat`, same schema and prompt.                                                                                                                                                                                                                                                                 |
| `demo`      | no keys                                            | Deterministic rules: label/value pairs (same segment, next column or the line below), totals by label and arithmetic, table rows mapped to header columns, receipt-style `2 x 3.40` rows, IBAN mod-97 with OCR repair, VAT patterns. Every document records which extractor produced it.                                    |

The LLM sees the document as numbered lines (`[12] Total due  EUR 1.354,93`) and returns, for each field, the value, a confidence and the ids of the lines it read. `locateValue` turns those ids into a box on the page, narrowed to the segment that contains the value.

**Model choice.** `claude-opus-5-5` is the default for accuracy on messy scans. For high volume or lower latency set `LLM_MODEL=claude-sonnet-5-5` (cheaper, faster) or `claude-haiku-5-5` (cheapest; best for clean PDFs) and measure with `EXTRACTOR=anthropic npm run accuracy` first. `LLM_EFFORT=low` also cuts latency on simple documents.

## 4. Validation (`src/lib/validation.ts`)

Shared by the server and the review screen (it re-runs on every keystroke):

- required fields (lighter for receipts), ISO currency code;
- each line: quantity × unit price = amount;
- line items sum to the subtotal (or to total − tax when there is no subtotal), with a tolerance of a cent per four lines;
- subtotal + tax = total to the cent; tax rate between 0 and 30%;
- dates are real, due date not before issue date, issue date not in the future, payment terms under a year;
- IBAN mod-97 checksum; VAT ID shape per EU country and the UK.

Arithmetic that checks out also raises the extractor's confidence in the numbers involved.

## 5. Queue (`src/server/queue/queue.ts`)

A small durable queue in the `jobs` table: atomic claim (`UPDATE … WHERE id IN (SELECT … LIMIT 1) RETURNING`), priority (Business workspaces first), exponential backoff, a permanent-error escape hatch, crash recovery, and `drainQueue()` for tests and scripts. With one in-process worker, every job still marked `running` when the server boots belonged to the previous process, so boot takes all of them back; a sweep every minute also takes back locks older than 10 minutes that no job of the current process holds (for setups with several processes). A recovered job that was on its last attempt fails instead of running again, so an input that crashes the process cannot crash it on every boot, and Reprocess restarts a document whose job is gone. The worker starts from `src/instrumentation.ts` when the Node server boots.

## Accuracy

`npm run accuracy` runs the full pipeline over `samples/` and compares every field and line-item column with the ground-truth JSON next to each file. On the 12 bundled samples (7 PDFs, 4 PNGs, 1 rotated, noisy JPG scan) the demo extractor scores 100% of 348 fields locally. `tests/unit/extractor-samples.test.ts` enforces a floor (all PDF fields exact, at least 95% overall, totals exact everywhere).

When a document trips the rules, `npm run debug:layout -- <file>` prints the lines and column segments the extractor sees, with their positions and OCR confidence.

The samples are generated by `npm run samples` from `scripts/samples/specs.ts`; every company, address, VAT number and IBAN in them is invented.
