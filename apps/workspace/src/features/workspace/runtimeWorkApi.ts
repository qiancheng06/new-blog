import {
  getPersonaJson,
  patchPersonaJson,
  PersonaApiError,
  postPersonaJson,
} from "../../shared/api/personaApi"

export type RuntimeProjectStatus = "active" | "paused" | "done" | "archived"
export type RuntimeTodoStatus = "open" | "waiting" | "done" | "cancelled"
export type ProjectProgressAuthorType = "user" | "bot"
export type ProjectProgressStatus = "active" | "reverted"
export type ProjectOrcaTargetType = "group" | "bot"

export interface ProjectOrcaBinding {
  targetType: ProjectOrcaTargetType
  targetName: string
  botNames?: string[]
  autoWriteProgress?: boolean
}

export const RUNTIME_PAGE_SIZE = 100
export const MAX_RUNTIME_PAGES = 50
export const MAX_RUNTIME_REASON_LENGTH = 500
export const RUNTIME_WORK_CHANGED_EVENT = "persona-runtime-work-change"

export interface RuntimeProjectLatestProgress {
  id: string
  summary: string
  authorType: ProjectProgressAuthorType
  authorName: string
  createdAt: string
}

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
  allowBotAutoProgress?: boolean
  stage?: string | null
  progressPercent?: number | null
  latestProgress?: RuntimeProjectLatestProgress | null
  orcaBinding?: ProjectOrcaBinding | null
}

export interface ProjectProgressEntry {
  id: string
  projectId: string
  summary: string
  stage: string | null
  progressPercent: number | null
  nextStep: string | null
  authorType: ProjectProgressAuthorType
  authorName: string
  sourceRef: string | null
  status: ProjectProgressStatus
  previousProjectSnapshot: {
    stage: string | null
    progressPercent: number | null
  } | null
  createdAt: string
  updatedAt: string
}

export interface ProjectProgressPageResponse {
  items: ProjectProgressEntry[]
  total: number
  limit: number
  offset: number
}

export interface RuntimeTodo {
  life_kind?: string
  reminder_time?: string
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

export type RuntimeApiFetcher = <T>(path: string, init?: RequestInit) => Promise<T>
export type RuntimeApiMutator = <T>(path: string, body: unknown, init?: RequestInit) => Promise<T>

function readTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function readNullableTrimmedString(value: unknown): string | null {
  const s = readTrimmedString(value)
  return s || null
}

function readProgressPercent(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  const rounded = Math.round(value)
  if (rounded < 0 || rounded > 100) return null
  return rounded
}

function normalizeAuthorType(value: unknown): ProjectProgressAuthorType {
  return value === "bot" ? "bot" : "user"
}

function normalizeProgressStatus(value: unknown): ProjectProgressStatus {
  return value === "reverted" ? "reverted" : "active"
}

export function normalizeRuntimeProjectLatestProgress(raw: unknown): RuntimeProjectLatestProgress | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readTrimmedString(row.id)
  const summary = typeof row.summary === "string" ? row.summary.trim() : ""
  if (!id || !summary) return null
  const authorType = normalizeAuthorType(row.authorType)
  const authorName = readTrimmedString(row.authorName) || (authorType === "bot" ? "Bot" : "User")
  return {
    id,
    summary,
    authorType,
    authorName,
    createdAt: readTrimmedString(row.createdAt),
  }
}

export function normalizeProjectOrcaBinding(raw: unknown): ProjectOrcaBinding | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const targetType: ProjectOrcaTargetType | null =
    row.targetType === "group" || row.targetType === "bot" ? row.targetType : null
  const targetName = readTrimmedString(row.targetName)
  if (!targetType || !targetName) return null

  const seen = new Set<string>()
  const botNames: string[] = []
  if (Array.isArray(row.botNames)) {
    for (const entry of row.botNames) {
      const clean = readTrimmedString(entry)
      if (clean && !seen.has(clean)) {
        seen.add(clean)
        botNames.push(clean)
      }
    }
  }

  const binding: ProjectOrcaBinding = {
    targetType,
    targetName,
  }
  if (botNames.length > 0) {
    binding.botNames = botNames
  }
  if (typeof row.autoWriteProgress === "boolean") {
    binding.autoWriteProgress = row.autoWriteProgress
  }
  return binding
}

export function formatProjectOrcaBindingBadge(
  binding: ProjectOrcaBinding | null | undefined,
): string | null {
  if (!binding || !binding.targetName.trim()) return null
  const prefix = binding.targetType === "group" ? "Orca 群组" : "Orca Bot"
  return `${prefix} · ${binding.targetName.trim()}`
}

