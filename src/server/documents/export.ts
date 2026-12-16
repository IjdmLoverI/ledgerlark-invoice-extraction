import ExcelJS from "exceljs";
import type { InvoiceData } from "@/lib/invoice";
import { dataToApi } from "@/server/api/serialize";
import type { DocumentRow } from "./service";

export const EXPORT_FORMATS = ["csv", "csv-lines", "xlsx", "json"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

type Cell = string | number | null;

const DOCUMENT_COLUMNS = [
  "document_id",
  "filename",
  "status",
  "document_type",
  "vendor_name",
  "invoice_number",
  "issue_date",
  "due_date",
  "currency",
  "subtotal",
  "tax",
  "total",
  "vat_id",
  "iban",
  "line_item_count",
  "validation",
  "approved_at",
] as const;

const LINE_COLUMNS = [
  "document_id",
  "invoice_number",
  "vendor_name",
  "line",
  "description",
  "quantity",
  "unit_price",
  "amount",
  "currency",
] as const;

function emptyData(): InvoiceData {
  return {
    documentType: "other",
    vendorName: null,
    invoiceNumber: null,
    issueDate: null,
    dueDate: null,
    currency: null,
    subtotal: null,
    tax: null,
    total: null,
    vatId: null,
    iban: null,
    lineItems: [],
  };
}

function documentRow(doc: DocumentRow): Cell[] {
  const d = doc.data ?? emptyData();
  const issues = doc.validation?.issues ?? [];
  const validation = !doc.validation ? "" : issues.length === 0 ? "ok" : issues.map((i) => i.code).join("; ");
  return [
    doc.id,
    doc.filename,
    doc.status,
    d.documentType,
    d.vendorName,
    d.invoiceNumber,
    d.issueDate,
    d.dueDate,
    d.currency,
    d.subtotal,
    d.tax,
    d.total,
    d.vatId,
    d.iban,
    d.lineItems.length,
    validation,
    doc.approvedAt?.toISOString() ?? null,
  ];
}

function lineRows(doc: DocumentRow): Cell[][] {
  const d = doc.data ?? emptyData();
  return d.lineItems.map((item, i) => [
    doc.id,
    d.invoiceNumber,
    d.vendorName,
    i + 1,
    item.description,
    item.quantity,
    item.unitPrice,
    item.amount,
    d.currency,
  ]);
}

/** Quotes a CSV cell and defuses spreadsheet formulas (=, +, -, @ at the start of text). */
export function csvCell(value: Cell): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(header: readonly string[], rows: Cell[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

async function toXlsx(docs: DocumentRow[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Ledgerlark";
  workbook.created = new Date();

  const addSheet = (name: string, header: readonly string[], rows: Cell[][], moneyColumns: string[]) => {
    const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.columns = header.map((key) => ({ header: key, key, width: Math.max(12, key.length + 2) }));
    for (const row of rows) sheet.addRow(row);
    sheet.getRow(1).font = { bold: true };
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
    for (const key of moneyColumns) sheet.getColumn(key).numFmt = "#,##0.00";
  };

  addSheet("Documents", DOCUMENT_COLUMNS, docs.map(documentRow), ["subtotal", "tax", "total"]);
  addSheet("Line items", LINE_COLUMNS, docs.flatMap(lineRows), ["unit_price", "amount"]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export type ExportFile = { body: Buffer | string; contentType: string; filename: string };

export async function exportDocuments(
  docs: DocumentRow[],
  format: ExportFormat,
  now = new Date(),
): Promise<ExportFile> {
  const stamp = now.toISOString().slice(0, 10);
  switch (format) {
    case "csv":
      return {
        body: toCsv(DOCUMENT_COLUMNS, docs.map(documentRow)),
        contentType: "text/csv; charset=utf-8",
        filename: `ledgerlark-documents-${stamp}.csv`,
      };
    case "csv-lines":
      return {
        body: toCsv(LINE_COLUMNS, docs.flatMap(lineRows)),
        contentType: "text/csv; charset=utf-8",
        filename: `ledgerlark-line-items-${stamp}.csv`,
      };
    case "xlsx":
      return {
        body: await toXlsx(docs),
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename: `ledgerlark-export-${stamp}.xlsx`,
      };
    case "json":
      return {
        body: JSON.stringify(
          docs.map((doc) => ({
            id: doc.id,
            filename: doc.filename,
            status: doc.status,
            approved_at: doc.approvedAt?.toISOString() ?? null,
            data: doc.data ? dataToApi(doc.data) : null,
            validation: doc.validation,
          })),
          null,
          2,
        ),
        contentType: "application/json; charset=utf-8",
        filename: `ledgerlark-export-${stamp}.json`,
      };
  }
}
