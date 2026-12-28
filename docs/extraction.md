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
- Images can have 20 megapixels. An image inside a PDF can have 25; pdf.js leaves out larger ones, so a scan at 600 dpi has to be saved at 300 dpi first.
- A PDF with more than 20,000 text runs or 500,000 characters fails before its layout is built.
- Pages are reserved against the workspace quota before the file is stored.

## 2. Text with positions (`src/server/pipeline/text/`)

- **PDF text layer**: pdf.js (`pdfjs-dist` legacy build, in-process "fake worker"). Each text item becomes a token with a box normalised to the page (0–1, top-left origin).
- **OCR**: tesseract.js 7 with LSTM English data from the pinned `@tesseract.js-data/eng` package; the decompressed copy is cached in `.cache/tesseract` (gitignored). `rotateAuto` straightens skewed scans and the deskewed image becomes the review preview, so boxes line up. Specks (low-confidence punctuation and single characters) are dropped.
- PDFs with little or no text are rasterised with pdf.js + `@napi-rs/canvas` and sent through OCR.
- `buildLines` groups tokens into lines and splits each line into **segments** wherever the gap is wider than about two characters, which recovers table columns. OCR lines that Tesseract split across layout blocks are re-joined by row.

## 3. Extractors (`src/server/pipeline/extract/`)

| Extractor   | When                                               | Notes                                                                                                                                                                                                                               |
| ----------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `anthropic` | `ANTHROPIC_API_KEY` set (or `EXTRACTOR=anthropic`) | Messages API, streamed, with a JSON schema from Zod (`output_config.format`), model `LLM_MODEL` (default `claude-opus-5-5`), effort `LLM_EFFORT`, server-side refusal fallback on models that support it                            |
| `openai`    | `OPENAI_API_KEY` set and no Anthropic key          | Responses API, streamed, same schema and prompt, model `OPENAI_MODEL`, the same `LLM_EFFORT` on models that reason, `store: false` so OpenAI does not keep the response                                                             |
| `demo`      | no keys                                            | Deterministic rules: label/value pairs (same segment, next column or the line below), totals by label and arithmetic, table rows mapped to header columns, receipt-style `2 x 3.40` rows, IBAN mod-97 with OCR repair, VAT patterns |

Every document records which extractor and model produced it.

The LLM sees the document as numbered lines (`[12] Total due  EUR 1.354,93`) and returns, for each field, the value, a confidence and the ids of the lines it read. `locateValue` turns those ids into a box on the page, narrowed to the segment that contains the value.

The model gets text, never the page image. That gives every value a place on the page and keeps requests small, but whatever OCR missed the model cannot see. Lines that OCR was less than 80% sure of are marked in the prompt.

**Limits before the call.** A document with more than 60,000 characters on a page or 200,000 in total is refused before anything is sent: a tiny PDF can hold megabytes of text. The uploader needs a confirmed email address when a paid model is configured.

**Failures.** One call may take 8 minutes, SDK retry included. Reaching that, refusals, answers cut off at the output limit, answers that break the schema and 4xx errors are permanent. Rate limits (429), 408, 409, 5xx, dropped connections and Claude's `schema_enforcement_failed` can pass, so the queue tries again: 3 attempts in all, each with at most one immediate retry by the SDK.

**Cost and time.** The tokens billed, the model and the duration are stored with each extraction and logged. An answer that could not be used is billed too; its tokens are only in the log. Set `LLM_PRICE_INPUT` and `LLM_PRICE_OUTPUT` (USD per million tokens) to see an estimated cost; no prices are built in.

