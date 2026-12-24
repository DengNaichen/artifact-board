-- Track connected installations separately from the provider's expiring KV tokens.
CREATE TABLE ap_agent_connections (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES ap_members(id),
  grant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  redirect_host TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX ap_connections_member ON ap_agent_connections(member_id, created_at);
