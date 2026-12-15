-- V5.1 -> V5.2. Offline only. Back up and verify a copy before requesting migration.
BEGIN IMMEDIATE;
ALTER TABLE posts ADD COLUMN comments_enabled integer DEFAULT false;
ALTER TABLE _posts_v ADD COLUMN version_comments_enabled integer DEFAULT false;
CREATE TABLE `comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`post_id` integer NOT NULL,
	`nickname` text NOT NULL,
	`kind` text NOT NULL,
	`message` text NOT NULL,
	`parent` numeric,
	`scope` text NOT NULL,
	`owner` numeric NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `comments_status_idx` ON `comments` (`status`);
CREATE INDEX `comments_post_idx` ON `comments` (`post_id`);
CREATE INDEX `comments_parent_idx` ON `comments` (`parent`);
CREATE INDEX `comments_owner_idx` ON `comments` (`owner`);
CREATE INDEX `comments_updated_at_idx` ON `comments` (`updated_at`);
CREATE INDEX `comments_created_at_idx` ON `comments` (`created_at`);
CREATE INDEX `post_owner_scope_status_parent_idx` ON `comments` (`post_id`,`owner`,`scope`,`status`,`parent`);
CREATE INDEX `post_status_idx` ON `comments` (`post_id`,`status`);
COMMIT;
