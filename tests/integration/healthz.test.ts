import { expect, it } from "vitest";
import { GET } from "@/app/healthz/route";
import { closeDb } from "@/server/db";
import { resetEnv } from "@/server/env";
import { withTempDatabase } from "../support/db";

const temp = withTempDatabase();

it("answers ok while the database can be read, and 503 when it cannot", async () => {
  expect((await GET()).status).toBe(200);

  const url = process.env.DATABASE_URL;
  closeDb();
  // A folder cannot be made inside a file, on any system.
  process.env.DATABASE_URL = `file:${temp.dir()}/test.db/nested/test.db`;
  resetEnv();
  expect((await GET()).status).toBe(503);
  process.env.DATABASE_URL = url;
  resetEnv();
});
