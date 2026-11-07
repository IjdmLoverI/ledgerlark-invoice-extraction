import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import type { DateStyle, NumberStyle, SampleSpec } from "./specs";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function formatDate(iso: string, style: DateStyle): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const dd = String(d).padStart(2, "0");
  const mm = String(m).padStart(2, "0");
  switch (style) {
    case "iso":
      return iso;
    case "us-long":
      return `${MONTHS[m - 1]!.slice(0, 3)} ${d}, ${y}`;
    case "us-slash":
      return `${mm}/${dd}/${y}`;
    case "eu-dot":
      return `${dd}.${mm}.${y}`;
    case "eu-slash":
      return `${dd}/${mm}/${y}`;
    case "uk-long":
      return `${d} ${MONTHS[m - 1]} ${y}`;
  }
}

export function formatNumber(value: number, style: NumberStyle, decimals = 2): string {
  const [int, frac] = value.toFixed(decimals).split(".") as [string, string | undefined];
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, style === "en" ? "," : ".");
  if (!frac) return grouped;
  return `${grouped}${style === "en" ? "." : ","}${frac}`;
}

export function formatQuantity(value: number, style: NumberStyle): string {
  if (Number.isInteger(value)) return formatNumber(value, style, 0);
  return formatNumber(value, style, 1);
}

export function formatMoney(value: number, spec: SampleSpec): string {
  const num = formatNumber(value, spec.numberStyle);
  const mark = spec.currencyMark;
  if (/^[A-Z]{3}$/.test(mark)) return `${mark} ${num}`;
  return spec.numberStyle === "eu" ? `${num} ${mark}` : `${mark}${num}`;
}

export type Totals = { amounts: number[]; subtotal: number; tax: number; total: number };

export function computeTotals(spec: SampleSpec): Totals {
  const cents = (v: number) => Math.round(v * 100);
  const amounts = spec.items.map((i) => cents(i.quantity * i.unitPrice) / 100);
  const subtotalC = amounts.reduce((acc, a) => acc + cents(a), 0);
  const taxC = Math.round(subtotalC * spec.taxRate);
  return { amounts, subtotal: subtotalC / 100, tax: taxC / 100, total: (subtotalC + taxC) / 100 };
}

type Fonts = { regular: PDFFont; bold: PDFFont };
type Color = ReturnType<typeof rgb>;

const INK = rgb(0.11, 0.12, 0.14);
const MUTED = rgb(0.42, 0.44, 0.48);
const RULE = rgb(0.82, 0.83, 0.86);
const DEMO_NOTE = "Fictional sample document generated for the Ledgerlark demo. Not a real company or transaction.";

class Canvas {
  constructor(
    readonly page: PDFPage,
    readonly fonts: Fonts,
  ) {}

  text(
    text: string,
    x: number,
    y: number,
    { size = 10, bold = false, color = INK, align = "left" }: { size?: number; bold?: boolean; color?: Color; align?: "left" | "right" | "center" } = {},
  ) {
    const font = bold ? this.fonts.bold : this.fonts.regular;
    const width = font.widthOfTextAtSize(text, size);
    const left = align === "right" ? x - width : align === "center" ? x - width / 2 : x;
    this.page.drawText(text, { x: left, y, size, font, color });
  }

  rule(x1: number, x2: number, y: number, color: Color = RULE, thickness = 0.8) {
    this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color });
  }

  band(x: number, y: number, width: number, height: number, color: Color) {
    this.page.drawRectangle({ x, y, width, height, color });
  }
}

function accentOf(spec: SampleSpec): Color {
  return rgb(...spec.accent);
}

function tint(spec: SampleSpec): Color {
  const [r, g, b] = spec.accent;
  return rgb(0.92 + r * 0.08, 0.92 + g * 0.08, 0.92 + b * 0.08);
}

function itemRow(c: Canvas, spec: SampleSpec, index: number, y: number, cols: { qty: number; price: number; amount: number }) {
  const item = spec.items[index]!;
  const amount = Math.round(item.quantity * item.unitPrice * 100) / 100;
  c.text(item.description, 58, y);
  c.text(formatQuantity(item.quantity, spec.numberStyle), cols.qty, y, { align: "right" });
  c.text(formatNumber(item.unitPrice, spec.numberStyle), cols.price, y, { align: "right" });
  c.text(formatNumber(amount, spec.numberStyle), cols.amount, y, { align: "right" });
}

