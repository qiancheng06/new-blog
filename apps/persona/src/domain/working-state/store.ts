import { contextSourcesVisible, unsafeDisplayText } from "../event/visibility.js"
import { queryOne, run } from "../../infra/db/pool.js"

export type WorkingMode = "S1" | "S2" | "S3" | "S4"

interface WorkingStateRow {
  state: "active" | "archived" | "suppressed"
  pinned: number
  id: "primary"
  current_project_id: string | null
  active_topics: string
  current_questions: string
  mode: WorkingMode
  state_event_id: string | null
  state_reason: string
  updated_at: string
}

export interface WorkingStateRecord extends Omit<WorkingStateRow, "active_topics" | "current_questions"> {
  active_topics: string[]
  current_questions: string[]
}

export interface WorkingStateSummary {
  mode: WorkingMode
  hasCurrentProject: boolean
  activeTopicCount: number
  currentQuestionCount: number
}

export function getWorkingStateRecord(): WorkingStateRecord {
  const row = queryOne<WorkingStateRow>("SELECT * FROM working_state WHERE id = 'primary'")
  if (!row) throw new Error("working state singleton is missing")
  return toRecord(row)
}

export function visibleWorkingState(row: WorkingStateRecord) {
  const project = row.current_project_id && queryOne(
    "SELECT source_event_id,state_event_id FROM projects WHERE id=?", [row.current_project_id])
  return contextSourcesVisible(row.state_event_id) &&
    (!row.current_project_id || !!project && contextSourcesVisible(project.source_event_id, project.state_event_id)) &&
    ![row.state_reason, ...row.active_topics, ...row.current_questions].some(unsafeDisplayText)
}

export function hasWorkingContent(row: WorkingStateRecord) {
  return !!(row.current_project_id || row.active_topics.length || row.current_questions.length)
}

export function getWorkingStateSummary(): WorkingStateSummary {
  const state = getWorkingStateRecord()
  if (state.state !== "active" || !visibleWorkingState(state)) {
    return { mode: "S1", hasCurrentProject: false, activeTopicCount: 0, currentQuestionCount: 0 }
  }
  return {
    mode: state.mode,
    hasCurrentProject: state.current_project_id !== null,
    activeTopicCount: state.active_topics.length,
    currentQuestionCount: state.current_questions.length,
  }
}

export function updateWorkingState(options: {
  state: WorkingStateRecord["state"]
  pinned: boolean
  currentProjectId: string | null
  activeTopics: string[]
  currentQuestions: string[]
  stateEventId: string
  reason: string
}): WorkingStateRecord | null {
  const result = run(
    `UPDATE working_state
     SET current_project_id = ?, active_topics = ?, current_questions = ?,
         mode = 'S1', state = ?, pinned = ?, state_event_id = ?, state_reason = ?, updated_at = datetime('now')
     WHERE id = 'primary'`,
    [
      options.currentProjectId,
      JSON.stringify(options.activeTopics),
      JSON.stringify(options.currentQuestions),
      options.state, Number(options.pinned), options.stateEventId,
      options.reason,
    ],
  )
  return result.changes === 1 ? getWorkingStateRecord() : null
}

export function clearCurrentProject(options: {
  expectedProjectId: string
  stateEventId: string
  reason: string
}): WorkingStateRecord | null {
  const result = run(
    `UPDATE working_state
     SET current_project_id = NULL, state_event_id = ?, state_reason = ?, updated_at = datetime('now')
     WHERE id = 'primary' AND current_project_id = ?`,
    [options.stateEventId, options.reason, options.expectedProjectId],
  )
  return result.changes === 1 ? getWorkingStateRecord() : null
}

export function buildWorkingStateContextText(): string {
  const row = queryOne<WorkingStateRow & { project_name: string | null; project_source: string | null; project_state: string | null }>(
    `SELECT w.*, p.name AS project_name, p.source_event_id AS project_source, p.state_event_id AS project_state
     FROM working_state w
     LEFT JOIN projects p ON p.id = w.current_project_id
     WHERE w.id = 'primary'`,
  )
  if (!row || row.state !== "active" || !visibleWorkingState(toRecord(row))) return ""
  const topics = parseStringArray(row.active_topics)
  const questions = parseStringArray(row.current_questions)
  const lines = ["Mode: S1 (companion-first)"]
  if (row.project_name) lines.push(`Current project: ${row.project_name}`)
  if (topics.length) lines.push(`Active topics: ${topics.join(", ")}`)
  if (questions.length) {
    lines.push("Current questions:")
    lines.push(...questions.map((question) => `- ${question}`))
  }
  return lines.join("\n")
}

function toRecord(row: WorkingStateRow): WorkingStateRecord {
  return {
    ...row,
    active_topics: parseStringArray(row.active_topics),
    current_questions: parseStringArray(row.current_questions),
  }
}

function parseStringArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []
  } catch {
    return []
  }
}
