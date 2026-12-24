CREATE TABLE ap_agent_context (
  board_id TEXT NOT NULL REFERENCES ap_boards(id),
  target_id TEXT NOT NULL DEFAULT '_board',
  context_key TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  revision INTEGER,
  size_bytes INTEGER NOT NULL,
  actor_id TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (board_id, target_id, context_key)
);

CREATE INDEX ap_agent_context_board_idx ON ap_agent_context(board_id, updated_at DESC);
