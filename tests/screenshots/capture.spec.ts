import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { signUp } from "../e2e/helpers";

const OUT = path.resolve("docs/screenshots");
const shot = (page: Page, name: string, fullPage = false) =>
  page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });

test("capture product screenshots", async ({ page, request }) => {
  await page.goto("/");
  await shot(page, "landing");
  await page.goto("/pricing");
  await shot(page, "pricing");

  // playwright.screenshots.config.ts empties its own data directory before the server starts,
  // so this fixed address is new on every run.
  await signUp(page, { name: "Dana Ortiz", company: "Harbor & Vale Architects", email: "dana@harborvale.test" });
  await page.getByRole("button", { name: "Load sample documents" }).click();
  await expect(page).toHaveURL(/\/app\/documents/);
  await expect(page.getByText("Needs review").first()).toBeVisible();
  await expect(page.locator("tbody").getByText(/^(Processing|Queued)$/)).toHaveCount(0, { timeout: 120_000 });

  // Approve a few documents so the dashboard shows a realistic mix.
  for (const file of ["bluehollow-software-invoice.pdf", "cafe-lumen-receipt.pdf", "tidewater-hardware-receipt.pdf"]) {
    await page.goto("/app/documents?status=needs_review");
    await page.getByRole("row").filter({ hasText: file }).getByRole("link").click();
    await page.getByTestId("approve").click();
    await page.waitForURL(/\/app\/documents\//);
    await page.waitForLoadState("networkidle");
  }

  await page.goto("/app");
  await shot(page, "dashboard");
  await page.goto("/app/documents");
  await shot(page, "documents");

  await page.goto("/app/documents?status=needs_review");
  await page.getByRole("row").filter({ hasText: "kestrelpoint-logistik-invoice.pdf" }).getByRole("link").click();
  await expect(page.getByRole("img", { name: "Page 1 of the document" })).toBeVisible();
  await page.getByLabel("Total", { exact: true }).focus();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(800);
  await shot(page, "review");

  await page.goto("/app/documents?status=needs_review");
  await page.getByRole("row").filter({ hasText: "halvard-studio-invoice-scan.jpg" }).getByRole("link").click();
  await expect(page.getByRole("img", { name: "Page 1 of the document" })).toBeVisible();
  await page.getByLabel("IBAN").focus();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(800);
  await shot(page, "review-scan");

  await page.goto("/app/developers/api-keys");
  await page.getByLabel("Key name").fill("ERP sync");
  await page.getByRole("button", { name: "Create API key" }).click();
  await expect(page.getByTestId("revealed-secret")).toBeVisible();
  const apiKey = (await page.getByTestId("revealed-secret").textContent())!.trim();
  await shot(page, "api-keys");

  await page.goto("/app/developers/webhooks");
  await page.getByLabel("Endpoint URL").fill("http://localhost:3213/webhooks");
  await page.getByLabel("Description").fill("Local receiver");
  await page.getByRole("button", { name: "Add endpoint" }).click();
  await expect(page.getByTestId("revealed-secret")).toBeVisible();
  await page.getByRole("button", { name: "Send test event" }).click();
  const upload = await request.post("/api/v1/documents", {
    headers: { Authorization: `Bearer ${apiKey}` },
    multipart: {
      file: {
        name: "moorfield.pdf",
        mimeType: "application/pdf",
        buffer: await readFile(path.resolve("samples/moorfield-print-invoice.pdf")),
      },
    },
  });
  expect(upload.status()).toBe(202);
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("delivery-log").getByText("succeeded")).toHaveCount(2, { timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  await page.getByTestId("delivery-log").locator("summary").first().click();
  await shot(page, "webhooks", true);

  await page.goto("/app/billing");
  await page.getByRole("button", { name: "Upgrade to Pro" }).click();
  await expect(page).toHaveURL(/fake-checkout/);
  await shot(page, "checkout");
  await page.getByRole("button", { name: "Subscribe (simulated)" }).click();
  await expect(page.getByTestId("current-plan")).toHaveText("Pro");
  await shot(page, "billing", true);
});
