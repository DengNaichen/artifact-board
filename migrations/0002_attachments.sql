CREATE TABLE ap_attachments (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES ap_boards(id),
  target_id TEXT NOT NULL DEFAULT '_board',
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  actor_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX ap_attachments_board_idx ON ap_attachments(board_id, created_at, id);
CREATE INDEX ap_attachments_target_idx ON ap_attachments(board_id, target_id, created_at, id);

ALTER TABLE ap_comments ADD COLUMN attachment_ids TEXT NOT NULL DEFAULT '[]';
