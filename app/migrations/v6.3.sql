-- V6.2 only. Stop writes, verify backup first. Preserve all existing content, including post_likes.
BEGIN IMMEDIATE;
CREATE TABLE `videos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text,
	`visibility` text DEFAULT 'private',
	`reading_digest` text,
	`artist` text,
	`place` text,
	`taken` text,
	`source_key` text,
	`seconds` numeric,
	`summary` text,
	`cover_id` integer,
	`owner_id` integer,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`_status` text DEFAULT 'draft',
	FOREIGN KEY (`cover_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `videos_cover_idx` ON `videos` (`cover_id`);
CREATE INDEX `videos_owner_idx` ON `videos` (`owner_id`);
CREATE INDEX `videos_updated_at_idx` ON `videos` (`updated_at`);
CREATE INDEX `videos_created_at_idx` ON `videos` (`created_at`);
CREATE INDEX `videos__status_idx` ON `videos` (`_status`);
CREATE TABLE `_videos_v` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parent_id` integer,
	`version_title` text,
	`version_visibility` text DEFAULT 'private',
	`version_reading_digest` text,
	`version_artist` text,
	`version_place` text,
	`version_taken` text,
	`version_source_key` text,
	`version_seconds` numeric,
	`version_summary` text,
	`version_cover_id` integer,
	`version_owner_id` integer,
	`version_updated_at` text,
	`version_created_at` text,
	`version__status` text DEFAULT 'draft',
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`latest` integer,
	`autosave` integer,
	FOREIGN KEY (`parent_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`version_cover_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`version_owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `_videos_v_parent_idx` ON `_videos_v` (`parent_id`);
CREATE INDEX `_videos_v_version_version_cover_idx` ON `_videos_v` (`version_cover_id`);
CREATE INDEX `_videos_v_version_version_owner_idx` ON `_videos_v` (`version_owner_id`);
CREATE INDEX `_videos_v_version_version_updated_at_idx` ON `_videos_v` (`version_updated_at`);
CREATE INDEX `_videos_v_version_version_created_at_idx` ON `_videos_v` (`version_created_at`);
CREATE INDEX `_videos_v_version_version__status_idx` ON `_videos_v` (`version__status`);
CREATE INDEX `_videos_v_created_at_idx` ON `_videos_v` (`created_at`);
CREATE INDEX `_videos_v_updated_at_idx` ON `_videos_v` (`updated_at`);
CREATE INDEX `_videos_v_latest_idx` ON `_videos_v` (`latest`);
CREATE INDEX `_videos_v_autosave_idx` ON `_videos_v` (`autosave`);

ALTER TABLE payload_locked_documents_rels ADD COLUMN videos_id integer REFERENCES videos(id) ON DELETE CASCADE;
CREATE INDEX payload_locked_documents_rels_videos_id_idx ON payload_locked_documents_rels (videos_id);
COMMIT;
