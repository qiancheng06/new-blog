import {
  formatOrcaSyncTime,
  getOrcaSyncState,
  type OrcaSnapshotResponse,
  type OrcaSyncState,
} from "../orca/orcaSnapshotApi"

export type SystemTone = "ok" | "warn" | "error" | "unknown"

export type MaimemoTopologyStatus = "unconfigured" | "configured" | "ok" | "error"
export type MaimemoKeySource = "db" | "env" | "none"
export type MaimemoAuthMode = "oidc_refresh" | "static_key" | "none"

export interface MaimemoTodaySummary {
  finished: number
  total: number
  remaining: number
  fetchedAt: string | null
}

export interface MaimemoConfigPayload {
  configured: boolean
  source: MaimemoKeySource
  authMode: MaimemoAuthMode
  authModeConfirmed: boolean
  encryptionConfigured: boolean
  maskedKey: string | null
  hasRefreshToken: boolean
  maskedRefreshToken: string | null
  refreshTokenExpiresAt: string | null
  accessTokenExpiresAt: string | null
  lastRefreshAt: string | null
  lastRefreshError: string | null
  status: MaimemoTopologyStatus
  lastSyncAt: string | null
  lastStatus: string | null
  errorMessage: string | null
  today: MaimemoTodaySummary | null
  book: string | null
  dailyGoal: number | null
  cacheSeconds: number | null
}

export interface MaimemoRefreshResult {
  ok: boolean
  status: string
  accessTokenExpiresAt: string | null
  lastRefreshAt: string | null
  errorMessage: string | null
}

export interface MaimemoTestResult {
  ok: boolean
  status: string
  errorMessage: string | null
}

export type OrcaTopologyStatus = "fresh" | "stale" | "unsynced" | "unconfigured" | "disabled" | "error"
export type ConfigFieldSource = "db" | "env"
export type OrcaSyncTokenSource = "db" | "env" | "none"

export interface OrcaTopologyPayload {
  configured: boolean
  enabled: boolean
  status: OrcaTopologyStatus
  lastSyncAt: string | null
  staleAfterSeconds: number | null
  needsYou: number | null
  inProgress: number | null
  activeWorkers: number | null
  errorMessage: string | null
}

export interface OrcaConfigPayload {
  enabled: boolean
  configured: boolean
  staleAfterSeconds: number
  maskedToken: string | null
  source: {
    enabled?: ConfigFieldSource
    staleAfterSeconds?: ConfigFieldSource
    syncToken?: OrcaSyncTokenSource
  }
}

export type TelegramRuntimeStatus = "disabled" | "starting" | "running" | "failed" | "stopped"

export interface TelegramConfigPayload {
  enabled: boolean
  configured: boolean
  status: TelegramRuntimeStatus
  maskedToken: string | null
  maskedChatIds: string[]
  note: string | null
  requiresRestart: boolean
  source: {
    enabled?: ConfigFieldSource
    botToken?: ConfigFieldSource
    allowedChatIds?: ConfigFieldSource
  }
}

export interface TelegramTestResult {
  ok: boolean
  username: string | null
  errorMessage: string | null
}

export interface LlmConfigPayload {
  provider: string
  model: string | null
  baseUrl: string | null
  configured: boolean
  maskedApiKey: string | null
  source: {
    model?: ConfigFieldSource
    baseUrl?: ConfigFieldSource
    apiKey?: ConfigFieldSource
  }
}

export interface LlmTestResult {
  ok: boolean
  status: string
  latencyMs: number | null
  model: string | null
  errorMessage: string | null
}

export type SchedulerId = "daily_summary" | "obsidian_snapshot" | (string & {})
export type SchedulerLastStatus = "running" | "succeeded" | "failed" | null

export interface SchedulerItemPayload {
  id: SchedulerId
  enabled: boolean
  scheduleTime: string
  lastRunAt: string | null
  lastStatus: SchedulerLastStatus
  lastError: string | null
  nextRunAt: string | null
  source: {
    enabled?: ConfigFieldSource
    scheduleTime?: ConfigFieldSource
  }
}

export interface SchedulerRunResult {
  ok: boolean
  scheduler: SchedulerItemPayload
}

export type SystemQueueName = "background" | "analysis" | "conversation"
export type SystemQueueFilter = SystemQueueName | "all"

export interface SystemQueueFailureItem {
  id: string
  queue: SystemQueueName
  kind: string
  errorMessage: string
  attempts: number
  createdAt: string
  updatedAt: string
  retryable: boolean
}

export interface SystemQueueActionResult {
  queue: SystemQueueName
  succeeded: number
  skipped: number
  failed: number
  reasons: {
    not_failed: number
    restricted: number
    execution_failed: number
  }
}

/**
 * Raw `/api/status` payload supporting BOTH:
 * - Existing Persona backend fields (`status`, `ready`, `components`, `background_tasks`, etc.)
 * - Sprint 1 & Item 109 backend aggregated extensions (`runtime`, `llm`, `telegram`, `schedulers`, `queues`, `topology`)
 */
export interface PersonaStatusPayload {
  status?: string
  ready?: boolean
  uptime?: number
  events_today?: number
  runtime?: {
    apiListening?: boolean
    timeZone?: string
    sqliteConnected?: boolean
  }
  llm?: {
    provider?: string
    model?: string | null
    ready?: boolean
  }
  telegram?: {
    configured?: boolean
    enabled?: boolean
    status?: string
    running?: boolean
  }
  topology?: {
    maimemo?: unknown
    orca?: unknown
    queues?: {
      background?: RawQueueCounts | null
      analysis?: RawQueueCounts | null
      conversation?: RawQueueCounts | null
    } | null
    schedulers?: unknown
    telegram?: unknown
    llm?: unknown
  } | null
  schedulers?: {
    dailySummary?: RawSchedulerExtension | null
    personaSnapshot?: RawSchedulerExtension | null
  }
  queues?: {
    background?: RawQueueCounts | null
    analysis?: RawQueueCounts | null
    conversation?: RawQueueCounts | null
  }
  components?: {
    database?: { status?: string }
    llm?: { status?: string; provider?: string; mode?: string }
    telegram?: { status?: string }
    obsidian?: { status?: string }
    analysis?: { status?: string; jobs?: RawJobCounts }
    conversation?: { status?: string; jobs?: RawJobCounts }
    daily_summary?: RawLegacyScheduler
    persona_snapshot?: RawLegacyScheduler
    background_tasks?: { status?: string; pending?: number }
  }
  background_tasks?: RawJobCounts
  analysis_jobs?: RawJobCounts
  conversation_jobs?: RawJobCounts
  memory?: { topics?: number; profile?: number; timelineEvents?: number; pendingProposals?: number }
  todos?: { open?: number; waiting?: number; done?: number; cancelled?: number; overdue?: number; dueToday?: number }
  projects?: { active?: number; paused?: number; done?: number; archived?: number }
  recent_events?: Array<{
    id?: string
    source?: string
    type?: string
    timestamp?: string
    preview?: string
  }>
}

