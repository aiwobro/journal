-- Offline V4.1 upgrade only. No startup migration. Back up DB and media first.
-- Abort on any error; run on a consistent copy before requesting production approval.
BEGIN IMMEDIATE;
ALTER TABLE posts ADD COLUMN visibility TEXT DEFAULT 'public';
ALTER TABLE posts ADD COLUMN reading_digest TEXT;
ALTER TABLE _posts_v ADD COLUMN version_visibility TEXT DEFAULT 'public';
ALTER TABLE _posts_v ADD COLUMN version_reading_digest TEXT;
COMMIT;
