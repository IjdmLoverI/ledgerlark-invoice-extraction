import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { signUp, uploadAndOpen } from "./helpers";

test("sign up → upload → review → approve → export CSV", async ({ page }) => {
  await signUp(page);
  await expect(page.getByRole("heading", { name: "Welcome, Mira" })).toBeVisible();
  await expect(page.getByText("0 / 50 pages").first()).toBeVisible();

  await uploadAndOpen(page, "alder-finch-design-invoice.pdf");

  // The preview shows the rendered page with a box over every extracted value.
  const preview = page.getByRole("region", { name: "Document preview" });
  await expect(preview.getByRole("img", { name: "Page 1 of the document" })).toBeVisible();
  // 8 header fields (no VAT ID or IBAN on this invoice) and 4 line items.
  await expect(preview.locator("[data-box]")).toHaveCount(12);
  await expect(page.getByText("All checks pass")).toBeVisible();

  // Focusing a field highlights its source; Alt+↓ moves to the next field.
  await page.getByLabel("Invoice number").focus();
  await expect(preview.locator('[data-box="invoiceNumber"]')).toHaveClass(/border-brand/);
  await page.keyboard.press("Alt+ArrowDown");
  await expect(page.getByLabel("Issue date")).toBeFocused();
  await expect(page.getByLabel("Invoice number")).toHaveValue("AF-2026-0142");

  // A reviewer edit is tracked and validated live.
  const total = page.getByLabel("Total", { exact: true });
  await total.fill("3900.00");
  await expect(page.getByText(/is \$3,907\.83, not the total \$3,900\.00/)).toBeVisible();
  await total.fill("3907.83");
  await expect(page.getByText("All checks pass")).toBeVisible();
  await page.getByLabel("Vendor").fill("Alder & Finch Design Studio LLC");
  await expect(page.getByText("Edited")).toBeVisible();

  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("Approved. Nothing else is waiting for review.")).toBeVisible();
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();

  await page.goto("/app/documents?status=approved");
  await page.getByRole("checkbox", { name: "Select alder-finch-design-invoice.pdf" }).check();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "CSV", exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^ledgerlark-documents-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile((await download.path())!, "utf8");
  const [header, row] = csv.trim().split("\r\n");
  expect(header).toContain("vendor_name,invoice_number,issue_date");
  expect(row).toContain("Alder & Finch Design Studio LLC,AF-2026-0142,2026-10-14,2026-11-13,USD,3610,297.83,3907.83");
  expect(row).toContain(",approved,");
});

test("magic link sign-in through the dev mailbox", async ({ page, context }) => {
  const { email } = await signUp(page, { name: "Theo Park", company: "Park & Lane" });
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page).toHaveURL("/");

  await page.goto("/sign-in");
  await page.getByRole("tab", { name: "Email link" }).click();
  await page.getByLabel("Work email").fill(email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  await page.getByRole("link", { name: "dev mailbox" }).first().click();
  const mail = page
    .getByRole("listitem")
    .filter({ hasText: "Your Ledgerlark sign-in link" })
    .filter({ hasText: email })
    .first();
  await page.goto((await mail.getByTestId("mail-link").getAttribute("href"))!);
  await expect(page).toHaveURL(/\/app/);
  await expect(page.getByRole("main").getByText("Park & Lane")).toBeVisible();
  expect((await context.cookies()).some((c) => c.name.includes("session_token"))).toBe(true);
});