export interface RawSchedulerExtension {
  configuredEnabled?: boolean
  enabled?: boolean
  status?: string
  lastRun?: { date?: string; status?: string } | null
}

export interface RawLegacyScheduler {
  status?: string
  targetDate?: string | null
  lastCompletedDate?: string | null
  nextRunAt?: string | null
  failureCount?: number
  runs?: RawJobCounts
}

export interface RawQueueCounts {
  pending?: number
  failed?: number
  running?: number
  queued?: number
}

export interface RawJobCounts {
  pending?: number
  queued?: number
  running?: number
  succeeded?: number
  failed?: number
}

export interface PersonaReadyPayload {
  status?: string
  components?: PersonaStatusPayload["components"]
}

export interface PersonaHealthPayload {
  ok?: boolean
  status?: string
  timeZone?: string
  serverVersion?: string
  uptime?: number
  events_today?: number
  background_tasks?: RawJobCounts
  analysis_jobs?: RawJobCounts
}

export interface FailedBackgroundJob {
  id: string
  type: string
  status: string
  attempts: number
  maxAttempts: number
  lastError: string | null
  updatedAt: string
}

export interface FailedAnalysisJob {
  id: string
  sourceEventId: string
  status: string
  attemptCount: number
  errorCode: string | null
  retryEventId: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  updatedAt: string
}

export function normalizeMaimemoTopology(raw: unknown): MaimemoConfigPayload | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const configured = row.configured === true
  const rawSource = typeof row.source === "string" ? row.source.trim() : ""
  const source: MaimemoKeySource = rawSource === "db" || rawSource === "env" || rawSource === "none"
    ? rawSource
    : configured
      ? "env"
      : "none"
  const hasRefreshToken = row.hasRefreshToken === true
  const rawAuthMode = typeof row.authMode === "string" ? row.authMode.trim() : ""
  const authMode: MaimemoAuthMode =
    rawAuthMode === "oidc_refresh" || rawAuthMode === "static_key" || rawAuthMode === "none"
      ? rawAuthMode
      : hasRefreshToken
        ? "oidc_refresh"
        : configured
          ? "static_key"
          : "none"
  const encryptionConfigured = row.encryptionConfigured === true
  // Legacy display fallbacks above are not evidence that replacing credentials is safe.
  const authModeConfirmed = rawAuthMode === "oidc_refresh"
    ? configured && rawSource === "db" && hasRefreshToken && typeof row.encryptionConfigured === "boolean"
    : row.hasRefreshToken === false && !row.maskedRefreshToken && (
      (rawAuthMode === "static_key" && configured && (rawSource === "db" || rawSource === "env"))
      || (rawAuthMode === "none" && row.configured === false && rawSource === "none" && !row.maskedKey)
    )
  const rawStatus = typeof row.status === "string" ? row.status.trim() : ""
  const status: MaimemoTopologyStatus = rawStatus === "ok"
    || rawStatus === "configured"
    || rawStatus === "unconfigured"
    || rawStatus === "error"
    ? rawStatus
    : configured
      ? "configured"
      : "unconfigured"

  let today: MaimemoTodaySummary | null = null
  if (row.today && typeof row.today === "object") {
    const t = row.today as Record<string, unknown>
    const finished = readNonNegativeIntOrNull(t.finished)
    const total = readNonNegativeIntOrNull(t.total)
    const remaining = readNonNegativeIntOrNull(t.remaining)
    if (finished !== null && total !== null) {
      today = {
        finished,
        total,
        remaining: remaining ?? Math.max(0, total - finished),
        fetchedAt: readNullableString(t.fetchedAt),
      }
    }
  }

  return {
    configured,
    source,
    authMode,
    authModeConfirmed,
    encryptionConfigured,
    maskedKey: readNullableString(row.maskedKey),
    hasRefreshToken,
    maskedRefreshToken: readNullableString(row.maskedRefreshToken),
    refreshTokenExpiresAt: readNullableString(row.refreshTokenExpiresAt),
    accessTokenExpiresAt: readNullableString(row.accessTokenExpiresAt),
    lastRefreshAt: readNullableString(row.lastRefreshAt),
    lastRefreshError: readNullableString(row.lastRefreshError),
    status,
    lastSyncAt: readNullableString(row.lastSyncAt),
    lastStatus: readNullableString(row.lastStatus),
    errorMessage: readNullableString(row.errorMessage),
    today,
    book: readNullableString(row.book),
    dailyGoal: readPositiveIntOrNull(row.dailyGoal),
    cacheSeconds: readPositiveIntOrNull(row.cacheSeconds),
  }
}

export function normalizeOrcaTopology(raw: unknown): OrcaTopologyPayload | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const configured = row.configured === true
  const rawStatus = typeof row.status === "string" ? row.status.trim() : ""
  const enabled = typeof row.enabled === "boolean"
    ? row.enabled
    : rawStatus === "disabled"
      ? false
      : configured
  const status: OrcaTopologyStatus = rawStatus === "fresh"
    || rawStatus === "stale"
    || rawStatus === "unsynced"
    || rawStatus === "unconfigured"
    || rawStatus === "disabled"
    || rawStatus === "error"
    ? rawStatus
    : configured
      ? (enabled ? "unsynced" : "disabled")
      : "unconfigured"

  return {
    configured,
    enabled,
    status,
    lastSyncAt: readNullableString(row.lastSyncAt),
    staleAfterSeconds: readPositiveIntOrNull(row.staleAfterSeconds),
    needsYou: readNonNegativeIntOrNull(row.needsYou),
    inProgress: readNonNegativeIntOrNull(row.inProgress),
    activeWorkers: readNonNegativeIntOrNull(row.activeWorkers),
    errorMessage: readNullableString(row.errorMessage),
  }
}

export function normalizeOrcaConfig(raw: unknown): OrcaConfigPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const configured = row.configured === true
  const enabled = typeof row.enabled === "boolean" ? row.enabled : configured
  const sourceObj = row.source && typeof row.source === "object" && !Array.isArray(row.source)
    ? (row.source as Record<string, unknown>)
    : {}
  const rawSyncTokenSource = readOrcaSyncTokenSource(sourceObj.syncToken)
  return {
    enabled,
    configured,
    staleAfterSeconds: readPositiveIntOrNull(row.staleAfterSeconds) ?? 900,
    maskedToken: readNullableString(row.maskedToken),
    source: {
      enabled: readConfigSource(sourceObj.enabled),
      staleAfterSeconds: readConfigSource(sourceObj.staleAfterSeconds),
      syncToken: rawSyncTokenSource ?? (configured ? undefined : "none"),
    },
  }
}

