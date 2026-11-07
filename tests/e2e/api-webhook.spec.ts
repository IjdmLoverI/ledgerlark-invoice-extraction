import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { confirmEmail, SAMPLES, signUp } from "./helpers";

const RECEIVER = "http://localhost:3213";

type Received = { eventType: string | null; verified: boolean | null; status: number; body: string };

test("API key → upload through the API → signed webhook reaches the local receiver", async ({ page, request }) => {
  const { email } = await signUp(page, { name: "Omar Reyes", company: "Reyes Imports", confirm: false });

  // Keys outlive sessions, so an unconfirmed address cannot create one.
  await page.goto("/app/developers/api-keys");
  await page.getByLabel("Key name").fill("ERP sync");
  await page.getByRole("button", { name: "Create API key" }).click();
  await expect(page.getByText("Confirm your email address first")).toBeVisible();
  await confirmEmail(page, email);

  await page.goto("/app/developers/api-keys");
  await page.getByLabel("Key name").fill("ERP sync");
  await page.getByRole("button", { name: "Create API key" }).click();
  const apiKey = (await page.getByTestId("revealed-secret").textContent())!.trim();
  expect(apiKey).toMatch(/^llk_/);
  await expect(page.getByText("ERP sync", { exact: true })).toBeVisible();

  await page.goto("/app/developers/webhooks");
  await page.getByLabel("Endpoint URL").fill(`${RECEIVER}/webhooks`);
  await page.getByLabel("Description").fill("Local receiver");
  await page.getByRole("button", { name: "Add endpoint" }).click();
  const secret = (await page.getByTestId("revealed-secret").textContent())!.trim();
  expect(secret).toMatch(/^whsec_/);

  // The receiver verifies signatures with the endpoint's secret.
  await request.delete(`${RECEIVER}/events`);
  await request.put(`${RECEIVER}/secret`, { data: { secret } });

  const upload = await request.post("/api/v1/documents", {
    headers: { Authorization: `Bearer ${apiKey}` },
    multipart: {
      file: {
        name: "moorfield.pdf",
        mimeType: "application/pdf",
        buffer: await readFile(path.join(SAMPLES, "moorfield-print-invoice.pdf")),
      },
      metadata: JSON.stringify({ po_number: "PO-2207" }),
    },
  });
  expect(upload.status()).toBe(202);
  const created = await upload.json();
  expect(created).toMatchObject({ status: "queued", metadata: { po_number: "PO-2207" } });

  let event: Received | undefined;
  await expect
    .poll(
      async () => {
        const events = (await (await request.get(`${RECEIVER}/events`)).json()) as Received[];
        event = events.find((e) => e.eventType === "document.processed");
        return event?.status;
      },
      { timeout: 60_000 },
    )
    .toBe(200);
  expect(event!.verified).toBe(true);
  const payload = JSON.parse(event!.body);
  expect(payload.data.document).toMatchObject({
    id: created.id,
    status: "needs_review",
    data: { invoice_number: "MP-7731", currency: "GBP" },
  });

  const fetched = await request.get(`/api/v1/documents/${created.id}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  expect((await fetched.json()).data.total).toBe(payload.data.document.data.total);

  await page.reload();
  const log = page.getByTestId("delivery-log");
  await expect(log.getByText("document.processed").first()).toBeVisible();
  await expect(log.getByText("succeeded").first()).toBeVisible();
  await expect(log.getByText(/HTTP 200/).first()).toBeVisible();
});
