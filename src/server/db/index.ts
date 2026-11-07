import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { env } from "@/server/env";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema>;

type Connection = { url: string; db: Db; sqlite: Database.Database };

const globalForDb = globalThis as unknown as { __ledgerlarkDb?: Connection };

export function sqlitePath(url: string): string {
  if (url === ":memory:") return url;
  if (!url.startsWith("file:")) {
    throw new Error(`DATABASE_URL must be a file: URL for SQLite (got "${url}"). See docs/postgres.md for Postgres.`);
  }
  return path.resolve(url.slice("file:".length));
}

function connect(url: string): Connection {
  const file = sqlitePath(url);
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: path.resolve("drizzle") });
  return { url, db, sqlite };
}

/** One connection per process (and per DATABASE_URL, so tests can point at a temp file). */
export function db(): Db {
  const url = env().databaseUrl;
  const current = globalForDb.__ledgerlarkDb;
  if (current && current.url === url) return current.db;
  current?.sqlite.close();
  globalForDb.__ledgerlarkDb = connect(url);
  return globalForDb.__ledgerlarkDb.db;
}

export function closeDb(): void {
  globalForDb.__ledgerlarkDb?.sqlite.close();
  globalForDb.__ledgerlarkDb = undefined;
}
