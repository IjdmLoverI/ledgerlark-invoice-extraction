import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { demoURL } from "../../playwright.config";
import { signUp } from "../e2e/helpers";

const OUT = path.resolve("docs/screenshots");
const shot = (page: Page, name: string, fullPage = false) =>
  page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });

test("the demo: dashboard, documents and review", async ({ page }) => {
  await page.goto(demoURL);
  await page.getByRole("button", { name: "Open the live demo" }).click();
  await expect(page.getByRole("link", { name: "Open the scan" })).toBeVisible();
  await shot(page, "dashboard");

  const review = async (vendor: string, field: string, name: string) => {
    await page.goto(`${demoURL}/app/documents`);
    await page.getByRole("link", { name: vendor }).click();
    await expect(page.getByRole("img", { name: "Page 1 of the document" })).toBeVisible();
    await page.getByLabel(field, { exact: true }).focus();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(800);
    await shot(page, name);
  };
  await review("Kestrelpoint Logistik GmbH", "Total", "review");
  await review("Halvard Studio Oy", "Total", "review-scan");

  await page.goto(`${demoURL}/app/documents`);
  await expect(page.getByText("Halvard Studio Oy")).toBeVisible();
  await shot(page, "documents");
});

// A demo only calls public addresses, so the delivery log is taken on the local server.
test("the webhook delivery log", async ({ page, request }) => {
  // playwright.screenshots.config.ts empties its own data directory before the server starts,
  // so this fixed address is new on every run.
  await signUp(page, { name: "Dana Ortiz", company: "Harbor & Vale Architects", email: "dana@harborvale.test" });
  await page.goto("/app/developers/api-keys");
  await page.getByLabel("Key name").fill("ERP sync");
  await page.getByRole("button", { name: "Create API key" }).click();
  await expect(page.getByTestId("revealed-secret")).toBeVisible();
  const apiKey = (await page.getByTestId("revealed-secret").textContent())!.trim();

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
});
