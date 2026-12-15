-- V6.3 only. Stop writes, verify backups first. Do not rewrite post_likes or media.
BEGIN IMMEDIATE;
CREATE TABLE `places` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text,
	`visibility` text DEFAULT 'private',
	`reading_digest` text,
	`summary` text,
	`position` text DEFAULT '{"mode":"hidden"}',
	`works` text DEFAULT '[]',
	`owner_id` integer,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`_status` text DEFAULT 'draft',
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `places_owner_idx` ON `places` (`owner_id`);
CREATE INDEX `places_updated_at_idx` ON `places` (`updated_at`);
CREATE INDEX `places_created_at_idx` ON `places` (`created_at`);
CREATE INDEX `places__status_idx` ON `places` (`_status`);
CREATE TABLE `_places_v` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parent_id` integer,
	`version_title` text,
	`version_visibility` text DEFAULT 'private',
	`version_reading_digest` text,
	`version_summary` text,
	`version_position` text DEFAULT '{"mode":"hidden"}',
	`version_works` text DEFAULT '[]',
	`version_owner_id` integer,
	`version_updated_at` text,
	`version_created_at` text,
	`version__status` text DEFAULT 'draft',
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`latest` integer,
	`autosave` integer,
	FOREIGN KEY (`parent_id`) REFERENCES `places`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`version_owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `_places_v_parent_idx` ON `_places_v` (`parent_id`);
CREATE INDEX `_places_v_version_version_owner_idx` ON `_places_v` (`version_owner_id`);
CREATE INDEX `_places_v_version_version_updated_at_idx` ON `_places_v` (`version_updated_at`);
CREATE INDEX `_places_v_version_version_created_at_idx` ON `_places_v` (`version_created_at`);
CREATE INDEX `_places_v_version_version__status_idx` ON `_places_v` (`version__status`);
CREATE INDEX `_places_v_created_at_idx` ON `_places_v` (`created_at`);
CREATE INDEX `_places_v_updated_at_idx` ON `_places_v` (`updated_at`);
CREATE INDEX `_places_v_latest_idx` ON `_places_v` (`latest`);
CREATE INDEX `_places_v_autosave_idx` ON `_places_v` (`autosave`);
CREATE TABLE `trips` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text,
	`visibility` text DEFAULT 'private',
	`reading_digest` text,
	`summary` text,
	`stops` text DEFAULT '[]',
	`works` text DEFAULT '[]',
	`owner_id` integer,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`_status` text DEFAULT 'draft',
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `trips_owner_idx` ON `trips` (`owner_id`);
CREATE INDEX `trips_updated_at_idx` ON `trips` (`updated_at`);
CREATE INDEX `trips_created_at_idx` ON `trips` (`created_at`);
CREATE INDEX `trips__status_idx` ON `trips` (`_status`);
CREATE TABLE `_trips_v` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parent_id` integer,
	`version_title` text,
	`version_visibility` text DEFAULT 'private',
	`version_reading_digest` text,
	`version_summary` text,
	`version_stops` text DEFAULT '[]',
	`version_works` text DEFAULT '[]',
	`version_owner_id` integer,
	`version_updated_at` text,
	`version_created_at` text,
	`version__status` text DEFAULT 'draft',
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`latest` integer,
	`autosave` integer,
	FOREIGN KEY (`parent_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`version_owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `_trips_v_parent_idx` ON `_trips_v` (`parent_id`);
CREATE INDEX `_trips_v_version_version_owner_idx` ON `_trips_v` (`version_owner_id`);
CREATE INDEX `_trips_v_version_version_updated_at_idx` ON `_trips_v` (`version_updated_at`);
CREATE INDEX `_trips_v_version_version_created_at_idx` ON `_trips_v` (`version_created_at`);
CREATE INDEX `_trips_v_version_version__status_idx` ON `_trips_v` (`version__status`);
CREATE INDEX `_trips_v_created_at_idx` ON `_trips_v` (`created_at`);
CREATE INDEX `_trips_v_updated_at_idx` ON `_trips_v` (`updated_at`);
CREATE INDEX `_trips_v_latest_idx` ON `_trips_v` (`latest`);
CREATE INDEX `_trips_v_autosave_idx` ON `_trips_v` (`autosave`);
ALTER TABLE payload_locked_documents_rels ADD COLUMN places_id integer REFERENCES places(id) ON DELETE CASCADE;
CREATE INDEX payload_locked_documents_rels_places_id_idx ON payload_locked_documents_rels (places_id);
ALTER TABLE payload_locked_documents_rels ADD COLUMN trips_id integer REFERENCES trips(id) ON DELETE CASCADE;
CREATE INDEX payload_locked_documents_rels_trips_id_idx ON payload_locked_documents_rels (trips_id);
COMMIT;
