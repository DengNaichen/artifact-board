CREATE TABLE ap_members (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  email TEXT NOT NULL,
  picture TEXT,
  token_hash TEXT UNIQUE
);
ALTER TABLE ap_verifications ADD COLUMN actor_id TEXT;
-- Keep historical actor labels and events, retire all board access grants.
DROP TABLE ap_shares;
