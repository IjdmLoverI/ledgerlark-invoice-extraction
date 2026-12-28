"use client";

import { Download } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import type { DocumentStatus } from "@/server/db/schema/app";
import { StatusBadge } from "./status-badge";

export type DocumentListItem = {
  id: string;
  filename: string;
  status: DocumentStatus;
  vendorName: string | null;
  invoiceNumber: string | null;
  issueDate: string | null;
  total: number | null;
  currency: string | null;
  issues: number;
  createdAt: string;
};

const FORMATS = [
  ["csv", "CSV"],
  ["csv-lines", "CSV (line items)"],
  ["xlsx", "XLSX"],
  ["json", "JSON"],
] as const;

export function DocumentsTable({ rows }: { rows: DocumentListItem[] }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const exportable = useMemo(() => rows.filter((r) => r.status === "needs_review" || r.status === "approved"), [rows]);
  const allSelected = exportable.length > 0 && exportable.every((r) => selected.has(r.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const ids = [...selected].join(",");
  const exportHref = (format: string) =>
    selected.size
      ? `/api/documents/export?format=${format}&ids=${encodeURIComponent(ids)}`
      : `/api/documents/export?format=${format}&status=approved`;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
        <span className="mr-auto text-sm text-muted" aria-live="polite">
          {selected.size ? `${selected.size} selected` : "Export all approved, or select documents"}
        </span>
        {FORMATS.map(([format, label]) => (
          <a
            key={format}
            href={exportHref(format)}
            className={buttonClass({ variant: "secondary", size: "sm" })}
            download
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </a>
        ))}
      </div>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <caption className="sr-only">Documents</caption>
          <thead>
            <tr className="border-b border-line text-left text-xs tracking-wide text-muted uppercase">
              <th scope="col" className="w-10 px-5 py-3">
                <input
                  type="checkbox"
                  aria-label="Select all reviewable documents"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(exportable.map((r) => r.id)))}
                  className="h-4 w-4 accent-brand"
                />
              </th>
              <th scope="col" className="px-3 py-3 font-medium">
                Vendor / file
              </th>
              <th scope="col" className="px-3 py-3 font-medium">
                Number
              </th>
              <th scope="col" className="px-3 py-3 font-medium">
                Issued
              </th>
              <th scope="col" className="px-3 py-3 text-right font-medium">
                Total
              </th>
              <th scope="col" className="px-3 py-3 font-medium">
                Checks
              </th>
              <th scope="col" className="px-5 py-3 font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => {
              const selectable = row.status === "needs_review" || row.status === "approved";
              return (
                <tr key={row.id} className="hover:bg-paper">
                  <td className="px-5 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.filename}`}
                      disabled={!selectable}
                      checked={selected.has(row.id)}
                      onChange={() => toggle(row.id)}
                      className="h-4 w-4 accent-brand"
                    />
                  </td>
                  <td className="max-w-[280px] px-3 py-3">
                    <Link
                      href={`/app/documents/${row.id}`}
                      className="block truncate font-medium text-ink hover:text-brand hover:underline"
                    >
                      {row.vendorName ?? row.filename}
                    </Link>
                    <span className="block truncate text-xs text-muted">{row.filename}</span>
                  </td>
                  <td className="px-3 py-3 font-mono text-xs">{row.invoiceNumber ?? "—"}</td>
                  <td className="px-3 py-3 tabular">{row.issueDate ?? "—"}</td>
                  <td className="px-3 py-3 text-right tabular">
                    {row.total != null ? formatMoney(row.total, row.currency) : "—"}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {!selectable ? (
                      <span className="text-muted">—</span>
                    ) : row.issues === 0 ? (
                      <span className="text-ok">All pass</span>
                    ) : (
                      <span className="text-warn">
                        {row.issues} issue{row.issues === 1 ? "" : "s"}
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge status={row.status} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
