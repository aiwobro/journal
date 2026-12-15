-- V5.4 only. Stop writes and verify a backup first. No existing media or interactions are rewritten.
BEGIN IMMEDIATE;
CREATE TABLE `albums` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text,
	`visibility` text DEFAULT 'private',
	`reading_digest` text,
	`summary` text,
	`photos` text DEFAULT '[]',
	`owner_id` integer,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`_status` text DEFAULT 'draft',
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `albums_owner_idx` ON `albums` (`owner_id`);
CREATE INDEX `albums_updated_at_idx` ON `albums` (`updated_at`);
CREATE INDEX `albums_created_at_idx` ON `albums` (`created_at`);
CREATE INDEX `albums__status_idx` ON `albums` (`_status`);
CREATE TABLE `_albums_v` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parent_id` integer,
	`version_title` text,
	`version_visibility` text DEFAULT 'private',
	`version_reading_digest` text,
	`version_summary` text,
	`version_photos` text DEFAULT '[]',
	`version_owner_id` integer,
	`version_updated_at` text,
	`version_created_at` text,
	`version__status` text DEFAULT 'draft',
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`latest` integer,
	`autosave` integer,
	FOREIGN KEY (`parent_id`) REFERENCES `albums`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`version_owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `_albums_v_parent_idx` ON `_albums_v` (`parent_id`);
CREATE INDEX `_albums_v_version_version_owner_idx` ON `_albums_v` (`version_owner_id`);
CREATE INDEX `_albums_v_version_version_updated_at_idx` ON `_albums_v` (`version_updated_at`);
CREATE INDEX `_albums_v_version_version_created_at_idx` ON `_albums_v` (`version_created_at`);
CREATE INDEX `_albums_v_version_version__status_idx` ON `_albums_v` (`version__status`);
CREATE INDEX `_albums_v_created_at_idx` ON `_albums_v` (`created_at`);
CREATE INDEX `_albums_v_updated_at_idx` ON `_albums_v` (`updated_at`);
CREATE INDEX `_albums_v_latest_idx` ON `_albums_v` (`latest`);
CREATE INDEX `_albums_v_autosave_idx` ON `_albums_v` (`autosave`);

ALTER TABLE payload_locked_documents_rels ADD COLUMN albums_id integer REFERENCES albums(id) ON DELETE CASCADE;
CREATE INDEX payload_locked_documents_rels_albums_id_idx ON payload_locked_documents_rels (albums_id);
COMMIT;
