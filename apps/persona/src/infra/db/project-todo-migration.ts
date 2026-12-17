import type DatabaseConstructor from "better-sqlite3"

export function migrateProjectTodoSchema(db: DatabaseConstructor.Database): void {
  ensureColumn(db, "projects", "source_event_id", "TEXT REFERENCES events(id) ON DELETE SET NULL")
  ensureColumn(db, "projects", "state_event_id", "TEXT REFERENCES events(id) ON DELETE SET NULL")
  ensureColumn(db, "projects", "state_reason", "TEXT NOT NULL DEFAULT ''")
  ensureColumn(db, "projects", "created_at", "TEXT NOT NULL DEFAULT ''")
  ensureColumn(db, "projects", "completed_at", "TEXT")
  ensureColumn(db, "projects", "archived_at", "TEXT")
  ensureColumn(db, "todos", "project_id", "TEXT REFERENCES projects(id) ON DELETE SET NULL")
  ensureColumn(db, "todos", "project_event_id", "TEXT REFERENCES events(id) ON DELETE SET NULL")
  ensureColumn(db, "todos", "project_reason", "TEXT NOT NULL DEFAULT ''")
  migrateTodoWaitingStatus(db)

  db.exec("UPDATE projects SET created_at = updated_at WHERE created_at = '';")
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_source_event ON projects(source_event_id);")
  db.exec("CREATE INDEX IF NOT EXISTS idx_projects_status_updated ON projects(status, updated_at DESC);")
  db.exec("CREATE INDEX IF NOT EXISTS idx_todos_project_status ON todos(project_id, status, due_date ASC);")
}

function migrateTodoWaitingStatus(db: DatabaseConstructor.Database): void {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'todos'").get() as
    | { sql: string | null }
    | undefined
  if (!table?.sql || /['\"]waiting['\"]/.test(table.sql)) return

  db.pragma("foreign_keys = OFF")
  try {
    db.transaction(() => {
      db.exec(`
        CREATE TABLE todos_waiting_migration (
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
            (status IN ('open', 'waiting') AND completed_at IS NULL AND cancelled_at IS NULL) OR
            (status = 'done' AND completed_at IS NOT NULL AND cancelled_at IS NULL) OR
            (status = 'cancelled' AND completed_at IS NULL AND cancelled_at IS NOT NULL)
          )
        );
        INSERT INTO todos_waiting_migration (
          id, source_event_id, project_id, project_event_id, project_reason,
          title, due_date, status, state_event_id, state_reason,
          created_at, updated_at, completed_at, cancelled_at
        ) SELECT
          id, source_event_id, project_id, project_event_id, project_reason,
          title, due_date, status, state_event_id, state_reason,
          created_at, updated_at, completed_at, cancelled_at
        FROM todos;
        DROP TABLE todos;
        ALTER TABLE todos_waiting_migration RENAME TO todos;
        CREATE INDEX IF NOT EXISTS idx_todos_status_due ON todos(status, due_date ASC, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_todos_project_status ON todos(project_id, status, due_date ASC);
      `)
    })()
  } finally {
    db.pragma("foreign_keys = ON")
  }

  const violations = db.pragma("foreign_key_check") as Array<Record<string, unknown>>
  if (violations.length > 0) throw new Error("Todo waiting-state migration produced a foreign-key violation")
}

function ensureColumn(
  db: DatabaseConstructor.Database,
  tableName: "projects" | "todos",
  columnName: string,
  definition: string,
): void {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>
  if (columns.some((column) => column.name === columnName)) return
  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition};`)
}
