import { describe, expect, it } from "vitest";
import type { LookupAddress } from "node:dns";
import { assertDeliverable, checkWebhookUrl, guardedLookup, isPrivateAddress } from "@/server/webhooks/url-policy";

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

  it("refuses IPv6 forms that carry a private IPv4 address, and other reserved ranges", () => {
    for (const url of [
      "https://[::ffff:127.0.0.1]:8443/x",
      "https://[::ffff:169.254.169.254]/latest",
      "https://[::ffff:7f00:1]/x",
      "https://[64:ff9b::a9fe:a9fe]/latest",
      "https://[2002:7f00:1::1]/x",
      "https://[::127.0.0.1]/x",
      "https://[fe90::1]/x",
      "https://[fd12:3456::1]/x",
      "https://[ff02::1]/x",
      "https://198.18.0.1/x",
      "https://224.0.0.251/x",
      "https://240.0.0.1/x",
      "https://255.255.255.255/x",
    ]) {
      expect(checkWebhookUrl(url, { allowPrivate: false }), url).toMatchObject({ ok: false });
    }
  });

  it("still allows public addresses, including a public IPv4 behind a mapped or NAT64 prefix", () => {
    for (const address of ["93.184.216.34", "2606:4700:4700::1111", "::ffff:5db8:d822", "64:ff9b::5db8:d822"]) {
      expect(isPrivateAddress(address), address).toBe(false);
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
    await expect(
      assertDeliverable(new URL("https://[::ffff:a9fe:a9fe]/latest"), { allowPrivate: false }),
    ).rejects.toThrow(/private/);
  });

  it("checks the addresses the delivery socket connects to, so a rebinding name is refused", async () => {
    const resolve = (allowPrivate: boolean) =>
      new Promise<LookupAddress[]>((done, fail) =>
        guardedLookup({ allowPrivate })("localhost", { all: true }, (error, addresses) =>
          error ? fail(error) : done(addresses as LookupAddress[]),
        ),
      );
    await expect(resolve(false)).rejects.toThrow(/private/);
    expect((await resolve(true)).length).toBeGreaterThan(0);
  });
});
