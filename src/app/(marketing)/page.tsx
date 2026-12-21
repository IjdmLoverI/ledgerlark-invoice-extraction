import {
  Braces,
  Calculator,
  FileSearch,
  Gauge,
  Keyboard,
  ScanText,
  Sheet,
  ShieldCheck,
  Users,
  Webhook,
} from "lucide-react";
import { HeroVisual } from "@/components/marketing/hero-visual";
import { OpenDemoButton } from "@/components/open-demo-button";
import { PlanCards } from "@/components/plan-cards";
import { ButtonLink } from "@/components/ui/button";
import { env } from "@/server/env";

const STEPS = [
  {
    title: "Send documents in",
    body: "Drag PDFs, phone photos or scans into the dashboard, or POST them to the API from your own system.",
  },
  {
    title: "Ledgerlark reads and checks",
    body: "Text comes from the PDF layer or OCR. An extractor fills a strict schema, then validators re-add the line items and test the tax and dates.",
  },
  {
    title: "People approve, systems sync",
    body: "Reviewers fix what is flagged with the source highlighted. Approved data goes out as CSV, XLSX, JSON or a signed webhook.",
  },
];

const FEATURES = [
  {
    icon: ScanText,
    title: "Text layer or OCR",
    body: "Native PDFs are read exactly; images and scans go through Tesseract with automatic deskew.",
  },
  {
    icon: FileSearch,
    title: "See where each value came from",
    body: "Every field links to its box on the page. Click a field, the preview jumps to it.",
  },
  {
    icon: Gauge,
    title: "Confidence per field",
    body: "Low-confidence values are flagged so reviewers spend time only where it matters.",
  },
  {
    icon: Calculator,
    title: "Arithmetic that is checked",
    body: "Line items against subtotal, subtotal plus tax against total, due date after issue date, IBAN checksum.",
  },
  {
    icon: Keyboard,
    title: "Keyboard-first review",
    body: "Move between fields, approve and jump to the next document without touching the mouse.",
  },
  {
    icon: Sheet,
    title: "Exports finance teams use",
    body: "CSV per document or per line, a two-sheet XLSX, or JSON. Formula injection is defused.",
  },
  {
    icon: Braces,
    title: "A small, honest API",
    body: "Scoped API keys, two endpoints, cursor pagination and an OpenAPI 3.1 spec.",
  },
  {
    icon: Webhook,
    title: "Signed webhooks",
    body: "document.processed events with HMAC signatures, retries with backoff and a delivery log.",
  },
  {
    icon: Users,
    title: "Teams and roles",
    body: "Workspaces with owners, admins and members. Invite colleagues by email.",
  },
];

const FAQ = [
  {
    q: "Which model does the extraction?",
    a: "Claude with structured outputs when an Anthropic key is configured, OpenAI as an alternative. Without keys the demo runs a deterministic rule-based extractor that handles the bundled samples, and every document says which extractor produced it.",
  },
  {
    q: "What happens when the monthly pages run out?",
    a: "New uploads are refused with a clear message (HTTP 402 on the API) until the next period or an upgrade. Nothing already uploaded is lost.",
  },
  {
    q: "Can it read handwriting?",
    a: "Printed invoices and receipts work best. Handwritten notes are often missed by OCR; those documents land in review with low confidence instead of being silently wrong.",
  },
  {
    q: "Is this a real service?",
    a: "No. Ledgerlark is a portfolio demo: the companies on the sample invoices are invented and checkout is simulated unless Stripe test keys are configured.",
  },
];

