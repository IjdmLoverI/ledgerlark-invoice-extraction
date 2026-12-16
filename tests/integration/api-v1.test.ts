import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET as getOne } from "@/app/api/v1/documents/[id]/route";
import { GET as list, POST as upload } from "@/app/api/v1/documents/route";
import { GET as openapi } from "@/app/api/v1/openapi.json/route";
import { createApiKey, revokeApiKey } from "@/server/api-keys/service";
import { deleteDocument } from "@/server/documents/service";
import { drainQueue } from "@/server/queue/queue";
import { createUserWithWorkspace, withTempDatabase } from "../support/db";

withTempDatabase();

const BASE = "http://localhost:3203/api/v1";
const SAMPLE = path.resolve("samples/alder-finch-design-invoice.pdf");

async function setup(scopes = ["documents:read", "documents:write"]) {
  const { organizationId, userId } = await createUserWithWorkspace();
  const key = await createApiKey(organizationId, { name: "test", scopes, createdById: userId });
  return { organizationId, key: key.secret, keyId: key.id };
}

async function uploadRequest(
  key: string | null,
  file: { name: string; bytes: Uint8Array; type: string },
  metadata?: string,
) {
  const form = new FormData();
  form.append("file", new File([Buffer.from(file.bytes)], file.name, { type: file.type }));
  if (metadata) form.append("metadata", metadata);
  return new Request(`${BASE}/documents`, {
    method: "POST",
    body: form,
    headers: key ? { Authorization: `Bearer ${key}` } : {},
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("POST /api/v1/documents → GET /api/v1/documents/:id", () => {
  it("accepts a PDF, processes it in the queue and returns the extraction", async () => {
    const { key } = await setup();
    const bytes = await readFile(SAMPLE);
    const created = await upload(
      await uploadRequest(key, { name: "alder.pdf", bytes, type: "application/pdf" }, '{"po_number":"PO-1182"}'),
    );
    expect(created.status).toBe(202);
    const doc = await created.json();
    expect(doc).toMatchObject({
      object: "document",
      status: "queued",
      pages: 1,
      source: "api",
      metadata: { po_number: "PO-1182" },
    });
    expect(created.headers.get("location")).toBe(`${BASE}/documents/${doc.id}`);

    await drainQueue();

    const fetched = await getOne(
      new Request(`${BASE}/documents/${doc.id}`, { headers: { Authorization: `Bearer ${key}` } }),
      params(doc.id),
    );
    expect(fetched.status).toBe(200);
    const body = await fetched.json();
    expect(body.status).toBe("needs_review");
    expect(body.extraction).toMatchObject({ extractor: "demo", text_source: "pdf-text", document_type: "invoice" });
    expect(body.extraction.fields.invoice_number).toMatchObject({ value: "AF-2026-0142" });
    expect(body.data).toMatchObject({ vendor_name: "Alder & Finch Design Studio", total: 3907.83, currency: "USD" });
    expect(body.data.line_items).toHaveLength(4);
    expect(body.validation).toEqual({ valid: true, issues: [] });
  });

  it("lists documents newest first with cursor pagination", async () => {
    const { key } = await setup();
    const bytes = await readFile(SAMPLE);
    for (const name of ["a.pdf", "b.pdf", "c.pdf"])
      await upload(await uploadRequest(key, { name, bytes, type: "application/pdf" }));
    const auth = { headers: { Authorization: `Bearer ${key}` } };
    const first = await (await list(new Request(`${BASE}/documents?limit=2`, auth))).json();
    expect(first.data.map((d: { filename: string }) => d.filename)).toEqual(["c.pdf", "b.pdf"]);
    expect(first.has_more).toBe(true);
    const second = await (
      await list(new Request(`${BASE}/documents?limit=2&cursor=${first.next_cursor}`, auth))
    ).json();
    expect(second.data.map((d: { filename: string }) => d.filename)).toEqual(["a.pdf"]);
    expect(second.has_more).toBe(false);
  });

  it("continues after the cursor's document was deleted, and rejects a forged cursor", async () => {
    const { organizationId, key } = await setup();
    const bytes = await readFile(SAMPLE);
    const ids: string[] = [];
    for (const name of ["a.pdf", "b.pdf", "c.pdf"]) {
      const res = await upload(await uploadRequest(key, { name, bytes, type: "application/pdf" }));
      ids.push((await res.json()).id);
    }
    const auth = { headers: { Authorization: `Bearer ${key}` } };
    const first = await (await list(new Request(`${BASE}/documents?limit=2`, auth))).json();
    expect(first.data.map((d: { filename: string }) => d.filename)).toEqual(["c.pdf", "b.pdf"]);

    await deleteDocument(organizationId, ids[1]!);
    const second = await (
      await list(new Request(`${BASE}/documents?limit=2&cursor=${first.next_cursor}`, auth))
    ).json();
    expect(second.data.map((d: { filename: string }) => d.filename)).toEqual(["a.pdf"]);

    const forged = await list(new Request(`${BASE}/documents?cursor=${ids[2]}`, auth));
    expect(forged.status).toBe(400);
    expect((await forged.json()).error.code).toBe("invalid_cursor");
  });
});

describe("API errors", () => {
  it("401 without a key and for a revoked key", async () => {
    const { organizationId, key, keyId } = await setup();
    const bytes = await readFile(SAMPLE);
    const missing = await upload(await uploadRequest(null, { name: "x.pdf", bytes, type: "application/pdf" }));
    expect(missing.status).toBe(401);
    expect((await missing.json()).error.code).toBe("unauthorized");

    await revokeApiKey(organizationId, keyId);
    const revoked = await list(new Request(`${BASE}/documents`, { headers: { Authorization: `Bearer ${key}` } }));
    expect(revoked.status).toBe(401);
    expect((await revoked.json()).error.code).toBe("invalid_api_key");
  });

  it("403 when the key lacks the scope", async () => {
    const { key } = await setup(["documents:read"]);
    const bytes = await readFile(SAMPLE);
    const res = await upload(await uploadRequest(key, { name: "x.pdf", bytes, type: "application/pdf" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("insufficient_scope");
  });

  it("415 for files that are not PDF, PNG or JPG, whatever their name says", async () => {
    const { key } = await setup();
    const res = await upload(
      await uploadRequest(key, {
        name: "invoice.pdf",
        bytes: new TextEncoder().encode("hello"),
        type: "application/pdf",
      }),
    );
    expect(res.status).toBe(415);
    expect((await res.json()).error.code).toBe("unsupported_type");
  });

  it("413 once the body passes the limit, also for a chunked body without Content-Length", async () => {
    const { key } = await setup();
    // Never ends: the handler must stop reading on its own instead of buffering it all.
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(new Uint8Array(256 * 1024)),
    });
    const chunked = await upload(
      new Request(`${BASE}/documents`, {
        method: "POST",
        body: endless,
        duplex: "half",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "multipart/form-data; boundary=x" },
      } as RequestInit),
    );
    expect(chunked.status).toBe(413);

    const declared = await upload(
      new Request(`${BASE}/documents`, {
        method: "POST",
        body: "x",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "multipart/form-data; boundary=x",
          "Content-Length": String(200 * 1024 * 1024),
        },
      }),
    );
    expect(declared.status).toBe(413);
  });

  it("400 for bad metadata and 404 for another workspace's document", async () => {
    const { key } = await setup();
    const bytes = await readFile(SAMPLE);
    const bad = await upload(await uploadRequest(key, { name: "x.pdf", bytes, type: "application/pdf" }, "[1,2]"));
    expect(bad.status).toBe(400);

    const other = await setup();
    const created = await (
      await upload(await uploadRequest(other.key, { name: "theirs.pdf", bytes, type: "application/pdf" }))
    ).json();
    const res = await getOne(
      new Request(`${BASE}/documents/${created.id}`, { headers: { Authorization: `Bearer ${key}` } }),
      params(created.id),
    );
    expect(res.status).toBe(404);
  });

  it("402 once the monthly page quota is used up", async () => {
    const { key } = await setup();
    const bytes = await readFile(path.resolve("samples/redwing-translation-invoice.pdf"));
    let last: Response | null = null;
    for (let i = 0; i < 26; i++) {
      last = await upload(await uploadRequest(key, { name: `r${i}.pdf`, bytes, type: "application/pdf" }));
      if (last.status !== 202) break;
    }
    expect(last!.status).toBe(402);
    expect((await last!.json()).error.code).toBe("quota_exceeded");
  });
});

describe("OpenAPI", () => {
  it("serves a 3.1 document with the endpoints, schemas and webhooks", async () => {
    const spec = await (await openapi()).json();
    expect(spec.openapi).toBe("3.1.0");
    expect(Object.keys(spec.paths)).toEqual(["/documents", "/documents/{id}"]);
    expect(spec.components.schemas.Document.properties.status.enum).toContain("needs_review");
    expect(spec.components.schemas.DocumentList.properties.data.items.$ref).toBe("#/components/schemas/Document");
    expect(Object.keys(spec.webhooks)).toContain("document.processed");
  });
});
