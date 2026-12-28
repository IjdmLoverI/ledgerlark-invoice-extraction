import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetRateLimits } from "@/server/api/rate-limit";
import { clientAddress, network, throttleAuth } from "@/server/auth/throttle";
import { resetEnv } from "@/server/env";

let previous: string | undefined;

beforeEach(() => {
  previous = process.env.AUTH_RATE_LIMIT;
  process.env.AUTH_RATE_LIMIT = "on";
  resetEnv();
  resetRateLimits();
});

afterEach(() => {
  if (previous === undefined) delete process.env.AUTH_RATE_LIMIT;
  else process.env.AUTH_RATE_LIMIT = previous;
  resetEnv();
  resetRateLimits();
});

const NOW = 1_800_000_000_000;

describe("auth server action throttling", () => {
  it("stops password guessing against one account even when the client rotates addresses", () => {
    const results = Array.from({ length: 6 }, (_, i) =>
      throttleAuth("sign-in", { address: `203.0.113.${i}`, email: "cfo@target.example" }, NOW),
    );
    expect(results.slice(0, 5)).toEqual([0, 0, 0, 0, 0]);
    expect(results[5]).toBeGreaterThan(0);
    // Another account from the same addresses is unaffected.
    expect(throttleAuth("sign-in", { address: "203.0.113.9", email: "ap@target.example" }, NOW)).toBe(0);
  });

  it("caps magic-link emails per inbox and recovers after the window", () => {
    const send = (at: number) =>
      throttleAuth("magic-link", { address: "198.51.100.7", email: "victim@corp.example" }, at);
    expect([send(NOW), send(NOW), send(NOW)]).toEqual([0, 0, 0]);
    expect(send(NOW)).toBeGreaterThan(0);
    expect(send(NOW + 600_000)).toBe(0);
  });

  it("limits sign-ups per client address", () => {
    const results = Array.from({ length: 6 }, (_, i) =>
      throttleAuth("sign-up", { address: "192.0.2.1", email: `new${i}@example.test` }, NOW),
    );
    expect(results.filter((wait) => wait > 0)).toHaveLength(1);
  });

  it("counts the addresses of one IPv6 network as one, and leaves IPv4 alone", () => {
    const open = (address: string) => throttleAuth("demo-workspace", { address }, NOW);
    const results = Array.from({ length: 11 }, (_, i) => open(`2001:db8:0:7::${i.toString(16)}`));
    expect(results.filter((wait) => wait > 0)).toHaveLength(1);
    expect(open("2001:db8:0:8::1")).toBe(0);
    expect(open("203.0.113.1")).toBe(0);
    expect(network("2001:0db8::1")).toBe(network("2001:db8:0:0:ffff::"));
    expect(network("::ffff:203.0.113.1")).toBe("203.0.113.1");
  });

  it("limits new demo workspaces for everyone together, whatever their addresses", () => {
    const results = Array.from({ length: 101 }, (_, i) =>
      throttleAuth("demo-workspace", { address: `198.51.${i}.1` }, NOW),
    );
    expect(results.filter((wait) => wait > 0)).toHaveLength(1);
  });

  it("is off when AUTH_RATE_LIMIT is off", () => {
    process.env.AUTH_RATE_LIMIT = "off";
    resetEnv();
    for (let i = 0; i < 20; i++) {
      expect(throttleAuth("sign-in", { address: "192.0.2.1", email: "a@example.test" }, NOW)).toBe(0);
    }
  });

  it("keys by the hop the nearest proxy added", () => {
    expect(clientAddress(new Headers({ "x-forwarded-for": "10.0.0.1, 203.0.113.5" }))).toBe("203.0.113.5");
    expect(clientAddress(new Headers({ "x-real-ip": "203.0.113.6" }))).toBe("203.0.113.6");
    expect(clientAddress(new Headers())).toBe("unknown");
  });

  it("looks past the CDN when two proxies are trusted, and never past the header", () => {
    const viaCdn = new Headers({ "x-forwarded-for": "203.0.113.5, 198.51.100.1" });
    expect(clientAddress(viaCdn, 2)).toBe("203.0.113.5");
    expect(clientAddress(new Headers({ "x-forwarded-for": "203.0.113.5" }), 2)).toBe("203.0.113.5");
  });
});
