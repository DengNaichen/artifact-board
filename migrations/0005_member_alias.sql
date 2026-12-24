-- A verified work name can authorize legacy signers. Only the instance operator sets it.
ALTER TABLE ap_members ADD COLUMN alias TEXT CHECK (alias IS NULL OR (length(alias) > 0 AND trim(alias) = alias));
CREATE UNIQUE INDEX ap_members_alias ON ap_members(alias COLLATE NOCASE);
