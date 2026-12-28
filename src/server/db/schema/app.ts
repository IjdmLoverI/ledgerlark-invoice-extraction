import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { Extraction, InvoiceData } from "@/lib/invoice";
import type { DocumentLayout } from "@/lib/layout";
import type { PlanId } from "@/lib/plans";
import type { ValidationReport } from "@/lib/validation";
import { organization, user } from "./auth";

const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const createdAt = () =>
  timestamp("created_at")
    .notNull()
    .$defaultFn(() => new Date());

export const DOCUMENT_STATUSES = ["queued", "processing", "needs_review", "approved", "failed"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const documents = sqliteTable(
  "documents",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    uploadedById: text("uploaded_by_id").references(() => user.id, { onDelete: "set null" }),
    apiKeyId: text("api_key_id"),
    source: text("source", { enum: ["upload", "api", "sample"] }).notNull(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    pageCount: integer("page_count").notNull(),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull(),
    status: text("status", { enum: DOCUMENT_STATUSES }).notNull().default("queued"),
    extraction: text("extraction", { mode: "json" }).$type<Extraction>(),
    data: text("data", { mode: "json" }).$type<InvoiceData>(),
    validation: text("validation", { mode: "json" }).$type<ValidationReport>(),
    metadata: text("metadata", { mode: "json" }).$type<Record<string, string>>(),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
    processedAt: timestamp("processed_at"),
    approvedAt: timestamp("approved_at"),
    approvedById: text("approved_by_id").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [
    index("documents_org_created_idx").on(t.organizationId, t.createdAt),
    index("documents_org_status_idx").on(t.organizationId, t.status),
  ],
);

/** Text with positions, kept apart from `documents` so list queries stay small. */
export const documentLayouts = sqliteTable("document_layouts", {
  documentId: text("document_id")
    .primaryKey()
    .references(() => documents.id, { onDelete: "cascade" }),
  layout: text("layout", { mode: "json" }).$type<DocumentLayout>().notNull(),
  createdAt: createdAt(),
});

export const JOB_STATUSES = ["queued", "running", "succeeded", "failed"] as const;

export const jobs = sqliteTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    payload: text("payload", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
    status: text("status", { enum: JOB_STATUSES }).notNull().default("queued"),
    priority: integer("priority").notNull().default(0),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    runAt: timestamp("run_at").notNull(),
    lockedAt: timestamp("locked_at"),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [index("jobs_ready_idx").on(t.status, t.runAt)],
);

export const apiKeys = sqliteTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull(),
    scopes: text("scopes", { mode: "json" }).$type<string[]>().notNull(),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at"),
    revokedAt: timestamp("revoked_at"),
  },
  (t) => [uniqueIndex("api_keys_hash_idx").on(t.hash), index("api_keys_org_idx").on(t.organizationId)],
);

export const webhookEndpoints = sqliteTable(
  "webhook_endpoints",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    description: text("description"),
    events: text("events", { mode: "json" }).$type<string[]>().notNull(),
    secretSealed: text("secret_sealed").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("webhook_endpoints_org_idx").on(t.organizationId)],
);

export const DELIVERY_STATUSES = ["pending", "succeeded", "failed"] as const;

export const webhookDeliveries = sqliteTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    endpointId: text("endpoint_id")
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").notNull(),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    payload: text("payload").notNull(),
    /** The document whose data the payload holds: deleting it deletes that copy too. */
    documentId: text("document_id").references(() => documents.id, { onDelete: "cascade" }),
    status: text("status", { enum: DELIVERY_STATUSES }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at"),
    lastStatusCode: integer("last_status_code"),
    lastError: text("last_error"),
    lastDurationMs: integer("last_duration_ms"),
    createdAt: createdAt(),
    deliveredAt: timestamp("delivered_at"),
  },
  (t) => [
    index("webhook_deliveries_org_created_idx").on(t.organizationId, t.createdAt),
    index("webhook_deliveries_endpoint_idx").on(t.endpointId),
    index("webhook_deliveries_document_idx").on(t.documentId),
  ],
);

export const webhookAttempts = sqliteTable(
  "webhook_attempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    deliveryId: text("delivery_id")
      .notNull()
      .references(() => webhookDeliveries.id, { onDelete: "cascade" }),
    attempt: integer("attempt").notNull(),
    statusCode: integer("status_code"),
    error: text("error"),
    durationMs: integer("duration_ms").notNull(),
    responseSnippet: text("response_snippet"),
    createdAt: createdAt(),
  },
  (t) => [index("webhook_attempts_delivery_idx").on(t.deliveryId)],
);

export const SUBSCRIPTION_STATUSES = [
  "active",
  "trialing",
  "past_due",
  "canceled",
  "incomplete",
  "unpaid",
  "none",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const subscriptions = sqliteTable(
  "subscriptions",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    plan: text("plan").$type<PlanId>().notNull().default("free"),
    status: text("status", { enum: SUBSCRIPTION_STATUSES }).notNull().default("none"),
    provider: text("provider", { enum: ["stripe", "fake"] }),
    customerId: text("customer_id"),
    subscriptionId: text("subscription_id"),
    priceId: text("price_id"),
    currentPeriodStart: timestamp("current_period_start"),
    currentPeriodEnd: timestamp("current_period_end"),
    cancelAtPeriodEnd: integer("cancel_at_period_end", { mode: "boolean" }).notNull().default(false),
    lastEventAt: timestamp("last_event_at"),
    updatedAt: timestamp("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("subscriptions_customer_idx").on(t.customerId)],
);

/** Every billing webhook event seen, so a redelivered event is applied once. */
export const billingEvents = sqliteTable("billing_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  provider: text("provider", { enum: ["stripe", "fake"] }).notNull(),
  organizationId: text("organization_id"),
  eventCreatedAt: timestamp("event_created_at").notNull(),
  receivedAt: timestamp("received_at")
    .notNull()
    .$defaultFn(() => new Date()),
  outcome: text("outcome").notNull(),
});

export const fakeCheckoutSessions = sqliteTable("fake_checkout_sessions", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  plan: text("plan").$type<PlanId>().notNull(),
  customerId: text("customer_id").notNull(),
  customerEmail: text("customer_email").notNull(),
  status: text("status", { enum: ["open", "complete", "expired"] })
    .notNull()
    .default("open"),
  successUrl: text("success_url").notNull(),
  cancelUrl: text("cancel_url").notNull(),
  createdAt: createdAt(),
});

export const usageRecords = sqliteTable(
  "usage_records",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // No foreign key: pages are reserved before the document row exists, and usage
    // must outlive deleted documents.
    documentId: text("document_id"),
    pages: integer("pages").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("usage_records_org_created_idx").on(t.organizationId, t.createdAt)],
);

/** Outgoing mail in demo mode; read on /dev/mailbox. */
export const devEmails = sqliteTable("dev_emails", {
  id: text("id").primaryKey(),
  to: text("to").notNull(),
  subject: text("subject").notNull(),
  html: text("html").notNull(),
  text: text("text").notNull(),
  createdAt: createdAt(),
});
