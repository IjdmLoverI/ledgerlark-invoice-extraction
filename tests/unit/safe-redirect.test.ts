import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "@/server/http";

const APP = "https://app.ledgerlark.test";

describe("safeRedirectPath", () => {
  it("keeps paths inside the app, with their query", () => {
    expect(safeRedirectPath("/app/documents?status=failed", APP)).toBe("/app/documents?status=failed");
    expect(safeRedirectPath("/accept-invite/inv_1", APP)).toBe("/accept-invite/inv_1");
  });

  it.each([
    "//evil.example/login",
    "/\\evil.example/login",
    "/\t/evil.example",
    "/\n/evil.example",
    "https://evil.example/",
    "javascript:alert(1)",
    "evil.example",
    "",
  ])("refuses %j", (next) => {
    expect(safeRedirectPath(next, APP)).toBe("/app");
  });

  it("falls back when the value is missing", () => {
    expect(safeRedirectPath(null, APP)).toBe("/app");
  });
});
