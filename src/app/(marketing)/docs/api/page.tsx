import type { Metadata } from "next";
import Link from "next/link";
import { buildOpenApiDocument } from "@/server/api/openapi";
import { RETRY_SCHEDULE_MS } from "@/server/webhooks/deliver";
import { SIGNATURE_HEADER } from "@/server/webhooks/signature";

export const metadata: Metadata = { title: "API reference" };
export const dynamic = "force-dynamic";

type Operation = {
  summary: string;
  description: string;
  operationId: string;
  parameters?: {
    name: string;
    in: string;
    required?: boolean;
    description?: string;
    schema: { type: string; enum?: string[] };
  }[];
  responses: Record<string, { description: string }>;
};

const EXAMPLE_DOCUMENT = {
  id: "doc_4f9QmZx1Lk2PqRs7Tuv8",
  object: "document",
  status: "needs_review",
  filename: "kestrelpoint-logistik-invoice.pdf",
  mime_type: "application/pdf",
  pages: 1,
  source: "api",
  metadata: { po_number: "PO-1182" },
  created_at: "2026-10-02T09:14:03.000Z",
  processed_at: "2026-10-02T09:14:05.000Z",
  approved_at: null,
  extraction: {
    extractor: "anthropic",
    model: "claude-opus-5-5",
    text_source: "pdf-text",
    document_type: "invoice",
    fields: {
      vendor_name: { value: "Kestrelpoint Logistik GmbH", confidence: 0.98 },
      invoice_number: { value: "KL-48213", confidence: 0.97 },
      total: { value: 1354.93, confidence: 0.99 },
    },
    line_items: [
      {
        description: "Pallet transport Hamburg - Bremen",
        quantity: 6,
        unit_price: 142.5,
        amount: 855,
        confidence: 0.95,
      },
    ],
  },
  data: {
    vendor_name: "Kestrelpoint Logistik GmbH",
    invoice_number: "KL-48213",
    currency: "EUR",
    total: 1354.93,
    line_items: ["…"],
  },
  validation: { valid: true, issues: [] },
  error: null,
};

const VERIFY_SNIPPET = `import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody: the exact bytes you received, before JSON.parse
export function verify(rawBody: string, header: string, secret: string) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false; // replay window
  const expected = createHmac("sha256", secret).update(\`\${t}.\${rawBody}\`).digest();
  const given = Buffer.from(parts.v1 ?? "", "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}`;

function Method({ method }: { method: string }) {
  const tone = method === "get" ? "bg-info-soft text-info" : "bg-ok-soft text-ok";
  return <span className={`rounded px-2 py-0.5 font-mono text-xs font-semibold uppercase ${tone}`}>{method}</span>;
}

