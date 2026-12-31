import { maimemoAccount } from "../maimemo.js"
import DatabaseConstructor from "better-sqlite3"
import { join, dirname, resolve } from "path"
import { fileURLToPath } from "url"
import { readFileSync, existsSync, mkdirSync } from "fs"
import { seedSubject } from "./study-defaults.js"
import { migrateProjectTodoSchema } from "./project-todo-migration.js"

const __dirname = dirname(fileURLToPath(import.meta.url))

const rootDir = resolveProjectRoot(__dirname)
const schemaPath = resolveSchemaPath()
export const dbDir = resolve(rootDir, process.env.PERSONA_DATA_DIR?.trim() || "data")

if (!existsSync(dbDir)) mkdirSync(dbDir, { recursive: true })

const dbPath = join(dbDir, "persona-os.db")
const _db: DatabaseConstructor.Database = new DatabaseConstructor(dbPath)

_db.pragma("journal_mode = WAL")
_db.pragma("foreign_keys = ON")

export function query<T = any>(sql: string, params?: unknown[]): T[] {
  const stmt = _db.prepare(sql)
  return (params ? stmt.all(...params) : stmt.all()) as T[]
}

export function iterate<T>(sql: string, params: unknown[]): IterableIterator<T> {
  return _db.prepare(sql).iterate(...params) as IterableIterator<T>
}

export function queryOne<T = any>(sql: string, params?: unknown[]): T | null {
  const stmt = _db.prepare(sql)
  const row = params ? stmt.get(...params) : stmt.get()
  return (row as T) ?? null
}

export function run(sql: string, params?: unknown[]): DatabaseConstructor.RunResult {
  const stmt = _db.prepare(sql)
  return params ? stmt.run(...params) : stmt.run()
}

export function withTransaction<T>(work: () => T): T {
  return _db.transaction(work)()
}

export function withImmediateTransaction<T>(work: () => T): T {
  return _db.transaction(work).immediate()
}

export function initializeDb(): void {
  const sql = readFileSync(schemaPath, "utf-8")

  withImmediateTransaction(() => {
    // Replace old FTS triggers together with the projections they depend on.
    for (const tier of ["topic", "timeline", "profile"]) {
      _db.exec(`DROP TRIGGER IF EXISTS memory_search_${tier}_insert;
                DROP TRIGGER IF EXISTS memory_search_${tier}_update;`)
    }
    const newOutline = !queryOne("SELECT 1 FROM sqlite_master WHERE type='table' AND name='study_outline_nodes'")
    _db.exec(sql)
    ensureColumn("study_plans", "stage_schedule", "TEXT")
    const newState = ensureColumn("study_subjects", "activation_state",
      "TEXT NOT NULL DEFAULT 'active' CHECK(activation_state IN ('active','planned','completed'))")
    ensureColumn("study_blocks", "outline_node_id", "TEXT REFERENCES study_outline_nodes(id)")
    ensureColumn("study_blocks", "outline_step", "TEXT CHECK(outline_step IN ('lecture','practice','review'))")
    if (newOutline || newState) {
      for (const { id, key, name } of query("SELECT id,key,name FROM study_subjects")) {
        seedSubject(run, id, key, name, newState, newOutline)
      }
    }
    if (!query("PRAGMA table_info(maimemo_daily_snapshots)").some(row => row.name === "account")) {
      const definition = sql.match(/CREATE TABLE IF NOT EXISTS maimemo_daily_snapshots \([\s\S]*?\n\);/)![0]
      _db.exec("ALTER TABLE maimemo_daily_snapshots RENAME TO old_maimemo")
      _db.exec(definition)
      run("INSERT INTO maimemo_daily_snapshots SELECT ?, * FROM old_maimemo", [maimemoAccount()])
      _db.exec("DROP TABLE old_maimemo")
    }
    ensureColumn("maimemo_config", "refresh_token", "TEXT")
    ensureColumn("maimemo_config", "access_token", "TEXT")
    ensureColumn("maimemo_config", "access_token_expires_at", "TEXT")
    ensureColumn("maimemo_config", "refresh_token_expires_at", "TEXT")
    ensureColumn("maimemo_config", "oidc_account", "TEXT")
    ensureColumn("maimemo_config", "oidc_revision", "INTEGER NOT NULL DEFAULT 0")
    ensureColumn("maimemo_config", "last_refresh_at", "TEXT")
    ensureColumn("maimemo_config", "last_refresh_error", "TEXT")
    migrateProjectionState(sql)
    for (const queue of ["analysis_jobs", "background_jobs", "conversation_jobs"] as const) {
      ensureColumn(queue, "cleared_event_id", "TEXT REFERENCES events(id)")
    }
    ensureColumn("working_state", "pinned", "INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1))")
    ensureColumn("working_state", "state", "TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','archived','suppressed'))")
    ensureColumn("projects", "allow_bot_auto_progress", "INTEGER NOT NULL DEFAULT 1 CHECK(allow_bot_auto_progress IN (0,1))")
    ensureColumn("projects", "orca_binding_json", "TEXT")
    ensureColumn("projects", "manual_stage", "TEXT")
    ensureColumn("projects", "manual_percent", "INTEGER")
    ensureColumn("projects", "stage_after", "INTEGER NOT NULL DEFAULT 0")
    ensureColumn("projects", "percent_after", "INTEGER NOT NULL DEFAULT 0")
    ensureColumn("conversation_jobs", "injected_memories", "TEXT")
    ensureColumn("background_jobs", "retry_event_id", "TEXT")
    ensureColumn("mobile_devices", "platform", "TEXT NOT NULL DEFAULT 'android' CHECK (platform IN ('android', 'windows'))")
    const previous = queryOne<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type='table' AND name='chat_actions'")
    if (!previous?.sql.includes("'windows'") || !previous.sql.includes("undo_event_id")) migrateChatActions(sql)
  })
  migrateWorkspaceHistory()
  migrateProjectTodoSchema(_db)
  migrateDailyNotes()
  migrateCalendarSchema()
  rebuildMemorySearchIndex()

  console.log("database initialized")
}