export function normalizeTelegramConfig(raw: unknown): TelegramConfigPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const rawStatus = typeof row.status === "string" ? row.status.trim() : ""
  const status: TelegramRuntimeStatus = rawStatus === "disabled"
    || rawStatus === "starting"
    || rawStatus === "running"
    || rawStatus === "failed"
    || rawStatus === "stopped"
    ? rawStatus
    : row.enabled === false
      ? "disabled"
      : row.configured === true
        ? "stopped"
        : "disabled"
  const maskedChatIds = Array.isArray(row.maskedChatIds)
    ? row.maskedChatIds.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : []
  const sourceObj = row.source && typeof row.source === "object" && !Array.isArray(row.source)
    ? (row.source as Record<string, unknown>)
    : {}
  return {
    enabled: row.enabled === true,
    configured: row.configured === true,
    status,
    maskedToken: readNullableString(row.maskedToken),
    maskedChatIds,
    note: readNullableString(row.note),
    requiresRestart: row.requiresRestart === true,
    source: {
      enabled: readConfigSource(sourceObj.enabled),
      botToken: readConfigSource(sourceObj.botToken),
      allowedChatIds: readConfigSource(sourceObj.allowedChatIds),
    },
  }
}

export function normalizeLlmConfig(raw: unknown): LlmConfigPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const provider = readNullableString(row.provider)
  if (!provider) return null
  const sourceObj = row.source && typeof row.source === "object" && !Array.isArray(row.source)
    ? (row.source as Record<string, unknown>)
    : {}
  return {
    provider,
    model: readNullableString(row.model),
    baseUrl: readNullableString(row.baseUrl),
    configured: row.configured === true,
    maskedApiKey: readNullableString(row.maskedApiKey),
    source: {
      model: readConfigSource(sourceObj.model),
      baseUrl: readConfigSource(sourceObj.baseUrl),
      apiKey: readConfigSource(sourceObj.apiKey),
    },
  }
}

export function normalizeSchedulerItem(raw: unknown): SchedulerItemPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const id = readNullableString(row.id)
  if (!id) return null
  const rawLastStatus = typeof row.lastStatus === "string" ? row.lastStatus.trim() : ""
  const lastStatus: SchedulerLastStatus = rawLastStatus === "running"
    || rawLastStatus === "succeeded"
    || rawLastStatus === "failed"
    ? rawLastStatus
    : null
  const sourceObj = row.source && typeof row.source === "object" && !Array.isArray(row.source)
    ? (row.source as Record<string, unknown>)
    : {}
  return {
    id,
    enabled: row.enabled === true,
    scheduleTime: readNullableString(row.scheduleTime) ?? "00:05",
    lastRunAt: readNullableString(row.lastRunAt),
    lastStatus,
    lastError: readNullableString(row.lastError),
    nextRunAt: readNullableString(row.nextRunAt),
    source: {
      enabled: readConfigSource(sourceObj.enabled),
      scheduleTime: readConfigSource(sourceObj.scheduleTime),
    },
  }
}

export function normalizeSchedulerList(raw: unknown): SchedulerItemPayload[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { schedulers?: unknown }).schedulers)
      ? (raw as { schedulers: unknown[] }).schedulers
      : []
  const items: SchedulerItemPayload[] = []
  for (const entry of list) {
    const normalized = normalizeSchedulerItem(entry)
    if (normalized) items.push(normalized)
  }
  return items
}

export function formatSchedulerLabel(id: string): string {
  if (id === "daily_summary" || id === "daily-summary") return "每日总结定时任务"
  if (id === "obsidian_snapshot" || id === "persona-snapshot") return "Obsidian 快照定时任务"
  return id
}

export function formatSchedulerLastStatus(status: SchedulerLastStatus): string {
  if (status === "running") return "执行中"
  if (status === "succeeded") return "成功"
  if (status === "failed") return "失败"
  return "未运行"
}

export function formatConfigSourceLabel(source: ConfigFieldSource | OrcaSyncTokenSource | undefined): string {
  if (source === "db") return "DB 覆盖"
  if (source === "env") return "环境变量"
  if (source === "none") return "未配置凭据"
  return "默认"
}

export function formatOrcaSyncTokenSourceLabel(
  source: OrcaSyncTokenSource | undefined,
  configured: boolean,
): string {
  if (!configured || source === "none") return "未配置凭据"
  if (source === "db") return "DB 覆盖"
  if (source === "env") return "环境变量"
  return "未配置凭据"
}

export function normalizeQueueFailuresResponse(
  raw: unknown,
  fallbackLimit = 30,
): { items: SystemQueueFailureItem[]; limit: number } {
  if (!raw || typeof raw !== "object") {
    return { items: [], limit: fallbackLimit }
  }
  const obj = raw as Record<string, unknown>
  const limit = readPositiveIntOrNull(obj.limit) ?? fallbackLimit
  const rawItems = Array.isArray(obj.items) ? obj.items : []
  const items: SystemQueueFailureItem[] = []
  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object") continue
    const row = entry as Record<string, unknown>
    const id = typeof row.id === "string" ? row.id.trim() : ""
    const queue = normalizeQueueName(row.queue)
    if (!id || !queue) continue
    items.push({
      id,
      queue,
      kind: typeof row.kind === "string" && row.kind.trim() ? row.kind.trim() : queue,
      errorMessage: typeof row.errorMessage === "string" && row.errorMessage.trim()
        ? row.errorMessage.trim()
        : "failed",
      attempts: readNonNegativeIntOrNull(row.attempts) ?? 0,
      createdAt: typeof row.createdAt === "string" ? row.createdAt.trim() : "",
      updatedAt: typeof row.updatedAt === "string" ? row.updatedAt.trim() : "",
      retryable: row.retryable !== false,
    })
  }
  return { items, limit }
}

export function normalizeQueueActionResult(
  raw: unknown,
  fallbackQueue: SystemQueueName,
): SystemQueueActionResult {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const reasonsObj = obj.reasons && typeof obj.reasons === "object"
    ? (obj.reasons as Record<string, unknown>)
    : {}
  return {
    queue: normalizeQueueName(obj.queue) ?? fallbackQueue,
    succeeded: readNonNegativeIntOrNull(obj.succeeded) ?? 0,
    skipped: readNonNegativeIntOrNull(obj.skipped) ?? 0,
    failed: readNonNegativeIntOrNull(obj.failed) ?? 0,
    reasons: {
      not_failed: readNonNegativeIntOrNull(reasonsObj.not_failed) ?? 0,
      restricted: readNonNegativeIntOrNull(reasonsObj.restricted) ?? 0,
      execution_failed: readNonNegativeIntOrNull(reasonsObj.execution_failed) ?? 0,
    },
  }
}

export function formatMaimemoStatusLabel(status: MaimemoTopologyStatus | string | null | undefined): string {
  if (status === "ok") return "正常"
  if (status === "configured") return "已配置"
  if (status === "error") return "异常"
  return "未配置"
}

export function formatMaimemoAuthModeLabel(authMode: MaimemoAuthMode | string | null | undefined): string {
  if (authMode === "oidc_refresh") return "OIDC 自动续期"
  if (authMode === "static_key") return "静态 API Key"
  return "未配置"
}

