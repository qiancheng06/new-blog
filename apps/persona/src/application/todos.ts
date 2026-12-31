import { config } from "../infra/config/index.js"
import { recordChatActivity } from "../domain/conversation-job/personal.js"
import { query, queryOne, run, withTransaction, withImmediateTransaction } from "../infra/db/pool.js"
import { EventIdentityConflictError, insertEvent, insertEventOnce, type EventRow } from "../domain/event/store.js"
import {
  createTodoProjectAssignmentEvent,
  createTodoStateChangeEvent,
  createWebTodoEvent,
  createWorkspaceEventId,
} from "../domain/event/types.js"
import {
  countTodos,
  ensureTodoForEvent,
  getTodoById,
  getTodoStats,
  listTodos,
  updateTodoStatus,
  updateTodoProject,
  type TodoListOptions,
  type TodoRow,
  type TodoStats,
  type TodoStatus,
} from "../domain/todo/store.js"
import {
  normalizeTodoDueDate,
  isTodoDueDate,
  normalizeTodoTitle,
  TodoValueError,
} from "../domain/todo/validation.js"
import { getProjectById, type ProjectRecord } from "../domain/project/store.js"

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100

export interface TodoPage {
  items: TodoRow[]
  total: number
  limit: number
  offset: number
}

export interface TodoCreateResult {
  event: EventRow
  todo: TodoRow
}

export interface TodoStateChangeResult {
  event: EventRow
  todo: TodoRow
}

export interface TodoBackfillResult {
  scanned: number
  created: number
  skipped: number
}

export class TodoValidationError extends Error {}
export class TodoNotFoundError extends Error {}
export class TodoConflictError extends Error {}

const lifeTitles = {
  message: "回复消息", parcel: "取件", meal: "取餐", departure: "准备出发",
  bill: "核对账单", reading: "阅读",
}

function manualLifeTodo(kind: string, dueDate: string) {
  return queryOne<{ id: string }>(`SELECT t.id FROM todos t JOIN events e ON t.source_event_id=e.id
    WHERE t.due_date=? AND json_valid(e.metadata) AND json_extract(e.metadata, '$.life_kind')=?
      AND json_extract(e.metadata, '$.manual')=1 AND json_extract(e.metadata, '$.visibility')='user'`,
    [dueDate, kind])
}