// Copy before installing any triggers. Replaying historical inserts would
// advance chat_turn_sync and invalidate clients' existing cursors.
function migrateChatActions(schema: string) {
  const definition = schema.match(/CREATE TABLE IF NOT EXISTS chat_actions \([\s\S]*?\n\);/)?.[0]
  if (!definition) throw new Error("chat_actions definition missing")
  const dependents = query<{ sql: string }>(`SELECT sql FROM sqlite_master
    WHERE tbl_name = 'chat_actions' AND type IN ('index','trigger') AND sql IS NOT NULL`)
  _db.exec(definition.replace("chat_actions", "upgraded_chat_actions"))
  // Absent pre-device ownership defaults to Web, absent dismissal fields to NULL.
  const columns = query<{ name: string }>(`SELECT name FROM pragma_table_info('upgraded_chat_actions')
    INTERSECT SELECT name FROM pragma_table_info('chat_actions')`).map(row => row.name).join(", ")
  _db.exec(`INSERT INTO upgraded_chat_actions (${columns}) SELECT ${columns} FROM chat_actions ORDER BY rowid;
    DROP TABLE chat_actions;
    ALTER TABLE upgraded_chat_actions RENAME TO chat_actions;`)
  for (const { sql } of dependents) _db.exec(sql)
}

function migrateWorkspaceHistory(): void {
  withTransaction(() => {
    if (!ensureColumn("workspace_history_migrations", "last_event_id", "TEXT REFERENCES events(id) ON DELETE SET NULL")) return
    // Earlier mappings have only second-precision timestamps. Do not attach
    // messages from the same second if their order cannot be established.
    _db.exec(`UPDATE workspace_history_migrations SET last_event_id = (
      SELECT id FROM events WHERE events.created_at < workspace_history_migrations.created_at
      ORDER BY rowid DESC LIMIT 1
    )`)
  })
}

function migrateProjectionState(schema: string): void {
  for (const table of ["profile", "topics", "timeline_events"] as const) {
    ensureColumn(table, "pinned", "INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1))")
    ensureColumn(table, "last_referenced_at", "TEXT")
    ensureColumn(table, "reference_count", "INTEGER NOT NULL DEFAULT 0")
  }
  ensureColumn("timeline_events", "state", "TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active','archived','suppressed'))")
  ensureColumn("timeline_events", "state_event_id", "TEXT REFERENCES events(id)")
  ensureColumn("timeline_events", "state_reason", "TEXT")
  ensureColumn("profile", "confidence", "REAL DEFAULT 0.7 CHECK (confidence BETWEEN 0 AND 1)")
  ensureColumn("profile", "memory_tier", "TEXT NOT NULL DEFAULT 'profile'")
  ensureColumn("profile", "manual", "INTEGER NOT NULL DEFAULT 0")
  ensureColumn("memory_proposals", "conflict_reason", "TEXT")
  ensureColumn("memory_proposals", "previous_value", "TEXT")
  ensureColumn("memory_proposals", "previous_source_event_id", "TEXT")
  ensureColumn("topics", "source_event_id", "TEXT")
  const legacy = ensureColumn("topics", "visibility", "TEXT NOT NULL DEFAULT 'user'")

  ensureColumn("profile", "state", "TEXT NOT NULL DEFAULT 'active'")
  ensureColumn("profile", "state_event_id", "TEXT REFERENCES events(id)")
  ensureColumn("profile", "state_reason", "TEXT NOT NULL DEFAULT ''")
  ensureColumn("profile", "state_updated_at", "TEXT")
  ensureColumn("topics", "state", "TEXT NOT NULL DEFAULT 'active'")
  ensureColumn("topics", "state_event_id", "TEXT REFERENCES events(id)")
  ensureColumn("topics", "state_reason", "TEXT NOT NULL DEFAULT ''")
  ensureColumn("topics", "state_updated_at", "TEXT")

  // The former UNIQUE(name) mixed channels. Preserve unattributable rows
  // intact in their own namespace, including counts and governance history.
  if (legacy) {
    const definition = schema.match(/CREATE TABLE IF NOT EXISTS topics \([\s\S]*?\n\);/)?.[0]
    if (!definition) throw new Error("topics definition missing")
    const dependents = query<{ sql: string }>(`SELECT sql FROM sqlite_master
      WHERE tbl_name = 'topics' AND type IN ('index','trigger') AND sql IS NOT NULL`)
    _db.exec(definition.replace("topics", "upgraded_topics"))
    const columns = query<{ name: string }>("PRAGMA table_info(upgraded_topics)").map(row => row.name).join(", ")
    _db.exec(`INSERT INTO upgraded_topics (${columns}) SELECT ${columns} FROM topics ORDER BY rowid;
      UPDATE upgraded_topics SET visibility = 'legacy' WHERE source_event_id IS NULL;
      DROP TABLE topics;
      ALTER TABLE upgraded_topics RENAME TO topics;`)
    for (const { sql } of dependents) _db.exec(sql)
  }

  _db.exec("CREATE INDEX IF NOT EXISTS idx_profile_state_updated ON profile(state, updated_at DESC);")
  _db.exec("CREATE INDEX IF NOT EXISTS idx_topics_state_active ON topics(state, last_active_at DESC);")
}

