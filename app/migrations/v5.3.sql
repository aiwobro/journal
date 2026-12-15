-- V5.2 -> V5.3. Offline only; back up first. Do not rerun.
BEGIN IMMEDIATE;
ALTER TABLE posts ADD COLUMN likes_enabled integer DEFAULT false;
ALTER TABLE _posts_v ADD COLUMN version_likes_enabled integer DEFAULT false;
-- private schema
CREATE TABLE post_likes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  owner INTEGER NOT NULL,
  scope TEXT NOT NULL,
  digest TEXT NOT NULL,
  expires INTEGER NOT NULL,
  UNIQUE(post_id, owner, scope, digest)
);
CREATE INDEX post_likes_expiry ON post_likes(expires);
COMMIT;