export function formatMaimemoSourceLabel(source: MaimemoKeySource | string | null | undefined): string {
  if (source === "db") return "DB 托管"
  if (source === "env") return "环境变量"
  return "未配置"
}

export function formatMaimemoErrorMessage(code: string | null | undefined): string {
  if (!code) return ""
  if (code === "unauthorized") return "墨墨授权已失效，请重新导入 refresh_token 或更新 API Key"
  if (code === "rate_limited") return "上游请求限流，请稍后再试"
  if (code === "unconfigured") return "尚未配置墨墨凭据"
  if (code === "oidc_encryption_key_required") return "需先在 VM 配置 MAIMEMO_TOKEN_ENCRYPTION_KEY"
  if (code === "decryption_failed") return "OIDC 凭据解密失败，请检查加密密钥或清除后重导"
  if (code === "configuration_changed") return "配置已变更，请刷新后重试"
  if (code === "timeout") return "上游请求超时"
  if (code === "error") return "同步失败"
  return code
}

export function formatOrcaTopologyStatusLabel(status: OrcaTopologyStatus | string | null | undefined): string {
  if (status === "fresh") return "已同步"
  if (status === "stale") return "快照过期"
  if (status === "unsynced") return "待同步"
  if (status === "disabled") return "已停用"
  if (status === "error") return "快照异常"
  return "未配置"
}

export function formatOrcaErrorMessage(code: string | null | undefined): string {
  if (!code) return ""
  if (code === "snapshot_expired") return "快照已超过有效期，等待重新上报"
  if (code === "invalid_snapshot") return "快照格式异常，无法解析"
  return code
}

export function formatQueueLabel(queue: SystemQueueName): string {
  if (queue === "background") return "后台通用"
  if (queue === "analysis") return "记忆分析"
  return "会话执行"
}

export function formatQueueKindLabel(kind: string): string {
  if (kind === "memory_analysis") return "记忆分析任务"
  if (kind === "analysis") return "随手记分析"
  if (kind === "conversation") return "对话执行"
  return kind || "后台任务"
}

export function formatQueueFailureError(code: string | null | undefined): string {
  if (!code) return "执行失败"
  if (code === "analysis_error") return "分析模型调用失败"
  if (code === "memory_error") return "记忆投影写入失败"
  if (code === "interrupted") return "任务执行中断"
  if (code === "failed") return "执行失败"
  return code
}

export function normalizeFailedAnalysisJobs(raw: unknown): FailedAnalysisJob[] {
  if (!raw || typeof raw !== "object") return []
  const items = (raw as { items?: unknown }).items
  if (!Array.isArray(items)) return []
  const out: FailedAnalysisJob[] = []
  for (const item of items) {
    if (!item || typeof item !== "object") continue
    const row = item as Record<string, unknown>
    const id = typeof row.id === "string" ? row.id.trim() : ""
    if (!id) continue
    out.push({
      id,
      sourceEventId: typeof row.sourceEventId === "string" ? row.sourceEventId.trim() : "",
      status: typeof row.status === "string" ? row.status.trim() : "failed",
      attemptCount: typeof row.attemptCount === "number" && Number.isFinite(row.attemptCount)
        ? Math.max(0, Math.floor(row.attemptCount))
        : 0,
      errorCode: typeof row.errorCode === "string" && row.errorCode.trim() ? row.errorCode.trim() : null,
      retryEventId: typeof row.retryEventId === "string" && row.retryEventId.trim() ? row.retryEventId.trim() : null,
      createdAt: typeof row.createdAt === "string" ? row.createdAt.trim() : "",
      startedAt: typeof row.startedAt === "string" && row.startedAt.trim() ? row.startedAt.trim() : null,
      finishedAt: typeof row.finishedAt === "string" && row.finishedAt.trim() ? row.finishedAt.trim() : null,
      updatedAt: typeof row.updatedAt === "string" ? row.updatedAt.trim() : "",
    })
  }
  return out
}

export function formatAnalysisJobErrorCode(code: string | null | undefined): string {
  if (code === "analysis_error") return "分析模型调用失败"
  if (code === "memory_error") return "记忆投影写入失败"
  if (code === "interrupted") return "任务执行中断"
  return code?.trim() || "分析失败"
}

export interface TopologyNodeSummary {
  id: string
  title: string
  endpoint: string
  tone: SystemTone
  badge: string
  detail: string
  meta: string
}

export interface SchedulerCardSummary {
  id: string
  label: string
  tone: SystemTone
  statusLabel: string
  detail: string
}

export interface QueueCardSummary {
  id: SystemQueueName
  label: string
  tone: SystemTone
  pending: number | null
  failed: number | null
  detail: string
}

export interface OrcaSyncStatusSummary {
  state: OrcaSyncState
  tone: SystemTone
  badge: string
  detail: string
}

export interface NormalizedSystemSnapshot {
  overallTone: SystemTone
  overallLabel: string
  apiOnline: boolean
  uptimeSeconds: number | null
  timeZone: string | null
  eventsToday: number | null
  memoryTotal: number | null
  pendingProposals: number | null
  nodes: TopologyNodeSummary[]
  schedulers: SchedulerCardSummary[]
  queues: QueueCardSummary[]
  totalFailedQueues: number
  maimemoTopology: MaimemoConfigPayload | null
  orcaTopology: OrcaTopologyPayload | null
  orcaConfig: OrcaConfigPayload | null
  telegramConfig: TelegramConfigPayload | null
  llmConfig: LlmConfigPayload | null
  schedulerItems: SchedulerItemPayload[]
  orcaSync: OrcaSyncStatusSummary
  recentEvents: Array<{
    id: string
    source: string
    type: string
    timestamp: string
    preview: string
  }>
  failedJobs: FailedBackgroundJob[]
  failedAnalysisJobs: FailedAnalysisJob[]
  queueFailures: SystemQueueFailureItem[]
}

export interface SystemNormalizeInput {
  apiBaseUrl: string
  workspaceUrl: string
  statusPayload: PersonaStatusPayload | null
  readyPayload: PersonaReadyPayload | null
  healthPayload: PersonaHealthPayload | null
  failedJobs: FailedBackgroundJob[]
  failedAnalysisJobs?: FailedAnalysisJob[]
  queueFailures?: SystemQueueFailureItem[]
  maimemoConfigOverride?: MaimemoConfigPayload | null
  orcaConfigOverride?: OrcaConfigPayload | null
  telegramConfigOverride?: TelegramConfigPayload | null
  llmConfigOverride?: LlmConfigPayload | null
  schedulersOverride?: SchedulerItemPayload[] | null
  orcaSnapshot?: OrcaSnapshotResponse | null
}

