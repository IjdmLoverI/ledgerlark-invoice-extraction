import { and, desc, eq, inArray, like, lt } from "drizzle-orm";
import { createPasswordUser } from "@/server/auth/password-user";
import { db } from "@/server/db";
import {
  billingEvents,
  documentLayouts,
  documents,
  jobs,
  member,
  organization,
  usageRecords,
  user,
} from "@/server/db/schema";
import { importSamples, listSampleFiles } from "@/server/documents/samples";
import { documentStats } from "@/server/documents/service";
import { env } from "@/server/env";
import { newId, randomBase62 } from "@/server/security/ids";
import { copyObject, documentPrefix, removePrefix } from "@/server/storage";

/** The login shown in the README and on the sign-in page. It opens a private copy, not a shared account. */
export const DEMO_LOGIN = { email: "demo@ledgerlark.test", password: "demo-password-2026" } as const;

/** Holds the samples after one extraction run. Nobody is a member of it; visitors get copies. */
export const DEMO_TEMPLATE_ID = "org_demo_template";
/** Only accounts on this reserved domain are ever deleted by the cleanup. */
const VISITOR_DOMAIN = "visitor.ledgerlark.test";
/** Each visitor's copy takes a few megabytes of disk; past this many, the oldest go early. */
export const MAX_DEMO_WORKSPACES = 300;
const CLEANUP_EVERY_MS = 10 * 60_000;

/** The document the dashboard points visitors to first: a skewed, noisy scan read with OCR. */
export const FEATURED_SAMPLE = "halvard-studio-invoice-scan.jpg";
/** Already approved in every copy, so the export and the dashboard have something to show. */
const APPROVED_SAMPLES = new Set([
  "bluehollow-software-invoice.pdf",
  "cafe-lumen-receipt.pdf",
  "moorfield-print-invoice.pdf",
  "tidewater-hardware-receipt.pdf",
]);

/** Queues the bundled samples for the template workspace; does nothing for those already there. */
export async function prepareDemoTemplate(): Promise<void> {
  await db()
    .insert(organization)
    .values({ id: DEMO_TEMPLATE_ID, name: "Demo template", slug: "demo-template", createdAt: new Date() })
    .onConflictDoNothing();
  const present = await db()
    .select({ filename: documents.filename })
    .from(documents)
    .where(eq(documents.organizationId, DEMO_TEMPLATE_ID));
  await importSamples(DEMO_TEMPLATE_ID, null, { skip: new Set(present.map((d) => d.filename)) });
}

/**
 * Fills a workspace with the processed samples by copying the template, so the visitor does not
 * wait for OCR. Until the template is ready, the samples are queued for this workspace instead.
 */
export async function copyDemoSamples(organizationId: string, userId: string, now = new Date()): Promise<void> {
  const rows = await db()
    .select({ doc: documents, layout: documentLayouts.layout })
    .from(documents)
    .innerJoin(documentLayouts, eq(documentLayouts.documentId, documents.id))
    .where(and(eq(documents.organizationId, DEMO_TEMPLATE_ID), eq(documents.status, "needs_review")));
  if (rows.length < (await listSampleFiles()).length) {
    await importSamples(organizationId, userId);
    return;
  }

  // Newest first in every list: the featured scan leads, approved documents come last.
  const rank = (filename: string) => (filename === FEATURED_SAMPLE ? 0 : APPROVED_SAMPLES.has(filename) ? 2 : 1);
  rows.sort((a, b) => rank(a.doc.filename) - rank(b.doc.filename) || a.doc.filename.localeCompare(b.doc.filename));

  const copies = rows.map(({ doc, layout }, index) => {
    const id = newId("doc");
    const from = documentPrefix(doc.organizationId, doc.id);
    const to = documentPrefix(organizationId, id);
    const keys: [string, string][] = [[doc.storageKey, doc.storageKey.replace(from, to)]];
    const pages = layout.pages.map((page) => {
      if (!page.preview) return page;
      const key = page.preview.key.replace(from, to);
      keys.push([page.preview.key, key]);
      return { ...page, preview: { ...page.preview, key } };
    });
    const createdAt = new Date(now.getTime() - (index + 1) * 4 * 60_000);
    const approved = APPROVED_SAMPLES.has(doc.filename);
    return {
      keys,
      layout: { documentId: id, layout: { ...layout, pages } },
      usage: { id: newId("use"), organizationId, documentId: id, pages: doc.pageCount, createdAt: now },
      doc: {
        ...doc,
        id,
        organizationId,
        uploadedById: userId,
        storageKey: keys[0]![1],
        status: approved ? ("approved" as const) : doc.status,
        createdAt,
        updatedAt: createdAt,
        processedAt: createdAt,
        approvedAt: approved ? now : null,
        approvedById: approved ? userId : null,
      },
    };
  });
  await Promise.all(copies.flatMap((c) => c.keys).map(([from, to]) => copyObject(from, to)));
  await db()
    .insert(documents)
    .values(copies.map((c) => c.doc));
  await db()
    .insert(documentLayouts)
    .values(copies.map((c) => c.layout));
  await db()
    .insert(usageRecords)
    .values(copies.map((c) => c.usage));
}

