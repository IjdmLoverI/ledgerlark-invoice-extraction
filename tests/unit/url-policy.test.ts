import { describe, expect, it } from "vitest";
import { assertDeliverable, checkWebhookUrl } from "@/server/webhooks/url-policy";

describe("webhook URL policy", () => {
  it("requires https unless private URLs are allowed (local development)", () => {
    expect(checkWebhookUrl("https://hooks.example.com/ledgerlark", { allowPrivate: false }).ok).toBe(true);
    expect(checkWebhookUrl("http://hooks.example.com", { allowPrivate: false })).toMatchObject({ ok: false });
    expect(checkWebhookUrl("http://localhost:3213/webhooks", { allowPrivate: true }).ok).toBe(true);
  });

  it("refuses loopback and private targets in production", () => {
    for (const url of [
      "https://localhost/x",
      "https://127.0.0.1/x",
      "https://10.1.2.3/x",
      "https://192.168.0.5/x",
      "https://[::1]/x",
      "https://169.254.169.254/latest",
    ]) {
      expect(checkWebhookUrl(url, { allowPrivate: false }), url).toMatchObject({ ok: false });
    }
  });

  it("refuses credentials in the URL and garbage", () => {
    expect(checkWebhookUrl("https://user:pass@example.com", { allowPrivate: false })).toMatchObject({ ok: false });
    expect(checkWebhookUrl("not a url", { allowPrivate: true })).toMatchObject({ ok: false });
  });

  it("re-checks resolved addresses at delivery time", async () => {
    await expect(assertDeliverable(new URL("https://127.0.0.1/hook"), { allowPrivate: false })).rejects.toThrow(
      /private/,
    );
    await expect(assertDeliverable(new URL("http://127.0.0.1/hook"), { allowPrivate: true })).resolves.toBeUndefined();
  });
});
