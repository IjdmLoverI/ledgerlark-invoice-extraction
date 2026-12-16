/** Applies pending migrations to DATABASE_URL. The app also does this on first connection. */
import { closeDb, db, sqlitePath } from "../src/server/db";
import { env } from "../src/server/env";

db();
console.log(`Migrations applied to ${sqlitePath(env().databaseUrl)}`);
closeDb();