/** Renders `backticked` parts of OpenAPI descriptions as inline code. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split("`").map((part, i) =>
        i % 2 ? (
          <code key={i} className="rounded bg-sunken px-1 font-mono text-[0.9em]">
            {part}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}

function Code({ children }: { children: string }) {
  return (
    // tabIndex: wide code blocks scroll sideways, so keyboard users must be able to reach them.
    <pre
      tabIndex={0}
      className="overflow-x-auto rounded-lg bg-ink p-4 font-mono text-[12.5px] leading-relaxed text-white/90"
    >
      <code>{children}</code>
    </pre>
  );
}

export default function ApiDocsPage() {
  const spec = buildOpenApiDocument();
  const base = spec.servers[0]!.url;
  const operations = Object.entries(spec.paths).flatMap(([path, methods]) =>
    Object.entries(methods as Record<string, Operation>).map(([method, op]) => ({ path, method, op })),
  );
  const curl: Record<string, string> = {
    createDocument: `curl -X POST ${base}/documents \\\n  -H "Authorization: Bearer $LEDGERLARK_KEY" \\\n  -F file=@invoice.pdf \\\n  -F 'metadata={"po_number":"PO-1182"}'`,
    listDocuments: `curl "${base}/documents?status=needs_review&limit=10" \\\n  -H "Authorization: Bearer $LEDGERLARK_KEY"`,
    getDocument: `curl ${base}/documents/doc_4f9QmZx1Lk2PqRs7Tuv8 \\\n  -H "Authorization: Bearer $LEDGERLARK_KEY"`,
  };

  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[200px_1fr]">
      <nav aria-label="On this page" className="hidden lg:block">
        <ul className="sticky top-24 space-y-2 text-sm">
          {[
            ["#authentication", "Authentication"],
            ["#endpoints", "Endpoints"],
            ["#document", "The document object"],
            ["#webhooks", "Webhooks"],
            ["#errors", "Errors"],
          ].map(([href, label]) => (
            <li key={href}>
              <a href={href} className="text-muted hover:text-ink">
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0 space-y-14">
        <header>
          <h1 className="font-display text-4xl font-semibold tracking-tight">API reference</h1>
          <p className="mt-3 max-w-2xl text-body">
            <Inline text={spec.info.description} />
          </p>
          <p className="mt-3 text-sm">
            Base URL <code className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[13px]">{base}</code> ·{" "}
            <a href="/api/v1/openapi.json" className="font-medium text-brand hover:underline">
              OpenAPI 3.1 spec
            </a>
          </p>
        </header>

        <section id="authentication" className="scroll-mt-24 space-y-3">
          <h2 className="text-2xl font-semibold">Authentication</h2>
          <p className="text-body">
            Create a key in{" "}
            <Link href="/app/developers/api-keys" className="font-medium text-brand hover:underline">
              Developers → API keys
            </Link>{" "}
            and send it as a bearer token. Keys are shown once and stored only as a keyed hash. Each key carries scopes:{" "}
            <code className="font-mono text-sm">documents:read</code> and/or{" "}
            <code className="font-mono text-sm">documents:write</code>. Requests are rate limited per key (bursts of
            120, then 2 per second).
          </p>
          <Code>{`Authorization: Bearer llk_…`}</Code>
        </section>

        <section id="endpoints" className="scroll-mt-24 space-y-8">
          <h2 className="text-2xl font-semibold">Endpoints</h2>
          {operations.map(({ path, method, op }) => (
            <article
              key={op.operationId}
              className="space-y-3 rounded-xl border border-line bg-surface p-5 shadow-card"
            >
              <div className="flex flex-wrap items-center gap-3">
                <Method method={method} />
                <code className="font-mono text-sm text-ink">{path}</code>
                <h3 className="text-base font-semibold">{op.summary}</h3>
              </div>
              <p className="text-sm text-body">
                <Inline text={op.description} />
              </p>
              {op.parameters?.length ? (
                <table className="w-full text-sm">
                  <caption className="sr-only">Parameters for {op.summary}</caption>
                  <thead>
                    <tr className="text-left text-xs text-muted">
                      <th scope="col" className="py-1 pr-3 font-medium">
                        Parameter
                      </th>
                      <th scope="col" className="py-1 pr-3 font-medium">
                        In
                      </th>
                      <th scope="col" className="py-1 font-medium">
                        Type
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {op.parameters.map((p) => (
                      <tr key={p.name} className="border-t border-line">
                        <td className="py-1.5 pr-3 font-mono text-xs">
                          {p.name}
                          {p.required ? " *" : ""}
                        </td>
                        <td className="py-1.5 pr-3 text-xs text-muted">{p.in}</td>
                        <td className="py-1.5 text-xs">{p.schema.enum ? p.schema.enum.join(" | ") : p.schema.type}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              <Code>{curl[op.operationId] ?? ""}</Code>
              <ul className="grid gap-1 text-sm sm:grid-cols-2">
                {Object.entries(op.responses).map(([code, r]) => (
                  <li key={code}>
                    <code className="font-mono text-xs font-semibold text-ink">{code}</code>{" "}
                    <span className="text-body">
                      <Inline text={r.description} />
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>

        <section id="document" className="scroll-mt-24 space-y-3">
          <h2 className="text-2xl font-semibold">The document object</h2>
          <p className="text-body">
            <code className="font-mono text-sm">extraction</code> is what the extractor read, with a confidence per
            field. <code className="font-mono text-sm">data</code> is the current value set, including reviewer edits,
            and is what exports use. <code className="font-mono text-sm">status</code> moves through{" "}
            <code className="font-mono text-sm">queued → processing → needs_review → approved</code> (or{" "}
            <code className="font-mono text-sm">failed</code>).
          </p>
          <Code>{JSON.stringify(EXAMPLE_DOCUMENT, null, 2)}</Code>
        </section>

        <section id="webhooks" className="scroll-mt-24 space-y-3">
          <h2 className="text-2xl font-semibold">Webhooks</h2>
          <p className="text-body">
            Add endpoints in{" "}
            <Link href="/app/developers/webhooks" className="font-medium text-brand hover:underline">
              Developers → Webhooks
            </Link>
            . Events: <code className="font-mono text-sm">document.processed</code>,{" "}
            <code className="font-mono text-sm">document.approved</code>,{" "}
            <code className="font-mono text-sm">document.failed</code>. Each POST carries the event as JSON plus these
            headers:
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-body">
            <li>
              <code className="font-mono">{SIGNATURE_HEADER}</code>:{" "}
              <code className="font-mono">t=&lt;unix seconds&gt;,v1=&lt;hex HMAC-SHA256&gt;</code> of{" "}
              <code className="font-mono">&quot;&lt;t&gt;.&lt;raw body&gt;&quot;</code> with the endpoint secret
            </li>
            <li>
              <code className="font-mono">Ledgerlark-Event-Id</code>,{" "}
              <code className="font-mono">Ledgerlark-Event-Type</code>,{" "}
              <code className="font-mono">Ledgerlark-Delivery-Attempt</code>
            </li>
          </ul>
          <p className="text-body">
            Answer with any 2xx within 10 seconds. Anything else is retried after{" "}
            {RETRY_SCHEDULE_MS.map((ms) => (ms < 60_000 ? `${ms / 1000}s` : `${ms / 60_000}m`)).join(", ")} (6 attempts
            in all). Deduplicate on the event id: a redelivered event keeps its id.
          </p>
          <Code>{VERIFY_SNIPPET}</Code>
        </section>

        <section id="errors" className="scroll-mt-24 space-y-3">
          <h2 className="text-2xl font-semibold">Errors</h2>
          <p className="text-body">Errors share one shape. Branch on the code, not the message.</p>
          <Code>{`{ "error": { "code": "quota_exceeded", "message": "This upload needs 2 pages, but only 1 of 50 are left this period. Upgrade your plan to continue." } }`}</Code>
        </section>
      </div>
    </div>
  );
}
