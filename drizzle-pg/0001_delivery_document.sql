ALTER TABLE "webhook_deliveries" ADD COLUMN "document_id" text;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "webhook_deliveries_document_idx" ON "webhook_deliveries" USING btree ("document_id");--> statement-breakpoint
UPDATE "webhook_deliveries" SET "document_id" = "payload"::jsonb #>> '{data,document,id}'
WHERE "payload"::jsonb #>> '{data,document,id}' IN (SELECT "id" FROM "documents");
