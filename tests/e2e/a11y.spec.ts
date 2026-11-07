import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { signUp, uploadAndOpen } from "./helpers";

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

test.describe("accessibility (axe, serious and critical)", () => {
  test("landing and pricing", async ({ page }) => {
    await page.goto("/");
    expect(await seriousViolations(page)).toEqual([]);
    await page.goto("/pricing");
    expect(await seriousViolations(page)).toEqual([]);
    await page.goto("/docs/api");
    expect(await seriousViolations(page)).toEqual([]);
  });

  test("dashboard and review screen", async ({ page }) => {
    await signUp(page, { name: "Lea Brandt", company: "Brandt Optics" });
    expect(await seriousViolations(page)).toEqual([]);
    await uploadAndOpen(page, "saltmarsh-electrical-invoice.png");
    await expect(page.getByRole("img", { name: "Page 1 of the document" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test("keyboard: the skip link comes first", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  });
});