export function normalizeSystemStatus(input: SystemNormalizeInput): NormalizedSystemSnapshot {
  const {
    apiBaseUrl,
    workspaceUrl,
    statusPayload,
    readyPayload,
    healthPayload,
    failedJobs,
    failedAnalysisJobs = [],
    queueFailures = [],
    maimemoConfigOverride = null,
    orcaConfigOverride = null,
    telegramConfigOverride = null,
    llmConfigOverride = null,
    schedulersOverride = null,
    orcaSnapshot,
  } = input
  const components = statusPayload?.components ?? readyPayload?.components
  const apiReachable = Boolean(statusPayload || readyPayload || healthPayload)

  const apiListening = statusPayload?.runtime?.apiListening ?? apiReachable
  const uptimeSeconds = pickNumber(statusPayload?.uptime, healthPayload?.uptime)
  const eventsToday = pickNumber(statusPayload?.events_today, healthPayload?.events_today)
  const timeZone = statusPayload?.runtime?.timeZone ?? healthPayload?.timeZone ?? null

  // Overall status
  let overallTone: SystemTone = "error"
  let overallLabel = "API 离线"
  if (apiReachable) {
    if (
      statusPayload?.status === "ok"
      || (!statusPayload && readyPayload?.status === "ready")
      || (!statusPayload && !readyPayload && (healthPayload?.status === "ok" || healthPayload?.ok === true))
    ) {
      overallTone = "ok"
      overallLabel = "运行正常"
    } else if (statusPayload?.status === "degraded") {
      overallTone = "warn"
      overallLabel = "降级运行"
    } else if (statusPayload?.status === "not_ready" || readyPayload?.status === "not_ready") {
      overallTone = "error"
      overallLabel = "未就绪"
    } else {
      overallTone = "ok"
      overallLabel = "在线"
    }
  }

  // 1. Workspace frontend node
  const workspaceNode: TopologyNodeSummary = {
    id: "workspace",
    title: "Workspace",
    endpoint: workspaceUrl,
    tone: "ok",
    badge: "运行中",
    detail: workspaceUrl,
    meta: "",
  }

  // 2. Persona API node
  const personaFacts = [
    apiBaseUrl,
    ...(apiListening && eventsToday !== null ? [`今日事件 ${eventsToday}`] : []),
    ...(apiListening && uptimeSeconds !== null ? [`运行 ${formatUptime(uptimeSeconds)}`] : []),
  ]
  const personaNode: TopologyNodeSummary = {
    id: "persona-api",
    title: "Persona API",
    endpoint: apiBaseUrl,
    tone: !apiListening ? "error" : overallTone === "error" ? "error" : overallTone === "warn" ? "warn" : "ok",
    badge: !apiListening ? "离线" : overallTone === "warn" ? "降级" : overallTone === "error" ? "未就绪" : "在线",
    detail: personaFacts.join(" · "),
    meta: "",
  }

  // 3. SQLite database node
  const sqliteConnected = typeof statusPayload?.runtime?.sqliteConnected === "boolean"
    ? statusPayload.runtime.sqliteConnected
    : components?.database?.status === "ok"
      ? true
      : components?.database?.status === "failed"
        ? false
        : null

  const todoOpen = statusPayload?.todos?.open
  const projectActive = statusPayload?.projects?.active
  const memoryCount = statusPayload?.memory
    ? (statusPayload.memory.topics ?? 0) + (statusPayload.memory.profile ?? 0) + (statusPayload.memory.timelineEvents ?? 0)
    : null

  const sqliteNode: TopologyNodeSummary = {
    id: "sqlite",
    title: "SQLite",
    endpoint: "data/persona-os.db",
    tone: sqliteConnected === true ? "ok" : sqliteConnected === false ? "error" : "unknown",
    badge: sqliteConnected === true ? "已连接" : sqliteConnected === false ? "异常" : "未上报",
    detail: sqliteConnected === true
      ? (typeof todoOpen === "number" || typeof projectActive === "number"
          ? `项目 ${projectActive ?? 0} · 待办 ${todoOpen ?? 0} · 记忆 ${memoryCount ?? 0}`
          : "data/persona-os.db")
      : sqliteConnected === false
        ? "data/persona-os.db"
        : "未上报",
    meta: "",
  }

  // 4. LLM / Hermes mode node (prefer topology.llm / override, fallback to legacy status.llm)
  const llmConfig = llmConfigOverride ?? normalizeLlmConfig(statusPayload?.topology?.llm)
  const llmProvider = llmConfig?.provider ?? statusPayload?.llm?.provider ?? components?.llm?.provider
  const llmModel = llmConfig?.model ?? statusPayload?.llm?.model ?? null
  const llmReady = llmConfig
    ? (llmConfig.provider === "mock" ? true : llmConfig.configured)
    : typeof statusPayload?.llm?.ready === "boolean"
      ? statusPayload.llm.ready
      : components?.llm?.status === "ok"
        ? true
        : components?.llm?.status === "misconfigured"
          ? false
          : null
  const llmMode = components?.llm?.mode

  const llmNode: TopologyNodeSummary = {
    id: "llm",
    title: "LLM / Agent",
    endpoint: llmProvider ? formatLlmProvider(llmProvider, llmMode) : "未上报",
    tone: !llmProvider ? "unknown" : llmReady === false || llmProvider === "unsupported" ? "error" : llmProvider === "mock" ? "warn" : "ok",
    badge: !llmProvider ? "未上报" : llmReady === false ? "未配置" : llmProvider === "mock" ? "Mock 模式" : "就绪",
    detail: llmProvider
      ? `${formatLlmProvider(llmProvider, llmMode)}${llmModel ? ` · ${llmModel}` : ""}`
      : "未上报",
    meta: llmConfig?.maskedApiKey ? `Key ${llmConfig.maskedApiKey}` : "",
  }

  // 5. Telegram inbox node (prefer topology.telegram / override, fallback to legacy status.telegram)
  const telegramConfig = telegramConfigOverride ?? normalizeTelegramConfig(statusPayload?.topology?.telegram)
  const tgExt = statusPayload?.telegram
  const tgStatus = telegramConfig?.status ?? tgExt?.status ?? components?.telegram?.status
  const tgConfigured = telegramConfig?.configured ?? tgExt?.configured
  const tgEnabled = telegramConfig?.enabled ?? tgExt?.enabled
  const tgTone: SystemTone = !tgStatus
    ? "unknown"
    : tgStatus === "running" || tgExt?.running
      ? "ok"
      : tgStatus === "disabled"
        ? "unknown"
        : tgStatus === "starting" || tgStatus === "stopped"
          ? "warn"
          : "error"

  const telegramMetaParts: string[] = []
  if (telegramConfig?.maskedChatIds.length) {
    telegramMetaParts.push(`白名单 ${telegramConfig.maskedChatIds.length} 项`)
  }
  if (telegramConfig?.requiresRestart) {
    telegramMetaParts.push("需启动完整运行时")
  }

  const telegramNode: TopologyNodeSummary = {
    id: "telegram",
    title: "Telegram",
    endpoint: "Bot Gateway",
    tone: tgTone,
    badge: formatTelegramStatus(tgStatus, tgConfigured, tgEnabled),
    detail: telegramConfig?.configured
      ? `Bot Gateway${telegramConfig.maskedToken ? ` · ${telegramConfig.maskedToken}` : ""}`
      : "Bot Gateway",
    meta: telegramMetaParts.join(" · "),
  }

  // 6. Maimemo OpenAPI topology node
  const maimemoTopology = maimemoConfigOverride ?? normalizeMaimemoTopology(statusPayload?.topology?.maimemo)
  const maimemoNode = buildMaimemoNode(maimemoTopology)

  // 7. Orca agent collaboration topology node
  const orcaConfig = orcaConfigOverride ?? null
  const rawOrcaTopology = normalizeOrcaTopology(statusPayload?.topology?.orca)
  const baseOrcaTopology = rawOrcaTopology ?? deriveOrcaTopologyFromSnapshot(orcaSnapshot)
  const orcaTopology: OrcaTopologyPayload | null = orcaConfig
    ? {
        configured: orcaConfig.configured,
        enabled: orcaConfig.enabled,
        status: !orcaConfig.configured
          ? "unconfigured"
          : !orcaConfig.enabled
            ? "disabled"
            : baseOrcaTopology?.status && baseOrcaTopology.status !== "unconfigured" && baseOrcaTopology.status !== "disabled"
              ? baseOrcaTopology.status
              : "unsynced",
        lastSyncAt: baseOrcaTopology?.lastSyncAt ?? null,
        staleAfterSeconds: orcaConfig.staleAfterSeconds,
        needsYou: baseOrcaTopology?.needsYou ?? null,
        inProgress: baseOrcaTopology?.inProgress ?? null,
        activeWorkers: baseOrcaTopology?.activeWorkers ?? null,
        errorMessage: baseOrcaTopology?.errorMessage ?? null,
      }
    : baseOrcaTopology
  const orcaNode = buildOrcaNode(orcaTopology)

  // 8. Schedulers (prefer override / topology.schedulers array, fallback to legacy schedulers)
  const topologySchedulers = normalizeSchedulerList(statusPayload?.topology?.schedulers)
  const schedulerItems = schedulersOverride && schedulersOverride.length > 0
    ? schedulersOverride
    : topologySchedulers

  const schedulers: SchedulerCardSummary[] = schedulerItems.length > 0
    ? schedulerItems.map(schedulerItemToCardSummary)
    : [
        normalizeScheduler(
          "daily-summary",
          "每日总结定时任务",
          statusPayload?.schedulers?.dailySummary,
          components?.daily_summary,
        ),
        normalizeScheduler(
          "persona-snapshot",
          "Obsidian 快照定时任务",
          statusPayload?.schedulers?.personaSnapshot,
          components?.persona_snapshot,
        ),
      ]

  // 9. Queues (prefer topology.queues, fallback to legacy top-level queues/components)
  const topologyQueues = statusPayload?.topology?.queues
  const queues: QueueCardSummary[] = [
    normalizeQueue(
      "background",
      "后台通用队列",
      topologyQueues?.background ?? statusPayload?.queues?.background,
      statusPayload?.background_tasks ?? healthPayload?.background_tasks ?? components?.background_tasks,
    ),
    normalizeQueue(
      "analysis",
      "记忆分析队列",
      topologyQueues?.analysis ?? statusPayload?.queues?.analysis,
      statusPayload?.analysis_jobs ?? healthPayload?.analysis_jobs ?? components?.analysis?.jobs,
    ),
    normalizeQueue(
      "conversation",
      "会话执行队列",
      topologyQueues?.conversation ?? statusPayload?.queues?.conversation,
      statusPayload?.conversation_jobs ?? components?.conversation?.jobs,
    ),
  ]

  // Overall schedulers topology node (interactive trigger for scheduler management)
  const enabledSchedulersCount = schedulerItems.length > 0
    ? schedulerItems.filter((item) => item.enabled).length
    : schedulers.filter((item) => item.tone === "ok" || item.tone === "warn").length
  const failedScheduler = schedulerItems.some((item) => item.lastStatus === "failed")
    || schedulers.some((item) => item.tone === "error")
  const runningScheduler = schedulerItems.some((item) => item.lastStatus === "running")
  const schedulersKnown = schedulerItems.length > 0 || schedulers.some((item) => item.statusLabel !== "未上报")
  const schedulersNode: TopologyNodeSummary = {
    id: "schedulers",
    title: "定时任务",
    endpoint: "Scheduler",
    tone: !schedulersKnown ? "unknown" : failedScheduler ? "error" : runningScheduler ? "warn" : enabledSchedulersCount > 0 ? "ok" : "unknown",
    badge: !schedulersKnown
      ? "未上报"
      : failedScheduler
        ? "最近失败"
        : runningScheduler
          ? "执行中"
          : `${enabledSchedulersCount}/${schedulerItems.length || schedulers.length} 已启用`,
    detail: schedulerItems.length > 0
      ? schedulerItems.map((item) => `${item.id === "daily_summary" ? "总结" : item.id === "obsidian_snapshot" ? "快照" : item.id} ${item.scheduleTime}`).join(" · ")
      : schedulersKnown
        ? schedulers.map((item) => `${item.label.replace("定时任务", "")} ${item.statusLabel}`).join(" · ")
        : "未上报",
    meta: "",
  }

  // Overall queue topology card
  const totalPending = queues.reduce((sum, q) => sum + (q.pending ?? 0), 0)
  const totalFailed = queues.reduce((sum, q) => sum + (q.failed ?? 0), 0)
  const anyQueueKnown = queues.some((q) => q.pending !== null || q.failed !== null)
  const queueNode: TopologyNodeSummary = {
    id: "queues",
    title: "后台队列",
    endpoint: "",
    tone: !anyQueueKnown
      ? "unknown"
      : totalFailed > 0 || schedulers.some((s) => s.tone === "error")
        ? "error"
        : totalPending > 0 || schedulers.some((s) => s.tone === "warn")
          ? "warn"
          : "ok",
    badge: !anyQueueKnown ? "未上报" : totalFailed > 0 ? `${totalFailed} 项失败` : totalPending > 0 ? `${totalPending} 项待执行` : "健康",
    detail: !anyQueueKnown
      ? "未上报"
      : `待执行 ${totalPending} · 失败 ${totalFailed}`,
    meta: "",
  }

  const recentEvents = Array.isArray(statusPayload?.recent_events)
    ? statusPayload.recent_events.slice(0, 5).map((item, idx) => ({
        id: item.id || `evt-${idx}`,
        source: item.source || "system",
        type: item.type || "event",
        timestamp: item.timestamp || "",
        preview: typeof item.preview === "string" ? item.preview.trim() : "",
      }))
    : []

  const orcaSync = normalizeOrcaSyncStatus(orcaSnapshot, orcaTopology)

  return {
    overallTone,
    overallLabel,
    apiOnline: Boolean(apiListening),
    uptimeSeconds,
    timeZone,
    eventsToday,
    memoryTotal: memoryCount,
    pendingProposals: typeof statusPayload?.memory?.pendingProposals === "number"
      ? statusPayload.memory.pendingProposals
      : null,
    nodes: [workspaceNode, personaNode, sqliteNode, llmNode, telegramNode, maimemoNode, orcaNode, schedulersNode, queueNode],
    schedulers,
    queues,
    totalFailedQueues: totalFailed,
    maimemoTopology,
    orcaTopology,
    orcaConfig,
    telegramConfig,
    llmConfig,
    schedulerItems,
    orcaSync,
    recentEvents,
    failedJobs,
    failedAnalysisJobs,
    queueFailures,
  }
}