function drawClassicHeader(c: Canvas, spec: SampleSpec, { continued = false } = {}) {
  const accent = accentOf(spec);
  c.text(spec.vendor.name, 50, 790, { size: 18, bold: true });
  c.text(continued ? "INVOICE (continued)" : "INVOICE", 545, 790, { size: 20, bold: true, color: accent, align: "right" });
  if (continued) return;

  let y = 770;
  for (const line of spec.vendor.lines) {
    c.text(line, 50, y, { size: 9, color: MUTED });
    y -= 12;
  }
  if (spec.vendor.vatId) c.text(`VAT ID: ${spec.vendor.vatId}`, 50, y, { size: 9, color: MUTED });

  const meta: [string, string][] = [
    ["Invoice No.", spec.invoiceNumber],
    ["Invoice date", formatDate(spec.issueDate, spec.dateStyle)],
  ];
  if (spec.dueDate) meta.push(["Due date", formatDate(spec.dueDate, spec.dateStyle)]);
  if (/^[A-Z]{3}$/.test(spec.currencyMark)) meta.push(["Currency", spec.currency]);
  let my = 768;
  for (const [label, value] of meta) {
    c.text(label, 360, my, { size: 9, color: MUTED });
    c.text(value, 545, my, { size: 10, align: "right" });
    my -= 15;
  }

  if (spec.billTo) {
    c.text("BILL TO", 50, 690, { size: 8, bold: true, color: MUTED });
    c.text(spec.billTo.name, 50, 676, { size: 11, bold: true });
    let by = 662;
    for (const line of spec.billTo.lines) {
      c.text(line, 50, by, { size: 9, color: MUTED });
      by -= 12;
    }
  }
}

const CLASSIC_COLS = { qty: 360, price: 450, amount: 537 };

function drawClassicTableHeader(c: Canvas, spec: SampleSpec, y: number) {
  c.band(50, y - 6, 495, 20, tint(spec));
  c.text("Description", 58, y, { size: 9, bold: true });
  c.text("Qty", CLASSIC_COLS.qty, y, { size: 9, bold: true, align: "right" });
  c.text("Unit price", CLASSIC_COLS.price, y, { size: 9, bold: true, align: "right" });
  c.text("Amount", CLASSIC_COLS.amount, y, { size: 9, bold: true, align: "right" });
}

function drawClassicTotals(c: Canvas, spec: SampleSpec, totals: Totals, top: number): number {
  let y = top;
  c.rule(340, 545, y + 14);
  c.text("Subtotal", 360, y, { size: 10, color: MUTED });
  c.text(formatMoney(totals.subtotal, spec), 537, y, { align: "right" });
  y -= 18;
  c.text(spec.taxLabel, 360, y, { size: 10, color: MUTED });
  c.text(formatMoney(totals.tax, spec), 537, y, { align: "right" });
  y -= 22;
  c.text("Total due", 360, y, { size: 12, bold: true });
  c.text(formatMoney(totals.total, spec), 537, y, { size: 12, bold: true, align: "right" });
  return y;
}

function drawPayment(c: Canvas, spec: SampleSpec, y: number) {
  if (!spec.iban) return;
  c.text("Payment details", 50, y, { size: 9, bold: true });
  c.text(`IBAN: ${spec.iban.replace(/(.{4})/g, "$1 ").trim()}`, 50, y - 14, { size: 9, color: MUTED });
  c.text(`Reference: ${spec.invoiceNumber}`, 50, y - 26, { size: 9, color: MUTED });
}

function drawFooter(c: Canvas, spec: SampleSpec, pageLabel?: string) {
  let y = 92;
  for (const line of spec.footer ?? []) {
    c.text(line, 50, y, { size: 9, color: MUTED });
    y -= 13;
  }
  if (pageLabel) c.text(pageLabel, 545, 40, { size: 8, color: MUTED, align: "right" });
  c.text(DEMO_NOTE, 50, 40, { size: 7, color: MUTED });
}

function renderClassic(doc: PDFDocument, fonts: Fonts, spec: SampleSpec, totals: Totals) {
  const c = new Canvas(doc.addPage([595, 842]), fonts);
  drawClassicHeader(c, spec);
  drawClassicTableHeader(c, spec, 600);
  let y = 576;
  spec.items.forEach((_, i) => {
    itemRow(c, spec, i, y, CLASSIC_COLS);
    y -= 22;
  });
  c.rule(50, 545, y + 10);
  const bottom = drawClassicTotals(c, spec, totals, y - 14);
  drawPayment(c, spec, bottom - 40);
  drawFooter(c, spec);
}

