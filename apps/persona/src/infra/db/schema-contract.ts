import Database from "better-sqlite3"
import { deepStrictEqual } from "node:assert/strict"
import { existsSync, readFileSync, rmSync } from "fs"
import { tmpdir } from "os"
import { join } from "path"
import { migrateProjectTodoSchema } from "./project-todo-migration.js"

const databasePath = join(tmpdir(), `persona-schema-${process.pid}-${Date.now()}.db`)
const schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf-8")
const db = new Database(databasePath)

try {
  db.pragma("foreign_keys = ON")
  db.exec(schema)
  verifyStudySchema(db)
  verifyReminderStatesSchema(db)
  verifyChatConversations(db)
  verifyOrcaSnapshotSchema(db)
  verifyAvatarSchema(db)
  verifyChatActions(db)

  db.prepare(
    `INSERT INTO events (id, source, type, payload, timestamp, metadata)
     VALUES (?, 'web', 'message', '{}', datetime('now'), '{}')`,
  ).run("00000000-0000-4000-8000-000000000001")
  db.prepare(
    `INSERT INTO profile (id, key, value, source_event_id)
     VALUES (?, 'search_contract', '"fresh schema searchable value"', ?)`,
  ).run(
    "00000000-0000-4000-8000-000000000006",
    "00000000-0000-4000-8000-000000000001",
  )
  const indexedProfile = db.prepare(
    `SELECT entity_id, state FROM memory_search
     WHERE memory_search MATCH '"searchable"' AND entity_type = 'profile'`,
  ).get() as { entity_id?: string; state?: string } | undefined
  assert(
    indexedProfile?.entity_id === "00000000-0000-4000-8000-000000000006" && indexedProfile.state === "active",
    "fresh schema Profile trigger must populate Memory search",
  )
  db.prepare("UPDATE profile SET state = 'suppressed' WHERE id = ?").run(
    "00000000-0000-4000-8000-000000000006",
  )
  const suppressedIndex = db.prepare(
    "SELECT state FROM memory_search WHERE entity_type = 'profile' AND entity_id = ?",
  ).get("00000000-0000-4000-8000-000000000006") as { state?: string } | undefined
  assert(suppressedIndex?.state === "suppressed", "Profile state trigger must update Memory search")
  db.prepare("DELETE FROM profile WHERE id = ?").run("00000000-0000-4000-8000-000000000006")
  assert(
    !db.prepare("SELECT 1 FROM memory_search WHERE entity_id = ?").get("00000000-0000-4000-8000-000000000006"),
    "Profile delete trigger must remove Memory search row",
  )
  db.prepare(
    `INSERT INTO analysis_jobs (id, source_event_id)
     VALUES (?, ?)`,
  ).run(
    "00000000-0000-4000-8000-000000000002",
    "00000000-0000-4000-8000-000000000001",
  )

  for (const errorCode of ["", "analysis_error", "memory_error", "interrupted"]) {
    db.prepare("UPDATE analysis_jobs SET error_code = ? WHERE id = ?").run(
      errorCode,
      "00000000-0000-4000-8000-000000000002",
    )
  }
  assertConstraintRejects(
    () => db.prepare("UPDATE analysis_jobs SET error_code = 'generation_error'").run(),
    "Analysis jobs must reject Daily Summary error codes",
  )

  db.prepare(
    `INSERT INTO conversation_jobs (id, source_event_id)
     VALUES (?, ?)`,
  ).run(
    "00000000-0000-4000-8000-000000000003",
    "00000000-0000-4000-8000-000000000001",
  )
  for (const errorCode of ["", "companion_error", "reply_error", "state_error", "interrupted"]) {
    db.prepare("UPDATE conversation_jobs SET error_code = ? WHERE id = ?").run(
      errorCode,
      "00000000-0000-4000-8000-000000000003",
    )
  }
  assertConstraintRejects(
    () => db.prepare("UPDATE conversation_jobs SET error_code = 'analysis_error'").run(),
    "Conversation jobs must reject Analysis error codes",
  )

  db.prepare(
    `INSERT INTO memory_proposals (
       id, source_event_id, proposal_type, proposal_key, proposed_value, confidence
     ) VALUES (?, ?, 'profile', 'contract_key', '"contract_value"', 0.8)`,
  ).run(
    "00000000-0000-4000-8000-000000000004",
    "00000000-0000-4000-8000-000000000001",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE memory_proposals SET status = 'accepted'").run(),
    "Terminal Memory proposals must require complete review provenance",
  )
  db.prepare(
    `INSERT INTO events (id, source, type, payload, timestamp, metadata)
     VALUES (?, 'web', 'memory_proposal_accepted', '{}', datetime('now'), '{}')`,
  ).run("00000000-0000-4000-8000-000000000005")
  db.prepare(
    `UPDATE memory_proposals
     SET status = 'accepted', review_event_id = ?, review_reason = 'contract review',
         reviewed_at = datetime('now')
     WHERE id = ?`,
  ).run(
    "00000000-0000-4000-8000-000000000005",
    "00000000-0000-4000-8000-000000000004",
  )
  db.prepare("UPDATE memory_proposals SET status = 'rejected' WHERE id = ?").run(
    "00000000-0000-4000-8000-000000000004",
  )
  db.prepare(
    `UPDATE memory_proposals
     SET status = 'pending', review_event_id = NULL, review_reason = '', reviewed_at = NULL
     WHERE id = ?`,
  ).run("00000000-0000-4000-8000-000000000004")
  assertConstraintRejects(
    () => db.prepare("UPDATE memory_proposals SET status = 'running'").run(),
    "Memory proposals must reject execution job statuses",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE memory_proposals SET confidence = 1.1").run(),
    "Memory proposal confidence must remain bounded",
  )

  db.prepare(
    `INSERT INTO events (id, source, type, payload, timestamp, metadata)
     VALUES (?, 'web', 'project', '{}', datetime('now'), '{}')`,
  ).run("00000000-0000-4000-8000-000000000009")
  db.prepare(
    `INSERT INTO projects (id, source_event_id, name, topics, summary)
     VALUES (?, ?, 'schema contract Project', '["architecture"]', 'Project constraint fixture')`,
  ).run(
    "00000000-0000-4000-8000-000000000010",
    "00000000-0000-4000-8000-000000000009",
  )
  const initialWorkingState = db.prepare(
    "SELECT id, current_project_id, active_topics, current_questions, mode FROM working_state",
  ).get() as {
    id?: string
    current_project_id?: string | null
    active_topics?: string
    current_questions?: string
    mode?: string
  } | undefined
  assert(
    initialWorkingState?.id === "primary" &&
    initialWorkingState.current_project_id === null &&
    initialWorkingState.active_topics === "[]" &&
    initialWorkingState.current_questions === "[]" &&
    initialWorkingState.mode === "S1",
    "fresh schema must create the default Working State singleton",
  )
  assertConstraintRejects(
    () => db.prepare("INSERT INTO working_state (id) VALUES ('secondary')").run(),
    "Working State must remain a singleton",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE working_state SET mode = 'S5'").run(),
    "Working State must reject unknown modes",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE working_state SET active_topics = 'not-json'").run(),
    "Working State topics must remain a JSON array",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE working_state SET current_questions = '{}'").run(),
    "Working State questions must remain a JSON array",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE working_state SET current_project_id = 'missing-project'").run(),
    "Working State current Project must retain referential integrity",
  )
  db.prepare(
    `UPDATE working_state
     SET current_project_id = ?, active_topics = '["architecture"]',
         current_questions = '["What closes the MVP?"]'`,
  ).run("00000000-0000-4000-8000-000000000010")
  const selectedProject = db.prepare(
    "SELECT current_project_id FROM working_state WHERE id = 'primary'",
  ).get() as { current_project_id?: string } | undefined
  assert(
    selectedProject?.current_project_id === "00000000-0000-4000-8000-000000000010",
    "Working State must reference a Project",
  )
  db.prepare(
    `UPDATE working_state
     SET current_project_id = NULL, active_topics = '[]', current_questions = '[]'`,
  ).run()
  assertConstraintRejects(
    () => db.prepare("UPDATE projects SET status = 'running'").run(),
    "Projects must reject unknown statuses",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE projects SET topics = 'not-json'").run(),
    "Project topics must remain a JSON array",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE projects SET status = 'done'").run(),
    "Completed Projects must require a completion timestamp",
  )
  db.prepare(
    `UPDATE projects
     SET status = 'done', state_event_id = ?, state_reason = 'schema contract',
         completed_at = datetime('now')
     WHERE id = ?`,
  ).run(
    "00000000-0000-4000-8000-000000000005",
    "00000000-0000-4000-8000-000000000010",
  )

  db.prepare(
    `INSERT INTO events (id, source, type, payload, timestamp, metadata)
     VALUES (?, 'web', 'todo', '{}', datetime('now'), '{}')`,
  ).run("00000000-0000-4000-8000-000000000007")
  db.prepare(
    `INSERT INTO todos (id, source_event_id, project_id, title, due_date)
     VALUES (?, ?, ?, 'schema contract Todo', '2099-04-01')`,
  ).run(
    "00000000-0000-4000-8000-000000000008",
    "00000000-0000-4000-8000-000000000007",
    "00000000-0000-4000-8000-000000000010",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE todos SET status = 'running'").run(),
    "Todos must reject unknown statuses",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE todos SET status = 'done'").run(),
    "Completed Todos must require a completion timestamp",
  )
  db.prepare(
    `UPDATE todos
     SET status = 'done', state_event_id = ?, state_reason = 'schema contract',
         completed_at = datetime('now')
     WHERE id = ?`,
  ).run(
    "00000000-0000-4000-8000-000000000005",
    "00000000-0000-4000-8000-000000000008",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE todos SET due_date = '2099/04/01'").run(),
    "Todo due dates must use the ISO date shape",
  )

  db.prepare("INSERT INTO daily_summary_runs (date) VALUES ('2099-01-01')").run()
  for (const errorCode of ["", "generation_error", "archive_error", "state_error", "interrupted"]) {
    db.prepare("UPDATE daily_summary_runs SET error_code = ? WHERE date = '2099-01-01'").run(errorCode)
  }
  assertConstraintRejects(
    () => db.prepare("UPDATE daily_summary_runs SET error_code = 'analysis_error'").run(),
    "Daily Summary runs must reject Analysis error codes",
  )

  db.prepare("INSERT INTO persona_snapshot_runs (date) VALUES ('2099-01-02')").run()
  for (const errorCode of ["", "archive_error", "archive_unavailable", "archive_conflict", "state_error", "interrupted"]) {
    db.prepare("UPDATE persona_snapshot_runs SET error_code = ? WHERE date = '2099-01-02'").run(errorCode)
  }
  assertConstraintRejects(
    () => db.prepare("UPDATE persona_snapshot_runs SET error_code = 'generation_error'").run(),
    "Persona Snapshot runs must reject Daily Summary error codes",
  )
  assertConstraintRejects(
    () => db.prepare("UPDATE persona_snapshot_runs SET status = 'archived'").run(),
    "Persona Snapshot runs must reject unknown statuses",
  )

  db.prepare(`INSERT INTO events (id, source, type, payload, timestamp, metadata)
    VALUES ('waiting-event', 'web', 'todo', '{}', datetime('now'), '{}')`).run()
  db.prepare("INSERT INTO todos (id, source_event_id, title, status) VALUES ('waiting-todo', 'waiting-event', 'Waiting contract', 'waiting')").run()
  assertConstraintRejects(
    () => db.prepare("UPDATE todos SET status = 'waiting', completed_at = datetime('now') WHERE id = 'waiting-todo'").run(),
    "waiting Todos must not retain terminal timestamps",
  )

  verifyLegacyProjectTodoMigration(schema)
  await verifyLegacyChatMigration()

  const integrity = db.pragma("integrity_check", { simple: true })
  assert(integrity === "ok", `fresh schema integrity check failed: ${String(integrity)}`)
  console.log("database schema contract ok")
} finally {
  db.close()
  rmSync(databasePath, { force: true })
}

