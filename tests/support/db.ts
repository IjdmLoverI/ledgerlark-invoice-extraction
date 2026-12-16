import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll } from "vitest";
import { createPersonalWorkspace } from "@/server/auth/workspace";
import { closeDb, db } from "@/server/db";
import { user } from "@/server/db/schema";
import { resetEnv } from "@/server/env";
import { randomBase62 } from "@/server/security/ids";

/** Points the app at a fresh SQLite file (and upload dir) for the current test file. */
export function withTempDatabase(extraEnv: Record<string, string> = {}) {
  let dir = "";
  const previous: Record<string, string | undefined> = {};
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "ledgerlark-test-"));
    const vars = { DATABASE_URL: `file:${path.join(dir, "test.db")}`, DATA_DIR: dir, ...extraEnv };
    for (const [k, v] of Object.entries(vars)) {
      previous[k] = process.env[k];
      process.env[k] = v;
    }
    closeDb();
    resetEnv();
    db();
  });
  afterAll(() => {
    closeDb();
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetEnv();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir: () => dir };
}

export async function createUserWithWorkspace(name = "Test User") {
  const now = new Date();
  const userId = randomBase62(32);
  await db()
    .insert(user)
    .values({
      id: userId,
      name,
      email: `${userId.slice(0, 8).toLowerCase()}@example.test`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
  const organizationId = await createPersonalWorkspace(userId, name);
  return { userId, organizationId };
}
