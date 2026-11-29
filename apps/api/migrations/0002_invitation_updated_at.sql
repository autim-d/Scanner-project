-- Track admin status overrides (e.g. resetting an invitation back to 'unused')
-- so scanner sync delta can propagate resets.
ALTER TABLE invitations ADD COLUMN updated_at TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_invitations_event_updated_at
  ON invitations (event_id, updated_at);
