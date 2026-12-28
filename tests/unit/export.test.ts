import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { csvCell, exportDocuments, toCsv } from "@/server/documents/export";
import type { DocumentRow } from "@/server/documents/service";

const doc = {
  id: "doc_1",
  filename: "alder-finch.pdf",
  status: "approved",
  approvedAt: new Date("2026-10-15T10:00:00Z"),
  data: {
    documentType: "invoice",
    vendorName: '=HYPERLINK("http://evil.test")',
    invoiceNumber: "AF-2026-0142",
    issueDate: "2026-10-14",
    dueDate: "2026-11-13",
    currency: "USD",
    subtotal: 3610,
    tax: 297.83,
    total: 3907.83,
    vatId: null,
    iban: null,
    lineItems: [
      { description: "Brand workshop, half day", quantity: 1, unitPrice: 1200, amount: 1200 },
      { description: "Logo rounds", quantity: 3, unitPrice: 350, amount: 1050 },
    ],
  },
  validation: { valid: true, issues: [] },
} as unknown as DocumentRow;

describe("CSV", () => {
  it("quotes separators and doubles quotes", () => {
    expect(csvCell('Say "hi", then go')).toBe('"Say ""hi"", then go"');
    expect(csvCell(12.5)).toBe("12.5");
    expect(csvCell(null)).toBe("");
  });

  it("defuses spreadsheet formulas", () => {
    expect(csvCell("=SUM(A1:A9)")).toBe("'=SUM(A1:A9)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@cmd")).toBe("'@cmd");
  });

  it("writes CRLF rows with a header", () => {
    expect(toCsv(["a", "b"], [[1, "x"]])).toBe("a,b\r\n1,x\r\n");
  });

  it("exports one row per document or per line item", async () => {
    const docs = await exportDocuments([doc], "csv", new Date("2026-11-07"));
    expect(docs.filename).toBe("ledgerlark-documents-2026-11-07.csv");
    const [header, row] = String(docs.body).trim().split("\r\n");
    expect(header).toContain("vendor_name,invoice_number");
    expect(row).toContain(`"'=HYPERLINK(""http://evil.test"")"`);
    expect(row).toContain("3907.83");

    const lines = await exportDocuments([doc], "csv-lines");
    expect(String(lines.body).trim().split("\r\n")).toHaveLength(3);
    expect(String(lines.body)).toContain('"Brand workshop, half day"');
  });

  it("starts with a byte order mark, so Excel does not garble accents", async () => {
    for (const format of ["csv", "csv-lines"] as const) {
      expect(String((await exportDocuments([doc], format)).body).startsWith("\ufeff")).toBe(true);
    }
  });
});

describe("XLSX and JSON", () => {
  it("builds a workbook with documents and line items sheets", async () => {
    const file = await exportDocuments([doc], "xlsx");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file.body as unknown as ExcelJS.Buffer);
    expect(workbook.worksheets.map((w) => w.name)).toEqual(["Documents", "Line items"]);
    expect(workbook.getWorksheet("Documents")!.getRow(2).getCell(12).value).toBe(3907.83);
    expect(workbook.getWorksheet("Line items")!.rowCount).toBe(3);
  });

  it("writes dates as dates under headings a person can read", async () => {
    const file = await exportDocuments([doc], "xlsx");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file.body as unknown as ExcelJS.Buffer);
    const sheet = workbook.getWorksheet("Documents")!;
    const headings = sheet.getRow(1).values as string[];
    expect(headings).toEqual(expect.arrayContaining(["Document ID", "Vendor name", "Issue date", "VAT ID", "IBAN"]));
    const issued = sheet.getRow(2).getCell(headings.indexOf("Issue date"));
    expect(issued.value).toEqual(new Date("2026-10-14T00:00:00Z"));
    expect(issued.numFmt).toBe("yyyy-mm-dd");
    expect(workbook.getWorksheet("Line items")!.getColumn("G").numFmt).toBe("#,##0.00##");
  });

  it("exports JSON with snake_case data", async () => {
    const file = await exportDocuments([doc], "json");
    const parsed = JSON.parse(String(file.body));
    expect(parsed[0]).toMatchObject({
      id: "doc_1",
      data: { invoice_number: "AF-2026-0142", line_items: [{ unit_price: 1200 }, { unit_price: 350 }] },
    });
  });
});