function buildMaimemoNode(maimemo: MaimemoConfigPayload | null): TopologyNodeSummary {
  if (!maimemo) {
    return {
      id: "maimemo",
      title: "墨墨背单词",
      endpoint: "OpenAPI",
      tone: "unknown",
      badge: "未上报",
      detail: "OpenAPI",
      meta: "",
    }
  }

  const tone: SystemTone = maimemo.status === "ok"
    ? "ok"
    : maimemo.status === "configured"
      ? "warn"
      : maimemo.status === "error"
        ? "error"
        : "unknown"

  const facts: string[] = [
    maimemo.authMode === "oidc_refresh"
      ? "OIDC 自动续期"
      : maimemo.authMode === "static_key"
        ? `静态 Key · ${formatMaimemoSourceLabel(maimemo.source)}`
        : formatMaimemoSourceLabel(maimemo.source),
  ]
  if (maimemo.authMode === "oidc_refresh" && maimemo.maskedRefreshToken) {
    facts.push(maimemo.maskedRefreshToken)
  } else if (maimemo.maskedKey) {
    facts.push(maimemo.maskedKey)
  }
  if (maimemo.today) {
    facts.push(`今日 ${maimemo.today.finished}/${maimemo.today.total}（余 ${maimemo.today.remaining}）`)
  } else if (maimemo.book) {
    facts.push(maimemo.book)
  }

  const metaParts: string[] = []
  if (maimemo.authMode === "oidc_refresh" && maimemo.accessTokenExpiresAt) {
    metaParts.push(`Token 至 ${formatShortTime(maimemo.accessTokenExpiresAt)}`)
  }
  if (maimemo.lastSyncAt) {
    metaParts.push(`同步 ${formatShortTime(maimemo.lastSyncAt)}`)
  }
  if (maimemo.lastRefreshError) {
    metaParts.push(formatMaimemoErrorMessage(maimemo.lastRefreshError))
  } else if (maimemo.errorMessage) {
    metaParts.push(formatMaimemoErrorMessage(maimemo.errorMessage))
  }

  return {
    id: "maimemo",
    title: "墨墨背单词",
    endpoint: "OpenAPI",
    tone,
    badge: formatMaimemoStatusLabel(maimemo.status),
    detail: facts.join(" · "),
    meta: metaParts.join(" · "),
  }
}

