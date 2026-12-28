ALTER TABLE `webhook_deliveries` ADD `document_id` text REFERENCES documents(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `webhook_deliveries_document_idx` ON `webhook_deliveries` (`document_id`);--> statement-breakpoint
UPDATE `webhook_deliveries` SET `document_id` = json_extract(`payload`, '$.data.document.id')
WHERE json_extract(`payload`, '$.data.document.id') IN (SELECT `id` FROM `documents`);