function verifyChatConversations(database: Database.Database): void {
  const fields = database.pragma("table_info(chat_conversations)") as Array<{
    name: string; type: string; pk: number; notnull: number; dflt_value: string | null
  }>
  deepStrictEqual(fields.map(f => [f.name, f.type, f.notnull]), [
    ["id", "TEXT", 1], ["title", "TEXT", 1], ["title_source", "TEXT", 1], ["created_at", "TEXT", 1],
    ["updated_at", "TEXT", 1], ["archived_at", "TEXT", 0], ["sync_seq", "INTEGER", 1],
  ])
  assert(fields[0].pk === 1 && fields[2].dflt_value === "'default'", "conversation key and title default")
  const main = database.prepare("SELECT * FROM chat_conversations WHERE id='personal:main'").get() as {
    title: string; title_source: string; sync_seq: number; archived_at: string | null
  }
  assert(main.title === "主对话" && main.title_source === "default" && main.sync_seq > 0 &&
    main.archived_at === null, "fresh database requires a visible main conversation")
  assertConstraintRejects(() => database.exec("UPDATE chat_conversations SET title_source='invalid'"), "invalid title source")
  assertConstraintRejects(() => database.exec("UPDATE chat_conversations SET archived_at=datetime('now')"), "protect main")
  database.exec(schema)
  deepStrictEqual(database.prepare("SELECT * FROM chat_conversations").all(), [main])
}

