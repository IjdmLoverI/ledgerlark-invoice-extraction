/**
 * Fictional sample documents. Every company, person, address, VAT number and IBAN
 * here is invented for the demo; IBAN check digits are computed so validation passes.
 */

export type DateStyle = "iso" | "us-long" | "us-slash" | "eu-dot" | "eu-slash" | "uk-long";
export type NumberStyle = "en" | "eu";
export type Layout = "classic" | "modern" | "receipt" | "two-page";

export type SampleItem = { description: string; quantity: number; unitPrice: number };

export type SampleSpec = {
  id: string;
  kind: "invoice" | "receipt";
  output: "pdf" | "png" | "jpg";
  layout: Layout;
  /** Simulated scanner artefacts applied after rasterising. */
  scan?: { rotateDeg: number; noise: number; blur: number };
  accent: [number, number, number];
  vendor: { name: string; lines: string[]; vatId?: string; email?: string };
  billTo?: { name: string; lines: string[] };
  invoiceNumber: string;
  issueDate: string;
  dueDate?: string;
  currency: string;
  /** How the currency appears on the document. */
  currencyMark: string;
  dateStyle: DateStyle;
  numberStyle: NumberStyle;
  items: SampleItem[];
  taxRate: number;
  taxLabel: string;
  iban?: string;
  footer?: string[];
};