// "daily" identifies one manual shortcut per kind and initial date. Imports
// supply a stable opaque key per confirmed item, independent of its due date.
export function confirmLifeTodo(input: Record<string, unknown>) {
  const { lifeKind, dueDate, requestId } = input
  if (Object.keys(input).some(k => !["lifeKind", "dueDate", "requestId"].includes(k)) ||
      typeof lifeKind !== "string" || !Object.hasOwn(lifeTitles, lifeKind) ||
      typeof dueDate !== "string" || !isTodoDueDate(dueDate) ||
      typeof requestId !== "string" || !/^(?:daily|[a-f0-9]{64}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(requestId)) {
    throw new TodoValidationError("invalid life todo")
  }
  const key = requestId === "daily" ? "daily:" + dueDate : requestId
  const source = createWebTodoEvent({ text: lifeTitles[lifeKind as keyof typeof lifeTitles], due_date: dueDate })
  source.id = createWorkspaceEventId(`life-todo:${lifeKind}:${key}`)
  source.metadata.life_kind = lifeKind
  if (requestId === "daily") source.metadata.manual = true
  return withImmediateTransaction(() => {
    try {
      if (requestId === "daily" && !queryOne("SELECT id FROM events WHERE id = ?", [source.id])) {
        const existing = manualLifeTodo(lifeKind, dueDate)
        if (existing) {
          const todo = getTodo(existing.id)
          return { todo, eventId: todo.source_event_id, created: false }
        }
      }
      const { event, inserted } = insertEventOnce(source)
      const todo = ensureTodoForEvent(event)
      if (!todo) throw new Error("life todo projection failed")
      return { todo: getTodo(todo.id), eventId: event.id, created: inserted }
    } catch (error) {
      if (error instanceof EventIdentityConflictError) throw new TodoConflictError("life todo already confirmed")
      throw error
    }
  })
}

export function deferLifeTodo(id: string, input: Record<string, unknown>) {
  const { from, dueDate } = input
  if (Object.keys(input).length !== 2 || typeof from !== "string" || !isTodoDueDate(from) ||
      typeof dueDate !== "string" || !isTodoDueDate(dueDate) || dueDate <= from) {
    throw new TodoValidationError("invalid deferral")
  }
  return withImmediateTransaction(() => {
    const todo = getTodo(id)
    if (!todo.life_kind || todo.status !== "open" || todo.due_date !== from) {
      throw new TodoConflictError("todo changed, refresh before deferring")
    }
    if (queryOne("SELECT id FROM events WHERE id=? AND json_extract(metadata,'$.manual')=1", [todo.source_event_id])
        && manualLifeTodo(todo.life_kind, dueDate)) throw new TodoConflictError("life todo already scheduled")
    const event = insertEvent({
      source: "web", type: "todo_deferred", timestamp: new Date().toISOString(),
      payload: { todo_id: id, source_event_id: todo.source_event_id, previous_due_date: from, due_date: dueDate },
      metadata: { purpose: "todo_management", visibility: "user" },
    })
    run("UPDATE todos SET due_date = ?, updated_at = datetime('now') WHERE id = ?", [dueDate, id])
    return { todo: getTodo(id), eventId: event.id }
  })
}

export function captureTodoEvent(event: EventRow): TodoRow | null {
  try {
    return ensureTodoForEvent(event)
  } catch (err) {
    if (err instanceof TodoValueError) throw new TodoValidationError(err.message)
    throw err
  }
}

export function backfillTodoProjections(eventIds?: string[]): TodoBackfillResult {
  if (eventIds?.length === 0) return { scanned: 0, created: 0, skipped: 0 }
  const idFilter = eventIds
    ? `AND e.id IN (${eventIds.map(() => "?").join(", ")})`
    : ""
  const candidates = query<EventRow>(
    `SELECT e.* FROM events e
     LEFT JOIN todos t ON t.source_event_id = e.id
     WHERE e.type = 'todo' AND t.id IS NULL ${idFilter}
     ORDER BY e.created_at ASC`,
    eventIds,
  )
  let created = 0
  let skipped = 0

  for (const event of candidates) {
    try {
      const todo = withTransaction(() => captureTodoEvent(event))
      if (todo) created += 1
    } catch (err) {
      if (!(err instanceof TodoValidationError)) throw err
      skipped += 1
    }
  }

  return { scanned: candidates.length, created, skipped }
}

export function validateTodoCreation(input: { title: unknown; dueDate?: unknown; projectId?: unknown }) {
  const normalized = normalizeInput(input)
  if (normalized.projectId) assertProjectAcceptsUnresolvedTodos(readProject(normalized.projectId))
  return normalized
}

export function createTodo(input: { title: unknown; dueDate?: unknown; projectId?: unknown }): TodoCreateResult {
  return withTransaction(() => {
    const normalized = validateTodoCreation(input)
    const event = insertEvent(createWebTodoEvent({
      text: normalized.title,
      ...(normalized.dueDate ? { due_date: normalized.dueDate } : {}),
      ...(normalized.projectId ? { project_id: normalized.projectId } : {}),
    }))
    const todo = ensureTodoForEvent(event)
    if (!todo) throw new Error("todo creation Event did not produce a projection")
    return { event, todo }
  })
}

export function getTodos(options: TodoListOptions = {}): TodoPage {
  const limit = clampLimit(options.limit)
  const offset = normalizeOffset(options.offset)
  const filters = {
    ...options,
    projectId: normalizeOptionalProjectId(options.projectId),
    dueBefore: normalizeOptionalDate(options.dueBefore),
    dueAfter: normalizeOptionalDate(options.dueAfter),
    limit,
    offset,
  }
  return withTransaction(() => ({
    items: listTodos(filters),
    total: countTodos(filters),
    limit,
    offset,
  }))
}

export function getTodo(idValue: string): TodoRow {
  const id = idValue.trim()
  if (!id) throw new TodoValidationError("todo id is required")
  const todo = getTodoById(id)
  if (!todo) throw new TodoNotFoundError("todo not found")
  return todo
}

export function getTodosStatus(now = new Date()): TodoStats {
  return getTodoStats(getLocalDate(now, config.timeZone))
}

export function changeTodoStatus(input: {
  id: string
  status: unknown
  reason: unknown
}): TodoStateChangeResult {
  const id = input.id.trim()
  if (!id) throw new TodoValidationError("todo id is required")
  if (!isTodoStatus(input.status)) throw new TodoValidationError("todo status is invalid")
  const status = input.status

  return withTransaction(() => {
    const current = getTodoById(id)
    if (!current) throw new TodoNotFoundError("todo not found")
    const label = { open: "待处理", done: "已完成", cancelled: "已取消", waiting: null }[status]
    const reason = normalizeReason(input.reason, current.title, label ? [`调整为${label}`] : [])
    assertTransition(current.status, status)
    if ((status === "open" || status === "waiting") && current.project_id) {
      assertProjectAcceptsUnresolvedTodos(readProject(current.project_id))
    }
    const event = insertEvent(createTodoStateChangeEvent({
      todo_id: current.id,
      source_event_id: current.source_event_id,
      previous_status: current.status,
      status,
      reason,
    }))
    const todo = updateTodoStatus({
      id: current.id,
      expectedStatus: current.status,
      status,
      stateEventId: event.id,
      reason,
    })
    if (!todo) throw new TodoConflictError("todo status changed concurrently")
    if (status === "done" || current.status === "done") {
      const jobs = query<{ id: string }>(`SELECT j.id FROM chat_actions a JOIN conversation_jobs j
        ON j.source_event_id = a.source_event_id AND j.reply_event_id = a.reply_event_id
        WHERE a.kind = 'todo' AND a.status = 'confirmed' AND a.undo_event_id IS NULL AND a.target_id = ?`, [id])
      for (const job of jobs) recordChatActivity(job.id, "action")
    }
    return { event, todo }
  })
}

export function assignTodoProject(input: {
  id: string
  projectId: unknown
  reason: unknown
}): TodoStateChangeResult {
  const id = input.id.trim()
  const projectId = normalizeProjectId(input.projectId)
  if (!id) throw new TodoValidationError("todo id is required")

  return withTransaction(() => {
    const current = getTodoById(id)
    if (!current) throw new TodoNotFoundError("todo not found")
    const project = projectId ? readProject(projectId) : null
    const reason = normalizeReason(
      input.reason,
      current.title,
      project ? [`关联到${project.name}`, "关联到所选项目"] : ["关联到未关联项目"],
    )
    if (current.project_id === projectId) throw new TodoConflictError("todo already has the requested project")
    if (project && (current.status === "open" || current.status === "waiting")) {
      assertProjectAcceptsUnresolvedTodos(project)
    }

    const event = insertEvent(createTodoProjectAssignmentEvent({
      todo_id: current.id,
      source_event_id: current.source_event_id,
      previous_project_id: current.project_id,
      project_id: projectId,
      reason,
    }))
    const todo = updateTodoProject({
      id: current.id,
      expectedProjectId: current.project_id,
      projectId,
      projectEventId: event.id,
      reason,
    })
    if (!todo) throw new TodoConflictError("todo project changed concurrently")
    return { event, todo }
  })
}

export function parseTodoStatus(value: string | undefined): TodoStatus | undefined {
  if (value === undefined || value === "all") return undefined
  if (isTodoStatus(value)) return value
  throw new TodoValidationError("todo status is invalid")
}

function normalizeInput(input: { title: unknown; dueDate?: unknown; projectId?: unknown }): {
  title: string
  dueDate: string | null
  projectId: string | null
} {
  if (typeof input.title !== "string") throw new TodoValidationError("todo title is required")
  if (input.dueDate !== undefined && input.dueDate !== null && typeof input.dueDate !== "string") {
    throw new TodoValidationError("todo due date is invalid")
  }
  try {
    return {
      title: normalizeTodoTitle(input.title),
      dueDate: normalizeTodoDueDate(input.dueDate as string | null | undefined),
      projectId: normalizeProjectId(input.projectId),
    }
  } catch (err) {
    if (err instanceof TodoValueError) throw new TodoValidationError(err.message)
    throw err
  }
}

function normalizeOptionalProjectId(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  return normalizeProjectId(value) ?? undefined
}

function normalizeProjectId(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== "string") throw new TodoValidationError("project id is invalid")
  return value.trim() || null
}

