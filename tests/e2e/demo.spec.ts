import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import ExcelJS from "exceljs";

// These run against a second server with DEMO_MODE=true (see playwright.config.ts), as a stranger would meet it.

async function openDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open the live demo" }).click();
  await expect(page).toHaveURL(/\/app$/);
}

async function savedWorkbook(page: Page, click: () => Promise<void>) {
  const downloading = page.waitForEvent("download");
  await click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await readFile((await download.path())!)) as unknown as ExcelJS.Buffer);
  return workbook;
}

const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("one click → scanned invoice beside its fields → approve → Excel", async ({ page }) => {
  await openDemo(page);
  await expect(page.getByText("Your private demo workspace.")).toBeVisible();
  await page.getByRole("link", { name: "Open the scan" }).click();

  const preview = page.getByRole("region", { name: "Document preview" });
  await expect(preview.getByRole("img", { name: "Page 1 of the document" })).toBeVisible();
  await expect(page.getByLabel("Invoice number")).toHaveValue("HS-1189");
  await page.getByLabel("IBAN").focus();
  await expect(preview.locator('[data-box="iban"]')).toBeInViewport();

  await page.getByTestId("approve").click();
  await expect(page.getByText("Approved the previous document.")).toBeVisible();
  const workbook = await savedWorkbook(page, () => page.getByRole("link", { name: "Download it as Excel" }).click());
  const row = workbook.getWorksheet("Documents")!.getRow(2);
  expect(row.values).toEqual(expect.arrayContaining(["Halvard Studio Oy", "HS-1189", 3052.16, "FI2112345600000785"]));
  expect(workbook.getWorksheet("Line items")!.rowCount).toBe(4);
});

// The samples are read when the image is built, so only an upload shows that OCR and PDF rendering work in it.
test("a visitor's own scan and PDF are read", async ({ page }) => {
  await openDemo(page);
  await page
    .locator('input[type="file"]')
    .setInputFiles(["samples/saltmarsh-electrical-invoice.png", "samples/kestrelpoint-logistik-invoice.pdf"]);
  await expect(page.getByRole("status").filter({ hasText: "Queued 2 documents" })).toBeVisible();
  await page.goto("/app/documents");
  // Newest first: the two uploads are above the samples.
  for (const row of [1, 2]) {
    await expect(page.getByRole("row").nth(row).getByText("Needs review")).toBeVisible({ timeout: 60_000 });
  }
  await page.getByRole("row").nth(1).getByRole("link").click();
  await expect(page.getByRole("img", { name: "Page 1 of the document" })).toBeVisible();
});

test("the published login opens a private copy; accounts and the mailbox are closed", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByLabel("Work email")).toHaveValue("demo@ledgerlark.test");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("link", { name: "Needs review 8" })).toBeVisible();

  expect((await page.goto("/dev/mailbox"))!.status()).toBe(404);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Dev mailbox" })).toHaveCount(0);
});

test("deleting a document asks first", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("link", { name: "Open the scan" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Delete this document?")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Halvard Studio Oy" })).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page).toHaveURL(/\/app\/documents$/);
  await expect(page.getByText("halvard-studio-invoice-scan.jpg")).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("editing a field keeps it on the screen, and no page scrolls sideways", async ({ page }) => {
    await openDemo(page);
    expect(await sidewaysScroll(page)).toBe(0);
    await page.getByRole("link", { name: "Open the scan" }).click();
    const iban = page.getByLabel("IBAN");
    await iban.scrollIntoViewIfNeeded();
    await iban.click();
    await expect(page.locator('[data-box="iban"]')).toHaveClass(/border-2/);
    await page.waitForTimeout(1_000); // a smooth scroll would still be running
    await expect(iban).toBeInViewport();

    const reviewPage = page.url();
    await page.goto("/app/developers/api-keys");
    await page.getByLabel("Key name").fill("ERP sync"); // the key table only appears with a key in it
    await page.getByRole("button", { name: "Create API key" }).click();
    await expect(page.getByTestId("revealed-secret")).toBeVisible();

    for (const path of [
      reviewPage,
      "/",
      "/pricing",
      "/docs/api",
      "/app/documents",
      "/app/billing",
      "/app/developers/api-keys",
      "/app/developers/webhooks",
      "/app/settings/members",
    ]) {
      await page.goto(path);
      expect.soft(await sidewaysScroll(page), path).toBe(0);
    }
  });
});