export default function LandingPage() {
  const { appUrl, demoMode } = env();
  return (
    <>
      <section className="mx-auto grid max-w-6xl items-center gap-14 px-4 pt-14 pb-24 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-body">
            <ShieldCheck className="h-3.5 w-3.5 text-brand" aria-hidden="true" /> Human-reviewed document extraction
          </p>
          <h1 className="mt-5 font-display text-4xl leading-[1.08] font-semibold tracking-tight sm:text-5xl lg:text-[3.5rem]">
            Invoices in. Clean, checked data out.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-body">
            Ledgerlark reads PDFs, photos and scans, fills in every field and line item, checks the arithmetic, and
            shows reviewers exactly where each value came from.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {demoMode ? (
              <OpenDemoButton size="lg" />
            ) : (
              <ButtonLink href="/sign-up" size="lg">
                Start free with 50 pages
              </ButtonLink>
            )}
            <ButtonLink href="/docs/api" size="lg" variant="secondary">
              Read the API docs
            </ButtonLink>
          </div>
          {demoMode ? (
            <p className="mt-3 text-sm text-muted">
              No sign-up. You get your own workspace with 12 sample documents, ready to review.
            </p>
          ) : null}
          <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-line pt-6 text-sm">
            <div>
              <dt className="text-muted">Fields</dt>
              <dd className="mt-1 font-semibold text-ink">10 + line items</dd>
            </div>
            <div>
              <dt className="text-muted">Formats</dt>
              <dd className="mt-1 font-semibold text-ink">PDF, PNG, JPG</dd>
            </div>
            <div>
              <dt className="text-muted">Checks</dt>
              <dd className="mt-1 font-semibold text-ink">Sums, tax, dates</dd>
            </div>
          </dl>
        </div>
        <HeroVisual />
      </section>

      <section id="how-it-works" className="scroll-mt-24 border-y border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="font-display text-3xl font-semibold tracking-tight">How it works</h2>
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="rounded-xl border border-line bg-paper p-6">
                <span className="font-mono text-sm text-brand">0{i + 1}</span>
                <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-body">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-20 sm:px-6">
        <h2 className="font-display text-3xl font-semibold tracking-tight">
          Built for the review step, not just the extraction
        </h2>
        <p className="mt-3 max-w-2xl text-body">
          Extraction is never perfect. What makes it usable is knowing which values to trust and fixing the rest
          quickly.
        </p>
        <ul className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <li key={title}>
              <Icon className="h-6 w-6 text-brand" aria-hidden="true" />
              <h3 className="mt-3 font-semibold">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-body">{body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-ink text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2">
          <div>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-white">
              Two endpoints and a webhook
            </h2>
            <p className="mt-4 max-w-md text-white/80">
              Upload with a scoped key, get a document id back immediately, and receive a signed{" "}
              <code className="font-mono">document.processed</code> event when the data is ready. The OpenAPI spec
              generates a client in any language.
            </p>
            <ButtonLink href="/docs/api" variant="secondary" className="mt-8">
              API reference
            </ButtonLink>
          </div>
          <pre
            tabIndex={0}
            className="overflow-x-auto rounded-xl bg-black/40 p-5 font-mono text-[13px] leading-relaxed text-white/90"
          >
            <code>{`curl -X POST ${appUrl}/api/v1/documents \\
  -H "Authorization: Bearer $LEDGERLARK_KEY" \\
  -F file=@invoice.pdf

{
  "id": "doc_4f9QmZx1Lk2PqRs7Tuv8",
  "object": "document",
  "status": "queued",
  "pages": 1
}`}</code>
          </pre>
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-20 sm:px-6">
        <h2 className="font-display text-3xl font-semibold tracking-tight">Pay for pages, not seats</h2>
        <p className="mt-3 text-body">Every plan includes the full pipeline, the review screen and the API.</p>
        <div className="mt-10">
          <PlanCards demo={demoMode} />
        </div>
      </section>

      <section className="border-t border-line bg-surface">
        <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
          <h2 className="font-display text-3xl font-semibold tracking-tight">Questions</h2>
          <dl className="mt-8 divide-y divide-line">
            {FAQ.map((item) => (
              <div key={item.q} className="py-5">
                <dt className="font-semibold text-ink">{item.q}</dt>
                <dd className="mt-2 text-sm leading-relaxed text-body">{item.a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  );
}