const refilling = new Set<string>();

/** Gives an empty demo workspace the samples again. Each copy takes disk space, so parallel requests get one. */
export async function refillDemoWorkspace(organizationId: string, userId: string): Promise<void> {
  if (refilling.has(organizationId)) return;
  refilling.add(organizationId);
  try {
    const { total } = await documentStats(organizationId);
    if (total === 0) await copyDemoSamples(organizationId, userId);
  } finally {
    refilling.delete(organizationId);
  }
}

/** A new account with its own copy of the sample workspace. Returns what is needed to sign it in. */
export async function createDemoVisitor(): Promise<{ email: string; password: string }> {
  const email = `${randomBase62(12).toLowerCase()}@${VISITOR_DOMAIN}`;
  const password = randomBase62(32);
  const { userId, organizationId } = await createPasswordUser({
    name: "Dana Ortiz",
    email,
    password,
    workspace: "Harbor & Vale Architects",
  });
  await copyDemoSamples(organizationId, userId);
  await purgeDemoVisitors();
  return { email, password };
}

/** Deletes visitors past their time (or over the cap) with their workspaces, files and finished jobs. */
export async function purgeDemoVisitors(now = new Date(), keep = MAX_DEMO_WORKSPACES): Promise<number> {
  const cutoff = new Date(now.getTime() - env().demoTtlHours * 60 * 60_000);
  const visitors = await db()
    .select({ id: user.id, createdAt: user.createdAt })
    .from(user)
    .where(like(user.email, `%@${VISITOR_DOMAIN}`))
    .orderBy(desc(user.createdAt));
  const expired = visitors.filter((v, index) => index >= keep || v.createdAt < cutoff).map((v) => v.id);

  for (const userId of expired) {
    const owned = await db()
      .select({ id: member.organizationId })
      .from(member)
      .where(and(eq(member.userId, userId), eq(member.role, "owner")));
    const ids = owned.map((o) => o.id);
    if (ids.length) {
      await db().delete(billingEvents).where(inArray(billingEvents.organizationId, ids));
      await db().delete(organization).where(inArray(organization.id, ids));
      for (const id of ids) await removePrefix(id);
    }
    await db().delete(user).where(eq(user.id, userId));
  }
  await db()
    .delete(jobs)
    .where(and(inArray(jobs.status, ["succeeded", "failed"]), lt(jobs.updatedAt, cutoff)));
  return expired.length;
}

/** Called once when a demo server boots. */
export async function startDemo(): Promise<void> {
  await prepareDemoTemplate();
  await purgeDemoVisitors();
  setInterval(() => {
    purgeDemoVisitors().catch((error) => console.error("[demo] cleanup failed", error));
  }, CLEANUP_EVERY_MS).unref();
}