/** Builds a valid IBAN from a country code and BBAN by computing the mod-97 check digits. */
export function makeIban(country: string, bban: string): string {
  const numeric = (bban + country + "00")
    .split("")
    .map((ch) => (/[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch))
    .join("");
  let remainder = 0;
  for (const d of numeric) remainder = (remainder * 10 + Number(d)) % 97;
  const check = String(98 - remainder).padStart(2, "0");
  return `${country}${check}${bban}`;
}

export const SAMPLES: SampleSpec[] = [
  {
    id: "alder-finch-design-invoice",
    kind: "invoice",
    output: "pdf",
    layout: "classic",
    accent: [0.06, 0.46, 0.43],
    vendor: {
      name: "Alder & Finch Design Studio",
      lines: ["418 Larkspur Avenue, Suite 3", "Portland, OR 97214", "hello@alderfinch.test"],
    },
    billTo: { name: "Brightwater Outfitters", lines: ["77 Harbor Road", "Seattle, WA 98101"] },
    invoiceNumber: "AF-2026-0142",
    issueDate: "2026-10-14",
    dueDate: "2026-11-13",
    currency: "USD",
    currencyMark: "$",
    dateStyle: "us-long",
    numberStyle: "en",
    items: [
      { description: "Brand workshop (half day)", quantity: 1, unitPrice: 1200 },
      { description: "Logo refinement rounds", quantity: 3, unitPrice: 350 },
      { description: "Packaging mock-ups", quantity: 4, unitPrice: 180 },
      { description: "Style guide PDF", quantity: 1, unitPrice: 640 },
    ],
    taxRate: 0.0825,
    taxLabel: "Sales tax (8.25%)",
    footer: ["Payment terms: net 30 days.", "Thank you for your business."],
  },
  {
    id: "kestrelpoint-logistik-invoice",
    kind: "invoice",
    output: "pdf",
    layout: "classic",
    accent: [0.15, 0.25, 0.55],
    vendor: {
      name: "Kestrelpoint Logistik GmbH",
      lines: ["Hafenstraße 12", "20457 Hamburg, Germany"],
      vatId: "DE318274650",
    },
    billTo: { name: "Nordlicht Kaffee AG", lines: ["Bahnhofplatz 4", "28195 Bremen"] },
    invoiceNumber: "KL-48213",
    issueDate: "2026-10-02",
    dueDate: "2026-10-16",
    currency: "EUR",
    currencyMark: "EUR",
    dateStyle: "eu-dot",
    numberStyle: "eu",
    items: [
      { description: "Pallet transport Hamburg - Bremen", quantity: 6, unitPrice: 142.5 },
      { description: "Warehouse storage (pallet weeks)", quantity: 24, unitPrice: 7.8 },
      { description: "Fuel surcharge", quantity: 1, unitPrice: 96.4 },
    ],
    taxRate: 0.19,
    taxLabel: "VAT 19%",
    iban: makeIban("DE", "123456780123456789"),
    footer: ["Please pay within 14 days."],
  },
  {
    id: "moorfield-print-invoice",
    kind: "invoice",
    output: "pdf",
    layout: "modern",
    accent: [0.55, 0.18, 0.2],
    vendor: {
      name: "Moorfield Print Co.",
      lines: ["Unit 9, Tannery Yard", "Leeds LS2 7HQ", "United Kingdom"],
      vatId: "GB284611930",
    },
    billTo: { name: "Fernhill Theatre Trust", lines: ["2 Market Street", "York YO1 8RT"] },
    invoiceNumber: "MP-7731",
    issueDate: "2026-09-29",
    dueDate: "2026-10-29",
    currency: "GBP",
    currencyMark: "£",
    dateStyle: "uk-long",
    numberStyle: "en",
    items: [
      { description: "A2 posters, 170gsm silk", quantity: 150, unitPrice: 2.4 },
      { description: "Programme booklets, 24pp", quantity: 400, unitPrice: 1.15 },
      { description: "Delivery to venue", quantity: 1, unitPrice: 35 },
    ],
    taxRate: 0.2,
    taxLabel: "VAT 20%",
    iban: makeIban("GB", "MOOR40051512345678"),
  },
  {
    id: "bluehollow-software-invoice",
    kind: "invoice",
    output: "pdf",
    layout: "modern",
    accent: [0.2, 0.3, 0.7],
    vendor: { name: "Bluehollow Software Ltd", lines: ["31 Quayside Lane", "Cork T12 X9P4, Ireland"], vatId: "IE6388047V" },
    billTo: { name: "Orchard Row Analytics", lines: ["500 Pine Street", "Denver, CO 80202"] },
    invoiceNumber: "BH-2026-1007",
    issueDate: "2026-10-01",
    dueDate: "2026-10-15",
    currency: "USD",
    currencyMark: "$",
    dateStyle: "iso",
    numberStyle: "en",
    items: [
      { description: "Team plan, 12 seats (October)", quantity: 12, unitPrice: 39 },
      { description: "Priority support add-on", quantity: 1, unitPrice: 149 },
    ],
    taxRate: 0,
    taxLabel: "Tax (reverse charge)",
  },
  {
    id: "cafe-lumen-receipt",
    kind: "receipt",
    output: "pdf",
    layout: "receipt",
    accent: [0.1, 0.1, 0.1],
    vendor: { name: "Café Lumen", lines: ["Rua das Flores 21", "1200-195 Lisboa"], vatId: "PT515803221" },
    invoiceNumber: "R-0091822",
    issueDate: "2026-10-21",
    currency: "EUR",
    currencyMark: "€",
    dateStyle: "eu-slash",
    numberStyle: "eu",
    items: [
      { description: "Flat white", quantity: 2, unitPrice: 3.4 },
      { description: "Pastel de nata", quantity: 3, unitPrice: 1.6 },
      { description: "Orange juice", quantity: 1, unitPrice: 4.2 },
    ],
    taxRate: 0.13,
    taxLabel: "IVA 13%",
  },
  {
    id: "tidewater-hardware-receipt",
    kind: "receipt",
    output: "pdf",
    layout: "receipt",
    accent: [0.1, 0.1, 0.1],
    vendor: { name: "Tidewater Hardware", lines: ["2209 Shoreline Blvd", "Mobile, AL 36602"] },
    invoiceNumber: "TW-558104",
    issueDate: "2026-10-18",
    currency: "USD",
    currencyMark: "$",
    dateStyle: "us-slash",
    numberStyle: "en",
    items: [
      { description: "Deck screws 2in (100)", quantity: 2, unitPrice: 8.49 },
      { description: "Exterior wood stain 1gal", quantity: 1, unitPrice: 34.99 },
      { description: "Paint brush 3in", quantity: 2, unitPrice: 6.25 },
      { description: "Drop cloth 9x12", quantity: 1, unitPrice: 12.5 },
      { description: "Sandpaper assorted", quantity: 3, unitPrice: 4.79 },
      { description: "Work gloves", quantity: 1, unitPrice: 9.99 },
    ],
    taxRate: 0.07,
    taxLabel: "Sales tax 7%",
  },
  {
    id: "redwing-translation-invoice",
    kind: "invoice",
    output: "pdf",
    layout: "two-page",
    accent: [0.6, 0.2, 0.12],
    vendor: {
      name: "Redwing Translation Services",
      lines: ["1600 Cedar Court", "Austin, TX 78701", "billing@redwing.test"],
    },
    billTo: { name: "Lumen Atlas Publishing", lines: ["90 Chapel Hill Drive", "Boston, MA 02108"] },
    invoiceNumber: "RW-10388",
    issueDate: "2026-10-09",
    dueDate: "2026-11-08",
    currency: "USD",
    currencyMark: "USD",
    dateStyle: "us-long",
    numberStyle: "en",
    items: [
      { description: "Chapter 1 translation (EN-ES)", quantity: 4200, unitPrice: 0.12 },
      { description: "Chapter 2 translation (EN-ES)", quantity: 3900, unitPrice: 0.12 },
      { description: "Chapter 3 translation (EN-ES)", quantity: 4550, unitPrice: 0.12 },
      { description: "Chapter 4 translation (EN-ES)", quantity: 3700, unitPrice: 0.12 },
      { description: "Chapter 5 translation (EN-ES)", quantity: 4100, unitPrice: 0.12 },
      { description: "Chapter 6 translation (EN-ES)", quantity: 4800, unitPrice: 0.12 },
      { description: "Chapter 7 translation (EN-ES)", quantity: 3650, unitPrice: 0.12 },
      { description: "Chapter 8 translation (EN-ES)", quantity: 4020, unitPrice: 0.12 },
      { description: "Chapter 9 translation (EN-ES)", quantity: 3880, unitPrice: 0.12 },
      { description: "Chapter 10 translation (EN-ES)", quantity: 4310, unitPrice: 0.12 },
      { description: "Glossary and style sheet", quantity: 1, unitPrice: 280 },
      { description: "Proofreading, chapters 1-5", quantity: 10, unitPrice: 45 },
      { description: "Proofreading, chapters 6-10", quantity: 11, unitPrice: 45 },
      { description: "Typesetting review", quantity: 6, unitPrice: 55 },
      { description: "Project management", quantity: 8, unitPrice: 60 },
      { description: "Rush delivery fee", quantity: 1, unitPrice: 150 },
    ],
    taxRate: 0,
    taxLabel: "Sales tax",
    footer: ["Payment terms: net 30 days."],
  },
  {
    id: "quarry-lane-bakery-receipt",
    kind: "receipt",
    output: "png",
    layout: "receipt",
    accent: [0.1, 0.1, 0.1],
    vendor: { name: "Quarry Lane Bakery", lines: ["14 Quarry Lane", "Bath BA1 2QL"], vatId: "GB193552807" },
    invoiceNumber: "QL-20931",
    issueDate: "2026-10-24",
    currency: "GBP",
    currencyMark: "£",
    dateStyle: "eu-slash",
    numberStyle: "en",
    items: [
      { description: "Sourdough loaf", quantity: 1, unitPrice: 4.5 },
      { description: "Cardamom bun", quantity: 4, unitPrice: 2.75 },
      { description: "Filter coffee", quantity: 2, unitPrice: 2.9 },
    ],
    taxRate: 0.2,
    taxLabel: "VAT 20%",
  },
  {
    id: "saltmarsh-electrical-invoice",
    kind: "invoice",
    output: "png",
    layout: "classic",
    accent: [0.75, 0.45, 0.05],
    vendor: {
      name: "Saltmarsh Electrical Services",
      lines: ["Unit 4, Docklands Business Park", "Galway H91 E2K3, Ireland"],
      vatId: "IE3318405TH",
    },
    billTo: { name: "Corrib Valley Dental", lines: ["8 Eyre Square", "Galway H91 K7P2"] },
    invoiceNumber: "SES-2291",
    issueDate: "2026-10-06",
    dueDate: "2026-11-05",
    currency: "EUR",
    currencyMark: "€",
    dateStyle: "eu-slash",
    numberStyle: "en",
    items: [
      { description: "Emergency call-out", quantity: 1, unitPrice: 95 },
      { description: "Labour (hours)", quantity: 5.5, unitPrice: 62 },
      { description: "LED panel 600x600", quantity: 8, unitPrice: 38.5 },
      { description: "Consumer unit upgrade", quantity: 1, unitPrice: 420 },
    ],
    taxRate: 0.135,
    taxLabel: "VAT 13.5%",
    iban: makeIban("IE", "SALT93115212345678"),
    footer: ["Payment due within 30 days."],
  },
  {
    id: "pinecrest-office-invoice",
    kind: "invoice",
    output: "png",
    layout: "modern",
    accent: [0.13, 0.45, 0.25],
    vendor: { name: "Pinecrest Office Supply", lines: ["8800 Commerce Way", "Columbus, OH 43215"] },
    billTo: { name: "Harbor & Vale Architects", lines: ["120 Front Street", "Cleveland, OH 44113"] },
    invoiceNumber: "PO-66120",
    issueDate: "2026-10-12",
    dueDate: "2026-11-11",
    currency: "USD",
    currencyMark: "$",
    dateStyle: "us-slash",
    numberStyle: "en",
    items: [
      { description: "Copy paper A4, 5 reams", quantity: 6, unitPrice: 24.99 },
      { description: "Gel pens, black (12)", quantity: 4, unitPrice: 11.5 },
      { description: "Desk organiser", quantity: 3, unitPrice: 18.75 },
      { description: "Whiteboard markers (8)", quantity: 5, unitPrice: 9.4 },
      { description: "Archive boxes (10)", quantity: 2, unitPrice: 27 },
      { description: "Monitor stand", quantity: 2, unitPrice: 46.2 },
    ],
    taxRate: 0.0575,
    taxLabel: "Sales tax 5.75%",
  },
  {
    id: "halvard-studio-invoice-scan",
    kind: "invoice",
    output: "jpg",
    layout: "classic",
    scan: { rotateDeg: -2.2, noise: 0.07, blur: 0.6 },
    accent: [0.2, 0.2, 0.2],
    vendor: {
      name: "Halvard Studio Oy",
      lines: ["Tehtaankatu 27 B", "00150 Helsinki, Finland"],
      vatId: "FI28831590",
    },
    billTo: { name: "Saimaa Outdoor Co", lines: ["Kauppakatu 9", "53100 Lappeenranta"] },
    invoiceNumber: "HS-1189",
    issueDate: "2026-09-15",
    dueDate: "2026-09-29",
    currency: "EUR",
    currencyMark: "EUR",
    dateStyle: "eu-dot",
    numberStyle: "en",
    items: [
      { description: "Product photography (day rate)", quantity: 2, unitPrice: 850 },
      { description: "Retouching per image", quantity: 24, unitPrice: 18 },
      { description: "Studio hire", quantity: 1, unitPrice: 300 },
    ],
    taxRate: 0.255,
    taxLabel: "VAT 25.5%",
    iban: makeIban("FI", "12345600000785"),
  },
  {
    id: "juniper-street-parking-receipt",
    kind: "receipt",
    output: "png",
    layout: "receipt",
    accent: [0.1, 0.1, 0.1],
    vendor: { name: "Juniper Street Parking", lines: ["Level 2, 45 Juniper Street", "Denver, CO 80204"] },
    invoiceNumber: "JP-31877",
    issueDate: "2026-10-27",
    currency: "USD",
    currencyMark: "$",
    dateStyle: "us-slash",
    numberStyle: "en",
    items: [{ description: "Parking 3 hours", quantity: 1, unitPrice: 15 }],
    taxRate: 0.08,
    taxLabel: "City parking tax 8%",
  },
];
