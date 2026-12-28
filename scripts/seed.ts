/**
 * Creates a demo account with processed sample documents:
 *   npm run seed
 * Credentials come from SEED_EMAIL / SEED_PASSWORD (see .env.example). Safe to re-run:
 * an existing demo user is left as it is.
 */
import { eq } from "drizzle-orm";
import { createPasswordUser } from "../src/server/auth/password-user";
import { closeDb, db } from "../src/server/db";
import { documents, user } from "../src/server/db/schema";
import { approveDocument } from "../src/server/documents/service";
import { importSamples } from "../src/server/documents/samples";
import { env } from "../src/server/env";
import { drainQueue } from "../src/server/queue/queue";
import { terminateOcr } from "../src/server/pipeline/text/ocr";
import { registerJobs } from "../src/server/worker";

const email = process.env.SEED_EMAIL ?? "demo@ledgerlark.test";
const password = process.env.SEED_PASSWORD ?? "demo-password-2026";

async function main() {
  const local = ["localhost", "127.0.0.1"].includes(new URL(env().appUrl).hostname);
  if (!process.env.SEED_PASSWORD && (env().isProd || !local)) {
    throw new Error("The default password is published in this repository. Set SEED_PASSWORD to seed this server.");
  }

  const [existing] = await db().select().from(user).where(eq(user.email, email));
  if (existing) {
    console.log(`${email} already exists; nothing to do.`);
    return;
  }

  const { userId, organizationId: orgId } = await createPasswordUser({
    name: "Dana Ortiz",
    email,
    password,
    workspace: "Harbor & Vale Architects",
  });

  registerJobs();
  const { imported } = await importSamples(orgId, userId);
  console.log(`Imported ${imported} samples, processing…`);
  await drainQueue({ maxJobs: 200 });

  // Approve a few so exports and the dashboard have something to show.
  const ready = await db().select().from(documents).where(eq(documents.organizationId, orgId));
  for (const doc of ready.filter((d) => d.status === "needs_review" && d.validation?.valid).slice(0, 4)) {
    await approveDocument(orgId, doc.id, doc.data, userId);
  }
  console.log(`Seeded ${email} / ${password} with ${ready.length} documents.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await terminateOcr();
    closeDb();
  });
