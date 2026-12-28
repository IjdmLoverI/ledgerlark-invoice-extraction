import { expect, test } from "@playwright/test";
import { confirmEmail, signUp, uniqueEmail } from "./helpers";

test("an owner invites a colleague, who joins the workspace as a member", async ({ page, browser }) => {
  await signUp(page, { name: "Aino Virta", company: "Virta Dental" });
  const colleague = uniqueEmail("colleague");

  await page.goto("/app/settings/members");
  await page.getByLabel("Email").fill(colleague);
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText(`Invitation sent to ${colleague}.`)).toBeVisible();
  await expect(page.getByText("Pending invitations")).toBeVisible();

  // The colleague signs up in a separate browser session and opens the emailed link.
  const other = await browser.newContext();
  const theirs = await other.newPage();
  await theirs.goto("/sign-up");
  await theirs.getByLabel("Your name").fill("Noor Haddad");
  await theirs.getByLabel("Work email").fill(colleague);
  await theirs.getByLabel("Password").fill("colleague-password-1");
  await theirs.getByRole("button", { name: "Create account" }).click();
  await expect(theirs).toHaveURL(/\/app/);

  const openMail = async (subject: string) => {
    await theirs.goto("/dev/mailbox");
    const mail = theirs.getByRole("listitem").filter({ hasText: subject }).filter({ hasText: colleague }).first();
    await theirs.goto((await mail.getByTestId("mail-link").getAttribute("href"))!);
  };
  // Signing up with the invited address is not enough: whoever joins must be able to read its mail.
  await openMail("invited you to Virta Dental");
  await expect(theirs.getByRole("heading", { name: "Join Virta Dental" })).toBeVisible();
  await expect(theirs.getByText("Confirm your email address first")).toBeVisible();
  await confirmEmail(theirs, colleague);
  await openMail("invited you to Virta Dental");
  await theirs.getByRole("button", { name: "Accept and open the workspace" }).click();
  await expect(theirs).toHaveURL(/\/app$/);
  await expect(theirs.getByRole("main").getByText("Virta Dental")).toBeVisible();

  // Members cannot manage keys; the owner sees the new member in the list.
  await theirs.goto("/app/developers/api-keys");
  await expect(theirs.getByText("Only workspace admins and owners can create or revoke keys.")).toBeVisible();
  await other.close();

  await page.reload();
  await expect(page.getByText("Noor Haddad", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Role for Noor Haddad")).toHaveValue("member");
});