function normalizeReason(value: unknown, title: string, generatedActions: string[]): string {
  const reason = typeof value === "string" ? value.trim() : ""
  if (!reason) throw new TodoValidationError("reason is required")
  if (reason.length <= 500) return reason
  // The existing Workspace client embeds the full title. Only compact an exact
  // match against the stored Todo and target, never a free-form waiting reason.
  for (const action of generatedActions) {
    if (reason === `工作台将行动「${title}」${action}`) return `工作台将行动${action}`
  }
  throw new TodoValidationError("reason is too long")
}

function readProject(id: string): ProjectRecord {
  const project = getProjectById(id)
  if (!project) throw new TodoNotFoundError("project not found")
  return project
}

function assertProjectAcceptsUnresolvedTodos(project: ProjectRecord): void {
  if (project.status !== "active" && project.status !== "paused") {
    throw new TodoConflictError("project does not accept unresolved todos")
  }
}

function normalizeOptionalDate(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  try {
    return normalizeTodoDueDate(value) ?? undefined
  } catch (err) {
    if (err instanceof TodoValueError) throw new TodoValidationError(err.message)
    throw err
  }
}

function assertTransition(current: TodoStatus, target: TodoStatus): void {
  if (current === target) throw new TodoConflictError("todo already has the requested status")
  if (current === "open" && (target === "waiting" || target === "done" || target === "cancelled")) return
  if (current === "waiting" && (target === "open" || target === "done" || target === "cancelled")) return
  if ((current === "done" || current === "cancelled") && target === "open") return
  throw new TodoConflictError("todo status transition is not allowed")
}

function isTodoStatus(value: unknown): value is TodoStatus {
  return value === "open" || value === "waiting" || value === "done" || value === "cancelled"
}

function clampLimit(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_LIMIT
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(value)))
}

function normalizeOffset(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0
  return Math.max(0, Math.floor(value))
}

function getLocalDate(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value)
  const read = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? ""
  return `${read("year")}-${read("month")}-${read("day")}`
}
