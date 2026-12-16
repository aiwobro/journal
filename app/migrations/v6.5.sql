-- V6.4 only. Stop writes and verify a backup before migrating. No content import.
BEGIN IMMEDIATE;
CREATE TABLE `moments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text,
	`visibility` text DEFAULT 'private',
	`reading_digest` text,
	`summary` text,
	`dates` text DEFAULT '{"start":"","display":4}',
	`date_key` text,
	`until_key` text,
	`approximate` integer DEFAULT false,
	`topic` text DEFAULT 'life',
	`featured` integer DEFAULT false,
	`listed` integer DEFAULT false,
	`backlink` integer DEFAULT false,
	`photos` text DEFAULT '[]',
	`links` text DEFAULT '[]',
	`map_review` text DEFAULT '{}',
	`owner_id` integer,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`_status` text DEFAULT 'draft',
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `moments_date_key_idx` ON `moments` (`date_key`);
CREATE INDEX `moments_owner_idx` ON `moments` (`owner_id`);
CREATE INDEX `moments_updated_at_idx` ON `moments` (`updated_at`);
CREATE INDEX `moments_created_at_idx` ON `moments` (`created_at`);
CREATE INDEX `moments__status_idx` ON `moments` (`_status`);
CREATE TABLE `_moments_v` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parent_id` integer,
	`version_title` text,
	`version_visibility` text DEFAULT 'private',
	`version_reading_digest` text,
	`version_summary` text,
	`version_dates` text DEFAULT '{"start":"","display":4}',
	`version_date_key` text,
	`version_until_key` text,
	`version_approximate` integer DEFAULT false,
	`version_topic` text DEFAULT 'life',
	`version_featured` integer DEFAULT false,
	`version_listed` integer DEFAULT false,
	`version_backlink` integer DEFAULT false,
	`version_photos` text DEFAULT '[]',
	`version_links` text DEFAULT '[]',
	`version_map_review` text DEFAULT '{}',
	`version_owner_id` integer,
	`version_updated_at` text,
	`version_created_at` text,
	`version__status` text DEFAULT 'draft',
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`latest` integer,
	`autosave` integer,
	FOREIGN KEY (`parent_id`) REFERENCES `moments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`version_owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `_moments_v_parent_idx` ON `_moments_v` (`parent_id`);
CREATE INDEX `_moments_v_version_version_date_key_idx` ON `_moments_v` (`version_date_key`);
CREATE INDEX `_moments_v_version_version_owner_idx` ON `_moments_v` (`version_owner_id`);
CREATE INDEX `_moments_v_version_version_updated_at_idx` ON `_moments_v` (`version_updated_at`);
CREATE INDEX `_moments_v_version_version_created_at_idx` ON `_moments_v` (`version_created_at`);
CREATE INDEX `_moments_v_version_version__status_idx` ON `_moments_v` (`version__status`);
CREATE INDEX `_moments_v_created_at_idx` ON `_moments_v` (`created_at`);
CREATE INDEX `_moments_v_updated_at_idx` ON `_moments_v` (`updated_at`);
CREATE INDEX `_moments_v_latest_idx` ON `_moments_v` (`latest`);
CREATE INDEX `_moments_v_autosave_idx` ON `_moments_v` (`autosave`);
ALTER TABLE payload_locked_documents_rels ADD COLUMN moments_id integer REFERENCES moments(id) ON DELETE CASCADE;
CREATE INDEX `payload_locked_documents_rels_moments_id_idx` ON `payload_locked_documents_rels` (`moments_id`);
-- public timeline index
CREATE INDEX moments_list ON moments(owner_id,date_key,id) WHERE _status='published' AND visibility='public' AND listed=1;
COMMIT;
