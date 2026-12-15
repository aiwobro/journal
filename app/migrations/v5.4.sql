-- V5.3 -> V5.4; offline only, after authorization and a verified backup.
BEGIN IMMEDIATE;
CREATE TABLE letters (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  status text DEFAULT 'pending' NOT NULL,
  nickname text NOT NULL,
  kind text NOT NULL,
  message text NOT NULL,
  parent numeric,
  updated_at text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
  created_at text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
CREATE INDEX letters_updated_at_idx ON letters(updated_at);
CREATE INDEX letters_created_at_idx ON letters(created_at);
CREATE INDEX status_parent_idx ON letters(status,parent);
COMMIT;