**Model choice.** On the bundled samples Claude Sonnet 5.6 reads as much as the default, Claude Opus 5.5, for about half the price, and Haiku 5.5 misses one value of 360: [the numbers](#claude-on-the-same-samples). The samples are too easy to rank models on harder documents. To choose one, put documents of your own into `samples/`, run `EXTRACTOR=anthropic LLM_MODEL=claude-sonnet-5-6 npm run accuracy` (this costs API calls) and compare. `LLM_EFFORT=low` has not been tried.

**Line items.** A line that prints only an amount becomes one unit at that price, and when two of quantity, unit price and amount are printed, the third is calculated. This happens in code (`complete-line.ts`), the same way for the rules and for a model, and never changes a printed number.

**Confidence.** The number means something different per extractor. The rules give fixed values by how a field was found, times the OCR confidence, and raise them when printed numbers add up: line items to a printed subtotal, or a printed subtotal and tax to the total. A subtotal or tax that was calculated never counts as proof and stays at 60%. Claude and OpenAI report their own estimate, which nobody has calibrated. The review screen flags values below 80%; that threshold is a choice, not a measurement.

## 4. Validation (`src/lib/validation.ts`)

Shared by the server and the review screen (it re-runs on every keystroke):

- required fields (lighter for receipts), ISO currency code;
- each line: quantity × unit price = amount;
- line items sum to the subtotal (or to total − tax when there is no subtotal), with a tolerance of a cent per four lines; on receipts they may sum to the total instead, as shops print prices with tax;
- subtotal + tax = total to the cent; tax rate between 0 and 30%;
- dates are real, due date not before issue date, issue date not in the future, payment terms under a year;
- IBAN mod-97 checksum; VAT ID shape per EU country and the UK.

## 5. Queue (`src/server/queue/queue.ts`)

A small durable queue in the `jobs` table: atomic claim (`UPDATE … WHERE id IN (SELECT … LIMIT 1) RETURNING`), priority (Business workspaces first), exponential backoff, a permanent-error escape hatch, crash recovery, and `drainQueue()` for tests and scripts. With one in-process worker, every job still marked `running` when the server boots belonged to the previous process, so boot takes all of them back; a sweep every minute also takes back locks older than 10 minutes that no job of the current process holds (for setups with several processes). A recovered job that was on its last attempt fails instead of running again, so an input that crashes the process cannot crash it on every boot, and Reprocess restarts a document whose job is gone. The worker starts from `src/instrumentation.ts` when the Node server boots.

## Accuracy

`npm run accuracy` runs the full pipeline over `samples/` and compares every value with the ground-truth JSON next to each file: ten fields, the document type, the number of line items and four columns of each line. Amounts are compared in cents, quantities and unit prices exactly. Lines are matched by position, so a missed line also costs the lines after it. A sample whose extraction fails counts as wrong in every field, and the run goes on.

On the 12 bundled samples (7 PDFs, 4 PNGs, 1 rotated, noisy JPG scan) the rules get all 360 values right. 17 of them are fields the document does not have. By confidence, for the values the rules read:

| Confidence          | Right     |
| ------------------- | --------- |
| 0.90 to 1.00        | 256 / 256 |
| 0.80 to 0.89        | 46 / 46   |
| below 0.80, flagged | 17 / 17   |

Nothing is wrong in any band, so this says that the rules fit these samples and that the flagged values were flagged needlessly. It does not say what 0.9 is worth on other documents. For that, score documents of your own: put each file with its JSON into `samples/`. The number to watch is "Wrong with a confidence of 0.8 or more, so not flagged". The report also shows the time for text and for extraction, and the tokens when a model did the work.

### Claude on the same samples

One run per model on 28 December 2026, with the default `LLM_EFFORT`:

|                                       | Haiku 5.5 | Sonnet 5.6 | Opus 5.5 (default) |
| ------------------------------------- | --------- | ---------- | ------------------ |
| Right, of 360                         | 359       | 360        | 360                |
| Wrong and not flagged                 | 0         | 0          | 0                  |
| Extraction time per document, median  | 4.3 s     | 3.7 s      | 5.8 s              |
| Extraction time per document, longest | 6.7 s     | 7.4 s      | 12.1 s             |
| Cost per document, average            | $0.001    | $0.016     | $0.030             |

Haiku's miss is an IBAN on the noisy scan with one digit too many. It came with a low confidence, and the checksum rejects it as well.

These are the second runs. In the first ones the models got 345, 347 and 350 right, and most of the misses were the same: receipts that print only an amount per line, where the rules filled in "1 × amount" and the models left quantity and unit price empty, as the prompt told them to. The two extractors now share that step (see Line items above). The prompt did not change. In its first run Haiku also read a quantity of 5.5 as 55, which OCR had printed that way, and flagged it.

The samples are clean, generated documents, so these numbers show that the pipeline works with a real model and what it costs. They are not the accuracy to expect on your documents. No OpenAI model has been run.

`tests/unit/extractor-samples.test.ts` requires all 360 and names every field that comes out wrong.

When a document trips the rules, `npm run debug:layout -- <file>` prints the lines and column segments the extractor sees, with their positions and OCR confidence.

The samples are generated by `npm run samples` from `scripts/samples/specs.ts`; every company, address, VAT number and IBAN in them is invented.
