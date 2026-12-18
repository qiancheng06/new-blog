import { getPersonaJson, PersonaApiError, postPersonaJson } from "../../shared/api/personaApi"

export type RuntimeProjectStatus = "active" | "paused" | "done" | "archived"
export type RuntimeTodoStatus = "open" | "waiting" | "done" | "cancelled"

export const RUNTIME_PAGE_SIZE = 100
export const MAX_RUNTIME_PAGES = 50
export const MAX_RUNTIME_REASON_LENGTH = 500
export const RUNTIME_WORK_CHANGED_EVENT = "persona-runtime-work-change"

export interface RuntimeProject {
  id: string
  name: string
  status: RuntimeProjectStatus
  topics: string[]
  summary: string
  created_at: string
  updated_at: string
  completed_at: string | null
  archived_at: string | null
}

export interface RuntimeTodo {
  id: string
  project_id: string | null
  title: string
  due_date: string | null
  status: RuntimeTodoStatus
  created_at: string
  updated_at: string
  completed_at: string | null
  cancelled_at: string | null
  state_event_id: string | null
  state_reason: string
}

export interface RuntimeWorkingState {
  id: "primary"
  current_project_id: string | null
  active_topics: string[]
  current_questions: string[]
  mode: "S1"
  state_event_id: string | null
  state_reason: string
  updated_at: string
}

export interface RuntimePageResponse<T> {
  items: T[]
  limit?: number
  offset?: number
  total?: number
}

export interface RuntimeCollectionResult<T> {
  items: T[]
  total: number
  truncated: boolean
}

export function runtimeApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    if (error.status === 400) return "提交内容不符合要求，请检查填写项。"
    if (error.status === 404) return "关联项目或记录已不存在，请刷新后重试。"
    if (error.status === 409) return "状态已变化或当前条件不允许此操作，请刷新后重试。"
    if (error.status && error.status >= 500) return "服务暂时无法完成操作，请稍后重试。"
  }
  return fallback
}

export function notifyRuntimeWorkChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(RUNTIME_WORK_CHANGED_EVENT))
  }
}

/**
 * Truncates a string to at most `maxLength` UTF-16 code units without splitting
 * surrogate pairs (so backend `.length <= 500` checks always pass cleanly).
 */
export function truncateCodeUnits(value: string, maxLength: number): string {
  if (maxLength <= 0) return ""
  if (value.length <= maxLength) return value
  let result = ""
  for (const ch of value) {
    if (result.length + ch.length > maxLength) break
    result += ch
  }
  return result
}

/**
 * Builds an audit reason guaranteed to fit within Persona API's 500-char limit.
 */
export function buildBoundedAuditReason(
  prefix: string,
  subject: string,
  suffix: string,
  maxLength = MAX_RUNTIME_REASON_LENGTH,
): string {
  const cleanSubject = subject.trim()
  const full = `${prefix}${cleanSubject}${suffix}`
  if (full.length <= maxLength) return full
  const fixedLength = prefix.length + suffix.length
  if (fixedLength >= maxLength) {
    return truncateCodeUnits(`${prefix}${suffix}`.trim() || "工作台状态更新", maxLength)
  }
  const budget = maxLength - fixedLength
  if (budget <= 1) {
    return `${prefix}${truncateCodeUnits(cleanSubject, budget)}${suffix}`
  }
  const clipped = truncateCodeUnits(cleanSubject, budget - 1).trimEnd()
  return `${prefix}${clipped}…${suffix}`
}

export function todoStatusLabel(status: RuntimeTodoStatus): string {
  return status === "open" ? "待处理" : status === "waiting" ? "等待中" : status === "done" ? "已完成" : "已取消"
}

export function projectStatusLabel(status: RuntimeProjectStatus): string {
  return status === "active" ? "进行中" : status === "paused" ? "已暂停" : status === "done" ? "已完成" : "已归档"
}

/**
 * Preserves user-entered waiting/custom reasons verbatim (without concatenating
 * the todo title) while keeping auto-generated status reasons within 500 chars.
 */
