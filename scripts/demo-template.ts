/**
 * Processes the sample documents into the demo template: npm run demo:template
 * The Docker build runs it, so a demo server starts with the samples already read.
 * A server started without it does the same work in the background when it boots.
 */
import { eq } from "drizzle-orm";
import { closeDb, db } from "../src/server/db";
import { documents } from "../src/server/db/schema";
import { DEMO_TEMPLATE_ID, prepareDemoTemplate } from "../src/server/demo/workspace";
import { listSampleFiles } from "../src/server/documents/samples";
import { terminateOcr } from "../src/server/pipeline/text/ocr";
import { drainQueue } from "../src/server/queue/queue";
import { registerJobs } from "../src/server/worker";

async function main() {
  registerJobs();
  await prepareDemoTemplate();
  await drainQueue({ maxJobs: 200 });
  const docs = await db().select().from(documents).where(eq(documents.organizationId, DEMO_TEMPLATE_ID));
  const ready = docs.filter((doc) => doc.status === "needs_review").length;
  const expected = (await listSampleFiles()).length;
  if (ready !== expected) throw new Error(`Only ${ready} of ${expected} samples were processed.`);
  console.log(`Demo template ready: ${ready} documents.`);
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