function renderTwoPage(doc: PDFDocument, fonts: Fonts, spec: SampleSpec, totals: Totals) {
  const firstPageRows = 11;
  const p1 = new Canvas(doc.addPage([595, 842]), fonts);
  drawClassicHeader(p1, spec);
  drawClassicTableHeader(p1, spec, 600);
  let y = 576;
  for (let i = 0; i < Math.min(firstPageRows, spec.items.length); i++) {
    itemRow(p1, spec, i, y, CLASSIC_COLS);
    y -= 22;
  }
  p1.text("Continued on page 2", 537, y - 6, { size: 9, color: MUTED, align: "right" });
  drawFooter(p1, { ...spec, footer: [] }, "Page 1 of 2");

  const p2 = new Canvas(doc.addPage([595, 842]), fonts);
  drawClassicHeader(p2, spec, { continued: true });
  p2.text(`Invoice No. ${spec.invoiceNumber}`, 50, 768, { size: 9, color: MUTED });
  drawClassicTableHeader(p2, spec, 720);
  y = 696;
  for (let i = firstPageRows; i < spec.items.length; i++) {
    itemRow(p2, spec, i, y, CLASSIC_COLS);
    y -= 22;
  }
  p2.rule(50, 545, y + 10);
  drawClassicTotals(p2, spec, totals, y - 14);
  drawFooter(p2, spec, "Page 2 of 2");
}

function renderModern(doc: PDFDocument, fonts: Fonts, spec: SampleSpec, totals: Totals) {
  const c = new Canvas(doc.addPage([595, 842]), fonts);
  const accent = accentOf(spec);
  c.band(0, 834, 595, 8, accent);

  c.text("Invoice", 50, 784, { size: 28, bold: true });
  c.text(spec.vendor.name, 545, 790, { size: 13, bold: true, align: "right" });
  let vy = 776;
  for (const line of spec.vendor.lines) {
    c.text(line, 545, vy, { size: 9, color: MUTED, align: "right" });
    vy -= 12;
  }

  const columns: [string, string][] = [
    ["Invoice number", spec.invoiceNumber],
    ["Issued", formatDate(spec.issueDate, spec.dateStyle)],
    ["Due", spec.dueDate ? formatDate(spec.dueDate, spec.dateStyle) : "On receipt"],
    ["Amount due", formatMoney(totals.total, spec)],
  ];
  columns.forEach(([label, value], i) => {
    const x = 50 + i * 125;
    c.text(label, x, 730, { size: 8, color: MUTED });
    c.text(value, x, 715, { size: 11, bold: i === 3 });
  });

  if (spec.billTo) {
    c.text("Billed to", 50, 676, { size: 8, color: MUTED });
    c.text(spec.billTo.name, 50, 662, { size: 11, bold: true });
    let by = 648;
    for (const line of spec.billTo.lines) {
      c.text(line, 50, by, { size: 9, color: MUTED });
      by -= 12;
    }
  }

  const cols = { qty: 350, price: 450, amount: 545 };
  c.text("ITEM", 50, 590, { size: 8, bold: true, color: MUTED });
  c.text("QTY", cols.qty, 590, { size: 8, bold: true, color: MUTED, align: "right" });
  c.text("PRICE", cols.price, 590, { size: 8, bold: true, color: MUTED, align: "right" });
  c.text("TOTAL", cols.amount, 590, { size: 8, bold: true, color: MUTED, align: "right" });
  c.rule(50, 545, 582, accent, 1.2);

  let y = 562;
  spec.items.forEach((item, i) => {
    const amount = totals.amounts[i]!;
    c.text(item.description, 50, y);
    c.text(formatQuantity(item.quantity, spec.numberStyle), cols.qty, y, { align: "right" });
    c.text(formatNumber(item.unitPrice, spec.numberStyle), cols.price, y, { align: "right" });
    c.text(formatNumber(amount, spec.numberStyle), cols.amount, y, { align: "right" });
    c.rule(50, 545, y - 9);
    y -= 26;
  });

  y -= 8;
  const rows: [string, number, boolean][] = [
    ["Subtotal", totals.subtotal, false],
    [spec.taxLabel, totals.tax, false],
    ["Amount due", totals.total, true],
  ];
  for (const [label, value, strong] of rows) {
    c.text(label, 380, y, { size: strong ? 12 : 10, bold: strong, color: strong ? INK : MUTED });
    c.text(formatMoney(value, spec), 545, y, { size: strong ? 12 : 10, bold: strong, align: "right" });
    y -= strong ? 24 : 18;
  }

  const facts = [spec.vendor.vatId && `VAT ID ${spec.vendor.vatId}`, spec.iban && `IBAN ${spec.iban.replace(/(.{4})/g, "$1 ").trim()}`]
    .filter(Boolean)
    .join("      ");
  if (facts) c.text(facts, 50, 110, { size: 9, color: MUTED });
  drawFooter(c, spec);
}

