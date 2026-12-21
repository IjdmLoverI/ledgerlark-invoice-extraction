"use client";

import { AlertTriangle, CheckCircle2, Download, Keyboard, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { approveAction, reopenAction, saveReviewAction } from "@/app/app/documents/[id]/actions";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/cn";
import {
  DOCUMENT_TYPES,
  type DocumentType,
  type Extraction,
  extractionToData,
  FIELD_LABELS,
  type FieldKey,
  type InvoiceData,
  LOW_CONFIDENCE,
} from "@/lib/invoice";
import { formatMoney } from "@/lib/money";
import { validateInvoice } from "@/lib/validation";
import {
  type ActiveTarget,
  type FormLine,
  type FormValues,
  invalidNumbers,
  lineKey,
  toFormValues,
  toInvoiceData,
} from "./form-state";
import { Preview, type PreviewBox, type PreviewPage } from "./preview";
import { ShortcutsDialog } from "./shortcuts-dialog";

type Props = {
  documentId: string;
  status: "needs_review" | "approved";
  data: InvoiceData;
  extraction: Extraction;
  pages: PreviewPage[];
  nextId: string | null;
  canReview: boolean;
};

const SECTIONS: { title: string; fields: FieldKey[] }[] = [
  { title: "Document", fields: ["vendorName", "invoiceNumber", "issueDate", "dueDate", "currency"] },
  { title: "Amounts", fields: ["subtotal", "tax", "total"] },
  { title: "Payment details", fields: ["vatId", "iban"] },
];
const FIELD_ORDER = SECTIONS.flatMap((s) => s.fields);
const INPUT_TYPE: Partial<Record<FieldKey, string>> = { issueDate: "date", dueDate: "date" };
const NUMERIC = new Set<FieldKey>(["subtotal", "tax", "total"]);

const targetId = (t: NonNullable<ActiveTarget>) =>
  t.kind === "field" ? `field-${t.key}` : `line-${t.key}-description`;
const boxId = (t: NonNullable<ActiveTarget>) => (t.kind === "field" ? t.key : `line:${t.key}`);

function numberProblem(fields: string[]): string {
  return `Fix the number in: ${fields.join(", ")}. Use one decimal mark, e.g. 1234.50 or 1234,50.`;
}

function isTypingTarget(el: EventTarget | null): boolean {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

function ConfidenceBadge({ confidence, edited, empty }: { confidence: number; edited: boolean; empty: boolean }) {
  if (edited) return <Badge tone="info">Edited</Badge>;
  if (empty) return <Badge tone="neutral">Not found</Badge>;
  const pct = `${Math.round(confidence * 100)}%`;
  if (confidence >= 0.9) return <Badge tone="ok">{pct}</Badge>;
  if (confidence >= LOW_CONFIDENCE) return <Badge tone="brand">{pct}</Badge>;
  return <Badge tone="lark">Check · {pct}</Badge>;
}

export function ReviewWorkspace({ documentId, status, data, extraction, pages, nextId, canReview }: Props) {
  const router = useRouter();
  const initial = useMemo(() => toFormValues(data, extraction.lineItems), [data, extraction.lineItems]);
  const original = useMemo(() => toFormValues(extractionToData(extraction), extraction.lineItems), [extraction]);
  const [form, setForm] = useState<FormValues>(initial);
  const [active, setActive] = useState<ActiveTarget>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, startTransition] = useTransition();
  const approved = status === "approved";
  const readOnly = !canReview;

  const current = useMemo(() => toInvoiceData(form), [form]);
  const badNumbers = useMemo(() => invalidNumbers(form), [form]);
  const validation = useMemo(() => {
    const clean = JSON.parse(
      JSON.stringify(current, (_k, v) => (typeof v === "number" && Number.isNaN(v) ? null : v)),
    ) as InvoiceData;
    return validateInvoice(clean);
  }, [current]);
  const errors = validation.issues.filter((i) => i.severity === "error");

  const boxes = useMemo<PreviewBox[]>(() => {
    const out: PreviewBox[] = [];
    for (const key of FIELD_ORDER) {
      const f = extraction.fields[key];
      if (f?.source)
        out.push({ id: key, label: FIELD_LABELS[key], source: f.source, lowConfidence: f.confidence < LOW_CONFIDENCE });
    }
    for (const line of form.lines) {
      if (line.sourceIndex === null) continue;
      const src = extraction.lineItems[line.sourceIndex]?.source;
      if (src) {
        out.push({
          id: `line:${line.key}`,
          label: `Line item: ${line.description}`,
          source: src,
          lowConfidence: (extraction.lineItems[line.sourceIndex]?.confidence ?? 0) < LOW_CONFIDENCE,
        });
      }
    }
    return out;
  }, [extraction, form.lines]);

  const order = useMemo<NonNullable<ActiveTarget>[]>(
    () => [
      ...FIELD_ORDER.map((key) => ({ kind: "field" as const, key })),
      ...form.lines.map((l) => ({ kind: "line" as const, key: l.key })),
    ],
    [form.lines],
  );

  const focusTarget = useCallback((target: NonNullable<ActiveTarget>) => {
    setActive(target);
    const el = document.getElementById(targetId(target));
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
  }, []);

  const move = useCallback(
    (delta: number) => {
      const index = active ? order.findIndex((t) => t.kind === active.kind && t.key === active.key) : -1;
      const next = order[Math.min(order.length - 1, Math.max(0, index + delta))];
      if (next) focusTarget(next);
    },
    [active, order, focusTarget],
  );

  const update = (mutate: (draft: FormValues) => FormValues) => {
    setForm((prev) => mutate(prev));
    setDirty(true);
    setMessage(null);
  };
  const setField = (key: FieldKey, value: string) =>
    update((prev) => ({ ...prev, fields: { ...prev.fields, [key]: value } }));
  const setLine = (key: string, patch: Partial<FormLine>) =>
    update((prev) => ({ ...prev, lines: prev.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));

  const save = useCallback(() => {
    if (readOnly) return;
    if (badNumbers.length) {
      setMessage({ tone: "bad", text: numberProblem(badNumbers) });
      return;
    }
    startTransition(async () => {
      const result = await saveReviewAction(documentId, current);
      if (!result.ok) {
        setMessage({ tone: "bad", text: result.error });
        return;
      }
      setDirty(false);
      if (result.reopened) {
        setMessage({ tone: "ok", text: "Saved. The document is back in review until you approve it again." });
        router.refresh();
      } else {
        setMessage({ tone: "ok", text: "Draft saved." });
      }
    });
  }, [readOnly, badNumbers, documentId, current, router]);

  const approve = useCallback(() => {
    if (readOnly) return;
    if (badNumbers.length) {
      setMessage({ tone: "bad", text: numberProblem(badNumbers) });
      return;
    }
    startTransition(async () => {
      const result = await approveAction(documentId, current);
      if (!result.ok) {
        setMessage({ tone: "bad", text: result.error });
        return;
      }
      setDirty(false);
      if (nextId) router.push(`/app/documents/${nextId}?approved=${documentId}`);
      else {
        setMessage({ tone: "ok", text: "Approved. Nothing else is waiting for review." });
        router.refresh();
      }
    });
  }, [readOnly, badNumbers, documentId, current, nextId, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = isTypingTarget(e.target);
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === "Enter") {
        e.preventDefault();
        approve();
      } else if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save();
      } else if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        move(e.key === "ArrowDown" ? 1 : -1);
      } else if (!typing && !mod && (e.key === "j" || e.key === "k")) {
        e.preventDefault();
        move(e.key === "j" ? 1 : -1);
      } else if (!typing && e.key === "?") {
        e.preventDefault();
        setHelpOpen((v) => !v);
      } else if (!typing && e.key === "]" && nextId) {
        router.push(`/app/documents/${nextId}`);
      } else if (e.key === "Escape" && typing) {
        (e.target as HTMLElement).blur();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [approve, save, move, nextId, router]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const selectBox = (id: string) => {
    const target: NonNullable<ActiveTarget> = id.startsWith("line:")
      ? { kind: "line", key: id.slice(5) }
      : { kind: "field", key: id as FieldKey };
    focusTarget(target);
  };

  const issueFields = new Set(validation.issues.flatMap((i) => i.fields));
  const activeBox = active ? boxId(active) : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <section
        aria-label="Document preview"
        className="h-[60vh] overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:sticky lg:top-6 lg:h-[calc(100vh-7rem)]"
      >
        <Preview pages={pages} boxes={boxes} activeId={activeBox} onSelect={selectBox} />
      </section>

      <section aria-label="Extracted data" className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="neutral">{extraction.extractor.label}</Badge>
          <Badge tone="neutral">{extraction.textSource === "ocr" ? "OCR" : "PDF text layer"}</Badge>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="ml-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted hover:bg-sunken hover:text-ink"
          >
            <Keyboard className="h-3.5 w-3.5" aria-hidden="true" /> Shortcuts <Kbd>?</Kbd>
          </button>
        </div>

        <div
          role="status"
          aria-live="polite"
          className={cn(
            "rounded-xl border p-4",
            errors.length
              ? "border-bad/30 bg-bad-soft"
              : validation.issues.length
                ? "border-lark/40 bg-lark-soft"
                : "border-ok/30 bg-ok-soft",
          )}
        >
          {validation.issues.length === 0 ? (
            <p className="flex items-center gap-2 text-sm font-medium text-ok">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> All checks pass: line items, tax and dates add up.
            </p>
          ) : (
            <>
              <p className="flex items-center gap-2 text-sm font-medium text-ink">
                <AlertTriangle className={cn("h-4 w-4", errors.length ? "text-bad" : "text-warn")} aria-hidden="true" />
                {errors.length
                  ? `${errors.length} problem${errors.length === 1 ? "" : "s"} to fix`
                  : "Worth a second look"}
              </p>
              <ul className="mt-2 space-y-1 text-sm">
                {validation.issues.map((issue, i) => (
                  <li key={`${issue.code}-${i}`}>
                    <button
                      type="button"
                      className="text-left hover:underline"
                      onClick={() => {
                        const field = issue.fields[0];
                        const line = issue.lineItem !== undefined ? form.lines[issue.lineItem] : undefined;
                        if (field) focusTarget({ kind: "field", key: field });
                        else if (line) focusTarget({ kind: "line", key: line.key });
                      }}
                    >
                      <span className={issue.severity === "error" ? "text-bad" : "text-warn"}>
                        {issue.severity === "error" ? "Error" : "Warning"}:
                      </span>{" "}
                      {issue.message}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div className="rounded-xl border border-line bg-surface shadow-card">
          <div className="border-b border-line px-5 py-4">
            <label htmlFor="field-documentType" className="text-sm font-medium text-ink">
              Document type
            </label>
            <Select
              id="field-documentType"
              value={form.documentType}
              disabled={readOnly}
              onChange={(e) => update((prev) => ({ ...prev, documentType: e.target.value as DocumentType }))}
              className="mt-1.5 max-w-48"
            >
              {DOCUMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t[0]!.toUpperCase() + t.slice(1)}
                </option>
              ))}
            </Select>
          </div>
          {SECTIONS.map((section) => (
            <fieldset key={section.title} className="border-b border-line px-5 py-4 last:border-b-0">
              <legend className="sr-only">{section.title}</legend>
              <h2 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase" aria-hidden="true">
                {section.title}
              </h2>
              <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                {section.fields.map((key) => {
                  const extracted = extraction.fields[key];
                  const edited = form.fields[key] !== original.fields[key];
                  const isActive = active?.kind === "field" && active.key === key;
                  return (
                    <div key={key} className={cn(key === "vendorName" || key === "iban" ? "sm:col-span-2" : "")}>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label htmlFor={`field-${key}`} className="text-sm font-medium text-ink">
                          {FIELD_LABELS[key]}
                        </label>
                        <ConfidenceBadge
                          confidence={extracted?.confidence ?? 0}
                          edited={edited}
                          empty={!original.fields[key]}
                        />
                      </div>
                      <Input
                        id={`field-${key}`}
                        type={INPUT_TYPE[key] ?? "text"}
                        inputMode={NUMERIC.has(key) ? "decimal" : undefined}
                        value={form.fields[key]}
                        readOnly={readOnly}
                        maxLength={key === "currency" ? 3 : undefined}
                        onFocus={() => setActive({ kind: "field", key })}
                        onChange={(e) =>
                          setField(key, key === "currency" ? e.target.value.toUpperCase() : e.target.value)
                        }
                        aria-invalid={issueFields.has(key) || undefined}
                        className={cn(
                          NUMERIC.has(key) && "text-right tabular",
                          isActive && "ring-2 ring-brand/30",
                          issueFields.has(key) && "border-bad/60",
                        )}
                      />
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>

        <div className="rounded-xl border border-line bg-surface shadow-card">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 className="text-sm font-semibold">Line items</h2>
            <span className="text-xs text-muted tabular">
              Sum{" "}
              {formatMoney(
                current.lineItems.reduce((acc, l) => acc + (Number.isFinite(l.amount) ? (l.amount ?? 0) : 0), 0),
                current.currency,
              )}
            </span>
          </div>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th scope="col" className="px-4 py-2 font-medium">
                    Description
                  </th>
                  <th scope="col" className="w-20 px-2 py-2 text-right font-medium">
                    Qty
                  </th>
                  <th scope="col" className="w-28 px-2 py-2 text-right font-medium">
                    Unit price
                  </th>
                  <th scope="col" className="w-28 px-2 py-2 text-right font-medium">
                    Amount
                  </th>
                  <th scope="col" className="w-10 px-2 py-2">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {form.lines.map((line, i) => {
                  const conf =
                    line.sourceIndex !== null ? (extraction.lineItems[line.sourceIndex]?.confidence ?? 0) : 1;
                  const isActive = active?.kind === "line" && active.key === line.key;
                  const focusLine = () => setActive({ kind: "line", key: line.key });
                  return (
                    <tr
                      key={line.key}
                      className={cn(
                        "border-t border-line",
                        isActive && "bg-brand-soft/50",
                        conf < LOW_CONFIDENCE && "bg-lark-soft/50",
                      )}
                    >
                      <td className="px-4 py-1.5">
                        <Input
                          id={`line-${line.key}-description`}
                          aria-label={`Line ${i + 1} description`}
                          value={line.description}
                          readOnly={readOnly}
                          onFocus={focusLine}
                          onChange={(e) => setLine(line.key, { description: e.target.value })}
                          className="h-8"
                        />
                      </td>
                      {(["quantity", "unitPrice", "amount"] as const).map((col) => (
                        <td key={col} className="px-2 py-1.5">
                          <Input
                            aria-label={`Line ${i + 1} ${col === "unitPrice" ? "unit price" : col}`}
                            inputMode="decimal"
                            value={line[col]}
                            readOnly={readOnly}
                            onFocus={focusLine}
                            onChange={(e) => setLine(line.key, { [col]: e.target.value })}
                            className="h-8 text-right tabular"
                          />
                        </td>
                      ))}
                      <td className="px-2 py-1.5">
                        {!readOnly ? (
                          <button
                            type="button"
                            onClick={() =>
                              update((prev) => ({ ...prev, lines: prev.lines.filter((l) => l.key !== line.key) }))
                            }
                            className="rounded-md p-1.5 text-muted hover:bg-bad-soft hover:text-bad"
                            aria-label={`Remove line ${i + 1}`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!readOnly ? (
            <div className="border-t border-line px-4 py-2">
              <button
                type="button"
                onClick={() =>
                  update((prev) => ({
                    ...prev,
                    lines: [
                      ...prev.lines,
                      { key: lineKey(), sourceIndex: null, description: "", quantity: "1", unitPrice: "", amount: "" },
                    ],
                  }))
                }
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-brand hover:bg-brand-soft"
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> Add line
              </button>
            </div>
          ) : null}
        </div>

        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface/95 p-3 shadow-pop backdrop-blur">
          {message ? (
            <p role="alert" className={cn("mr-auto text-sm", message.tone === "ok" ? "text-ok" : "text-bad")}>
              {message.text}
            </p>
          ) : (
            <p className="mr-auto text-sm text-muted">
              {approved
                ? "Approved. Saving a correction sends it back to review until it is approved again."
                : dirty
                  ? "Unsaved changes"
                  : "No changes yet"}
            </p>
          )}
          {approved ? (
            <a
              href={`/api/documents/export?format=xlsx&ids=${documentId}`}
              download
              className={buttonClass({ variant: "secondary" })}
            >
              <Download className="h-4 w-4" aria-hidden="true" /> Download Excel
            </a>
          ) : null}
          {readOnly ? (
            <p className="text-sm text-muted">You can view this document but not edit it.</p>
          ) : (
            <>
              {approved ? (
                <Button
                  variant="ghost"
                  disabled={pending}
                  onClick={() => startTransition(() => reopenAction(documentId))}
                >
                  Reopen
                </Button>
              ) : null}
              <Button variant="secondary" disabled={pending} onClick={save}>
                Save <Kbd>Ctrl S</Kbd>
              </Button>
              <Button disabled={pending} onClick={approve} data-testid="approve">
                {approved ? "Approve again" : nextId ? "Approve & next" : "Approve"} <Kbd>Ctrl ↵</Kbd>
              </Button>
            </>
          )}
        </div>
      </section>
      <ShortcutsDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