export function normalizeRuntimeProject(raw: unknown): RuntimeProject {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const statusRaw = readTrimmedString(row.status)
  const status: RuntimeProjectStatus = statusRaw === "paused" || statusRaw === "done" || statusRaw === "archived"
    ? statusRaw
    : "active"
  const topics = Array.isArray(row.topics)
    ? row.topics.map((item) => (typeof item === "string" ? item.trim() : "")).filter(Boolean)
    : []
  return {
    id: readTrimmedString(row.id),
    name: readTrimmedString(row.name),
    status,
    topics,
    summary: typeof row.summary === "string" ? row.summary : "",
    created_at: readTrimmedString(row.created_at ?? row.createdAt),
    updated_at: readTrimmedString(row.updated_at ?? row.updatedAt),
    completed_at: readNullableTrimmedString(row.completed_at ?? row.completedAt),
    archived_at: readNullableTrimmedString(row.archived_at ?? row.archivedAt),
    allowBotAutoProgress: typeof row.allowBotAutoProgress === "boolean" ? row.allowBotAutoProgress : true,
    stage: readNullableTrimmedString(row.stage),
    progressPercent: readProgressPercent(row.progressPercent),
    latestProgress: normalizeRuntimeProjectLatestProgress(row.latestProgress),
    orcaBinding: normalizeProjectOrcaBinding(row.orcaBinding),
  }
}

export function normalizeProjectProgressEntry(raw: unknown): ProjectProgressEntry | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readTrimmedString(row.id)
  const summary = typeof row.summary === "string" ? row.summary.trim() : ""
  if (!id || !summary) return null
  const authorType = normalizeAuthorType(row.authorType)
  const authorName = readTrimmedString(row.authorName) || (authorType === "bot" ? "Bot" : "User")
  const prevRaw = row.previousProjectSnapshot && typeof row.previousProjectSnapshot === "object"
    ? (row.previousProjectSnapshot as Record<string, unknown>)
    : null
  return {
    id,
    projectId: readTrimmedString(row.projectId),
    summary,
    stage: readNullableTrimmedString(row.stage),
    progressPercent: readProgressPercent(row.progressPercent),
    nextStep: readNullableTrimmedString(row.nextStep),
    authorType,
    authorName,
    sourceRef: readNullableTrimmedString(row.sourceRef),
    status: normalizeProgressStatus(row.status),
    previousProjectSnapshot: prevRaw
      ? {
          stage: readNullableTrimmedString(prevRaw.stage),
          progressPercent: readProgressPercent(prevRaw.progressPercent),
        }
      : null,
    createdAt: readTrimmedString(row.createdAt),
    updatedAt: readTrimmedString(row.updatedAt),
  }
}

export function normalizeProjectProgressPage(
  raw: unknown,
  fallbackLimit = 30,
  fallbackOffset = 0,
): ProjectProgressPageResponse {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const items = Array.isArray(obj.items)
    ? obj.items.map(normalizeProjectProgressEntry).filter((item): item is ProjectProgressEntry => item !== null)
    : []
  const total = typeof obj.total === "number" && Number.isFinite(obj.total) && obj.total >= 0
    ? Math.floor(obj.total)
    : items.length
  const limit = typeof obj.limit === "number" && Number.isFinite(obj.limit) && obj.limit > 0
    ? Math.floor(obj.limit)
    : fallbackLimit
  const offset = typeof obj.offset === "number" && Number.isFinite(obj.offset) && obj.offset >= 0
    ? Math.floor(obj.offset)
    : fallbackOffset
  return { items, total, limit, offset }
}

export function formatProgressAuthorBadge(
  entry: Pick<ProjectProgressEntry, "authorType" | "authorName">,
): string {
  if (entry.authorType === "bot") {
    const name = entry.authorName?.trim()
    if (!name || name === "Bot") return "Bot"
    return `Bot · ${name}`
  }
  const name = entry.authorName?.trim()
  return !name || name === "User" ? "主人" : name
}

