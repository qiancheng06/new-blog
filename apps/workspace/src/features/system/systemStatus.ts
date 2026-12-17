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
  status?: string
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
}

export interface SystemNormalizeInput {
  apiBaseUrl: string
  workspaceUrl: string
  statusPayload: PersonaStatusPayload | null
  readyPayload: PersonaReadyPayload | null
  healthPayload: PersonaHealthPayload | null
  failedJobs: FailedBackgroundJob[]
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
    orcaSnapshot,
  } = input
  const components = statusPayload?.components ?? readyPayload?.components
  const apiReachable = Boolean(statusPayload || readyPayload || healthPayload)

  const apiListening = statusPayload?.runtime?.apiListening ?? apiReachable
  const uptimeSeconds = pickNumber(statusPayload?.uptime, healthPayload?.uptime)
  const eventsToday = pickNumber(statusPayload?.events_today, healthPayload?.events_today)
  const timeZone = statusPayload?.runtime?.timeZone ?? null

  // Overall status
  let overallTone: SystemTone = "error"
  let overallLabel = "API 离线"
  if (apiReachable) {
    if (statusPayload?.status === "ok" || (!statusPayload && readyPayload?.status === "ready") || (!statusPayload && !readyPayload && healthPayload?.status === "ok")) {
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
    title: "Workspace 工作台",
    endpoint: workspaceUrl,
    tone: "ok",
    badge: "运行中",
    detail: "Next.js 前台界面（纯 SQLite 运行数据视图）",
    meta: "默认端口 :5173",
  }

  // 2. Persona API node
  const personaNode: TopologyNodeSummary = {
    id: "persona-api",
    title: "Persona API",
    endpoint: apiBaseUrl,
    tone: !apiListening ? "error" : overallTone === "error" ? "error" : overallTone === "warn" ? "warn" : "ok",
    badge: !apiListening ? "离线" : overallTone === "warn" ? "降级" : overallTone === "error" ? "未就绪" : "在线",
    detail: apiListening
      ? `今日事件 ${eventsToday ?? 0} 条${timeZone ? ` · 时区 ${timeZone}` : ""}`
      : "无法连接 Persona Application API，请检查服务进程。",
    meta: uptimeSeconds !== null ? `已运行 ${formatUptime(uptimeSeconds)}` : "端口 :3001",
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
    title: "SQLite 运行数据库",
    endpoint: "data/persona-os.db",
    tone: sqliteConnected === true ? "ok" : sqliteConnected === false ? "error" : "unknown",
    badge: sqliteConnected === true ? "已连接" : sqliteConnected === false ? "连接异常" : "未上报",
    detail: sqliteConnected === true
      ? (typeof todoOpen === "number" || typeof projectActive === "number"
          ? `${projectActive ?? 0} 个活跃项目 · ${todoOpen ?? 0} 项待处理待办 · ${memoryCount ?? 0} 条记忆`
          : "核心运行表校验正常")
      : sqliteConnected === false
        ? "SQLite 检查失败，请确认数据库文件与迁移状态。"
        : "未上报 / 等待后端扩展",
    meta: "唯一运行态事实源（前端只经 API 读写）",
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
    title: "LLM / Agent 引擎",
    endpoint: llmProvider ? formatLlmProvider(llmProvider, llmMode) : "未上报",
    tone: !llmProvider ? "unknown" : llmReady === false || llmProvider === "unsupported" ? "error" : llmProvider === "mock" ? "warn" : "ok",
    badge: !llmProvider ? "未上报" : llmReady === false ? "配置异常" : llmProvider === "mock" ? "Mock 模式" : "就绪",
    detail: llmProvider
      ? `模式：${formatLlmProvider(llmProvider, llmMode)}${llmModel ? ` · 模型 ${llmModel}` : ""}`
      : "未上报 / 等待后端扩展",
    meta: llmProvider === "hermes" ? "Hermes Agent 会话模式已启用" : "支持 DeepSeek / Hermes / 自定义兼容接口",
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
    title: "Telegram 收件通道",
    endpoint: "Bot Gateway",
    tone: tgTone,
    badge: formatTelegramStatus(tgStatus, tgExt?.configured, tgExt?.enabled),
    detail: !tgStatus
      ? "未上报 / 等待后端扩展"
      : tgStatus === "running"
        ? "消息收件与幂等入库运行中"
        : tgStatus === "disabled"
          ? "未配置或已禁用（不影响 Web 工作台）"
          : tgStatus === "starting"
            ? "正在建立 Telegram 连接…"
            : "通道未处于运行状态，请检查 Token 与网络代理。",
    meta: typeof tgExt?.configured === "boolean"
      ? (tgExt.configured ? (tgExt.enabled ? "已配置 · 已启用" : "已配置 · 未启用") : "未配置 Token")
      : "由 Persona 后端托管",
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
    title: "调度与后台队列",
    endpoint: "SQLite Durable Queues",
    tone: !anyQueueKnown
      ? "unknown"
      : totalFailed > 0 || schedulers.some((s) => s.tone === "error")
        ? "error"
        : totalPending > 0 || schedulers.some((s) => s.tone === "warn")
          ? "warn"
          : "ok",
    badge: !anyQueueKnown ? "未上报" : totalFailed > 0 ? `${totalFailed} 项失败` : totalPending > 0 ? `${totalPending} 项待执行` : "健康",
    detail: !anyQueueKnown
      ? "未上报 / 等待后端扩展"
      : `待执行 ${totalPending} · 失败 ${totalFailed}（可重试失败任务 ${failedJobs.length}）`,
    meta: "包含每日总结、Obsidian 快照、记忆分析与会话队列",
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
      detail: "未启用或暂无同步快照（只读摘要，不影响工作台使用）",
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
      detail: "未上报 / 等待后端扩展",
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
  if (parts.length === 0) {
    parts.push(status === "disabled" ? "当前配置未开启" : "暂无历史执行记录")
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
      detail: "未上报 / 等待后端扩展",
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
    ? `${failed} 项失败待排查 · ${pending} 项排队`
    : pending > 0
      ? `${pending} 项等待处理`
      : "队列空闲，无积压"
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
