# Running on Postgres

The demo runs on SQLite so it starts with no services. The schema is written to move to Postgres without data-model changes:

- `src/server/db/schema/` is the SQLite schema the app uses today.
- `src/server/db/schema-pg/` is the same tables and columns for Postgres, with native types (`timestamptz`, `boolean`, `jsonb`, `serial`).
- `tests/unit/schema-parity.test.ts` fails if the two drift apart (tables, columns, nullability, primary keys, index names).
- `drizzle-pg/` holds the generated Postgres migration; regenerate it with `npm run db:generate:pg`.

All queries go through Drizzle's query builder with `await`, so most query code is dialect-neutral. The exceptions are the document search, which uses SQLite's `json_extract`, and the quota check below.

## Switching

1. Add a driver: `npm install pg` and `npm install -D @types/pg` (pin exact versions).
2. Point `src/server/db/index.ts` at Postgres. The change is contained in that file:

   ```ts
   import { drizzle } from "drizzle-orm/node-postgres";
   import { migrate } from "drizzle-orm/node-postgres/migrator";
   import { Pool } from "pg";
   import * as schema from "./schema-pg";

   const pool = new Pool({ connectionString: env().databaseUrl });
   export const db = () => drizzle(pool, { schema });
   // run once at deploy time instead of on connect:
   // await migrate(db(), { migrationsFolder: "drizzle-pg" });
   ```

   and re-export the tables from `./schema-pg` in `./schema/index.ts` (or change the imports from `@/server/db/schema` to `@/server/db/schema-pg`).

3. In `src/server/auth/auth.ts` set `drizzleAdapter(db(), { provider: "pg", schema: { ... } })`.
4. Apply the schema: `DATABASE_URL=postgres://... npx drizzle-kit migrate --config drizzle.pg.config.ts`.
5. Set `DATABASE_URL=postgres://user:pass@host:5432/ledgerlark` and drop the `file:` check in `sqlitePath`.

## What changes in behaviour

- **Queue claims.** SQLite serialises writes, so `UPDATE ... WHERE id IN (SELECT ... LIMIT 1) RETURNING` is enough. With several app instances on Postgres, add `FOR UPDATE SKIP LOCKED` to the inner select (Drizzle: `.for("update", { skipLocked: true })`) so two workers never take the same job.
- **Quota reservation.** `reservePages` checks and inserts in one transaction of SQLite's synchronous driver (`.get()`, `.run()`). On Postgres make that transaction asynchronous and lock the workspace's `subscriptions` row with `FOR UPDATE` in it.
- **Document search.** Replace `json_extract(data, '$.vendorName')` in `listDocuments` with `data->>'vendorName'`, the same for the invoice number.
- **Storage.** Uploads live on local disk (`DATA_DIR/uploads`). Several instances need shared storage: implement the functions in `src/server/storage.ts` against S3, R2 or GCS.
- **Rate limiting** of API keys is in memory per process; use Redis or the database when running more than one instance.
