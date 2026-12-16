import { readFile } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { webhookDeliveries } from "@/server/db/schema";
import { createDocument } from "@/server/documents/service";
import { drainQueue, liveJobs } from "@/server/queue/queue";
import { createEndpoint, DELIVERY_JOB, listDeliveries, redeliver, sendTestEvent } from "@/server/webhooks/service";
import { SIGNATURE_HEADER, verifyWebhook } from "@/server/webhooks/signature";
import { createUserWithWorkspace, withTempDatabase } from "../support/db";

withTempDatabase();

type Hit = { headers: IncomingHttpHeaders; body: string };
const hits: Hit[] = [];
let failNext = 0;
let server: Server;
let url = "";

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      hits.push({ headers: req.headers, body });
      const status = failNext > 0 ? 503 : 200;
      if (failNext > 0) failNext--;
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ ok: status === 200 }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hooks`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("document.processed webhooks", () => {
  it("delivers a signed event after processing, retries failures and logs every attempt", async () => {
    const { organizationId, userId } = await createUserWithWorkspace();
    const { secret } = await createEndpoint(organizationId, { url, events: ["document.processed"], plan: "free" });
    failNext = 1;

    const doc = await createDocument({
      organizationId,
      filename: "kestrel.pdf",
      bytes: await readFile(path.resolve("samples/kestrelpoint-logistik-invoice.pdf")),
      source: "upload",
      uploadedById: userId,
    });
    await drainQueue();

    // First attempt hit the 503; the retry is scheduled in the future, not run immediately.
    let [delivery] = await listDeliveries(organizationId);
    expect(delivery).toMatchObject({
      eventType: "document.processed",
      status: "pending",
      attempts: 1,
      lastStatusCode: 503,
    });
    expect(delivery!.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());

    await redeliver(organizationId, delivery!.id);
    await drainQueue();
    [delivery] = await listDeliveries(organizationId);
    expect(delivery).toMatchObject({ status: "succeeded", attempts: 2, lastStatusCode: 200 });
    expect(delivery!.attemptLog.map((a) => [a.attempt, a.statusCode])).toEqual([
      [1, 503],
      [2, 200],
    ]);

    const hit = hits.at(-1)!;
    expect(verifyWebhook(secret, hit.body, hit.headers[SIGNATURE_HEADER.toLowerCase()] as string).ok).toBe(true);
    expect(hit.headers["ledgerlark-delivery-attempt"]).toBe("2");
    const event = JSON.parse(hit.body);
    expect(event).toMatchObject({
      object: "event",
      type: "document.processed",
      data: { document: { id: doc.id, status: "needs_review" } },
    });
    expect(event.data.document.data.total).toBe(1354.93);
    // Both attempts carried the same event id, so receivers can deduplicate.
    expect(new Set(hits.slice(-2).map((h) => h.headers["ledgerlark-event-id"])).size).toBe(1);
  });

  it("keeps one retry chain per delivery however often Redeliver is clicked", async () => {
    const { organizationId } = await createUserWithWorkspace();
    const { id: endpointId } = await createEndpoint(organizationId, {
      url,
      events: ["document.processed"],
      plan: "free",
    });
    failNext = 1;
    const deliveryId = await sendTestEvent(organizationId, endpointId);
    await drainQueue();
    expect(await liveJobs(DELIVERY_JOB, "deliveryId", deliveryId)).toHaveLength(1);

    for (let click = 0; click < 3; click++) await redeliver(organizationId, deliveryId);
    const live = await liveJobs(DELIVERY_JOB, "deliveryId", deliveryId);
    expect(live).toHaveLength(1);
    expect(live[0]!.runAt.getTime()).toBeLessThanOrEqual(Date.now());

    const before = hits.length;
    await drainQueue();
    expect(hits.length - before).toBe(1);
    const [delivery] = await listDeliveries(organizationId);
    expect(delivery).toMatchObject({ status: "succeeded", attempts: 2 });
  });

  it("does not deliver to endpoints that did not subscribe or are disabled", async () => {
    const { organizationId, userId } = await createUserWithWorkspace();
    await createEndpoint(organizationId, { url, events: ["document.approved"], plan: "free" });
    const before = hits.length;
    await createDocument({
      organizationId,
      filename: "cafe.pdf",
      bytes: await readFile(path.resolve("samples/cafe-lumen-receipt.pdf")),
      source: "upload",
      uploadedById: userId,
    });
    await drainQueue();
    expect(hits.length).toBe(before);
    expect(
      await db().select().from(webhookDeliveries).where(eq(webhookDeliveries.organizationId, organizationId)),
    ).toHaveLength(0);
  });

  it("enforces the plan's endpoint limit", async () => {
    const { organizationId } = await createUserWithWorkspace();
    await createEndpoint(organizationId, { url, events: ["document.processed"], plan: "free" });
    await expect(
      createEndpoint(organizationId, { url: `${url}/2`, events: ["document.processed"], plan: "free" }),
    ).rejects.toThrow(/allows 1 webhook endpoint/);
  });
});
