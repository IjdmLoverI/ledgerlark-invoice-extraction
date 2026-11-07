import path from "node:path";
import { expect, type Page } from "@playwright/test";

export const SAMPLES = path.resolve("samples");

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.test`;
}

export async function signUp(
  page: Page,
  { name = "Mira Holt", company = "Northfield Supply", email = uniqueEmail("e2e") } = {},
) {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Company").fill(company);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill("e2e-password-2026");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app\?welcome=1/);
  return { email };
}

/** Uploads through the dashboard dropzone and waits until the document is ready for review. */
export async function uploadAndOpen(page: Page, file: string) {
  await page.goto("/app");
  await page.locator('input[type="file"]').setInputFiles(path.join(SAMPLES, file));
  await expect(page.getByRole("status").filter({ hasText: "Queued 1 document" })).toBeVisible();
  await page.goto("/app/documents");
  const row = page.getByRole("row").filter({ hasText: file });
  await expect(row.getByText("Needs review")).toBeVisible({ timeout: 60_000 });
  await row.getByRole("link").click();
  await expect(page.getByRole("region", { name: "Extracted data" })).toBeVisible();
}
