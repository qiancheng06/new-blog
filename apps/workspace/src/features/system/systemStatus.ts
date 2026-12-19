import {
  formatOrcaSyncTime,
  getOrcaSyncState,
  type OrcaSnapshotResponse,
  type OrcaSyncState,
} from "../orca/orcaSnapshotApi"

export type SystemTone = "ok" | "warn" | "error" | "unknown"

/**
 * Raw `/api/status` payload supporting BOTH:
 * - Existing Persona backend fields (`status`, `ready`, `components`, `background_tasks`, etc.)
 * - Sprint 1 backend aggregated extensions (`runtime`, `llm`, `telegram`, `schedulers`, `queues`)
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
  id: string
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
}

export interface SystemNormalizeInput {
  apiBaseUrl: string
  workspaceUrl: string
  statusPayload: PersonaStatusPayload | null
  readyPayload: PersonaReadyPayload | null
  healthPayload: PersonaHealthPayload | null
  failedJobs: FailedBackgroundJob[]
  failedAnalysisJobs?: FailedAnalysisJob[]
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

  // 4. LLM / Hermes mode node
  const llmProvider = statusPayload?.llm?.provider ?? components?.llm?.provider
  const llmModel = statusPayload?.llm?.model ?? null
  const llmReady = typeof statusPayload?.llm?.ready === "boolean"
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
    badge: !llmProvider ? "未上报" : llmReady === false ? "配置异常" : llmProvider === "mock" ? "Mock 模式" : "就绪",
    detail: llmProvider
      ? `${formatLlmProvider(llmProvider, llmMode)}${llmModel ? ` · ${llmModel}` : ""}`
      : "未上报",
    meta: "",
  }

  // 5. Telegram inbox node
  const tgExt = statusPayload?.telegram
  const tgStatus = tgExt?.status ?? components?.telegram?.status
  const tgTone: SystemTone = !tgStatus
    ? "unknown"
    : tgStatus === "running" || tgExt?.running
      ? "ok"
      : tgStatus === "disabled"
        ? "unknown"
        : tgStatus === "starting" || tgStatus === "stopped"
          ? "warn"
          : "error"

  const telegramNode: TopologyNodeSummary = {
    id: "telegram",
    title: "Telegram",
    endpoint: "Bot Gateway",
    tone: tgTone,
    badge: formatTelegramStatus(tgStatus, tgExt?.configured, tgExt?.enabled),
    detail: "Bot Gateway",
    meta: "",
  }

  // 6. Schedulers
  const schedulers: SchedulerCardSummary[] = [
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

  // 7. Queues
  const queues: QueueCardSummary[] = [
    normalizeQueue(
      "background",
      "后台通用队列",
      statusPayload?.queues?.background,
      statusPayload?.background_tasks ?? healthPayload?.background_tasks ?? components?.background_tasks,
    ),
    normalizeQueue(
      "analysis",
      "记忆分析队列",
      statusPayload?.queues?.analysis,
      statusPayload?.analysis_jobs ?? healthPayload?.analysis_jobs ?? components?.analysis?.jobs,
    ),
    normalizeQueue(
      "conversation",
      "会话执行队列",
      statusPayload?.queues?.conversation,
      statusPayload?.conversation_jobs ?? components?.conversation?.jobs,
    ),
  ]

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

  const orcaSync = normalizeOrcaSyncStatus(orcaSnapshot)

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
    nodes: [workspaceNode, personaNode, sqliteNode, llmNode, telegramNode, queueNode],
    schedulers,
    queues,
    orcaSync,
    recentEvents,
    failedJobs,
    failedAnalysisJobs,
  }
}

export function normalizeOrcaSyncStatus(
  orcaSnapshot?: OrcaSnapshotResponse | null,
): OrcaSyncStatusSummary {
  const state = getOrcaSyncState(orcaSnapshot)
  if (state === "disabled" || !orcaSnapshot?.snapshot) {
    return {
      state: "disabled",
      tone: "unknown",
      badge: "未启用",
      detail: "",
    }
  }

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
  id: string,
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
