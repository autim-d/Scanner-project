-- Invite (دعوة-Invite) D1 initial schema
-- Free-tier SQLite / D1 only (no paid features).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  seats_per_invitation INTEGER NOT NULL DEFAULT 1 CHECK (seats_per_invitation >= 1),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invitation_types (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('regular', 'vip', 'custom')),
  name TEXT NOT NULL CHECK (name = trim(name) AND length(name) BETWEEN 1 AND 30),
  color TEXT NOT NULL CHECK (
    length(color) = 7
    AND substr(color, 1, 1) = '#'
    AND trim(substr(color, 2), '0123456789ABCDEFabcdef') = ''
  ),
  seating_hint TEXT NULL,
  message TEXT NULL,
  design_json TEXT NOT NULL DEFAULT '{}',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (event_id, id),
  UNIQUE (event_id, name COLLATE NOCASE),
  UNIQUE (event_id, color COLLATE NOCASE)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_invitation_types_one_regular
  ON invitation_types (event_id)
  WHERE kind = 'regular';

CREATE UNIQUE INDEX IF NOT EXISTS idx_invitation_types_one_vip
  ON invitation_types (event_id)
  WHERE kind = 'vip';

CREATE INDEX IF NOT EXISTS idx_invitation_types_event_id
  ON invitation_types (event_id);

CREATE TABLE IF NOT EXISTS scanners (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT NULL,
  UNIQUE (event_id, id)
);

CREATE INDEX IF NOT EXISTS idx_scanners_event_id
  ON scanners (event_id);

CREATE TABLE IF NOT EXISTS invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  type_id TEXT NOT NULL,
  number INTEGER NOT NULL CHECK (number >= 1),
  token TEXT NOT NULL UNIQUE,
  token_hash TEXT NOT NULL UNIQUE,
  manual_code TEXT NOT NULL,
  manual_hash TEXT NOT NULL,
  label TEXT NULL,
  status TEXT NOT NULL DEFAULT 'unused' CHECK (status IN ('unused', 'used')),
  used_at TEXT NULL,
  used_by_scanner TEXT NULL REFERENCES scanners(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (event_id, type_id) REFERENCES invitation_types(event_id, id),
  UNIQUE (event_id, number),
  UNIQUE (event_id, manual_code),
  UNIQUE (event_id, manual_hash)
);

CREATE INDEX IF NOT EXISTS idx_invitations_token_hash
  ON invitations (token_hash);

CREATE INDEX IF NOT EXISTS idx_invitations_event_number
  ON invitations (event_id, number);

CREATE INDEX IF NOT EXISTS idx_invitations_type_id
  ON invitations (type_id);

CREATE TABLE IF NOT EXISTS scan_events (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  scanner_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('VALID', 'ALREADY_USED', 'INVALID', 'MANUAL_VALID')),
  scanned_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  FOREIGN KEY (event_id, scanner_id) REFERENCES scanners(event_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_scan_events_event_id
  ON scan_events (event_id);

CREATE TABLE IF NOT EXISTS design_assets (
  type_id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL CHECK (length(data) <= 1572864),
  FOREIGN KEY (event_id, type_id) REFERENCES invitation_types(event_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS admin_audit (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  detail TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_event_id
  ON admin_audit (event_id);
