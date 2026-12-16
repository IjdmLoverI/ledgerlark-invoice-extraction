import { z } from "zod";
import { env } from "@/server/env";
import { SIGNATURE_HEADER } from "@/server/webhooks/signature";
import { ApiDocumentListSchema, ApiDocumentSchema, ApiErrorSchema, WebhookEventSchema } from "./schemas";

function components() {
  const registry = z.registry<{ id: string }>();
  registry.add(ApiDocumentSchema, { id: "Document" });
  registry.add(ApiDocumentListSchema, { id: "DocumentList" });
  registry.add(ApiErrorSchema, { id: "Error" });
  registry.add(WebhookEventSchema, { id: "WebhookEvent" });
  const { schemas } = z.toJSONSchema(registry, { uri: (id) => `#/components/schemas/${id}`, unrepresentable: "any" });
  for (const schema of Object.values(schemas)) delete (schema as { $schema?: string }).$schema;
  return schemas;
}

const ref = (id: string) => ({ $ref: `#/components/schemas/${id}` });
const json = (schema: object, description: string) => ({ description, content: { "application/json": { schema } } });
const error = (description: string) => json(ref("Error"), description);

export function buildOpenApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Ledgerlark API",
      version: "1.0.0",
      description:
        "Upload invoices and receipts, then read the structured data once processing finishes. Processing is asynchronous: poll `GET /documents/{id}` or subscribe to the `document.processed` webhook.",
    },
    servers: [{ url: `${env().appUrl}/api/v1` }],
    security: [{ bearerAuth: [] }],
    tags: [{ name: "Documents" }],
    paths: {
      "/documents": {
        post: {
          tags: ["Documents"],
          operationId: "createDocument",
          summary: "Upload a document",
          description:
            "Accepts a PDF, PNG or JPG (up to 10 MB by default) and queues it for extraction. Requires the `documents:write` scope.",
          requestBody: {
            required: true,
            content: {
              "multipart/form-data": {
                schema: {
                  type: "object",
                  required: ["file"],
                  properties: {
                    file: { type: "string", format: "binary", description: "The document." },
                    metadata: {
                      type: "string",
                      description:
                        "Optional JSON object of up to 20 string values, returned unchanged with the document.",
                      examples: ['{"po_number":"PO-1182"}'],
                    },
                  },
                },
              },
            },
          },
          responses: {
            "202": json(ref("Document"), "Accepted and queued. `status` is `queued`."),
            "400": error("Missing file or invalid metadata."),
            "401": error("Missing or invalid API key."),
            "402": error("The workspace's monthly page quota is used up."),
            "403": error("The key lacks the `documents:write` scope."),
            "413": error("The file is too large."),
            "415": error("Not a PDF, PNG or JPG."),
            "422": error("The file could not be read or has too many pages."),
            "429": error("Rate limited; see `Retry-After`."),
          },
        },
        get: {
          tags: ["Documents"],
          operationId: "listDocuments",
          summary: "List documents",
          description: "Newest first, cursor-paginated. Requires the `documents:read` scope.",
          parameters: [
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
            {
              name: "cursor",
              in: "query",
              schema: { type: "string" },
              description:
                "`next_cursor` from the previous page (opaque; it stays valid if that page's documents are deleted).",
            },
            {
              name: "status",
              in: "query",
              schema: { type: "string", enum: ["queued", "processing", "needs_review", "approved", "failed"] },
            },
          ],
          responses: {
            "200": json(ref("DocumentList"), "A page of documents."),
            "400": error("`invalid_cursor` or `invalid_status`."),
            "401": error("Missing or invalid API key."),
            "403": error("The key lacks the `documents:read` scope."),
          },
        },
      },
      "/documents/{id}": {
        get: {
          tags: ["Documents"],
          operationId: "getDocument",
          summary: "Retrieve a document",
          description:
            "Returns the document with its extraction, validation and review state. Requires the `documents:read` scope.",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": json(ref("Document"), "The document."),
            "401": error("Missing or invalid API key."),
            "404": error("No such document in this workspace."),
          },
        },
      },
    },
    webhooks: Object.fromEntries(
      ["document.processed", "document.approved", "document.failed"].map((type) => [
        type,
        {
          post: {
            summary: `${type} event`,
            description: `Sent to every endpoint subscribed to \`${type}\`. Verify \`${SIGNATURE_HEADER}\` before trusting the body. Answer with any 2xx within 10 seconds; anything else is retried with backoff up to 6 attempts.`,
            parameters: [
              {
                name: SIGNATURE_HEADER,
                in: "header",
                required: true,
                schema: { type: "string" },
                description: '`t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with the endpoint secret>`',
              },
              { name: "Ledgerlark-Event-Id", in: "header", required: true, schema: { type: "string" } },
              { name: "Ledgerlark-Delivery-Attempt", in: "header", required: true, schema: { type: "integer" } },
            ],
            requestBody: { content: { "application/json": { schema: ref("WebhookEvent") } } },
            responses: { "2XX": { description: "Received." } },
          },
        },
      ]),
    ),
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description: "An API key created in Developers → API keys, e.g. `llk_…`.",
        },
      },
      schemas: components(),
    },
  };
}