export function buildTodoStatusReason(
  todoTitle: string,
  status: RuntimeTodoStatus,
  userReason?: string,
): string {
  const custom = typeof userReason === "string" ? userReason.trim() : ""
  if (custom) return truncateCodeUnits(custom, MAX_RUNTIME_REASON_LENGTH)
  return buildBoundedAuditReason("工作台将行动「", todoTitle, `」调整为${todoStatusLabel(status)}`)
}

export function buildTodoProjectReason(todoTitle: string, projectName: string): string {
  const safeProject = truncateCodeUnits(projectName.trim() || "所选项目", 120)
  return buildBoundedAuditReason("工作台将行动「", todoTitle, `」关联到${safeProject}`)
}

export function buildProjectStatusReason(projectName: string, status: RuntimeProjectStatus): string {
  return buildBoundedAuditReason("工作台将项目「", projectName, `」调整为${projectStatusLabel(status)}`)
}

/**
 * Loops through offset-paginated Persona runtime endpoints until all records are
 * fetched, avoiding silent 100-item truncation while respecting `total` when present.
 */
export async function fetchAllRuntimePages<T extends { id: string }>(
  fetchPage: (limit: number, offset: number) => Promise<RuntimePageResponse<T>>,
  options: { pageSize?: number; maxPages?: number } = {},
): Promise<RuntimeCollectionResult<T>> {
  const pageSize = Math.max(1, Math.min(RUNTIME_PAGE_SIZE, options.pageSize ?? RUNTIME_PAGE_SIZE))
  const maxPages = Math.max(1, options.maxPages ?? MAX_RUNTIME_PAGES)
  const items: T[] = []
  const seenIds = new Set<string>()
  let offset = 0
  let reportedTotal: number | undefined
  let truncated = false

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const page = await fetchPage(pageSize, offset)
    const batch = Array.isArray(page.items) ? page.items : []
    if (typeof page.total === "number" && Number.isFinite(page.total) && page.total >= 0) {
      reportedTotal = page.total
    }

    let addedCount = 0
    for (const item of batch) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id)
        items.push(item)
        addedCount += 1
      }
    }

    const effectiveLimit = typeof page.limit === "number" && page.limit > 0 ? page.limit : pageSize
    offset += batch.length

    if (batch.length === 0 || addedCount === 0) break
    if (reportedTotal !== undefined && items.length >= reportedTotal) break
    if (batch.length < effectiveLimit) break

    if (pageIndex === maxPages - 1) {
      truncated = true
    }
  }

  const total = reportedTotal !== undefined ? Math.max(reportedTotal, items.length) : items.length
  return { items, total, truncated }
}

export async function listRuntimeProjectsPage(options: {
  limit?: number
  offset?: number
  status?: RuntimeProjectStatus
  topic?: string
} = {}): Promise<RuntimePageResponse<RuntimeProject>> {
  const params = new URLSearchParams({
    limit: String(options.limit ?? RUNTIME_PAGE_SIZE),
    offset: String(options.offset ?? 0),
  })
  if (options.status) params.set("status", options.status)
  if (options.topic?.trim()) params.set("topic", options.topic.trim())
  return getPersonaJson<RuntimePageResponse<RuntimeProject>>(`/api/projects?${params.toString()}`)
}

export async function listRuntimeTodosPage(options: {
  limit?: number
  offset?: number
  status?: RuntimeTodoStatus
  projectId?: string
  dueAfter?: string
  dueBefore?: string
} = {}): Promise<RuntimePageResponse<RuntimeTodo>> {
  const params = new URLSearchParams({
    limit: String(options.limit ?? RUNTIME_PAGE_SIZE),
    offset: String(options.offset ?? 0),
  })
  if (options.status) params.set("status", options.status)
  if (options.projectId) params.set("projectId", options.projectId)
  if (options.dueAfter) params.set("dueAfter", options.dueAfter)
  if (options.dueBefore) params.set("dueBefore", options.dueBefore)
  return getPersonaJson<RuntimePageResponse<RuntimeTodo>>(`/api/todos?${params.toString()}`)
}

export async function listAllRuntimeProjects(): Promise<RuntimeCollectionResult<RuntimeProject>> {
  return fetchAllRuntimePages((limit, offset) => listRuntimeProjectsPage({ limit, offset }))
}

