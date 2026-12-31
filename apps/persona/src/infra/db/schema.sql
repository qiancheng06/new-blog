CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_events_source ON events(source);
CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_events_chat_scope ON events(
  CASE WHEN json_valid(metadata) THEN coalesce(json_extract(metadata, '$.chat_scope'), 'personal:main') END,
  timestamp DESC
) WHERE source = 'web' AND type = 'message';
CREATE INDEX IF NOT EXISTS idx_events_telegram_identity ON events(
  source,
  json_extract(payload, '$.chat_id'),
  json_extract(payload, '$.message_id')
) WHERE source = 'telegram';
CREATE INDEX IF NOT EXISTS idx_events_companion_reply
  ON events(CAST(json_extract(payload, '$.in_reply_to') AS TEXT))
  WHERE source = 'system' AND type = 'companion_reply' AND json_valid(payload);

CREATE TABLE IF NOT EXISTS conversation_jobs (
  cleared_event_id TEXT REFERENCES events(id),
  id TEXT PRIMARY KEY,
  source_event_id TEXT NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'succeeded', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT NOT NULL DEFAULT '' CHECK (error_code IN ('', 'companion_error', 'reply_error', 'state_error', 'interrupted')),
  injected_memories TEXT CHECK (injected_memories IS NULL OR (json_valid(injected_memories) AND json_type(injected_memories) = 'array')),
  reply_event_id TEXT UNIQUE REFERENCES events(id) ON DELETE SET NULL,
  retry_event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_conversation_jobs_status_updated
  ON conversation_jobs(status, updated_at DESC);

-- Also installed on existing databases by initializeDb(). No actions are
-- inferred from old replies. A pending row has no business effect.
CREATE TABLE IF NOT EXISTS chat_actions (
  id TEXT PRIMARY KEY NOT NULL,
  origin TEXT NOT NULL DEFAULT 'web' CHECK (origin IN ('web', 'android', 'windows')),
  device_id TEXT REFERENCES mobile_devices(id) CHECK (
    (origin = 'web' AND device_id IS NULL) OR (origin IN ('android', 'windows') AND device_id IS NOT NULL)
  ),
  source_event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  reply_event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('todo', 'calendar', 'memoryProposal')),
  draft_json TEXT NOT NULL CHECK (json_valid(draft_json) AND json_type(draft_json) = 'object'),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'dismissed', 'expired')),
  request_id TEXT UNIQUE,
  confirmation_event_id TEXT UNIQUE REFERENCES events(id),
  target_id TEXT,
  dismissal_event_id TEXT UNIQUE REFERENCES events(id),
  dismissed_at TEXT,
  -- Undo is a second, audited operation. Keep the original confirmation intact.
  undo_request_id TEXT UNIQUE,
  undo_event_id TEXT UNIQUE REFERENCES events(id),
  CHECK ((undo_request_id IS NULL AND undo_event_id IS NULL) OR
    (kind = 'todo' AND status = 'confirmed' AND undo_request_id IS NOT NULL AND undo_event_id IS NOT NULL
     AND undo_request_id <> request_id)),
  UNIQUE (reply_event_id, kind, draft_json),
  CHECK (
    (status IN ('pending', 'expired') AND request_id IS NULL AND confirmation_event_id IS NULL AND target_id IS NULL)
    OR (status = 'confirmed' AND request_id IS NOT NULL AND confirmation_event_id IS NOT NULL AND target_id IS NOT NULL)
    OR (status = 'dismissed' AND request_id IS NOT NULL AND confirmation_event_id IS NULL AND target_id IS NULL)
  ),
  CHECK (
    (status = 'dismissed' AND dismissal_event_id IS NOT NULL AND dismissed_at IS NOT NULL)
    OR (status <> 'dismissed' AND dismissal_event_id IS NULL AND dismissed_at IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_chat_pending_expiry ON chat_actions(expires_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_chat_todo_target ON chat_actions(target_id) WHERE kind = 'todo' AND status = 'confirmed';
CREATE TRIGGER IF NOT EXISTS chat_action_terminal BEFORE UPDATE OF status ON chat_actions
WHEN OLD.status <> 'pending' AND NEW.status <> OLD.status
BEGIN
  SELECT RAISE(ABORT, 'chat action already resolved');
END;

-- One revision pointer per job, never a copy of a message. SQLite allocates
-- a new integer in the same transaction even for a multi-row recovery.
CREATE TABLE IF NOT EXISTS chat_turn_sync (
  sync_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL UNIQUE REFERENCES conversation_jobs(id) ON DELETE CASCADE,
  first_seq INTEGER,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO chat_turn_sync(job_id, updated_at)
  SELECT j.id, strftime('%Y-%m-%dT%H:%M:%fZ', j.updated_at) FROM conversation_jobs j
  JOIN events e ON e.id = j.source_event_id
  WHERE e.source = 'web' AND e.type = 'message'
    AND NOT EXISTS (SELECT 1 FROM chat_turn_sync WHERE job_id = j.id)
  ORDER BY j.created_at, j.id;

CREATE TABLE IF NOT EXISTS chat_conversations (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  title_source TEXT NOT NULL DEFAULT 'default' CHECK (title_source IN ('default', 'auto', 'manual')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT CHECK (id <> 'personal:main' OR archived_at IS NULL),
  sync_seq INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_conversations_recent
  ON chat_conversations(updated_at DESC, created_at DESC, id);

-- The backfill above initializes the AUTOINCREMENT counter even on an empty
-- database. Reserve one number for the built-in conversation exactly once.
UPDATE sqlite_sequence SET seq = seq + 1
  WHERE name = 'chat_turn_sync' AND NOT EXISTS (SELECT 1 FROM chat_conversations WHERE id = 'personal:main');
INSERT INTO chat_conversations(id, title, created_at, updated_at, sync_seq)
  SELECT 'personal:main', '主对话', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'), seq
  FROM sqlite_sequence WHERE name = 'chat_turn_sync'
    AND NOT EXISTS (SELECT 1 FROM chat_conversations WHERE id = 'personal:main');

CREATE TRIGGER IF NOT EXISTS chat_sync_insert AFTER INSERT ON conversation_jobs
WHEN EXISTS (SELECT 1 FROM events WHERE id = NEW.source_event_id AND source = 'web' AND type = 'message')
BEGIN
  INSERT INTO chat_turn_sync(job_id) VALUES (NEW.id);
END;
-- Preserve the initial sequence as a fence for older pages. Explicit
-- deletion avoids inheriting a parent statement's conflict policy on FK updates.
CREATE TRIGGER IF NOT EXISTS chat_sync_advance AFTER UPDATE OF updated_at ON chat_turn_sync
BEGIN
  DELETE FROM chat_turn_sync WHERE sync_seq = OLD.sync_seq;
  INSERT INTO chat_turn_sync(job_id, first_seq, updated_at)
    VALUES (NEW.job_id, coalesce(OLD.first_seq, OLD.sync_seq), NEW.updated_at);
END;
CREATE TRIGGER IF NOT EXISTS chat_sync_job AFTER UPDATE OF status, reply_event_id, error_code ON conversation_jobs
WHEN OLD.status <> NEW.status OR OLD.reply_event_id IS NOT NEW.reply_event_id OR OLD.error_code <> NEW.error_code
BEGIN
  UPDATE chat_turn_sync SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE job_id = NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS chat_sync_action_insert AFTER INSERT ON chat_actions
BEGIN
  UPDATE chat_turn_sync SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE job_id = (SELECT id FROM conversation_jobs WHERE source_event_id = NEW.source_event_id AND reply_event_id = NEW.reply_event_id);
END;
CREATE TRIGGER IF NOT EXISTS chat_sync_action_status AFTER UPDATE OF status ON chat_actions
WHEN NEW.status <> OLD.status
BEGIN
  UPDATE chat_turn_sync SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE job_id = (SELECT id FROM conversation_jobs WHERE source_event_id = NEW.source_event_id AND reply_event_id = NEW.reply_event_id);
END;

CREATE TABLE IF NOT EXISTS hermes_conversation_sessions (
  conversation_id TEXT PRIMARY KEY,
  hermes_session_id TEXT NOT NULL UNIQUE,
  last_event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workspace_history_migrations (
  migration_key TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  last_event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS analysis_jobs (
  cleared_event_id TEXT REFERENCES events(id),
  id TEXT PRIMARY KEY,
  source_event_id TEXT NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'succeeded', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT NOT NULL DEFAULT '' CHECK (error_code IN ('', 'analysis_error', 'memory_error', 'interrupted')),
  retry_event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_analysis_jobs_status_updated
  ON analysis_jobs(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  reference_count INTEGER NOT NULL DEFAULT 0,
  last_referenced_at TEXT,
  name TEXT NOT NULL,
  source_event_id TEXT,
  visibility TEXT NOT NULL DEFAULT 'user',
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
  message_count INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL DEFAULT '',
  related_topics TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'archived', 'suppressed')),
  state_event_id TEXT REFERENCES events(id),
  state_reason TEXT NOT NULL DEFAULT '',
  state_updated_at TEXT,
  UNIQUE (name, visibility)
);

CREATE INDEX IF NOT EXISTS idx_topics_last_active ON topics(last_active_at DESC);

CREATE TABLE IF NOT EXISTS projects (
  orca_binding_json TEXT,
  allow_bot_auto_progress INTEGER NOT NULL DEFAULT 1 CHECK(allow_bot_auto_progress IN (0,1)),
  manual_stage TEXT,
  manual_percent INTEGER,
  stage_after INTEGER NOT NULL DEFAULT 0,
  percent_after INTEGER NOT NULL DEFAULT 0,
  id TEXT PRIMARY KEY,
  source_event_id TEXT UNIQUE REFERENCES events(id) ON DELETE SET NULL,
  name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) BETWEEN 1 AND 200),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'done', 'archived')),
  topics TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(topics) AND json_type(topics) = 'array'),
  summary TEXT NOT NULL DEFAULT '' CHECK (length(summary) <= 4000),
  state_event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  state_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  archived_at TEXT,
  CHECK (
    (status IN ('active', 'paused') AND completed_at IS NULL AND archived_at IS NULL) OR
    (status = 'done' AND completed_at IS NOT NULL AND archived_at IS NULL) OR
    (status = 'archived' AND completed_at IS NULL AND archived_at IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS orca_commands (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  action TEXT NOT NULL CHECK(action IN ('answer_needs_you','dispatch_task','request_sync')),
  target_type TEXT NOT NULL CHECK(target_type IN ('group','bot')),
  target_name TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  context_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','claimed','succeeded','failed','expired')),
  requested_by TEXT NOT NULL CHECK(requested_by IN ('web','windows','android')),
  result_summary TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  claimed_at TEXT,
  completed_at TEXT,
  expires_at TEXT NOT NULL,
  lease_hash TEXT,
  receipt_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_orca_claim ON orca_commands(status,created_at);
CREATE INDEX IF NOT EXISTS idx_orca_history ON orca_commands(project_id,created_at DESC);

CREATE INDEX IF NOT EXISTS idx_projects_status_updated
  ON projects(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS project_progress_entries (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL REFERENCES projects(id),
  summary TEXT NOT NULL,
  stage TEXT,
  progress_percent INTEGER CHECK(progress_percent BETWEEN 0 AND 100),
  next_step TEXT,
  author_type TEXT NOT NULL CHECK(author_type IN ('bot','user')),
  author_name TEXT NOT NULL,
  source_ref TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','reverted')),
  previous_project_snapshot TEXT NOT NULL CHECK(json_valid(previous_project_snapshot)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_progress ON project_progress_entries(project_id,status,seq DESC);

CREATE TABLE IF NOT EXISTS working_state (
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','archived','suppressed')),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
  id TEXT PRIMARY KEY CHECK (id = 'primary'),
  current_project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  active_topics TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(active_topics) AND json_type(active_topics) = 'array'),
  current_questions TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(current_questions) AND json_type(current_questions) = 'array'),
  mode TEXT NOT NULL DEFAULT 'S1' CHECK (mode IN ('S1', 'S2', 'S3', 'S4')),
  state_event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  state_reason TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO working_state (id) VALUES ('primary');

CREATE TABLE IF NOT EXISTS todos (
  id TEXT PRIMARY KEY,
  source_event_id TEXT NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  project_event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  project_reason TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 500),
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'waiting', 'done', 'cancelled')),
  state_event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  state_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  cancelled_at TEXT,
  CHECK (due_date IS NULL OR due_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  CHECK (
    (status = 'open' AND completed_at IS NULL AND cancelled_at IS NULL) OR
    (status = 'waiting' AND completed_at IS NULL AND cancelled_at IS NULL) OR
    (status = 'done' AND completed_at IS NOT NULL AND cancelled_at IS NULL) OR
    (status = 'cancelled' AND completed_at IS NULL AND cancelled_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_todos_status_due
  ON todos(status, due_date ASC, created_at DESC);

-- A Persona database is single-owner. All paired clients share a video identity.
CREATE TABLE IF NOT EXISTS life_videos (
  id TEXT PRIMARY KEY,
  video_key TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL CHECK (platform IN ('bilibili','douyin')),
  url TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  purpose TEXT NOT NULL CHECK (purpose IN ('study','leisure')),
  remind_at TEXT,
  completed_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  reminder_revision INTEGER NOT NULL DEFAULT 1,
  event_id TEXT NOT NULL REFERENCES events(id)
);

-- Same single-owner boundary as life_videos. No client-supplied tenant or file paths.
CREATE TABLE IF NOT EXISTS knowledge_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES knowledge_categories(id) CHECK(parent_id <> id)
);
CREATE INDEX IF NOT EXISTS knowledge_parent ON knowledge_categories(parent_id);

CREATE TABLE IF NOT EXISTS knowledge_items (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('web','bilibili','douyin')),
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  note TEXT NOT NULL,
  summary TEXT NOT NULL,
  points TEXT NOT NULL,
  tags TEXT NOT NULL,
  category_id TEXT REFERENCES knowledge_categories(id),
  status TEXT NOT NULL CHECK(status IN ('link','ready','failed')),
  revision INTEGER NOT NULL CHECK(revision > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  archive_pending INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_source ON knowledge_items(source_key) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS knowledge_created ON knowledge_items(created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS knowledge_pending ON knowledge_items(id) WHERE archive_pending = 1;

-- Separate from memory_search. Trigrams support unsegmented Chinese substrings.
CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_search USING fts5(
  id UNINDEXED, title, url, content, note, summary, tags, tokenize='trigram'
);
CREATE TRIGGER IF NOT EXISTS knowledge_insert AFTER INSERT ON knowledge_items WHEN NEW.deleted_at IS NULL BEGIN
  INSERT INTO knowledge_search VALUES(NEW.id, NEW.title, NEW.url, NEW.content, NEW.note, NEW.summary, NEW.tags);
END;
CREATE TRIGGER IF NOT EXISTS knowledge_update
AFTER UPDATE OF title,content,note,summary,tags,deleted_at ON knowledge_items BEGIN
  DELETE FROM knowledge_search WHERE id = OLD.id;
  INSERT INTO knowledge_search SELECT NEW.id, NEW.title, NEW.url, NEW.content, NEW.note, NEW.summary, NEW.tags
    WHERE NEW.deleted_at IS NULL;
END;
CREATE TRIGGER IF NOT EXISTS knowledge_delete AFTER DELETE ON knowledge_items BEGIN
  DELETE FROM knowledge_search WHERE id = OLD.id;
END;

CREATE TABLE IF NOT EXISTS profile (
  id TEXT PRIMARY KEY,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  reference_count INTEGER NOT NULL DEFAULT 0,
  last_referenced_at TEXT,
  key TEXT NOT NULL UNIQUE,
  value TEXT NOT NULL,
  confidence REAL DEFAULT 0.7 CHECK (confidence BETWEEN 0 AND 1),
  memory_tier TEXT NOT NULL DEFAULT 'profile',
  manual INTEGER NOT NULL DEFAULT 0,
  source_event_id TEXT REFERENCES events(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'archived', 'suppressed')),
  state_event_id TEXT REFERENCES events(id),
  state_reason TEXT NOT NULL DEFAULT '',
  state_updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_profile_updated_at ON profile(updated_at DESC);

CREATE TABLE IF NOT EXISTS memory_proposals (
  id TEXT PRIMARY KEY,
  source_event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  proposal_type TEXT NOT NULL CHECK (proposal_type IN ('profile')),
  proposal_key TEXT NOT NULL,
  proposed_value TEXT NOT NULL,
  conflict_reason TEXT,
  previous_value TEXT,
  previous_source_event_id TEXT,
  confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  review_event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  review_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (source_event_id, proposal_type, proposal_key, proposed_value),
  CHECK (
    (
      status = 'pending' AND review_event_id IS NULL AND
      review_reason = '' AND reviewed_at IS NULL
    ) OR (
      status IN ('accepted', 'rejected') AND review_event_id IS NOT NULL AND
      length(trim(review_reason)) > 0 AND reviewed_at IS NOT NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_memory_proposals_status_created
  ON memory_proposals(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memory_proposals_source
  ON memory_proposals(source_event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS timeline_events (
  id TEXT PRIMARY KEY,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  reference_count INTEGER NOT NULL DEFAULT 0,
  last_referenced_at TEXT,
  date TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('insight', 'shift', 'milestone')),
  summary TEXT NOT NULL,
  source_event_id TEXT REFERENCES events(id),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'archived', 'suppressed')),
  state_event_id TEXT REFERENCES events(id),
  state_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_timeline_events_recent ON timeline_events(date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS daily_notes (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL UNIQUE,
  summary TEXT NOT NULL DEFAULT '',
  highlights TEXT NOT NULL DEFAULT '[]',
  topic_distribution TEXT NOT NULL DEFAULT '{}',
  source_event_id TEXT REFERENCES events(id),
  archive_path TEXT,
  archive_event_id TEXT REFERENCES events(id),
  archived_at TEXT,
  finalized_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_daily_notes_date ON daily_notes(date DESC);

CREATE TABLE IF NOT EXISTS calendar_tags (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  tone TEXT NOT NULL CHECK (tone IN ('green', 'blue', 'amber', 'red', 'gray')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_tags_active_label
  ON calendar_tags(label) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_calendar_tags_active_sort
  ON calendar_tags(deleted_at, sort_order, created_at);

INSERT INTO calendar_tags (id, label, tone, sort_order)
SELECT 'focus', '专注', 'green', 10
WHERE NOT EXISTS (SELECT 1 FROM calendar_tags);
INSERT INTO calendar_tags (id, label, tone, sort_order)
SELECT 'meeting', '会议', 'blue', 20
WHERE (SELECT COUNT(*) FROM calendar_tags) = 1 AND EXISTS (SELECT 1 FROM calendar_tags WHERE id = 'focus');
INSERT INTO calendar_tags (id, label, tone, sort_order)
SELECT 'personal', '个人', 'amber', 30
WHERE (SELECT COUNT(*) FROM calendar_tags) = 2 AND EXISTS (SELECT 1 FROM calendar_tags WHERE id = 'meeting');
INSERT INTO calendar_tags (id, label, tone, sort_order)
SELECT 'reminder', '提醒', 'red', 40
WHERE (SELECT COUNT(*) FROM calendar_tags) = 3 AND EXISTS (SELECT 1 FROM calendar_tags WHERE id = 'personal');

CREATE TABLE IF NOT EXISTS calendar_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  tag_id TEXT NOT NULL REFERENCES calendar_tags(id),
  all_day INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
  start_at TEXT,
  end_at TEXT,
  start_date TEXT,
  end_date TEXT,
  time_zone TEXT,
  series_id TEXT,
  occurrence_date TEXT,
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  reminder TEXT NOT NULL DEFAULT '{"kind":"none"}',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  CHECK (
    (all_day = 1 AND start_date IS NOT NULL AND end_date IS NOT NULL AND start_at IS NULL AND end_at IS NULL)
    OR
    (all_day = 0 AND start_at IS NOT NULL AND end_at IS NOT NULL AND time_zone IS NOT NULL AND start_date IS NULL AND end_date IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_active_range
  ON calendar_events(deleted_at, all_day, start_date, start_at);
CREATE INDEX IF NOT EXISTS idx_calendar_events_tag
  ON calendar_events(tag_id, deleted_at);

-- Mobile credentials are intentionally separate from browser sessions. Only
-- SHA-256 hashes of pairing, refresh, and access tokens are persisted.
CREATE TABLE IF NOT EXISTS mobile_pairing_codes (
  id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mobile_pairing_codes_expiry
  ON mobile_pairing_codes(expires_at, used_at);

CREATE TABLE IF NOT EXISTS mobile_devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Android device',
  platform TEXT NOT NULL DEFAULT 'android' CHECK (platform IN ('android', 'windows')),
  app_version TEXT NOT NULL DEFAULT '',
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_mobile_devices_active ON mobile_devices(revoked_at, created_at DESC);

CREATE TABLE IF NOT EXISTS mobile_refresh_tokens (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES mobile_devices(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  rotated_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_mobile_refresh_tokens_device ON mobile_refresh_tokens(device_id, revoked_at);

CREATE TABLE IF NOT EXISTS mobile_access_tokens (
  token_hash TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES mobile_devices(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mobile_access_tokens_expiry ON mobile_access_tokens(expires_at);

CREATE TABLE IF NOT EXISTS background_jobs (
  cleared_event_id TEXT REFERENCES events(id),
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('memory_analysis')),
  source_event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 4,
  retry_event_id TEXT,
  available_at TEXT NOT NULL DEFAULT (datetime('now')),
  locked_at TEXT,
  lock_owner TEXT,
  last_error TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_background_jobs_claim
  ON background_jobs(status, available_at, created_at);
CREATE INDEX IF NOT EXISTS idx_background_jobs_source
  ON background_jobs(source_event_id);

CREATE TABLE IF NOT EXISTS daily_summary_runs (
  date TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'succeeded', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT NOT NULL DEFAULT '' CHECK (error_code IN ('', 'generation_error', 'archive_error', 'state_error', 'interrupted')),
  archive_requested INTEGER NOT NULL DEFAULT 0 CHECK (archive_requested IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_daily_summary_runs_status_date
  ON daily_summary_runs(status, date ASC);

CREATE TABLE IF NOT EXISTS persona_snapshot_runs (
  date TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'succeeded', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT NOT NULL DEFAULT '' CHECK (
    error_code IN ('', 'archive_error', 'archive_unavailable', 'archive_conflict', 'state_error', 'interrupted')
  ),
  snapshot_event_id TEXT REFERENCES events(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_persona_snapshot_runs_status_date
  ON persona_snapshot_runs(status, date ASC);

-- Workspace display cache. No seed row, history, or Event/Memory hooks.
CREATE TABLE IF NOT EXISTS orca_snapshot (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json) AND json_type(payload_json) = 'object'),
  generated_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  source_host TEXT NOT NULL
);

-- Workspace display setting, independent of the learned profile.
CREATE TABLE IF NOT EXISTS user_avatar (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  bytes BLOB NOT NULL CHECK (typeof(bytes) = 'blob' AND length(bytes) BETWEEN 1 AND 262144),
  updated_at TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS memory_search USING fts5(
  entity_type UNINDEXED,
  entity_id UNINDEXED,
  title,
  body,
  state UNINDEXED,
  source_event_id UNINDEXED,
  memory_date UNINDEXED,
  tokenize = 'trigram'
);

CREATE TRIGGER IF NOT EXISTS memory_search_topic_insert
AFTER INSERT ON topics BEGIN
  INSERT INTO memory_search (
    entity_type, entity_id, title, body, state, source_event_id, memory_date
  ) VALUES ('topic', NEW.id, NEW.name, NEW.summary, NEW.state, NEW.source_event_id, NEW.last_active_at);
END;

CREATE TRIGGER IF NOT EXISTS memory_search_topic_update
AFTER UPDATE OF name, summary, state, source_event_id, last_active_at ON topics BEGIN
  DELETE FROM memory_search WHERE entity_type = 'topic' AND entity_id = OLD.id;
  INSERT INTO memory_search (
    entity_type, entity_id, title, body, state, source_event_id, memory_date
  ) VALUES ('topic', NEW.id, NEW.name, NEW.summary, NEW.state, NEW.source_event_id, NEW.last_active_at);
END;

CREATE TRIGGER IF NOT EXISTS memory_search_topic_delete
AFTER DELETE ON topics BEGIN
  DELETE FROM memory_search WHERE entity_type = 'topic' AND entity_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS memory_search_profile_insert
AFTER INSERT ON profile BEGIN
  INSERT INTO memory_search (
    entity_type, entity_id, title, body, state, source_event_id, memory_date
  ) VALUES ('profile', NEW.id, NEW.key, NEW.value, NEW.state, NEW.source_event_id, NEW.updated_at);
END;

CREATE TRIGGER IF NOT EXISTS memory_search_profile_update
AFTER UPDATE OF key, value, state, source_event_id, updated_at ON profile BEGIN
  DELETE FROM memory_search WHERE entity_type = 'profile' AND entity_id = OLD.id;
  INSERT INTO memory_search (
    entity_type, entity_id, title, body, state, source_event_id, memory_date
  ) VALUES ('profile', NEW.id, NEW.key, NEW.value, NEW.state, NEW.source_event_id, NEW.updated_at);
END;

CREATE TRIGGER IF NOT EXISTS memory_search_profile_delete
AFTER DELETE ON profile BEGIN
  DELETE FROM memory_search WHERE entity_type = 'profile' AND entity_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS memory_search_timeline_insert
AFTER INSERT ON timeline_events BEGIN
  INSERT INTO memory_search (
    entity_type, entity_id, title, body, state, source_event_id, memory_date
  ) VALUES ('timeline', NEW.id, NEW.type, NEW.summary, NEW.state, NEW.source_event_id, NEW.date);
END;

CREATE TRIGGER IF NOT EXISTS memory_search_timeline_update
AFTER UPDATE OF type, summary, state, source_event_id, date ON timeline_events BEGIN
  DELETE FROM memory_search WHERE entity_type = 'timeline' AND entity_id = OLD.id;
  INSERT INTO memory_search (
    entity_type, entity_id, title, body, state, source_event_id, memory_date
  ) VALUES ('timeline', NEW.id, NEW.type, NEW.summary, NEW.state, NEW.source_event_id, NEW.date);
END;

CREATE TRIGGER IF NOT EXISTS memory_search_timeline_delete
AFTER DELETE ON timeline_events BEGIN
  DELETE FROM memory_search WHERE entity_type = 'timeline' AND entity_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS memory_search_daily_note_insert
AFTER INSERT ON daily_notes BEGIN
  INSERT INTO memory_search (
    entity_type, entity_id, title, body, state, source_event_id, memory_date
  ) VALUES (
    'daily_note', NEW.id, NEW.date,
    NEW.summary || char(10) || NEW.highlights || char(10) || NEW.topic_distribution,
    'active', NEW.source_event_id, NEW.date
  );
END;

CREATE TRIGGER IF NOT EXISTS memory_search_daily_note_update
AFTER UPDATE ON daily_notes BEGIN
  DELETE FROM memory_search WHERE entity_type = 'daily_note' AND entity_id = OLD.id;
  INSERT INTO memory_search (
    entity_type, entity_id, title, body, state, source_event_id, memory_date
  ) VALUES (
    'daily_note', NEW.id, NEW.date,
    NEW.summary || char(10) || NEW.highlights || char(10) || NEW.topic_distribution,
    'active', NEW.source_event_id, NEW.date
  );
END;

CREATE TRIGGER IF NOT EXISTS memory_search_daily_note_delete
AFTER DELETE ON daily_notes BEGIN
  DELETE FROM memory_search WHERE entity_type = 'daily_note' AND entity_id = OLD.id;
END;

CREATE TABLE IF NOT EXISTS maimemo_requests (account TEXT NOT NULL, at_ms INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS maimemo_requests_time ON maimemo_requests(at_ms);
CREATE INDEX IF NOT EXISTS maimemo_requests_account ON maimemo_requests(account,at_ms);

CREATE TABLE IF NOT EXISTS maimemo_config (
  id INTEGER PRIMARY KEY CHECK(id=1),
  api_key TEXT, book TEXT, daily_goal INTEGER, cache_seconds INTEGER,
  revision INTEGER NOT NULL DEFAULT 0,
  account TEXT, synced_at TEXT, sync_status TEXT,
  refresh_token TEXT,
  access_token TEXT,
  access_token_expires_at TEXT,
  refresh_token_expires_at TEXT,
  oidc_account TEXT,
  oidc_revision INTEGER NOT NULL DEFAULT 0,
  last_refresh_at TEXT,
  last_refresh_error TEXT
);
INSERT OR IGNORE INTO maimemo_config(id) VALUES(1);

CREATE TABLE IF NOT EXISTS study_vocab_plan (
  id INTEGER PRIMARY KEY CHECK(id=1),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  phase TEXT NOT NULL DEFAULT '1A_screening_and_start' CHECK(phase IN ('1A_screening_and_start','1B_maintain_and_boost','custom')),
  true_new_daily_cap INTEGER NOT NULL DEFAULT 90 CHECK(true_new_daily_cap BETWEEN 20 AND 200),
  foundation_track_minutes INTEGER NOT NULL DEFAULT 50 CHECK(foundation_track_minutes BETWEEN 0 AND 240),
  exam_track_new_target INTEGER NOT NULL DEFAULT 35 CHECK(exam_track_new_target BETWEEN 0 AND 200),
  sunday_review_only INTEGER NOT NULL DEFAULT 1 CHECK(sunday_review_only IN (0,1)),
  sleep_cutoff TEXT NOT NULL DEFAULT '01:00',
  target_milestone_date TEXT NOT NULL DEFAULT '2027-03-01',
  target_total_words INTEGER NOT NULL DEFAULT 4800 CHECK(target_total_words BETWEEN 100 AND 50000),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS study_vocab_daily_checkins (
  account TEXT NOT NULL,
  date TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1)),
  finished_words INTEGER NOT NULL DEFAULT 0 CHECK(finished_words >= 0),
  total_planned_words INTEGER NOT NULL DEFAULT 0 CHECK(total_planned_words >= 0),
  true_new_count INTEGER NOT NULL DEFAULT 0 CHECK(true_new_count >= 0),
  study_time_ms INTEGER NOT NULL DEFAULT 0 CHECK(study_time_ms >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account, date)
);

CREATE TABLE IF NOT EXISTS study_vocab_plan_snapshots (
  account TEXT NOT NULL,
  date TEXT NOT NULL,
  data_status TEXT NOT NULL,
  partial INTEGER NOT NULL DEFAULT 0 CHECK(partial IN (0,1)),
  as_of TEXT,
  maimemo_finished INTEGER NOT NULL DEFAULT 0 CHECK(maimemo_finished >= 0),
  maimemo_total INTEGER NOT NULL DEFAULT 0 CHECK(maimemo_total >= 0),
  study_time_ms INTEGER NOT NULL DEFAULT 0 CHECK(study_time_ms >= 0),
  diagnosis_json TEXT,
  word_breakdown_json TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account, date)
);

CREATE TABLE IF NOT EXISTS study_vocab_mastered_words (
  account TEXT NOT NULL,
  track TEXT NOT NULL CHECK(track IN ('highschool_3500', 'kaoyan_core')),
  canonical_word TEXT NOT NULL CHECK(length(canonical_word) BETWEEN 1 AND 64),
  mastery_state TEXT NOT NULL CHECK(mastery_state IN ('familiar', 'finished')),
  first_seen_date TEXT NOT NULL,
  last_seen_date TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account, track, canonical_word)
);
CREATE INDEX IF NOT EXISTS idx_study_vocab_mastered_account_track
  ON study_vocab_mastered_words(account, track);

CREATE TABLE IF NOT EXISTS maimemo_daily_snapshots (
  account TEXT NOT NULL,
  date TEXT NOT NULL,
  finished INTEGER NOT NULL,
  total INTEGER NOT NULL,
  remaining INTEGER NOT NULL,
  study_time_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account,date)
);

-- Private study state. Only the overview use case seeds a plan.
CREATE TABLE IF NOT EXISTS study_plans (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL DEFAULT '2028 考研',
  exam_year INTEGER NOT NULL DEFAULT 2028,
  exam_date TEXT NOT NULL DEFAULT '2027-12-18',
  target_school TEXT,
  target_major TEXT,
  stage TEXT NOT NULL DEFAULT 'foundation' CHECK(stage IN ('foundation','reinforcement','sprint')),
  daily_target_minutes INTEGER NOT NULL DEFAULT 360 CHECK(daily_target_minutes BETWEEN 0 AND 1440),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  stage_schedule TEXT
);

CREATE TABLE IF NOT EXISTS study_subjects (
  id TEXT PRIMARY KEY NOT NULL,
  plan_id TEXT NOT NULL REFERENCES study_plans(id),
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  weekly_target_minutes INTEGER NOT NULL CHECK(weekly_target_minutes BETWEEN 0 AND 10080),
  preferred_slot TEXT NOT NULL CHECK(preferred_slot IN ('morning','afternoon','evening')),
  unit_label TEXT NOT NULL,
  total_units INTEGER NOT NULL CHECK(total_units BETWEEN 1 AND 1000000),
  completed_units INTEGER NOT NULL DEFAULT 0 CHECK(completed_units BETWEEN 0 AND total_units),
  current_focus TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  activation_state TEXT NOT NULL DEFAULT 'active' CHECK(activation_state IN ('active','planned','completed')),
  UNIQUE(plan_id, key),
  UNIQUE(plan_id, id)
);

CREATE TABLE IF NOT EXISTS study_outline_nodes (
  id TEXT PRIMARY KEY NOT NULL,
  subject_id TEXT NOT NULL REFERENCES study_subjects(id),
  parent_id TEXT,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order BETWEEN 0 AND 1000000),
  lecture_done INTEGER NOT NULL DEFAULT 0 CHECK(lecture_done IN (0,1)),
  practice_done INTEGER NOT NULL DEFAULT 0 CHECK(practice_done IN (0,1)),
  review_done INTEGER NOT NULL DEFAULT 0 CHECK(review_done IN (0,1)),
  needs_review INTEGER NOT NULL DEFAULT 0 CHECK(needs_review IN (0,1)),
  notes TEXT CHECK(length(notes)<=500),
  source TEXT NOT NULL CHECK(source IN ('default','user','bot')),
  source_author TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(subject_id,id),
  CHECK(parent_id<>id),
  FOREIGN KEY(subject_id,parent_id) REFERENCES study_outline_nodes(subject_id,id) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS study_blocks (
  id TEXT PRIMARY KEY NOT NULL,
  plan_id TEXT NOT NULL REFERENCES study_plans(id),
  subject_id TEXT NOT NULL,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK(duration_minutes BETWEEN 1 AND 1500),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','done','skipped')),
  notes TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL CHECK(source IN ('auto','manual')),
  completed_at TEXT,
  credited_units INTEGER NOT NULL DEFAULT 0 CHECK(credited_units BETWEEN 0 AND 100),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  outline_node_id TEXT REFERENCES study_outline_nodes(id),
  outline_step TEXT CHECK(outline_step IN ('lecture','practice','review')),
  CHECK((status = 'done') = (completed_at IS NOT NULL)),
  FOREIGN KEY(plan_id, subject_id) REFERENCES study_subjects(plan_id, id)
);
CREATE INDEX IF NOT EXISTS idx_study_blocks_date ON study_blocks(plan_id, date, starts_at);

CREATE TABLE IF NOT EXISTS semesters (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  start_date TEXT NOT NULL,
  total_weeks INTEGER NOT NULL DEFAULT 16 CHECK(total_weeks BETWEEN 1 AND 52),
  period_times_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(period_times_json)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_semesters_active ON semesters(is_active) WHERE is_active = 1;

CREATE TABLE IF NOT EXISTS timetable_courses (
  id TEXT PRIMARY KEY NOT NULL,
  semester_id TEXT NOT NULL REFERENCES semesters(id),
  name TEXT NOT NULL,
  teacher TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 1 AND 7),
  start_period INTEGER,
  end_period INTEGER,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL CHECK(end_time > start_time),
  start_week INTEGER NOT NULL CHECK(start_week >= 1),
  end_week INTEGER NOT NULL CHECK(end_week BETWEEN start_week AND 52),
  week_parity TEXT NOT NULL DEFAULT 'all' CHECK(week_parity IN ('all','odd','even')),
  weeks_json TEXT CHECK(weeks_json IS NULL OR json_valid(weeks_json)),
  color TEXT NOT NULL,
  CHECK((start_period IS NULL) = (end_period IS NULL) AND start_period BETWEEN 1 AND end_period)
);
CREATE INDEX IF NOT EXISTS idx_timetable_semester ON timetable_courses(semester_id);

CREATE TABLE IF NOT EXISTS timetable_overrides (
  id TEXT PRIMARY KEY NOT NULL,
  course_id TEXT NOT NULL REFERENCES timetable_courses(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('cancel','reschedule')),
  new_date TEXT,
  new_start_time TEXT,
  new_end_time TEXT,
  new_location TEXT,
  reason TEXT NOT NULL DEFAULT '',
  UNIQUE(course_id, date),
  CHECK((action = 'cancel' AND new_date IS NULL AND new_start_time IS NULL AND new_end_time IS NULL AND new_location IS NULL)
     OR (action = 'reschedule' AND new_date IS NOT NULL AND new_start_time IS NOT NULL
         AND new_end_time IS NOT NULL AND new_end_time > new_start_time))
);

-- JSON contains only explicitly set fields. Missing fields inherit startup defaults.
CREATE TABLE IF NOT EXISTS runtime_settings (
  scope TEXT PRIMARY KEY,
  overrides TEXT NOT NULL CHECK (json_valid(overrides) AND json_type(overrides) = 'object')
);

CREATE TABLE IF NOT EXISTS reminder_states (
  reminder_key TEXT PRIMARY KEY,
  source_kind TEXT NOT NULL CHECK (source_kind IN (
    'calendar', 'todo', 'study_block', 'timetable', 'vocab_checkin', 'sleep_cutoff', 'orca_needs_you'
  )),
  source_id TEXT NOT NULL,
  occurrence_key TEXT NOT NULL,
  effective_fire_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'snoozed', 'dismissed', 'muted')),
  snoozed_until TEXT,
  muted_until TEXT,
  dismissed_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reminder_states_source
  ON reminder_states(source_kind, source_id);
CREATE INDEX IF NOT EXISTS idx_reminder_states_status_updated
  ON reminder_states(status, updated_at DESC);