export function runtimeApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    if (error.message === "already_reverted") return "该进展条目已撤回，无法编辑。"
    if (error.message === "bot_auto_progress_disabled") return "当前项目已关闭 Bot 自动补全进展。"
    if (error.message === "windows_required" || error.code === "windows_required") {
      return "仅 Web 或已配对 Windows 桌面端可调整项目 Orca 绑定。"
    }
    if (error.message === "invalid_binding" || error.code === "invalid_binding") {
      return "Orca 绑定配置格式无效，请检查目标名称与成员设置。"
    }
    if (error.message === "invalid_target" || error.code === "invalid_target") {
      return "目标群组或 Bot 不在当前 Orca 快照中，请先同步后再绑定。"
    }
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
  fetcher?: RuntimeApiFetcher
} = {}): Promise<RuntimePageResponse<RuntimeProject>> {
  const params = new URLSearchParams({
    limit: String(options.limit ?? RUNTIME_PAGE_SIZE),
    offset: String(options.offset ?? 0),
  })
  if (options.status) params.set("status", options.status)
  if (options.topic?.trim()) params.set("topic", options.topic.trim())
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<RuntimePageResponse<unknown>>(`/api/projects?${params.toString()}`)
  return {
    ...raw,
    items: Array.isArray(raw.items) ? raw.items.map(normalizeRuntimeProject) : [],
  }
}

export async function getRuntimeProject(
  id: string,
  options: { fetcher?: RuntimeApiFetcher; signal?: AbortSignal } = {},
): Promise<RuntimeProject> {
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<{ project: unknown }>(`/api/projects/${encodeURIComponent(id.trim())}`, {
    signal: options.signal,
  })
  return normalizeRuntimeProject(raw?.project)
}

export async function patchRuntimeProjectProgressSettings(
  id: string,
  input: {
    allowBotAutoProgress?: boolean
    stage?: string | null
    progressPercent?: number | null
    orcaBinding?: ProjectOrcaBinding | null
    reason?: string
  },
  options: { mutator?: RuntimeApiMutator } = {},
): Promise<{ eventId: string; project: RuntimeProject }> {
  const body: Record<string, unknown> = {}
  if (input.allowBotAutoProgress !== undefined) {
    body.allowBotAutoProgress = input.allowBotAutoProgress
  }
  if (input.stage !== undefined) {
    body.stage = input.stage === null ? null : input.stage.trim() || null
  }
  if (input.progressPercent !== undefined) {
    body.progressPercent = input.progressPercent
  }
  if (input.orcaBinding !== undefined) {
    if (input.orcaBinding === null) {
      body.orcaBinding = null
    } else {
      const normalized = normalizeProjectOrcaBinding(input.orcaBinding)
      if (!normalized) {
        throw new PersonaApiError("invalid_binding", 400, { error: "invalid_binding" }, "invalid_binding")
      }
      body.orcaBinding = {
        targetType: normalized.targetType,
        targetName: normalized.targetName,
        ...(normalized.targetType === "group" && normalized.botNames && normalized.botNames.length > 0
          ? { botNames: normalized.botNames }
          : {}),
        ...(normalized.autoWriteProgress !== undefined
          ? { autoWriteProgress: normalized.autoWriteProgress }
          : {}),
      }
    }
  }
  const trimmedReason = input.reason?.trim()
  if (trimmedReason) {
    body.reason = truncateCodeUnits(trimmedReason, MAX_RUNTIME_REASON_LENGTH)
  }
  const mutator = options.mutator ?? patchPersonaJson
  const raw = await mutator<{ eventId?: unknown; project: unknown }>(
    `/api/projects/${encodeURIComponent(id.trim())}`,
    body,
  )
  notifyRuntimeWorkChanged()
  return {
    eventId: readTrimmedString(raw?.eventId),
    project: normalizeRuntimeProject(raw?.project),
  }
}

export async function listProjectProgress(
  projectId: string,
  options: {
    status?: ProjectProgressStatus
    limit?: number
    offset?: number
    fetcher?: RuntimeApiFetcher
    signal?: AbortSignal
  } = {},
): Promise<ProjectProgressPageResponse> {
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 30)))
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const status = options.status ?? "active"
  const params = new URLSearchParams({
    status,
    limit: String(limit),
    offset: String(offset),
  })
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<unknown>(
    `/api/projects/${encodeURIComponent(projectId.trim())}/progress?${params.toString()}`,
    { signal: options.signal },
  )
  return normalizeProjectProgressPage(raw, limit, offset)
}