function verifyChatActions(database: Database.Database): void {
  database.exec(`
    INSERT INTO events (id, source, type, payload, timestamp) VALUES
      ('action-source', 'web', 'message', '{}', datetime('now')),
      ('action-reply', 'system', 'companion_reply', '{"in_reply_to":"action-source"}', datetime('now')),
      ('action-confirm', 'web', 'chat_action_confirmed', '{}', datetime('now'));
  `)
  const insert = database.prepare(`INSERT INTO chat_actions
    (id, source_event_id, reply_event_id, kind, draft_json, expires_at)
    VALUES (?, 'action-source', ?, ?, ?, '2099-01-01T00:00:00.000Z')`)
  insert.run("a1", "action-reply", "todo", '{"title":"report"}')
  insert.run("a2", "action-reply", "calendar", '{}')
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET origin = 'android'"), "device required")
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET origin = 'windows'"), "Windows requires a device")
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET origin = 'telegram'"), "invalid origin")
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET origin = 'android', device_id = 'missing'"), "unknown device")
  database.exec("INSERT INTO mobile_devices (id) VALUES ('device')")
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET device_id = 'device'"), "web cannot own a device")
  database.exec("UPDATE chat_actions SET origin = 'android', device_id = 'device' WHERE id = 'a2'")
  assertConstraintRejects(() => insert.run("a3", "missing", "todo", "{}"), "action requires a reply")
  assertConstraintRejects(() => insert.run("a3", "action-reply", "profile", "{}"), "invalid action kind")
  assertConstraintRejects(() => insert.run("a3", "action-reply", "todo", "[]"), "invalid action draft")
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET status = 'confirmed'"), "incomplete confirmation")
  database.exec(`UPDATE chat_actions SET status = 'confirmed', request_id = 'req',
    confirmation_event_id = 'action-confirm', target_id = 'target' WHERE id = 'a1'`)
  assertConstraintRejects(() => database.exec(`UPDATE chat_actions SET status = 'confirmed', request_id = 'req',
    confirmation_event_id = 'action-reply', target_id = 'other' WHERE id = 'a2'`), "duplicate request key")
  database.exec(schema)
  assert(database.prepare("SELECT 1 FROM chat_actions WHERE id = 'a1' AND target_id = 'target'").get(),
    "confirmed actions must survive initialization")
  assert(database.prepare("SELECT 1 FROM chat_actions WHERE id = 'a2' AND status = 'pending' AND origin = 'android' AND device_id = 'device'").get(),
    "pending actions must survive initialization")
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET status='dismissed' WHERE id='a2'"), "dismissal needs audit")
  database.exec(`
    INSERT INTO events(id, source, type, payload, timestamp)
      VALUES ('dismiss-event', 'web', 'chat_action_dismissed', '{}', datetime('now'));
    UPDATE chat_actions SET status='dismissed', request_id='skip', dismissal_event_id='dismiss-event',
      dismissed_at=datetime('now') WHERE id='a2';
  `)
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET target_id='forged' WHERE id='a2'"), "dismissal has no target")
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET status='expired', request_id=NULL, dismissal_event_id=NULL, dismissed_at=NULL WHERE id='a2'"),
    "dismissed must stay terminal")
  database.exec("INSERT INTO events(id,source,type,payload,timestamp) VALUES ('undo','web','chat_action_undone','{}',datetime('now'))")
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET undo_event_id='undo' WHERE id='a1'"), "undo needs a request")
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET undo_event_id='undo',undo_request_id='req' WHERE id='a1'"),
    "undo must not reuse the confirmation key")
  assertConstraintRejects(() => database.exec("UPDATE chat_actions SET undo_event_id='undo',undo_request_id='u' WHERE id='a2'"),
    "only confirmed todos support undo")
  database.exec("UPDATE chat_actions SET undo_event_id='undo',undo_request_id='u' WHERE id='a1'")
  database.exec(schema)
  assert(database.prepare("SELECT 1 FROM chat_actions WHERE id='a1' AND confirmation_event_id='action-confirm' AND undo_event_id='undo'").get(),
    "undo must retain confirmation")
}

