export const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  birthday TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  is_minor BOOLEAN NOT NULL DEFAULT FALSE,
  guardian_name TEXT,
  guardian_consented_at TIMESTAMPTZ,
  deactivated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions_auth (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions_auth (user_id);
CREATE TABLE IF NOT EXISTS reset_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS mentor_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  headline TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL,
  topics TEXT NOT NULL,
  languages TEXT NOT NULL DEFAULT '[]',
  years_experience INTEGER NOT NULL DEFAULT 0,
  team_info TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  formats TEXT NOT NULL DEFAULT 'BOTH',
  accepting BOOLEAN NOT NULL DEFAULT TRUE,
  capacity INTEGER NOT NULL DEFAULT 3,
  meeting_link TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  status TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mentee_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  team_number TEXT NOT NULL DEFAULT '',
  experience TEXT NOT NULL DEFAULT 'ROOKIE',
  goals TEXT NOT NULL DEFAULT '',
  topics TEXT NOT NULL DEFAULT '[]',
  city TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'UTC'
);
CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY,
  mentor_id TEXT NOT NULL REFERENCES users(id),
  mentee_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  decline_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS connections_pair ON connections (mentor_id, mentee_id);
CREATE INDEX IF NOT EXISTS connections_mentor_idx ON connections (mentor_id);
CREATE INDEX IF NOT EXISTS connections_mentee_idx ON connections (mentee_id);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_connection_idx ON messages (connection_id);
CREATE TABLE IF NOT EXISTS availability_rules (
  id TEXT PRIMARY KEY,
  mentor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL,
  start_minute INTEGER NOT NULL,
  end_minute INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS availability_mentor_idx ON availability_rules (mentor_id);
CREATE TABLE IF NOT EXISTS availability_exceptions (
  id TEXT PRIMARY KEY,
  mentor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  available BOOLEAN NOT NULL,
  start_minute INTEGER,
  end_minute INTEGER
);
CREATE TABLE IF NOT EXISTS meetings (
  id TEXT PRIMARY KEY,
  connection_id TEXT REFERENCES connections(id),
  mentor_id TEXT NOT NULL REFERENCES users(id),
  mentee_id TEXT NOT NULL REFERENCES users(id),
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  scheduled_start TIMESTAMPTZ NOT NULL,
  scheduled_end TIMESTAMPTZ NOT NULL,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  meeting_link TEXT NOT NULL DEFAULT '',
  location_name TEXT NOT NULL DEFAULT '',
  location_address TEXT NOT NULL DEFAULT '',
  location_notes TEXT NOT NULL DEFAULT '',
  checkin_code TEXT,
  mentor_checked_in_at TIMESTAMPTZ,
  mentee_checked_in_at TIMESTAMPTZ,
  mentor_checked_out_at TIMESTAMPTZ,
  mentee_checked_out_at TIMESTAMPTZ,
  mentor_consent_at TIMESTAMPTZ,
  mentee_consent_at TIMESTAMPTZ,
  series_id TEXT,
  reminder_day_sent BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_hour_sent BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS meetings_mentor_idx ON meetings (mentor_id);
CREATE INDEX IF NOT EXISTS meetings_mentee_idx ON meetings (mentee_id);
CREATE INDEX IF NOT EXISTS meetings_status_idx ON meetings (status);
CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL UNIQUE REFERENCES meetings(id),
  storage_key TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  duration_seconds INTEGER,
  sha256 TEXT NOT NULL,
  review_confidence INTEGER,
  review_reasons TEXT,
  claimed_by TEXT REFERENCES users(id),
  status TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS recordings_status_idx ON recordings (status);
CREATE TABLE IF NOT EXISTS stored_files (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  connection_id TEXT REFERENCES connections(id),
  meeting_id TEXT REFERENCES meetings(id),
  purpose TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS files_connection_idx ON stored_files (connection_id);
CREATE INDEX IF NOT EXISTS files_meeting_idx ON stored_files (meeting_id);
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS notes_meeting_idx ON notes (meeting_id);
CREATE TABLE IF NOT EXISTS ratings (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL UNIQUE REFERENCES meetings(id),
  rater_id TEXT NOT NULL REFERENCES users(id),
  vote TEXT NOT NULL,
  reason TEXT,
  review_status TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS volunteer_hours (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL UNIQUE REFERENCES meetings(id),
  mentor_id TEXT NOT NULL REFERENCES users(id),
  minutes INTEGER NOT NULL,
  status TEXT NOT NULL,
  signed_off_by TEXT REFERENCES users(id),
  signed_off_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS hours_mentor_idx ON volunteer_hours (mentor_id);
CREATE INDEX IF NOT EXISTS hours_status_idx ON volunteer_hours (status);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  href TEXT NOT NULL DEFAULT '',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id);
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS saved_mentors (
  mentee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mentor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (mentee_id, mentor_id)
);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE mentor_profiles ADD COLUMN IF NOT EXISTS weekly_hour_cap INTEGER NOT NULL DEFAULT 10;
ALTER TABLE mentor_profiles ADD COLUMN IF NOT EXISTS rank_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mentor_profiles ADD COLUMN IF NOT EXISTS tier TEXT NOT NULL DEFAULT 'NEW';
ALTER TABLE connections ADD COLUMN IF NOT EXISTS waitlisted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE connections ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE connections ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ;
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT 'EXTERNAL';
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS agenda TEXT NOT NULL DEFAULT '';
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS room_name TEXT NOT NULL DEFAULT '';
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS rotating_secret TEXT;
ALTER TABLE meetings ADD COLUMN IF NOT EXISTS mentee_confirmed_at TIMESTAMPTZ;
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS evidence_score INTEGER;
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'UPLOAD';
ALTER TABLE recordings ADD COLUMN IF NOT EXISTS signals TEXT;
ALTER TABLE ratings ADD COLUMN IF NOT EXISTS tags TEXT NOT NULL DEFAULT '[]';
CREATE TABLE IF NOT EXISTS email_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS contact_cards (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  discord TEXT NOT NULL DEFAULT '',
  slack TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS contact_shares (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  from_user_id TEXT NOT NULL REFERENCES users(id),
  field TEXT NOT NULL,
  value TEXT NOT NULL,
  shared_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id),
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  category TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN',
  created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS certificates (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  minutes INTEGER NOT NULL,
  period_from TIMESTAMPTZ NOT NULL,
  period_to TIMESTAMPTZ NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS attendance_events (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  source TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS action_items (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  owner_id TEXT REFERENCES users(id),
  body TEXT NOT NULL,
  done_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  push_enabled BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE IF NOT EXISTS ai_outputs (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  source TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);
`;

export function migrationStatements(): string[] {
  return MIGRATION_SQL.split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
}