function migrateDailyNotes(): void {
  ensureColumn("daily_notes", "source_event_id", "TEXT REFERENCES events(id)")
  ensureColumn("daily_notes", "updated_at", "TEXT NOT NULL DEFAULT ''")
  ensureColumn("daily_notes", "archive_path", "TEXT")
  ensureColumn("daily_notes", "archive_event_id", "TEXT REFERENCES events(id)")
  ensureColumn("daily_notes", "archived_at", "TEXT")
  ensureColumn("daily_notes", "finalized_at", "TEXT")
  _db.exec("UPDATE daily_notes SET updated_at = created_at WHERE updated_at = '';")
  _db.exec("CREATE INDEX IF NOT EXISTS idx_daily_notes_date ON daily_notes(date DESC);")
}

function migrateCalendarSchema(): void {
  ensureColumn("calendar_events", "series_id", "TEXT")
  ensureColumn("calendar_events", "occurrence_date", "TEXT")
  ensureColumn("calendar_events", "reminder", "TEXT NOT NULL DEFAULT '{\"kind\":\"none\"}'")
  _db.exec("CREATE INDEX IF NOT EXISTS idx_calendar_events_series ON calendar_events(series_id, occurrence_date, deleted_at);")
}

function rebuildMemorySearchIndex(): void {
  _db.transaction(() => {
    _db.exec("DELETE FROM memory_search;")
    _db.exec(
      `INSERT INTO memory_search (
         entity_type, entity_id, title, body, state, source_event_id, memory_date
       )
       SELECT 'topic', id, name, summary, state, source_event_id, last_active_at FROM topics`,
    )
    _db.exec(
      `INSERT INTO memory_search (
         entity_type, entity_id, title, body, state, source_event_id, memory_date
       )
       SELECT 'profile', id, key, value, state, source_event_id, updated_at FROM profile`,
    )
    _db.exec(
      `INSERT INTO memory_search (
         entity_type, entity_id, title, body, state, source_event_id, memory_date
       )
       SELECT 'timeline', id, type, summary, state, source_event_id, date FROM timeline_events`,
    )
    _db.exec(
      `INSERT INTO memory_search (
         entity_type, entity_id, title, body, state, source_event_id, memory_date
       )
       SELECT 'daily_note', id, date,
              summary || char(10) || highlights || char(10) || topic_distribution,
              'active', source_event_id, date
       FROM daily_notes`,
    )
  })()
}

function ensureColumn(
  tableName: "study_plans" | "maimemo_config" | "study_blocks" | "study_subjects" | "analysis_jobs" | "projects" | "working_state" | "profile" | "topics" | "timeline_events" | "memory_proposals" | "conversation_jobs" | "background_jobs" | "daily_notes" | "calendar_events" | "workspace_history_migrations" | "mobile_devices",
  columnName: string,
  definition: string,
): boolean {
  const columns = _db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>
  if (columns.some((column) => column.name === columnName)) return false
  _db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition};`)
  return true
}

function resolveSchemaPath(): string {
  const candidates = [
    join(__dirname, "schema.sql"),
    join(rootDir, "apps", "persona", "src", "infra", "db", "schema.sql"),
  ]

  const found = candidates.find((candidate) => existsSync(candidate))
  if (!found) throw new Error(`Cannot find schema.sql. Checked: ${candidates.join(", ")}`)
  return found
}

function resolveProjectRoot(startDir: string): string {
  let current = startDir

  while (true) {
    const packagePath = join(current, "package.json")
    const personaSrcPath = join(current, "apps", "persona", "src")

    if (existsSync(packagePath) && existsSync(personaSrcPath)) {
      return current
    }

    const parent = dirname(current)
    if (parent === current) {
      throw new Error(`Cannot find project root from ${startDir}`)
    }
    current = parent
  }
}