function renderReceipt(doc: PDFDocument, fonts: Fonts, spec: SampleSpec, totals: Totals) {
  const width = 240;
  const height = 300 + spec.items.length * 18 + spec.vendor.lines.length * 11;
  const c = new Canvas(doc.addPage([width, height]), fonts);
  const mid = width / 2;
  const left = 16;
  const right = width - 16;

  let y = height - 34;
  c.text(spec.vendor.name, mid, y, { size: 13, bold: true, align: "center" });
  y -= 16;
  for (const line of spec.vendor.lines) {
    c.text(line, mid, y, { size: 8, color: MUTED, align: "center" });
    y -= 11;
  }
  if (spec.vendor.vatId) {
    c.text(`VAT ${spec.vendor.vatId}`, mid, y, { size: 8, color: MUTED, align: "center" });
    y -= 11;
  }

  y -= 10;
  c.text(`Receipt ${spec.invoiceNumber}`, left, y, { size: 8 });
  c.text(`${formatDate(spec.issueDate, spec.dateStyle)} 09:41`, right, y, { size: 8, align: "right" });
  y -= 10;
  c.rule(left, right, y, MUTED, 0.6);
  y -= 16;

  spec.items.forEach((item, i) => {
    c.text(item.description, left, y, { size: 9 });
    if (item.quantity !== 1) {
      c.text(`${formatQuantity(item.quantity, spec.numberStyle)} x ${formatNumber(item.unitPrice, spec.numberStyle)}`, 160, y, {
        size: 8,
        color: MUTED,
        align: "right",
      });
    }
    c.text(formatNumber(totals.amounts[i]!, spec.numberStyle), right, y, { size: 9, align: "right" });
    y -= 18;
  });

  c.rule(left, right, y + 8, MUTED, 0.6);
  y -= 8;
  c.text("Subtotal", left, y, { size: 9 });
  c.text(formatMoney(totals.subtotal, spec), right, y, { size: 9, align: "right" });
  y -= 14;
  c.text(spec.taxLabel, left, y, { size: 9 });
  c.text(formatMoney(totals.tax, spec), right, y, { size: 9, align: "right" });
  y -= 20;
  c.text("TOTAL", left, y, { size: 12, bold: true });
  c.text(formatMoney(totals.total, spec), right, y, { size: 12, bold: true, align: "right" });
  y -= 26;
  c.text("Paid by card. Thank you!", mid, y, { size: 8, color: MUTED, align: "center" });
  c.text("Fictional demo receipt", mid, 14, { size: 6, color: MUTED, align: "center" });
}

export async function renderSamplePdf(spec: SampleSpec): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
  const fixedDate = new Date(`${spec.issueDate}T09:00:00Z`);
  doc.setTitle(`${spec.kind === "receipt" ? "Receipt" : "Invoice"} ${spec.invoiceNumber}`);
  doc.setAuthor(spec.vendor.name);
  doc.setCreator("Ledgerlark sample generator");
  doc.setProducer("pdf-lib");
  doc.setCreationDate(fixedDate);
  doc.setModificationDate(fixedDate);

  const totals = computeTotals(spec);
  if (spec.layout === "classic") renderClassic(doc, fonts, spec, totals);
  else if (spec.layout === "two-page") renderTwoPage(doc, fonts, spec, totals);
  else if (spec.layout === "modern") renderModern(doc, fonts, spec, totals);
  else renderReceipt(doc, fonts, spec, totals);

  return doc.save();
}
