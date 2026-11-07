import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

test("upgrade through the simulated Stripe Checkout raises the quota", async ({ page }) => {
  await signUp(page, { name: "Ines Varga", company: "Varga Freight" });
  await page.goto("/app/billing");
  await expect(page.getByTestId("current-plan")).toHaveText("Free");
  await expect(page.getByTestId("usage-limit")).toHaveText("0 / 50");

  await page.getByRole("button", { name: "Upgrade to Pro" }).click();
  await expect(page).toHaveURL(/\/billing\/fake-checkout\/cs_fake_/);
  await expect(page.getByText("Subscribe to Ledgerlark Pro")).toBeVisible();
  await expect(page.getByText("$29.00").first()).toBeVisible();

  await page.getByRole("button", { name: "Subscribe (simulated)" }).click();
  await expect(page).toHaveURL(/\/app\/billing\?checkout=success/);
  await expect(page.getByText("Your subscription is active")).toBeVisible();
  await expect(page.getByTestId("current-plan")).toHaveText("Pro");
  await expect(page.getByTestId("usage-limit")).toHaveText("0 / 1,000");
  await expect(page.getByText(/Renews on .* at \$29\/month/)).toBeVisible();

  // The simulated Customer Portal sends subscription.updated through the same handler.
  await page.getByRole("button", { name: "Manage subscription" }).click();
  await expect(page).toHaveURL(/\/billing\/fake-portal/);
  await page.getByRole("button", { name: /Switch to Business/ }).click();
  await expect(page.getByText("Updated. A signed customer.subscription event")).toBeVisible();
  await page.getByRole("link", { name: "← Return to Ledgerlark" }).click();
  await expect(page.getByTestId("current-plan")).toHaveText("Business");
  await expect(page.getByTestId("usage-limit")).toHaveText("0 / 5,000");
});
