CREATE TABLE ap_boards (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL DEFAULT 'default',
  current_revision INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE ap_drafts (
  board_id TEXT PRIMARY KEY REFERENCES ap_boards(id),
  base_revision INTEGER NOT NULL DEFAULT 0,
  draft_version INTEGER NOT NULL DEFAULT 1,
  document TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE ap_revisions (
  board_id TEXT NOT NULL REFERENCES ap_boards(id),
  revision INTEGER NOT NULL,
  revision_id TEXT NOT NULL UNIQUE,
  document TEXT NOT NULL,
  changelog TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (board_id, revision)
);
CREATE TABLE ap_action_states (
  board_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  target_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','in_progress','blocked','done')),
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (board_id, revision, target_id),
  FOREIGN KEY (board_id, revision) REFERENCES ap_revisions(board_id, revision)
);
CREATE TABLE ap_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_id TEXT NOT NULL UNIQUE,
  board_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  target_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('submitted','approved','changes_requested','waived','accepted')),
  note TEXT NOT NULL DEFAULT '',
  action_status TEXT CHECK(action_status IN ('todo','in_progress','blocked','done')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (board_id, revision) REFERENCES ap_revisions(board_id, revision)
);
CREATE TABLE ap_verifications (
  board_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  entry_id TEXT NOT NULL,
  observed TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('untested','blocked','passed','failed')),
  evidence_ref TEXT NOT NULL DEFAULT '',
  actor_label TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (board_id, revision, entry_id),
  FOREIGN KEY (board_id, revision) REFERENCES ap_revisions(board_id, revision)
);
CREATE TABLE ap_comments (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES ap_boards(id),
  target_id TEXT NOT NULL,
  parent_id TEXT REFERENCES ap_comments(id),
  revision INTEGER NOT NULL,
  body TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
  resolved_by TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE ap_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id TEXT NOT NULL REFERENCES ap_boards(id),
  revision INTEGER NOT NULL,
  type TEXT NOT NULL,
  target_id TEXT,
  actor_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE ap_shares (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES ap_boards(id),
  token_hash TEXT NOT NULL UNIQUE,
  recipient TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('viewer','reviewer','editor')),
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX ap_boards_filter_idx ON ap_boards(project, updated_at);
CREATE INDEX ap_comments_target_idx ON ap_comments(board_id, target_id, created_at);
CREATE INDEX ap_events_board_idx ON ap_events(board_id, id DESC);
CREATE INDEX ap_events_revision_idx ON ap_events(board_id, revision, type, id);
CREATE INDEX ap_shares_board_idx ON ap_shares(board_id);
CREATE INDEX ap_receipts_revision_idx ON ap_receipts(board_id, revision, id);

CREATE TRIGGER ap_revisions_immutable_update BEFORE UPDATE ON ap_revisions BEGIN SELECT RAISE(ABORT, 'Revisions are immutable'); END;
CREATE TRIGGER ap_revisions_immutable_delete BEFORE DELETE ON ap_revisions BEGIN SELECT RAISE(ABORT, 'Revisions are immutable'); END;
CREATE TRIGGER ap_receipts_immutable_update BEFORE UPDATE ON ap_receipts BEGIN SELECT RAISE(ABORT, 'Receipts are immutable'); END;
CREATE TRIGGER ap_receipts_immutable_delete BEFORE DELETE ON ap_receipts BEGIN SELECT RAISE(ABORT, 'Receipts are immutable'); END;
CREATE TRIGGER ap_events_immutable_update BEFORE UPDATE ON ap_events BEGIN SELECT RAISE(ABORT, 'Events are append-only'); END;
CREATE TRIGGER ap_events_immutable_delete BEFORE DELETE ON ap_events BEGIN SELECT RAISE(ABORT, 'Events are append-only'); END;
