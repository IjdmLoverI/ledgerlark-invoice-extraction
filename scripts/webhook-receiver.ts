/**
 * A tiny local webhook consumer for the demo and the e2e tests.
 *
 *   npm run webhook:receiver                      # listens on :3213
 *   WEBHOOK_SECRET=whsec_... npm run webhook:receiver   # also verifies signatures
 *
 * POST /webhooks            records a delivery (add ?fail=N to answer 500 to the first N tries of each event)
 * GET  /events              recorded deliveries as JSON
 * DELETE /events            clears them
 * PUT  /secret              sets the secret to verify with: {"secret":"whsec_..."}
 * GET  /                    a small HTML log
 */
import { createServer, type IncomingMessage } from "node:http";
import { SIGNATURE_HEADER, verifyWebhook } from "../src/server/webhooks/signature";

const port = Number(process.env.WEBHOOK_RECEIVER_PORT ?? 3213);
let secret = process.env.WEBHOOK_SECRET ?? null;

type Received = {
  receivedAt: string;
  eventId: string | null;
  eventType: string | null;
  attempt: string | null;
  signature: string | null;
  verified: boolean | null;
  status: number;
  body: string;
};

const received: Received[] = [];
const triesByEvent = new Map<string, number>();

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function header(req: IncomingMessage, name: string): string | null {
  const value = req.headers[name.toLowerCase()];
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  const send = (status: number, body: unknown, type = "application/json") => {
    res.writeHead(status, { "Content-Type": type });
    res.end(type === "application/json" ? JSON.stringify(body) : String(body));
  };

  if (req.method === "POST" && url.pathname === "/webhooks") {
    const body = await readBody(req);
    const eventId = header(req, "Ledgerlark-Event-Id");
    const signature = header(req, SIGNATURE_HEADER);
    const verified = secret ? verifyWebhook(secret, body, signature).ok : null;

    const failFirst = Number(url.searchParams.get("fail") ?? 0);
    const tries = (triesByEvent.get(eventId ?? "") ?? 0) + 1;
    triesByEvent.set(eventId ?? "", tries);
    const status = verified === false ? 400 : tries <= failFirst ? 500 : 200;

    received.unshift({
      receivedAt: new Date().toISOString(),
      eventId,
      eventType: header(req, "Ledgerlark-Event-Type"),
      attempt: header(req, "Ledgerlark-Delivery-Attempt"),
      signature,
      verified,
      status,
      body,
    });
    received.splice(200);
    console.log(`${status} ${header(req, "Ledgerlark-Event-Type")} ${eventId} verified=${verified}`);
    return send(
      status,
      status === 200 ? { received: true } : { error: status === 400 ? "bad signature" : "simulated failure" },
    );
  }
  if (req.method === "GET" && url.pathname === "/events") return send(200, received);
  if (req.method === "DELETE" && url.pathname === "/events") {
    received.length = 0;
    triesByEvent.clear();
    return send(200, { cleared: true });
  }
  if (req.method === "PUT" && url.pathname === "/secret") {
    const parsed = JSON.parse((await readBody(req)) || "{}") as { secret?: string };
    secret = parsed.secret ?? null;
    return send(200, { verifying: Boolean(secret) });
  }
  if (req.method === "GET" && url.pathname === "/health") return send(200, { ok: true });
  if (req.method === "GET" && url.pathname === "/") {
    const rows = received
      .map(
        (r) =>
          `<tr><td>${escapeHtml(r.receivedAt)}</td><td>${escapeHtml(r.eventType ?? "")}</td><td>${r.status}</td><td>${
            r.verified === null ? "not checked" : r.verified ? "valid" : "INVALID"
          }</td><td><code>${escapeHtml(r.body.slice(0, 160))}</code></td></tr>`,
      )
      .join("");
    return send(
      200,
      `<!doctype html><meta charset="utf-8"><title>Webhook receiver</title><body style="font-family:system-ui;padding:24px"><h1>Local webhook receiver</h1><p>${received.length} deliveries. Signature check: ${secret ? "on" : "off"}.</p><table border="1" cellpadding="6" style="border-collapse:collapse"><tr><th>Received</th><th>Event</th><th>Status</th><th>Signature</th><th>Body</th></tr>${rows}</table></body>`,
      "text/html; charset=utf-8",
    );
  }
  send(404, { error: "not found" });
});

server.listen(port, () => {
  console.log(`Webhook receiver on http://localhost:${port}/webhooks (signature check ${secret ? "on" : "off"})`);
});
