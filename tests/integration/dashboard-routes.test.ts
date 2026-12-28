import { beforeEach, expect, it, vi } from "vitest";
import { GET as exportDocuments } from "@/app/api/documents/export/route";
import { POST as upload } from "@/app/api/documents/route";
import type { AppContext } from "@/server/auth/session";
import { createUserWithWorkspace, withTempDatabase } from "../support/db";

const session = vi.hoisted(() => ({ context: null as unknown }));
vi.mock("@/server/auth/session", () => ({ getContext: async () => session.context }));

withTempDatabase({ EXTRACTOR: "openai", OPENAI_API_KEY: "test-key-never-used" });

const BASE = "http://localhost:3203/api/documents";
let context: AppContext;

beforeEach(async () => {
  const { userId, organizationId } = await createUserWithWorkspace();
  const organization = { id: organizationId, name: "Test", slug: "test" };
  context = {
    user: { id: userId, name: "Test", email: "test@example.test", emailVerified: true },
    sessionId: "session",
    organization,
    role: "owner",
    memberships: [{ ...organization, role: "owner" }],
  };
  session.context = context;
});

it("takes no upload from an unconfirmed address when a paid model reads it", async () => {
  const send = async () => {
    const request = new Request(BASE, {
      method: "POST",
      body: new FormData(),
      headers: { origin: "http://localhost:3203" },
    });
    const response = await upload(request);
    return [response.status, (await response.json()).error.code];
  };
  expect(await send()).toEqual([400, "missing_file"]);
  context.user.emailVerified = false;
  expect(await send()).toEqual([403, "email_unverified"]);
});

it("refuses a selection it cannot export whole instead of cutting it short", async () => {
  const select = (count: number) =>
    exportDocuments(new Request(`${BASE}/export?format=csv&ids=${Array.from({ length: count }, (_, i) => `d${i}`)}`));
  expect((await select(1_000)).status).toBe(200);
  expect((await select(1_001)).status).toBe(400);
});