export async function listAllRuntimeTodos(): Promise<RuntimeCollectionResult<RuntimeTodo>> {
  return fetchAllRuntimePages((limit, offset) => listRuntimeTodosPage({ limit, offset }))
}

export async function listRuntimeProjects(): Promise<RuntimeProject[]> {
  const result = await listAllRuntimeProjects()
  return result.items
}

export async function listRuntimeTodos(): Promise<RuntimeTodo[]> {
  const result = await listAllRuntimeTodos()
  return result.items
}

export async function createRuntimeProject(input: {
  name: string
  summary: string
  topics: string[]
}): Promise<RuntimeProject> {
  const result = await postPersonaJson<{ project: RuntimeProject }>("/api/projects", input)
  notifyRuntimeWorkChanged()
  return result.project
}

export async function updateRuntimeProject(input: {
  id: string
  name: string
  summary: string
  topics: string[]
  reason: string
}): Promise<RuntimeProject> {
  const result = await postPersonaJson<{ project: RuntimeProject }>(
    `/api/projects/${encodeURIComponent(input.id)}/details`,
    {
      name: input.name,
      summary: input.summary,
      topics: input.topics,
      reason: truncateCodeUnits(input.reason.trim(), MAX_RUNTIME_REASON_LENGTH),
    },
  )
  notifyRuntimeWorkChanged()
  return result.project
}

export async function changeRuntimeProjectStatus(input: {
  id: string
  status: RuntimeProjectStatus
  reason: string
}): Promise<RuntimeProject> {
  const result = await postPersonaJson<{ project: RuntimeProject }>(
    `/api/projects/${encodeURIComponent(input.id)}/state`,
    {
      status: input.status,
      reason: truncateCodeUnits(input.reason.trim(), MAX_RUNTIME_REASON_LENGTH),
    },
  )
  notifyRuntimeWorkChanged()
  return result.project
}

export async function createRuntimeTodo(input: {
  title: string
  dueDate?: string
  projectId?: string
}): Promise<RuntimeTodo> {
  const result = await postPersonaJson<{ todo: RuntimeTodo }>("/api/todos", input)
  notifyRuntimeWorkChanged()
  return result.todo
}

export async function changeRuntimeTodoStatus(input: {
  id: string
  status: RuntimeTodoStatus
  reason: string
}): Promise<RuntimeTodo> {
  const result = await postPersonaJson<{ todo: RuntimeTodo }>(
    `/api/todos/${encodeURIComponent(input.id)}/state`,
    {
      status: input.status,
      reason: truncateCodeUnits(input.reason.trim(), MAX_RUNTIME_REASON_LENGTH),
    },
  )
  notifyRuntimeWorkChanged()
  return result.todo
}

export async function assignRuntimeTodoProject(input: {
  id: string
  projectId: string | null
  reason: string
}): Promise<RuntimeTodo> {
  const result = await postPersonaJson<{ todo: RuntimeTodo }>(
    `/api/todos/${encodeURIComponent(input.id)}/project`,
    {
      projectId: input.projectId,
      reason: truncateCodeUnits(input.reason.trim(), MAX_RUNTIME_REASON_LENGTH),
    },
  )
  notifyRuntimeWorkChanged()
  return result.todo
}

export async function getRuntimeWorkingState(): Promise<RuntimeWorkingState> {
  const result = await getPersonaJson<{ workingState: RuntimeWorkingState }>("/api/working-state")
  return result.workingState
}

export async function updateRuntimeWorkingState(input: {
  currentProjectId: string | null
  activeTopics: string[]
  currentQuestions: string[]
  reason: string
}): Promise<RuntimeWorkingState> {
  const result = await postPersonaJson<{ workingState: RuntimeWorkingState; eventId: string }>(
    "/api/working-state",
    {
      ...input,
      reason: truncateCodeUnits(input.reason.trim(), MAX_RUNTIME_REASON_LENGTH),
      mode: "S1",
    },
  )
  notifyRuntimeWorkChanged()
  return result.workingState
}