function deriveOrcaTopologyFromSnapshot(orcaSnapshot?: OrcaSnapshotResponse | null): OrcaTopologyPayload | null {
  if (!orcaSnapshot) return null
  if (!orcaSnapshot.configured) {
    return {
      configured: false,
      enabled: false,
      status: "unconfigured",
      lastSyncAt: null,
      staleAfterSeconds: orcaSnapshot.staleAfterSeconds,
      needsYou: null,
      inProgress: null,
      activeWorkers: null,
      errorMessage: null,
    }
  }
  if (!orcaSnapshot.snapshot) {
    return {
      configured: true,
      enabled: true,
      status: "unsynced",
      lastSyncAt: orcaSnapshot.receivedAt,
      staleAfterSeconds: orcaSnapshot.staleAfterSeconds,
      needsYou: null,
      inProgress: null,
      activeWorkers: null,
      errorMessage: null,
    }
  }
  const summary = orcaSnapshot.snapshot.summary
  return {
    configured: true,
    enabled: true,
    status: orcaSnapshot.stale ? "stale" : "fresh",
    lastSyncAt: orcaSnapshot.receivedAt || orcaSnapshot.snapshot.generatedAt,
    staleAfterSeconds: orcaSnapshot.staleAfterSeconds,
    needsYou: summary.needsYou,
    inProgress: summary.inProgress,
    activeWorkers: summary.activeWorkers,
    errorMessage: orcaSnapshot.stale ? "snapshot_expired" : null,
  }
}

function buildOrcaNode(orca: OrcaTopologyPayload | null): TopologyNodeSummary {
  if (!orca) {
    return {
      id: "orca",
      title: "Orca 协同",
      endpoint: "Agent Sync",
      tone: "unknown",
      badge: "未上报",
      detail: "Agent Sync",
      meta: "",
    }
  }

  const tone: SystemTone = orca.status === "fresh"
    ? "ok"
    : orca.status === "stale" || orca.status === "unsynced"
      ? "warn"
      : orca.status === "error"
        ? "error"
        : "unknown"

  const facts: string[] = []
  if (orca.needsYou !== null) facts.push(`待确认 ${orca.needsYou}`)
  if (orca.inProgress !== null) facts.push(`进行中 ${orca.inProgress}`)
  if (orca.activeWorkers !== null) facts.push(`活跃 Worker ${orca.activeWorkers}`)

  const metaParts: string[] = []
  if (orca.lastSyncAt) {
    metaParts.push(`同步 ${formatShortTime(orca.lastSyncAt)}`)
  }
  if (orca.errorMessage) {
    metaParts.push(formatOrcaErrorMessage(orca.errorMessage))
  }

  return {
    id: "orca",
    title: "Orca 协同",
    endpoint: "Agent Sync",
    tone,
    badge: formatOrcaTopologyStatusLabel(orca.status),
    detail: facts.length > 0
      ? facts.join(" · ")
      : orca.status === "disabled"
        ? "已停用"
        : orca.configured
          ? "等待首次快照"
          : "未配置 syncToken",
    meta: metaParts.join(" · "),
  }
}

