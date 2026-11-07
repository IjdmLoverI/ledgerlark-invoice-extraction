import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signWebhook, verifyWebhook } from "@/server/webhooks/signature";

const SECRET = "whsec_test_secret";
const BODY = JSON.stringify({ id: "evt_1", type: "document.processed", data: {} });

describe("webhook signatures", () => {
  it("signs t.body with HMAC-SHA256", () => {
    const header = signWebhook(SECRET, BODY, 1_790_000_000);
    const expected = createHmac("sha256", SECRET).update(`1790000000.${BODY}`).digest("hex");
    expect(header).toBe(`t=1790000000,v1=${expected}`);
  });

  it("verifies its own signature", () => {
    const now = 1_790_000_000_000;
    const header = signWebhook(SECRET, BODY, now / 1000);
    expect(verifyWebhook(SECRET, BODY, header, { now })).toEqual({ ok: true, timestamp: now / 1000 });
  });

  it("rejects a modified body or another secret", () => {
    const now = Date.now();
    const header = signWebhook(SECRET, BODY);
    expect(verifyWebhook(SECRET, BODY.replace("processed", "approved"), header, { now })).toEqual({
      ok: false,
      reason: "mismatch",
    });
    expect(verifyWebhook("whsec_other", BODY, header, { now })).toEqual({ ok: false, reason: "mismatch" });
  });

  it("rejects old timestamps (replay window)", () => {
    const header = signWebhook(SECRET, BODY, 1_000_000);
    expect(verifyWebhook(SECRET, BODY, header)).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects malformed headers", () => {
    expect(verifyWebhook(SECRET, BODY, null)).toEqual({ ok: false, reason: "malformed" });
    expect(verifyWebhook(SECRET, BODY, "v1=abc")).toEqual({ ok: false, reason: "malformed" });
    expect(verifyWebhook(SECRET, BODY, `t=${Math.floor(Date.now() / 1000)},v1=zz`)).toEqual({
      ok: false,
      reason: "mismatch",
    });
  });

  it("accepts any of several v1 signatures, for secret rotation", () => {
    const t = Math.floor(Date.now() / 1000);
    const good = signWebhook(SECRET, BODY, t).split(",")[1];
    const old = signWebhook("whsec_previous", BODY, t).split(",")[1];
    expect(verifyWebhook(SECRET, BODY, `t=${t},${old},${good}`).ok).toBe(true);
  });
});
