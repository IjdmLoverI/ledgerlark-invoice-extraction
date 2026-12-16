/**
 * Creates a demo account with processed sample documents:
 *   npm run seed
 * Credentials come from SEED_EMAIL / SEED_PASSWORD (see .env.example). Safe to re-run:
 * an existing demo user is left as it is.
 */
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { createPersonalWorkspace } from "../src/server/auth/workspace";
import { closeDb, db } from "../src/server/db";
import { account, documents, organization, user } from "../src/server/db/schema";
import { approveDocument } from "../src/server/documents/service";
import { importSamples } from "../src/server/documents/samples";
import { drainQueue } from "../src/server/queue/queue";
import { randomBase62 } from "../src/server/security/ids";
import { terminateOcr } from "../src/server/pipeline/text/ocr";
import { registerJobs } from "../src/server/worker";

const email = process.env.SEED_EMAIL ?? "demo@ledgerlark.test";
const password = process.env.SEED_PASSWORD ?? "demo-password-2026";

async function main() {
  const [existing] = await db().select().from(user).where(eq(user.email, email));
  if (existing) {
    console.log(`${email} already exists; nothing to do.`);
    return;
  }

  const now = new Date();
  const userId = randomBase62(32);
  await db()
    .insert(user)
    .values({ id: userId, name: "Dana Ortiz", email, emailVerified: true, createdAt: now, updatedAt: now });
  await db()
    .insert(account)
    .values({
      id: randomBase62(32),
      accountId: userId,
      providerId: "credential",
      userId,
      password: await hashPassword(password),
      createdAt: now,
      updatedAt: now,
    });
  const orgId = await createPersonalWorkspace(userId, "Dana");
  await db().update(organization).set({ name: "Harbor & Vale Architects" }).where(eq(organization.id, orgId));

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