function verifyReminderStatesSchema(database: Database.Database): void {
  const fields = database.pragma("table_info(reminder_states)") as Array<{
    name: string; type: string; pk: number; notnull: number
  }>
  deepStrictEqual(fields.map(f => [f.name, f.type, f.notnull, f.pk]), [
    ["reminder_key", "TEXT", 0, 1],
    ["source_kind", "TEXT", 1, 0],
    ["source_id", "TEXT", 1, 0],
    ["occurrence_key", "TEXT", 1, 0],
    ["effective_fire_at", "TEXT", 1, 0],
    ["status", "TEXT", 1, 0],
    ["snoozed_until", "TEXT", 0, 0],
    ["muted_until", "TEXT", 0, 0],
    ["dismissed_at", "TEXT", 0, 0],
    ["updated_at", "TEXT", 1, 0],
  ])
  assert(!database.prepare("SELECT 1 FROM reminder_states").get(), "reminder_states must start empty")
  const insert = database.prepare(
    `INSERT INTO reminder_states
     (reminder_key, source_kind, source_id, occurrence_key, effective_fire_at, status, snoozed_until, muted_until, dismissed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  assertConstraintRejects(
    () => insert.run("bad:1", "unknown_kind", "1", "2026-12-27", "2026-12-27T01:00:00.000Z", "active", null, null, null, "2026-12-27T01:00:00.000Z"),
    "reminder_states must reject unknown source_kind",
  )
  assertConstraintRejects(
    () => insert.run("todo:bad", "todo", "1", "2026-12-27", "2026-12-27T01:00:00.000Z", "invalid_status", null, null, null, "2026-12-27T01:00:00.000Z"),
    "reminder_states must reject unknown status",
  )
  for (const kind of ["calendar", "todo", "study_block", "timetable", "vocab_checkin", "sleep_cutoff", "orca_needs_you"]) {
    insert.run(`${kind}:sample`, kind, "sample", "occ", "2026-12-27T01:00:00.000Z", "active", null, null, null, "2026-12-27T01:00:00.000Z")
  }
  for (const status of ["active", "snoozed", "dismissed", "muted"]) {
    database.prepare("UPDATE reminder_states SET status = ? WHERE reminder_key = 'todo:sample'").run(status)
  }
  database.exec(schema)
  assert(
    database.prepare("SELECT COUNT(*) AS n FROM reminder_states").pluck().get() === 7,
    "reminder_states must survive repeated schema initialization",
  )
  database.exec("DELETE FROM reminder_states")
}

function verifyStudySchema(database: Database.Database) {
  const fields = {
    study_plans: "id title exam_year exam_date target_school target_major stage daily_target_minutes created_at updated_at stage_schedule",
    study_subjects: "id plan_id key name color weekly_target_minutes preferred_slot unit_label total_units completed_units current_focus sort_order archived updated_at activation_state",
    study_outline_nodes: "id subject_id parent_id title sort_order lecture_done practice_done review_done needs_review notes source source_author created_at updated_at",
    study_blocks: "id plan_id subject_id title date starts_at ends_at duration_minutes status notes source completed_at credited_units created_at updated_at outline_node_id outline_step",
    semesters: "id name start_date total_weeks period_times_json is_active created_at updated_at",
    timetable_courses: "id semester_id name teacher location day_of_week start_period end_period start_time end_time start_week end_week week_parity weeks_json color",
    timetable_overrides: "id course_id date action new_date new_start_time new_end_time new_location reason",
  }
  for (const [table, columns] of Object.entries(fields)) {
    deepStrictEqual(database.prepare("SELECT name FROM pragma_table_info(?)").pluck().all(table), columns.split(" "))
    assert(!database.prepare(`SELECT 1 FROM ${table}`).get(), "schema must not seed study data")
  }
  database.exec("INSERT INTO study_plans(id) VALUES ('p'),('q')")
  deepStrictEqual(database.prepare("SELECT title,exam_year,exam_date,stage,daily_target_minutes,target_school,target_major FROM study_plans LIMIT 1").get(),
    { title: "2028 考研", exam_year: 2028, exam_date: "2027-12-18", stage: "foundation", daily_target_minutes: 360, target_school: null, target_major: null })
  database.exec(`INSERT INTO study_subjects(id,plan_id,key,name,color,weekly_target_minutes,preferred_slot,unit_label,total_units)
    VALUES('s','p','s','test','#ffffff',60,'evening','章',10)`)
  assertConstraintRejects(() => database.exec(`INSERT INTO study_blocks
    (id,plan_id,subject_id,title,date,starts_at,ends_at,duration_minutes,source)
    VALUES ('b','q','s','test','2027-01-01','2027-01-01T08:00:00Z','2027-01-01T09:00:00Z',60,'manual')`),
  "study subject belongs to a different plan")
  assertConstraintRejects(() => database.exec("UPDATE study_subjects SET completed_units=11"), "invalid unit count")
  assertConstraintRejects(() => database.exec("INSERT INTO semesters(id,name,start_date) VALUES ('1','a','2027-03-01'),('2','b','2027-03-01')"),
    "only one semester may be active")
  assert(!database.prepare("SELECT 1 FROM study_vocab_plan").get(), "schema must not seed study_vocab_plan")
  assert(!database.prepare("SELECT 1 FROM study_vocab_daily_checkins").get(), "schema must not seed checkins")
  assert(!database.prepare("SELECT 1 FROM study_vocab_mastered_words").get(), "schema must not seed mastered words")
  assertConstraintRejects(
    () => database.exec("INSERT INTO study_vocab_mastered_words VALUES ('a','extended','ubiquitous','finished','2026-12-26','2026-12-26','2026-12-26T00:00:00Z')"),
    "study_vocab_mastered_words must reject extended track",
  )
  assertConstraintRejects(
    () => database.exec("INSERT INTO study_vocab_mastered_words VALUES ('a','highschool_3500','apple','vague','2026-12-26','2026-12-26','2026-12-26T00:00:00Z')"),
    "study_vocab_mastered_words must reject non-mastered state",
  )
  assertConstraintRejects(
    () => database.exec("INSERT INTO study_vocab_mastered_words VALUES ('a','highschool_3500','','finished','2026-12-26','2026-12-26','2026-12-26T00:00:00Z')"),
    "study_vocab_mastered_words must reject empty canonical word",
  )
  database.exec("INSERT INTO study_vocab_mastered_words VALUES ('a','highschool_3500','apple','familiar','2026-12-26','2026-12-26','2026-12-26T00:00:00Z')")
  database.exec(schema)
  assert(
    database.prepare("SELECT mastery_state FROM study_vocab_mastered_words WHERE account='a' AND track='highschool_3500' AND canonical_word='apple'").pluck().get() === "familiar",
    "study_vocab_mastered_words must survive idempotent schema initialization",
  )
  assertConstraintRejects(() => database.exec("INSERT INTO study_vocab_plan(id) VALUES (2)"), "study_vocab_plan must remain a singleton")
  assertConstraintRejects(() => database.exec("INSERT INTO study_vocab_plan(id,phase) VALUES (1,'bad')"), "invalid vocab plan phase")
  assertConstraintRejects(() => database.exec("INSERT INTO study_vocab_plan(id,true_new_daily_cap) VALUES (1,19)"), "true_new_daily_cap min bound")
  assertConstraintRejects(() => database.exec("INSERT INTO study_vocab_plan(id,true_new_daily_cap) VALUES (1,201)"), "true_new_daily_cap max bound")
  database.exec("INSERT INTO study_vocab_plan(id) VALUES (1)")
  const oidcCols = new Set((database.prepare("SELECT name FROM pragma_table_info('maimemo_config')").pluck().all() as string[]))
  for (const col of ["refresh_token", "access_token", "access_token_expires_at", "refresh_token_expires_at", "oidc_account", "oidc_revision", "last_refresh_at", "last_refresh_error"]) {
    assert(oidcCols.has(col), `maimemo_config missing OIDC column ${col}`)
  }
}

async function verifyLegacyChatMigration() {
  const dir = process.env.PERSONA_DATA_DIR
  assert(dir && !existsSync(join(dir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock", "use contract:db-schema")
  const path = join(dir, "persona-os.db")
  const legacy = new Database(path)
  try {
    legacy.exec(schema)
    legacy.exec(`
      DROP TABLE reminder_states;
      DROP TABLE timetable_overrides;
      DROP TABLE timetable_courses;
      DROP TABLE semesters;
      DROP TABLE study_blocks;
      DROP TABLE study_outline_nodes;
      DROP TABLE study_subjects;
      DROP TABLE study_plans;
      DROP TABLE topics;
      CREATE TABLE topics (
        id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, first_seen_at TEXT NOT NULL,
        last_active_at TEXT NOT NULL, message_count INTEGER NOT NULL DEFAULT 0, summary TEXT NOT NULL,
        related_topics TEXT NOT NULL DEFAULT '[]', state TEXT NOT NULL, state_event_id TEXT,
        state_reason TEXT NOT NULL DEFAULT '', state_updated_at TEXT
      );
      INSERT INTO topics (id,name,first_seen_at,last_active_at,message_count,summary,state)
        VALUES ('legacy-topic','同名主题','2025-01-01','2026-01-02',9,'不可归因的旧摘要','archived');
      DROP TRIGGER memory_search_timeline_update;
      DROP TRIGGER memory_search_timeline_insert;
      ALTER TABLE timeline_events DROP COLUMN state;
      ALTER TABLE timeline_events DROP COLUMN state_event_id;
      ALTER TABLE timeline_events DROP COLUMN state_reason;
      ALTER TABLE timeline_events DROP COLUMN pinned;
      ALTER TABLE profile DROP COLUMN pinned;
      ALTER TABLE profile DROP COLUMN confidence;
      ALTER TABLE profile DROP COLUMN memory_tier;
      ALTER TABLE profile DROP COLUMN manual;
      ALTER TABLE conversation_jobs DROP COLUMN injected_memories;
      ALTER TABLE background_jobs DROP COLUMN retry_event_id;
      ALTER TABLE memory_proposals DROP COLUMN previous_value;
      INSERT INTO profile(id,key,value,state) VALUES ('old-profile','old-key','["原值"]','suppressed');
      INSERT INTO timeline_events(id,date,type,summary) VALUES ('old-time','2026-01-02','shift','原始时间线');
      DROP TABLE chat_conversations;
      DROP TABLE chat_actions;
      DROP TRIGGER chat_sync_insert;
      DROP TRIGGER chat_sync_job;
      DROP TABLE chat_turn_sync;
      CREATE TABLE chat_actions (
        id TEXT PRIMARY KEY, origin TEXT, device_id TEXT, source_event_id TEXT, reply_event_id TEXT,
        kind TEXT, draft_json TEXT, version INTEGER, expires_at TEXT,
        status TEXT CHECK (status IN ('pending','confirmed')), request_id TEXT, confirmation_event_id TEXT, target_id TEXT
      );
      ALTER TABLE mobile_devices DROP COLUMN platform;
      INSERT INTO mobile_devices(id) VALUES ('legacy-device');
      INSERT INTO events(id, source, type, payload, timestamp) VALUES
        ('input', 'web', 'message', '{"text":"report"}', datetime('now')),
        ('reply', 'system', 'companion_reply', '{"text":"ok","in_reply_to":"input"}', datetime('now')),
        ('audit', 'web', 'chat_action_confirmed', '{}', datetime('now'));
      INSERT INTO conversation_jobs(id, source_event_id, status, reply_event_id) VALUES ('job','input','succeeded','reply');
      INSERT INTO events(id, source, type, payload, timestamp, metadata) VALUES
        ('desktop','web','message','{"text":"web history"}',datetime('now'),
         '{"conversation_id":"workspace:00000000-0000-4000-8000-000000000001"}'),
        ('phone','web','message','{"text":"mobile history"}',datetime('now'),
         '{"conversation_id":"mobile:00000000-0000-4000-8000-000000000002"}'),
        ('private','web','message','{"text":"hidden"}',datetime('now'),'{"visibility":"private"}');
      INSERT INTO conversation_jobs(id, source_event_id) VALUES ('d','desktop'),('m','phone'),('p','private');
      INSERT INTO chat_actions VALUES
        ('done','web',NULL,'input','reply','todo','{"title":"report"}',1,'2099-01-01','confirmed','key','audit','target'),
        ('open','android','legacy-device','input','reply','calendar','{}',1,'2099-01-01','pending',NULL,NULL,NULL);
    `)
  } finally {
    legacy.close()
  }
  const { initializeDb, queryOne, run } = await import("./pool.js")
  initializeDb()
  for (const table of ["reminder_states","study_plans","study_subjects","study_blocks","semesters","timetable_courses","timetable_overrides"]) {
    assert(!queryOne(`SELECT * FROM ${table}`), "migration must create empty study/reminder tables")
  }
  run(`INSERT INTO reminder_states
    (reminder_key, source_kind, source_id, occurrence_key, effective_fire_at, status, dismissed_at, updated_at)
    VALUES ('todo:t1:2026-12-27', 'todo', 't1', '2026-12-27', '2026-12-27T01:00:00.000Z', 'dismissed', '2026-12-27T01:05:00.000Z', '2026-12-27T01:05:00.000Z')`)
  initializeDb()
  assert(
    queryOne("SELECT status FROM reminder_states WHERE reminder_key = 'todo:t1:2026-12-27'")?.status === "dismissed",
    "reminder_states rows must survive idempotent initialization",
  )
  run("INSERT INTO study_plans (id,target_school) VALUES ('retained','custom')")
  // Recreate the pre-outline columns with an existing plan, credit and history.
  run("ALTER TABLE study_blocks DROP COLUMN outline_step")
  run("ALTER TABLE study_blocks DROP COLUMN outline_node_id")
  run("DROP TABLE study_outline_nodes")
  run("ALTER TABLE study_plans DROP COLUMN stage_schedule")
  run("ALTER TABLE study_subjects DROP COLUMN activation_state")
  for (const [key, name] of [["math1","数学一"],["control","控制工程"],["english1","英语一"],["math","自选"]]) {
    run(`INSERT INTO study_subjects(id,plan_id,key,name,color,weekly_target_minutes,preferred_slot,unit_label,total_units,completed_units)
      VALUES (?,'retained',?,?,'#ffffff',60,'evening','章',10,4)`, [key, key, name])
  }
  run(`INSERT INTO study_blocks(id,plan_id,subject_id,title,date,starts_at,ends_at,duration_minutes,status,source,completed_at)
    VALUES ('history','retained','math1','test','2026-12-01','08:00','09:00',60,'done','manual','09:00')`)
  initializeDb()
  assert(queryOne("SELECT count(*) n FROM study_subjects WHERE activation_state='planned' AND id IN ('math1','control')").n === 2, "stage")
  assert(queryOne("SELECT activation_state FROM study_subjects WHERE id='math'").activation_state === "active", "custom")
  assert(queryOne("SELECT count(*) n FROM study_outline_nodes WHERE lecture_done=0 AND practice_done=0 AND review_done=0").n === 9, "no invented check-ins")
  run("UPDATE study_subjects SET activation_state='completed' WHERE id='math1'")
  run("DELETE FROM study_outline_nodes WHERE subject_id='math1'")
  initializeDb()
  initializeDb()
  deepStrictEqual(queryOne("SELECT activation_state,completed_units FROM study_subjects WHERE id='math1'"),
    { activation_state: "completed", completed_units: 4 })
  assert(queryOne("SELECT count(*) n FROM study_outline_nodes").n === 6, "cleared outline remains empty")
  assert(queryOne("SELECT duration_minutes FROM study_blocks WHERE id='history'").duration_minutes === 60, "history")
  const { readPersonalTurns } = await import("../../domain/conversation-job/personal.js")
  const { changeChatConversation, createChatConversation } = await import("../../application/chat-conversations.js")
  const main = "personal:main"
  const history = readPersonalTurns(main, 100)
  deepStrictEqual(history.map(t => t.userText).sort(), ["mobile history", "report", "web history"])
  assert(history.find(t => t.jobId === "job")?.replyText === "ok", "the original reply must still be readable")
  const migrated = queryOne("SELECT * FROM chat_conversations WHERE id = ?", [main])
  assert(queryOne("SELECT platform FROM mobile_devices WHERE id='legacy-device'").platform === "android",
    "pre-platform devices must retain Android semantics")
  assert(!queryOne("SELECT 1 FROM chat_turn_sync WHERE first_seq IS NOT NULL"), "imports must not advance turns")
  const fence = queryOne("SELECT max(coalesce(first_seq, sync_seq)) AS n FROM chat_turn_sync").n
  assert(migrated.sync_seq > fence, "main uses the existing global sequence")
  const created = createChatConversation({})
  const archived = changeChatConversation(created.conversationId, { title: "保留 🌐", archived: true })
  assert(archived.latestSyncSeq > created.latestSyncSeq && created.latestSyncSeq > migrated.sync_seq &&
    created.latestSyncSeq > Math.max(...history.map(t => t.syncSeq)) && archived.archivedAt,
    "metadata revisions must increase")
  const renamed = changeChatConversation(main, { title: "主会话新名称" })
  const stored = queryOne("SELECT * FROM chat_conversations WHERE id = ?", [created.conversationId])
  const seq = () => queryOne("SELECT sync_seq FROM chat_turn_sync WHERE job_id='job'").sync_seq
  const initial = seq()
  initializeDb()
  deepStrictEqual(queryOne("SELECT confidence,pinned,memory_tier,state,value FROM profile WHERE id='old-profile'"),
    { confidence: 0.7, pinned: 0, memory_tier: "profile", state: "suppressed", value: '["原值"]' })
  deepStrictEqual(queryOne("SELECT visibility,summary,message_count,state,pinned FROM topics WHERE id='legacy-topic'"),
    { visibility: "legacy", summary: "不可归因的旧摘要", message_count: 9, state: "archived", pinned: 0 })
  deepStrictEqual(queryOne("SELECT state,state_event_id,state_reason,pinned,summary FROM timeline_events WHERE id='old-time'"),
    { state: "active", state_event_id: null, state_reason: null, pinned: 0, summary: "原始时间线" })
  run("INSERT INTO topics(id,name,source_event_id) VALUES ('new-topic','同名主题','input')")
  run("UPDATE timeline_events SET state='suppressed' WHERE id='old-time'")
  initializeDb()
  assert(queryOne("SELECT count(*) AS n FROM topics WHERE name='同名主题'").n === 2, "separate historical topic")
  assert(queryOne("SELECT state FROM memory_search WHERE entity_id='old-time'").state === "suppressed", "timeline FTS state")
  assert(queryOne("SELECT source_event_id FROM memory_search WHERE entity_id='new-topic'").source_event_id === "input", "topic FTS origin")
  assert(queryOne("SELECT injected_memories FROM conversation_jobs WHERE id='job'").injected_memories === null, "no invented references")
  assert(initial > 0 && seq() === initial, "migration should assign a stable initial sequence")
  deepStrictEqual(queryOne("SELECT id,target_school,stage_schedule FROM study_plans"), { id: "retained", target_school: "custom", stage_schedule: null })
  deepStrictEqual(readPersonalTurns(main, 100), history)
  deepStrictEqual(queryOne("SELECT * FROM chat_conversations WHERE id = ?", [created.conversationId]), stored)
  assert(queryOne("SELECT metadata FROM events WHERE id='desktop'").metadata ===
    '{"conversation_id":"workspace:00000000-0000-4000-8000-000000000001"}', "migration must not rewrite events")
  assert(queryOne("SELECT 1 FROM chat_actions WHERE id='done' AND target_id='target' AND confirmation_event_id='audit' AND request_id='key'"),
    "confirmation must survive migration")
  assert(queryOne("SELECT 1 FROM chat_actions WHERE id='open' AND device_id='legacy-device' AND origin='android'"),
    "migration must retain ownership")
  assert(!queryOne("PRAGMA foreign_key_check"), "migration must preserve foreign keys")
  run("UPDATE chat_actions SET status='expired' WHERE id='open'")
  const advanced = seq()
  assert(advanced > initial, "old card must be able to expire")
  assert(advanced > renamed.latestSyncSeq, "a turn must advance beyond a metadata revision")
  // Reproduce the immediately preceding CHECK with its live sync and
  // terminal triggers, including all four states and a non-schema index.
  const oldSchema = schema.replaceAll("'web', 'android', 'windows'", "'web', 'android'")
    .replaceAll("origin IN ('android', 'windows')", "origin = 'android'")
  run("ALTER TABLE chat_actions RENAME TO prior_actions")
  const db = new Database(path)
  try {
    db.exec(oldSchema)
    db.exec(`INSERT INTO chat_actions SELECT * FROM prior_actions;
      DROP TABLE prior_actions;
      INSERT INTO events(id,source,type,payload,timestamp) VALUES ('skip','web','chat_action_dismissed','{}',datetime('now'));
      INSERT INTO chat_actions(id,origin,device_id,source_event_id,reply_event_id,kind,draft_json,expires_at,status,
        request_id,dismissal_event_id,dismissed_at) VALUES
        ('ignored','android','legacy-device','input','reply','todo','{"title":"later"}','2099-01-01','dismissed','ignore','skip','2026-01-01'),
        ('waiting','web',NULL,'input','reply','todo','{"title":"now"}','2099-01-01','pending',NULL,NULL,NULL);
      CREATE INDEX custom_action_index ON chat_actions(kind);
      CREATE TRIGGER custom_action_trigger BEFORE DELETE ON chat_actions BEGIN SELECT 1; END;`)
    db.exec(oldSchema)
    const cards = () => db.prepare("SELECT * FROM chat_actions ORDER BY id").all()
    const rows = cards()
    const watermarks = () => db.prepare("SELECT * FROM chat_turn_sync ORDER BY job_id").all()
    const before = watermarks()
    for (let pass = 0; pass < 2; pass++) {
      initializeDb()
      deepStrictEqual(cards(), rows)
      deepStrictEqual(watermarks(), before)
      for (const name of ["idx_chat_pending_expiry", "chat_action_terminal", "chat_sync_action_insert",
        "chat_sync_action_status", "custom_action_index", "custom_action_trigger"]) {
        assert(queryOne("SELECT 1 FROM sqlite_master WHERE name = ? AND tbl_name = 'chat_actions'", [name]), name)
      }
      assert(!queryOne("PRAGMA foreign_key_check"), "upgraded foreign keys")
    }
    assertConstraintRejects(() => db.exec("UPDATE chat_actions SET status='pending' WHERE id='ignored'"), "terminal dismiss")
    db.exec("INSERT INTO mobile_devices(id,platform) VALUES ('win','windows')")
    db.exec("UPDATE chat_actions SET origin='windows', device_id='win' WHERE id='waiting'")
    db.exec("UPDATE chat_actions SET status='expired' WHERE id='waiting'")
    assert(seq() > advanced, "restored status trigger must advance the turn")
    // The last release already allowed Windows but had no undo columns.
    const noUndo = schema.replace(/  -- Undo is a second[\s\S]*?AND undo_request_id <> request_id\)\),\r?\n/, "")
    const columns = Object.keys(rows[0] as object).filter(k => !k.startsWith("undo_")).join(",")
    const previous = cards()
    const revisions = watermarks()
    db.exec("ALTER TABLE chat_actions RENAME TO prior_actions")
    db.exec(noUndo)
    db.exec(`INSERT INTO chat_actions (${columns}) SELECT ${columns} FROM prior_actions;
      DROP TABLE prior_actions;
      CREATE INDEX custom_action_index ON chat_actions(kind);
      CREATE TRIGGER custom_action_trigger BEFORE DELETE ON chat_actions BEGIN SELECT 1; END;`)
    db.exec(noUndo)
    assert(!queryOne("SELECT 1 FROM pragma_table_info('chat_actions') WHERE name='undo_event_id'"), "fixture predates undo")
    for (let pass = 0; pass < 2; pass++) {
      initializeDb()
      deepStrictEqual(cards(), previous)
      deepStrictEqual(watermarks(), revisions)
      for (const name of ["chat_action_terminal", "chat_sync_action_status", "custom_action_trigger", "custom_action_index", "idx_chat_todo_target"]) {
        assert(queryOne("SELECT 1 FROM sqlite_master WHERE name=? AND tbl_name='chat_actions'", [name]), name)
      }
      assert(!queryOne("PRAGMA foreign_key_check"), "undo upgrade foreign keys")
    }
  } finally {
    db.close()
  }
  const reopened = new Database(path)
  try {
    reopened.pragma("foreign_keys = ON")
    const afterUpgrade = seq()
    reopened.exec(schema)
    deepStrictEqual(reopened.prepare("SELECT * FROM chat_conversations WHERE id = ?").get(created.conversationId), stored)
    deepStrictEqual(reopened.prepare("SELECT title, title_source, sync_seq FROM chat_conversations WHERE id = ?").get(main),
      { title: renamed.title, title_source: "manual", sync_seq: renamed.latestSyncSeq })
    const row = reopened.prepare("SELECT sync_seq FROM chat_turn_sync WHERE job_id='job'").get() as { sync_seq: number }
    assert(row.sync_seq === afterUpgrade, "reopening must preserve the revision")
    reopened.exec(`INSERT INTO events(id, source, type, payload, timestamp) VALUES ('next','web','message','{}',datetime('now'));
      INSERT INTO conversation_jobs(id, source_event_id) VALUES ('next-job','next');`)
    assert(reopened.prepare("SELECT 1 FROM chat_turn_sync WHERE job_id='next-job' AND sync_seq > ?").get(afterUpgrade),
      "sequence must advance after reopen")
    reopened.exec("DELETE FROM events WHERE id='reply'")
    assert(seq() > afterUpgrade, "a foreign-key reply change must advance without a job identity conflict")
  } finally {
    reopened.close()
  }
}

function verifyAvatarSchema(database: Database.Database): void {
  assert(!database.prepare("SELECT 1 FROM user_avatar").get(), "avatar must start empty")
  const insert = database.prepare(
    "INSERT INTO user_avatar (id, content_type, bytes, updated_at) VALUES (?, ?, ?, '2026-12-19T00:00:00.000Z')",
  )
  const jpeg = Buffer.from("ffd8ff", "hex")
  assertConstraintRejects(() => insert.run(2, "image/jpeg", jpeg), "avatar must remain a singleton")
  assertConstraintRejects(() => insert.run(1, "image/svg+xml", jpeg), "unsupported avatar type")
  assertConstraintRejects(() => insert.run(1, "image/jpeg", Buffer.alloc(0)), "empty avatar")
  assertConstraintRejects(() => insert.run(1, "image/jpeg", Buffer.alloc(262145)), "oversized avatar")
  insert.run(1, "image/jpeg", jpeg)
  database.exec(schema)
  deepStrictEqual(database.prepare("SELECT bytes FROM user_avatar WHERE id = 1").get(), { bytes: jpeg })
}

function verifyOrcaSnapshotSchema(database: Database.Database): void {
  assert(!database.prepare("SELECT 1 FROM orca_snapshot").get(), "Orca snapshot must start empty")
  const insert = database.prepare(
    `INSERT INTO orca_snapshot (id, payload_json, generated_at, received_at, source_host)
     VALUES (?, ?, '2026-12-17T21:50:00.000Z', '2026-12-17T21:51:00.000Z', 'local-pc')`,
  )
  assertConstraintRejects(() => insert.run(1, "not-json"), "Orca snapshot must require valid JSON")
  assertConstraintRejects(() => insert.run(1, "[]"), "Orca snapshot must require a JSON object")
  insert.run(1, '{"schemaVersion":1}')
  assertConstraintRejects(() => insert.run(2, "{}"), "Orca snapshot must remain a singleton")
  database.exec(schema)
  assert(
    database.prepare("SELECT 1 FROM orca_snapshot WHERE id = 1 AND payload_json = ?").get('{"schemaVersion":1}'),
    "Orca snapshot must survive repeated schema initialization",
  )
}

function verifyLegacyProjectTodoMigration(currentSchema: string): void {
  const legacy = new Database(":memory:")
  try {
    legacy.pragma("foreign_keys = ON")
    legacy.exec(`
      CREATE TABLE events (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        metadata TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'active',
        topics TEXT NOT NULL DEFAULT '[]',
        summary TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE todos (
        id TEXT PRIMARY KEY,
        source_event_id TEXT NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        due_date TEXT,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
        state_event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
        state_reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT,
        cancelled_at TEXT
      );
      INSERT INTO events (id, source, type, payload, timestamp)
      VALUES ('legacy-event', 'web', 'todo', '{}', datetime('now'));
      INSERT INTO projects (id, name, updated_at)
      VALUES ('legacy-project', 'Legacy Project', '2026-01-02 03:04:05');
      INSERT INTO todos (id, source_event_id, title)
      VALUES ('legacy-todo', 'legacy-event', 'Legacy Todo');
    `)

    legacy.exec(currentSchema)
    migrateProjectTodoSchema(legacy)
    verifyOrcaSnapshotSchema(legacy)
    verifyChatActions(legacy)

    const projectColumns = new Set(
      (legacy.prepare("PRAGMA table_info(projects)").all() as Array<{ name: string }>).map((column) => column.name),
    )
    const todoColumns = new Set(
      (legacy.prepare("PRAGMA table_info(todos)").all() as Array<{ name: string }>).map((column) => column.name),
    )
    for (const column of ["source_event_id", "state_event_id", "state_reason", "created_at", "completed_at", "archived_at"]) {
      assert(projectColumns.has(column), `legacy Project migration missing ${column}`)
    }
    for (const column of ["project_id", "project_event_id", "project_reason"]) {
      assert(todoColumns.has(column), `legacy Todo migration missing ${column}`)
    }
    const project = legacy.prepare("SELECT created_at FROM projects WHERE id = 'legacy-project'").get() as {
      created_at?: string
    }
    assert(project.created_at === "2026-01-02 03:04:05", "legacy Project migration must backfill created_at")
    legacy.prepare("UPDATE todos SET project_id = 'legacy-project' WHERE id = 'legacy-todo'").run()
    const linked = legacy.prepare("SELECT project_id FROM todos WHERE id = 'legacy-todo'").get() as {
      project_id?: string
    }
    assert(linked.project_id === "legacy-project", "legacy Todo migration must support Project relationships")
    assert(
      legacy.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_todos_project_status'").get(),
      "legacy Todo migration must create relationship index",
    )
    legacy.prepare("UPDATE todos SET status = 'waiting' WHERE id = 'legacy-todo'").run()
    const migratedTodo = legacy.prepare("SELECT status FROM todos WHERE id = 'legacy-todo'").get() as { status?: string }
    assert(migratedTodo.status === "waiting", "legacy Todo migration must enable the waiting status")
    assert(
      (legacy.pragma("foreign_key_check") as unknown[]).length === 0,
      "legacy Todo migration must preserve foreign-key integrity",
    )
  } finally {
    legacy.close()
  }
}

function assertConstraintRejects(action: () => unknown, message: string): void {
  try {
    action()
  } catch {
    return
  }
  throw new Error(message)
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
