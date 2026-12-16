import { defineConfig } from "drizzle-kit";

/** Postgres migrations from the mirror schema; see docs/postgres.md. */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema-pg/index.ts",
  out: "./drizzle-pg",
  dbCredentials: { url: process.env.DATABASE_URL ?? "postgres://localhost:5432/ledgerlark" },
});
