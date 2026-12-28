import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { QuotaExceededError } from "@/server/billing/quota";
import { createDocument } from "./service";

export const SAMPLES_DIR = path.resolve("samples");

export async function listSampleFiles(): Promise<string[]> {
  const names = await readdir(SAMPLES_DIR).catch(() => [] as string[]);
  return names.filter((n) => /\.(pdf|png|jpe?g)$/i.test(n)).sort();
}

/** Copies the bundled fictional samples into a workspace so the demo has data to review. */
export async function importSamples(
  organizationId: string,
  userId: string | null,
  { skip }: { skip?: ReadonlySet<string> } = {},
) {
  const files = (await listSampleFiles()).filter((name) => !skip?.has(name));
  let imported = 0;
  for (const name of files) {
    try {
      await createDocument({
        organizationId,
        filename: name,
        bytes: new Uint8Array(await readFile(path.join(SAMPLES_DIR, name))),
        source: "sample",
        uploadedById: userId,
      });
      imported++;
    } catch (error) {
      if (error instanceof QuotaExceededError) break;
      throw error;
    }
  }
  return { imported, available: files.length };
}