export async function addProjectProgress(
  projectId: string,
  input: {
    summary: string
    stage?: string
    progressPercent?: number
    nextStep?: string | null
    sourceRef?: string
  },
  options: { mutator?: RuntimeApiMutator } = {},
): Promise<{ eventId: string; entry: ProjectProgressEntry | null; project: RuntimeProject }> {
  const body: Record<string, unknown> = {
    summary: input.summary.trim(),
  }
  if (input.stage !== undefined && input.stage.trim()) {
    body.stage = input.stage.trim()
  }
  if (input.progressPercent !== undefined) {
    body.progressPercent = input.progressPercent
  }
  if (input.nextStep !== undefined) {
    body.nextStep = input.nextStep === null ? null : input.nextStep.trim() || null
  }
  if (input.sourceRef !== undefined && input.sourceRef.trim()) {
    body.sourceRef = input.sourceRef.trim()
  }
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<{ eventId?: unknown; entry?: unknown; project?: unknown }>(
    `/api/projects/${encodeURIComponent(projectId.trim())}/progress`,
    body,
  )
  notifyRuntimeWorkChanged()
  return {
    eventId: readTrimmedString(raw?.eventId),
    entry: normalizeProjectProgressEntry(raw?.entry),
    project: normalizeRuntimeProject(raw?.project),
  }
}

export async function updateProjectProgressEntry(
  projectId: string,
  entryId: string,
  input: {
    summary?: string
    stage?: string | null
    progressPercent?: number | null
    nextStep?: string | null
  },
  options: { mutator?: RuntimeApiMutator } = {},
): Promise<{ eventId: string; entry: ProjectProgressEntry | null; project: RuntimeProject }> {
  const body: Record<string, unknown> = {}
  if (input.summary !== undefined) {
    body.summary = input.summary.trim()
  }
  if (input.stage !== undefined) {
    body.stage = input.stage === null ? null : input.stage.trim() || null
  }
  if (input.progressPercent !== undefined) {
    body.progressPercent = input.progressPercent
  }
  if (input.nextStep !== undefined) {
    body.nextStep = input.nextStep === null ? null : input.nextStep.trim() || null
  }
  const mutator = options.mutator ?? patchPersonaJson
  const raw = await mutator<{ eventId?: unknown; entry?: unknown; project?: unknown }>(
    `/api/projects/${encodeURIComponent(projectId.trim())}/progress/${encodeURIComponent(entryId.trim())}`,
    body,
  )
  notifyRuntimeWorkChanged()
  return {
    eventId: readTrimmedString(raw?.eventId),
    entry: normalizeProjectProgressEntry(raw?.entry),
    project: normalizeRuntimeProject(raw?.project),
  }
}

export async function revertProjectProgressEntry(
  projectId: string,
  entryId: string,
  options: { mutator?: RuntimeApiMutator } = {},
): Promise<{ eventId: string | null; entry: ProjectProgressEntry | null; project: RuntimeProject }> {
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<{ eventId?: unknown; entry?: unknown; project?: unknown }>(
    `/api/projects/${encodeURIComponent(projectId.trim())}/progress/${encodeURIComponent(entryId.trim())}/revert`,
    {},
  )
  notifyRuntimeWorkChanged()
  return {
    eventId: readNullableTrimmedString(raw?.eventId),
    entry: normalizeProjectProgressEntry(raw?.entry),
    project: normalizeRuntimeProject(raw?.project),
  }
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
  const result = await postPersonaJson<{ project: unknown }>("/api/projects", input)
  notifyRuntimeWorkChanged()
  return normalizeRuntimeProject(result.project)
}

export async function updateRuntimeProject(input: {
  id: string
  name: string
  summary: string
  topics: string[]
  reason: string
}): Promise<RuntimeProject> {
  const result = await postPersonaJson<{ project: unknown }>(
    `/api/projects/${encodeURIComponent(input.id)}/details`,
    {
      name: input.name,
      summary: input.summary,
      topics: input.topics,
      reason: truncateCodeUnits(input.reason.trim(), MAX_RUNTIME_REASON_LENGTH),
    },
  )
  notifyRuntimeWorkChanged()
  return normalizeRuntimeProject(result.project)
}

export async function changeRuntimeProjectStatus(input: {
  id: string
  status: RuntimeProjectStatus
  reason: string
}): Promise<RuntimeProject> {
  const result = await postPersonaJson<{ project: unknown }>(
    `/api/projects/${encodeURIComponent(input.id)}/state`,
    {
      status: input.status,
      reason: truncateCodeUnits(input.reason.trim(), MAX_RUNTIME_REASON_LENGTH),
    },
  )
  notifyRuntimeWorkChanged()
  return normalizeRuntimeProject(result.project)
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