export function normalizeOrcaSyncStatus(
  orcaSnapshot?: OrcaSnapshotResponse | null,
  orcaTopology?: OrcaTopologyPayload | null,
): OrcaSyncStatusSummary {
  if (orcaSnapshot?.snapshot) {
    const state = getOrcaSyncState(orcaSnapshot)
    const { snapshot, receivedAt } = orcaSnapshot
    const syncTime = formatOrcaSyncTime(receivedAt || snapshot.generatedAt)
    const { botsTotal, itemsOpen, needsYou, activeWorkers } = snapshot.summary
    const parts: string[] = []
    if (syncTime) parts.push(`最近同步 ${syncTime}`)
    parts.push(`${botsTotal} 个机器人 / ${itemsOpen} 项开放`)
    if (needsYou > 0) parts.push(`待确认 ${needsYou}`)
    if (activeWorkers > 0) parts.push(`运行中 ${activeWorkers}`)

    if (state === "stale") {
      return {
        state: "stale",
        tone: "warn",
        badge: "数据已过期",
        detail: `${parts.join(" · ")} · 等待重新上报`,
      }
    }

    return {
      state: "ready",
      tone: "ok",
      badge: "已接入",
      detail: parts.join(" · "),
    }
  }

  if (orcaTopology && orcaTopology.configured) {
    const parts: string[] = []
    if (orcaTopology.lastSyncAt) {
      parts.push(`最近同步 ${formatShortTime(orcaTopology.lastSyncAt)}`)
    }
    if (orcaTopology.needsYou !== null) parts.push(`待确认 ${orcaTopology.needsYou}`)
    if (orcaTopology.inProgress !== null) parts.push(`进行中 ${orcaTopology.inProgress}`)
    if (orcaTopology.activeWorkers !== null) parts.push(`活跃 Worker ${orcaTopology.activeWorkers}`)
    if (orcaTopology.errorMessage) parts.push(formatOrcaErrorMessage(orcaTopology.errorMessage))

    if (orcaTopology.status === "fresh") {
      return {
        state: "ready",
        tone: "ok",
        badge: "已接入",
        detail: parts.join(" · "),
      }
    }
    if (orcaTopology.status === "stale") {
      return {
        state: "stale",
        tone: "warn",
        badge: "数据已过期",
        detail: parts.join(" · "),
      }
    }
    if (orcaTopology.status === "error") {
      return {
        state: "disabled",
        tone: "error",
        badge: "快照异常",
        detail: parts.join(" · "),
      }
    }
    return {
      state: "disabled",
      tone: "warn",
      badge: "待同步",
      detail: parts.join(" · "),
    }
  }

  return {
    state: "disabled",
    tone: "unknown",
    badge: "未启用",
    detail: "",
  }
}

function schedulerItemToCardSummary(item: SchedulerItemPayload): SchedulerCardSummary {
  const tone: SystemTone = item.lastStatus === "failed"
    ? "error"
    : item.lastStatus === "running"
      ? "warn"
      : item.enabled
        ? "ok"
        : "unknown"
  const statusLabel = item.lastStatus === "running"
    ? "执行中"
    : item.lastStatus === "failed"
      ? "最近失败"
      : item.enabled
        ? `已启用 · ${item.scheduleTime}`
        : `已停用 · ${item.scheduleTime}`
  const parts: string[] = []
  if (item.lastRunAt) {
    parts.push(`上次 ${formatShortTime(item.lastRunAt)}（${formatSchedulerLastStatus(item.lastStatus)}）`)
  }
  if (item.nextRunAt) {
    parts.push(`下次 ${formatShortTime(item.nextRunAt)}`)
  }
  if (item.lastError) {
    parts.push(`错误 ${item.lastError}`)
  }
  return {
    id: item.id,
    label: formatSchedulerLabel(item.id),
    tone,
    statusLabel,
    detail: parts.join(" · "),
  }
}

function readConfigSource(value: unknown): ConfigFieldSource | undefined {
  if (value === "db" || value === "env") return value
  return undefined
}

function readOrcaSyncTokenSource(value: unknown): OrcaSyncTokenSource | undefined {
  if (value === "db" || value === "env" || value === "none") return value
  return undefined
}

function normalizeScheduler(
  id: string,
  label: string,
  ext: RawSchedulerExtension | null | undefined,
  legacy: RawLegacyScheduler | undefined,
): SchedulerCardSummary {
  const status = ext?.status ?? legacy?.status
  if (!status) {
    return {
      id,
      label,
      tone: "unknown",
      statusLabel: "未上报",
      detail: "",
    }
  }
  const tone: SystemTone = status === "idle" || status === "running"
    ? "ok"
    : status === "disabled"
      ? "unknown"
      : status === "stopped"
        ? "warn"
        : "error"

  const statusLabel = status === "idle"
    ? "待命"
    : status === "running"
      ? "执行中"
      : status === "disabled"
        ? "已禁用"
        : status === "stopped"
          ? "已停止"
          : status === "failed"
            ? "失败"
            : status

  const parts: string[] = []
  if (ext?.lastRun?.date) {
    parts.push(`最近执行 ${ext.lastRun.date}（${ext.lastRun.status ?? "已记录"}）`)
  } else if (legacy?.lastCompletedDate) {
    parts.push(`最近完成 ${legacy.lastCompletedDate}`)
  }
  if (legacy?.nextRunAt) {
    parts.push(`下次计划 ${formatShortTime(legacy.nextRunAt)}`)
  }
  if (typeof legacy?.failureCount === "number" && legacy.failureCount > 0) {
    parts.push(`累计失败 ${legacy.failureCount} 次`)
  }
  return { id, label, tone, statusLabel, detail: parts.join(" · ") }
}

function normalizeQueue(
  id: SystemQueueName,
  label: string,
  ext: RawQueueCounts | null | undefined,
  legacy: RawJobCounts | undefined,
): QueueCardSummary {
  const source = ext ?? legacy
  if (!source) {
    return {
      id,
      label,
      tone: "unknown",
      pending: null,
      failed: null,
      detail: "",
    }
  }
  const pending = typeof source.pending === "number"
    ? source.pending
    : typeof source.queued === "number"
      ? source.queued
      : 0
  const failed = typeof source.failed === "number" ? source.failed : 0
  const tone: SystemTone = failed > 0 ? "error" : pending > 0 ? "warn" : "ok"
  const detail = failed > 0
    ? `${failed} 项失败待排查`
    : ""
  return { id, label, tone, pending, failed, detail }
}

function normalizeQueueName(value: unknown): SystemQueueName | null {
  if (value === "background" || value === "analysis" || value === "conversation") return value
  return null
}

function readNullableString(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed || null
}

function readNonNegativeIntOrNull(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null
  return Math.floor(value)
}

function readPositiveIntOrNull(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null
  return Math.floor(value)
}

function pickNumber(...values: Array<number | undefined>): number | null {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value
  }
  return null
}

function formatLlmProvider(provider: string, mode?: string): string {
  if (provider === "hermes") return "Hermes Agent"
  if (provider === "deepseek") return "DeepSeek"
  if (provider === "mock") return "Mock 演示"
  if (provider === "unsupported") return "不受支持的 Provider"
  return mode ? `${provider} (${mode})` : provider
}

function formatTelegramStatus(status?: string, configured?: boolean, enabled?: boolean): string {
  if (!status) {
    if (configured === false) return "未配置"
    if (enabled === false) return "已禁用"
    return "未上报"
  }
  if (status === "running") return "运行中"
  if (status === "disabled") return "已禁用"
  if (status === "starting") return "启动中"
  if (status === "stopped") return "已停止"
  if (status === "failed") return "异常"
  return status
}

export function formatUptime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const days = Math.floor(whole / 86_400)
  const hours = Math.floor((whole % 86_400) / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  if (days > 0) return `${days} 天 ${hours} 小时`
  if (hours > 0) return `${hours} 小时 ${minutes} 分钟`
  if (minutes > 0) return `${minutes} 分钟`
  return `${whole} 秒`
}

function formatShortTime(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
}
