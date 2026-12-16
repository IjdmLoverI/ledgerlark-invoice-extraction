import { getTableConfig as pgConfig, PgTable } from "drizzle-orm/pg-core";
import { getTableConfig as sqliteConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import * as sqlite from "@/server/db/schema";
import * as pg from "@/server/db/schema-pg";

function sqliteTables() {
  return (Object.values(sqlite) as unknown[])
    .filter((v): v is SQLiteTable => v instanceof SQLiteTable)
    .map((t) => sqliteConfig(t));
}
function pgTables() {
  return (Object.values(pg) as unknown[]).filter((v): v is PgTable => v instanceof PgTable).map((t) => pgConfig(t));
}

describe("Postgres schema mirror", () => {
  it("has the same tables", () => {
    expect(
      pgTables()
        .map((t) => t.name)
        .sort(),
    ).toEqual(
      sqliteTables()
        .map((t) => t.name)
        .sort(),
    );
  });

  it("has the same columns, nullability and primary keys in every table", () => {
    const pgByName = new Map(pgTables().map((t) => [t.name, t]));
    for (const table of sqliteTables()) {
      const mirror = pgByName.get(table.name)!;
      const shape = (cols: { name: string; notNull: boolean; primary: boolean }[]) =>
        cols.map((c) => `${c.name}:${c.notNull ? "nn" : "null"}:${c.primary ? "pk" : ""}`).sort();
      expect(shape(mirror.columns), table.name).toEqual(shape(table.columns));
      expect(mirror.indexes.map((i) => i.config.name).sort(), table.name).toEqual(
        table.indexes.map((i) => i.config.name).sort(),
      );
    }
  });
});
