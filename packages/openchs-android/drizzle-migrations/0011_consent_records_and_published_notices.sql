CREATE TABLE `published_consent_notice` (
	`uuid` text PRIMARY KEY NOT NULL,
	`subject_type_uuid` text,
	`version_label` text,
	`version_order` integer,
	`status` text,
	`reconsent_required` integer DEFAULT 0,
	`published_date_time` integer,
	`documents` text,
	`complete_languages` text DEFAULT '[]',
	`voided` integer DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX `idx_published_consent_notice_voided` ON `published_consent_notice` (`voided`);--> statement-breakpoint
CREATE TABLE `consent` (
	`uuid` text PRIMARY KEY NOT NULL,
	`individual_uuid` text,
	`published_notice_uuid` text,
	`notice_language` text,
	`consent_date` integer,
	`signer` text,
	`guardian_name` text,
	`guardian_relationship` text,
	`guardian_phone` text,
	`guardian_identified_by` text,
	`guardian_identified_by_note` text,
	`guardianship_basis` text,
	`review_flagged` integer,
	`field_worker_confirmed` integer,
	`observations` text DEFAULT '[]',
	`saved_date_time` integer,
	`source` text,
	`voided` integer DEFAULT 0,
	`created_by` text,
	`created_by_uuid` text,
	`last_modified_by` text,
	`last_modified_by_uuid` text,
	FOREIGN KEY (`individual_uuid`) REFERENCES `individual`(`uuid`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_consent_individual_uuid` ON `consent` (`individual_uuid`);--> statement-breakpoint
CREATE INDEX `idx_consent_voided` ON `consent` (`voided`);--> statement-breakpoint
CREATE TABLE `consent_withdrawal` (
	`uuid` text PRIMARY KEY NOT NULL,
	`individual_uuid` text,
	`consent_uuid` text,
	`published_notice_uuid` text,
	`notice_language` text,
	`withdrawal_date` integer,
	`requested_by` text,
	`method` text,
	`reason` text,
	`observations` text DEFAULT '[]',
	`saved_date_time` integer,
	`source` text,
	`voided` integer DEFAULT 0,
	`created_by` text,
	`created_by_uuid` text,
	`last_modified_by` text,
	`last_modified_by_uuid` text,
	FOREIGN KEY (`individual_uuid`) REFERENCES `individual`(`uuid`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_consent_withdrawal_individual_uuid` ON `consent_withdrawal` (`individual_uuid`);--> statement-breakpoint
CREATE INDEX `idx_consent_withdrawal_voided` ON `consent_withdrawal` (`voided`);--> statement-breakpoint
ALTER TABLE `draft_subject` ADD `consent_draft` text;