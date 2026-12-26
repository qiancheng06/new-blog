import {
  getPersonaJson,
  patchPersonaJson,
  PersonaApiError,
  postPersonaJson,
} from "../../shared/api/personaApi"
import {
  MAX_RUNTIME_REASON_LENGTH,
  normalizeProjectOrcaBinding,
  normalizeRuntimeProject,
  notifyRuntimeWorkChanged,
  truncateCodeUnits,
  type ProjectOrcaBinding,
  type ProjectOrcaTargetType,
  type RuntimeApiFetcher,
  type RuntimeApiMutator,
  type RuntimeProject,
} from "../workspace/runtimeWorkApi"

export type OrcaBridgeConnectionStatus =
  | "fresh"
  | "stale"
  | "unsynced"
  | "disabled"
  | "unconfigured"
  | "error"

export type ProjectOrcaCommandAction =
  | "answer_needs_you"
  | "dispatch_task"
  | "request_sync"

export type ProjectOrcaCommandStatus =
  | "pending"
  | "claimed"
  | "succeeded"
  | "failed"
  | "expired"

export type ProjectOrcaRequestedBy = "web" | "windows" | "android" | string

export interface ProjectOrcaStatus {
  configured: boolean
  enabled: boolean
  connected: boolean
  status: OrcaBridgeConnectionStatus
  lastSyncAt: string | null
  staleAfterSeconds: number
  activeWorkers: number | null
  needsYou: number | null
  inProgress: number | null
  errorMessage: string | null
}

export interface ProjectOrcaGroup {
  name: string
  botNames: string[]
  controller: string | null
}

export interface ProjectOrcaBot {
  name: string
  role: string | null
  agent: string | null
  paused: boolean
  openItems: number | null
  needsYou: number | null
  activeWorkers: number | null
}

export interface ProjectOrcaItem {
  number: number
  botName: string
  title: string
  status: "needs_you" | "in_progress" | "waiting" | "planned" | string
  needsDecision: boolean
  chatTitle: string | null
  waitsOn: string | null
  askQuestion: string | null
  askOptions: string[]
  updatedAt: string
}

export interface ProjectOrcaCommand {
  id: string
  projectId: string
  action: ProjectOrcaCommandAction | string
  targetType: ProjectOrcaTargetType | string
  targetName: string
  payload: Record<string, unknown>
  status: ProjectOrcaCommandStatus
  requestedBy: ProjectOrcaRequestedBy
  createdAt: string
  expiresAt: string
  claimedAt: string | null
  completedAt: string | null
  resultSummary: string | null
  errorMessage: string | null
}

export interface ProjectOrcaOverview {
  available: boolean
  degradedReason: "unsupported" | "offline" | null
  binding: ProjectOrcaBinding | null
  orcaStatus: ProjectOrcaStatus
  availableGroups: ProjectOrcaGroup[]
  availableBots: ProjectOrcaBot[]
  matchedItems: ProjectOrcaItem[]
  recentCommands: ProjectOrcaCommand[]
}

export type ProjectOrcaCommandRequest =
  | {
      action: "answer_needs_you"
      payload: {
        itemNumber: number
        answerText: string
      }
    }
  | {
      action: "dispatch_task"
      payload: {
        subject: string
        body: string
        botName?: string
      }
    }
  | {
      action: "request_sync"
      payload: Record<string, never>
    }

export interface ProjectOrcaCommandResult {
  eventId: string
  command: ProjectOrcaCommand | null
}

export interface ProjectOrcaCommandsPage {
  items: ProjectOrcaCommand[]
  limit: number
}

export interface ProjectOrcaStatusBadge {
  label: string
  tone: "ok" | "warn" | "muted" | "error"
}

export interface ProjectOrcaCommandStatusBadge {
  label: string
  tone: ProjectOrcaCommandStatus
}

const DEFAULT_STALE_AFTER_SECONDS = 900
const TARGET_NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u
const FORBIDDEN_CONTROL_PATTERN = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u
const FORBIDDEN_LABEL_PATTERN = /[\p{Cf}]|\/|(?:^|\s)--|[a-z0-9_-]{43,}/iu
const FORBIDDEN_COMMAND_PATTERN = /\$\(|[;|]|&&|%2f|%5c|%0[ad]/i

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function readTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function readNullableTrimmedString(value: unknown): string | null {
  const clean = readTrimmedString(value)
  return clean || null
}

function readOptionalCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null
  return Math.floor(value)
}

function readNonNegativeInt(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return fallback
  return Math.floor(value)
}

function parseTimestampMs(value: string): number {
  if (!value) return Number.NEGATIVE_INFINITY
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed
}

export function createDegradedProjectOrcaOverview(
  reason: "unsupported" | "offline",
  fallbackBinding: ProjectOrcaBinding | null = null,
): ProjectOrcaOverview {
  return {
    available: false,
    degradedReason: reason,
    binding: fallbackBinding,
    orcaStatus: {
      configured: false,
      enabled: false,
      connected: false,
      status: "unconfigured",
      lastSyncAt: null,
      staleAfterSeconds: DEFAULT_STALE_AFTER_SECONDS,
      activeWorkers: null,
      needsYou: null,
      inProgress: null,
      errorMessage: null,
    },
    availableGroups: [],
    availableBots: [],
    matchedItems: [],
    recentCommands: [],
  }
}

export function normalizeProjectOrcaStatus(raw: unknown): ProjectOrcaStatus {
  if (!isPlainObject(raw)) {
    return createDegradedProjectOrcaOverview("unsupported").orcaStatus
  }
  const configured = raw.configured === true
  const enabled = typeof raw.enabled === "boolean" ? raw.enabled : configured
  const rawStatus = readTrimmedString(raw.status)
  const status: OrcaBridgeConnectionStatus =
    rawStatus === "fresh"
      || rawStatus === "stale"
      || rawStatus === "unsynced"
      || rawStatus === "disabled"
      || rawStatus === "unconfigured"
      || rawStatus === "error"
      ? rawStatus
      : !configured
        ? "unconfigured"
        : !enabled
          ? "disabled"
          : "unsynced"
  const connected = typeof raw.connected === "boolean"
    ? raw.connected
    : enabled && status === "fresh"

  return {
    configured,
    enabled,
    connected,
    status,
    lastSyncAt: readNullableTrimmedString(raw.lastSyncAt),
    staleAfterSeconds: readNonNegativeInt(raw.staleAfterSeconds, DEFAULT_STALE_AFTER_SECONDS),
    activeWorkers: readOptionalCount(raw.activeWorkers),
    needsYou: readOptionalCount(raw.needsYou),
    inProgress: readOptionalCount(raw.inProgress),
    errorMessage: readNullableTrimmedString(raw.errorMessage),
  }
}

export function normalizeProjectOrcaGroup(raw: unknown): ProjectOrcaGroup | null {
  if (!isPlainObject(raw)) return null
  const name = readTrimmedString(raw.name)
  if (!name) return null
  const seen = new Set<string>()
  const botNames: string[] = []
  if (Array.isArray(raw.botNames)) {
    for (const entry of raw.botNames) {
      const clean = readTrimmedString(entry)
      if (clean && !seen.has(clean)) {
        seen.add(clean)
        botNames.push(clean)
      }
    }
  }
  return {
    name,
    botNames,
    controller: readNullableTrimmedString(raw.controller),
  }
}

export function normalizeProjectOrcaBot(raw: unknown): ProjectOrcaBot | null {
  if (!isPlainObject(raw)) return null
  const name = readTrimmedString(raw.name)
  if (!name) return null
  return {
    name,
    role: readNullableTrimmedString(raw.role),
    agent: readNullableTrimmedString(raw.agent),
    paused: raw.paused === true,
    openItems: readOptionalCount(raw.openItems),
    needsYou: readOptionalCount(raw.needsYou),
    activeWorkers: readOptionalCount(raw.activeWorkers),
  }
}

export function isProjectOrcaItemNeedsYou(
  item: Pick<ProjectOrcaItem, "status" | "needsDecision">,
): boolean {
  return item.status === "needs_you" && item.needsDecision !== false
}

export function normalizeProjectOrcaItem(raw: unknown): ProjectOrcaItem | null {
  if (!isPlainObject(raw)) return null
  const title = readTrimmedString(raw.title)
  const number = typeof raw.number === "number" && Number.isInteger(raw.number) && raw.number >= 0
    ? raw.number
    : null
  if (!title || number === null) return null
  const rawStatus = readTrimmedString(raw.status).toLowerCase()
  const status = rawStatus || (raw.needsDecision === true ? "needs_you" : "waiting")
  const needsDecision = typeof raw.needsDecision === "boolean"
    ? raw.needsDecision
    : status === "needs_you"
  const askOptions = Array.isArray(raw.askOptions)
    ? raw.askOptions.map(readTrimmedString).filter(Boolean).slice(0, 12)
    : []

  return {
    number,
    botName: readTrimmedString(raw.botName) || "Orca",
    title,
    status,
    needsDecision,
    chatTitle: readNullableTrimmedString(raw.chatTitle),
    waitsOn: readNullableTrimmedString(raw.waitsOn),
    askQuestion: readNullableTrimmedString(raw.askQuestion),
    askOptions,
    updatedAt: readTrimmedString(raw.updatedAt),
  }
}

export function sortProjectOrcaItems(items: readonly ProjectOrcaItem[]): ProjectOrcaItem[] {
  return [...items].sort((a, b) => {
    const aNeeds = isProjectOrcaItemNeedsYou(a) ? 0 : 1
    const bNeeds = isProjectOrcaItemNeedsYou(b) ? 0 : 1
    if (aNeeds !== bNeeds) return aNeeds - bNeeds
    const aTime = parseTimestampMs(a.updatedAt)
    const bTime = parseTimestampMs(b.updatedAt)
    if (aTime !== bTime) return bTime - aTime
    return a.number - b.number
  })
}

export function normalizeProjectOrcaCommand(raw: unknown): ProjectOrcaCommand | null {
  if (!isPlainObject(raw)) return null
  const id = readTrimmedString(raw.id)
  if (!id) return null
  const rawStatus = readTrimmedString(raw.status)
  const status: ProjectOrcaCommandStatus =
    rawStatus === "pending"
      || rawStatus === "claimed"
      || rawStatus === "succeeded"
      || rawStatus === "failed"
      || rawStatus === "expired"
      ? rawStatus
      : "pending"

  return {
    id,
    projectId: readTrimmedString(raw.projectId),
    action: readTrimmedString(raw.action) || "request_sync",
    targetType: raw.targetType === "bot" ? "bot" : "group",
    targetName: readTrimmedString(raw.targetName),
    payload: isPlainObject(raw.payload) ? raw.payload : {},
    status,
    requestedBy: readTrimmedString(raw.requestedBy) || "web",
    createdAt: readTrimmedString(raw.createdAt),
    expiresAt: readTrimmedString(raw.expiresAt),
    claimedAt: readNullableTrimmedString(raw.claimedAt),
    completedAt: readNullableTrimmedString(raw.completedAt),
    resultSummary: readNullableTrimmedString(raw.resultSummary),
    errorMessage: readNullableTrimmedString(raw.errorMessage),
  }
}

export function normalizeProjectOrcaOverview(raw: unknown): ProjectOrcaOverview {
  if (!isPlainObject(raw)) {
    return createDegradedProjectOrcaOverview("unsupported")
  }
  const binding = normalizeProjectOrcaBinding(raw.binding)
  const orcaStatus = normalizeProjectOrcaStatus(raw.orcaStatus)
  const availableGroups = Array.isArray(raw.availableGroups)
    ? raw.availableGroups
        .map(normalizeProjectOrcaGroup)
        .filter((item): item is ProjectOrcaGroup => item !== null)
    : []
  const availableBots = Array.isArray(raw.availableBots)
    ? raw.availableBots
        .map(normalizeProjectOrcaBot)
        .filter((item): item is ProjectOrcaBot => item !== null)
    : []
  const matchedItems = sortProjectOrcaItems(
    Array.isArray(raw.matchedItems)
      ? raw.matchedItems
          .map(normalizeProjectOrcaItem)
          .filter((item): item is ProjectOrcaItem => item !== null)
      : [],
  )
  const recentCommands = Array.isArray(raw.recentCommands)
    ? raw.recentCommands
        .map(normalizeProjectOrcaCommand)
        .filter((item): item is ProjectOrcaCommand => item !== null)
    : []

  return {
    available: true,
    degradedReason: null,
    binding,
    orcaStatus,
    availableGroups,
    availableBots,
    matchedItems,
    recentCommands,
  }
}

export function validateOrcaTargetName(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return "请选择或填写目标名称。"
  if ([...trimmed].length > 64) return "目标名称不能超过 64 个字符。"
  if (FORBIDDEN_CONTROL_PATTERN.test(trimmed) || FORBIDDEN_LABEL_PATTERN.test(trimmed.normalize("NFKC"))) {
    return "目标名称包含不允许的控制字符或特殊符号。"
  }
  if (!TARGET_NAME_PATTERN.test(trimmed) || trimmed.includes("..")) {
    return "目标名称须以字母、汉字或数字开头，且不能包含连续点号。"
  }
  return null
}

export function validateOrcaCommandText(
  value: string,
  maxLength: number,
  fieldLabel: string,
): string | null {
  const trimmed = value.trim()
  if (!trimmed) return `请填写${fieldLabel}。`
  if ([...trimmed].length > maxLength) return `${fieldLabel}不能超过 ${maxLength} 个字符。`
  if (/[\r\n]/.test(trimmed) || FORBIDDEN_CONTROL_PATTERN.test(trimmed)) {
    return `${fieldLabel}仅支持单行文本，不能包含换行或控制字符。`
  }
  const normalized = trimmed.normalize("NFKC")
  if (FORBIDDEN_LABEL_PATTERN.test(normalized) || FORBIDDEN_COMMAND_PATTERN.test(normalized)) {
    return `${fieldLabel}不能包含路径斜杠、CLI 开关（--）、凭据片段或命令连接符。`
  }
  return null
}

export function buildProjectOrcaBindingPatch(
  binding: ProjectOrcaBinding | null,
): { orcaBinding: ProjectOrcaBinding | null } {
  if (binding === null) {
    return { orcaBinding: null }
  }
  const targetName = binding.targetName.trim()
  const targetError = validateOrcaTargetName(targetName)
  if (targetError) {
    throw new PersonaApiError(targetError, 400, { error: "invalid_binding" }, "invalid_binding")
  }
  const next: ProjectOrcaBinding = {
    targetType: binding.targetType,
    targetName,
  }
  if (binding.targetType === "group" && Array.isArray(binding.botNames)) {
    const cleanMembers = Array.from(
      new Set(binding.botNames.map((name) => name.trim()).filter(Boolean)),
    ).slice(0, 50)
    if (cleanMembers.length > 0) {
      next.botNames = cleanMembers
    }
  }
  if (typeof binding.autoWriteProgress === "boolean") {
    next.autoWriteProgress = binding.autoWriteProgress
  }
  return { orcaBinding: next }
}

export function buildAnswerNeedsYouCommand(input: {
  itemNumber: number
  answerText: string
}): Extract<ProjectOrcaCommandRequest, { action: "answer_needs_you" }> {
  if (!Number.isInteger(input.itemNumber) || input.itemNumber <= 0) {
    throw new PersonaApiError("待确认事项编号无效。", 400, { error: "invalid_command" }, "invalid_command")
  }
  const answerText = input.answerText.trim()
  const textErr = validateOrcaCommandText(answerText, 1000, "答复内容")
  if (textErr) {
    throw new PersonaApiError(textErr, 400, { error: "invalid_command" }, "invalid_command")
  }
  return {
    action: "answer_needs_you",
    payload: {
      itemNumber: input.itemNumber,
      answerText,
    },
  }
}

export function buildDispatchTaskCommand(input: {
  subject: string
  body: string
  botName?: string | null
}): Extract<ProjectOrcaCommandRequest, { action: "dispatch_task" }> {
  const subject = input.subject.trim()
  const body = input.body.trim()
  const subjectErr = validateOrcaCommandText(subject, 120, "任务标题")
  if (subjectErr) {
    throw new PersonaApiError(subjectErr, 400, { error: "invalid_command" }, "invalid_command")
  }
  const bodyErr = validateOrcaCommandText(body, 2000, "任务内容")
  if (bodyErr) {
    throw new PersonaApiError(bodyErr, 400, { error: "invalid_command" }, "invalid_command")
  }
  const cleanBot = typeof input.botName === "string" ? input.botName.trim() : ""
  if (cleanBot) {
    const botErr = validateOrcaTargetName(cleanBot)
    if (botErr) {
      throw new PersonaApiError(botErr, 400, { error: "invalid_recipient" }, "invalid_recipient")
    }
  }
  return {
    action: "dispatch_task",
    payload: cleanBot ? { subject, body, botName: cleanBot } : { subject, body },
  }
}

export function buildRequestSyncCommand(): Extract<ProjectOrcaCommandRequest, { action: "request_sync" }> {
  return {
    action: "request_sync",
    payload: {},
  }
}

/**
 * Resolves selectable member bots for a bound group (filtered by binding.botNames when restricted).
 */
export function resolveGroupBotCandidates(
  binding: ProjectOrcaBinding | null,
  availableGroups: readonly ProjectOrcaGroup[],
): { botNames: string[]; controller: string | null } {
  if (!binding || binding.targetType !== "group") {
    return { botNames: [], controller: null }
  }
  const matchedGroup = availableGroups.find((group) => group.name === binding.targetName) ?? null
  const groupRoster = matchedGroup?.botNames ?? []
  const allowed = binding.botNames && binding.botNames.length > 0
    ? (groupRoster.length > 0
      ? groupRoster.filter((name) => binding.botNames?.includes(name))
      : [...binding.botNames])
    : [...groupRoster]
  const controller = matchedGroup?.controller && allowed.includes(matchedGroup.controller)
    ? matchedGroup.controller
    : null
  return { botNames: allowed, controller }
}

/**
 * Fetches `GET /api/projects/:id/orca` (1:1 mapped to `/api/mobile/v1/projects/:id/orca` on desktop).
 * Silently degrades on 404 (older server) or network offline without throwing.
 */
export async function fetchProjectOrcaOverview(
  projectId: string,
  options: {
    fetcher?: RuntimeApiFetcher
    signal?: AbortSignal
    fallbackBinding?: ProjectOrcaBinding | null
  } = {},
): Promise<ProjectOrcaOverview> {
  const cleanId = projectId.trim()
  if (!cleanId) {
    return createDegradedProjectOrcaOverview("unsupported", options.fallbackBinding ?? null)
  }
  const fetcher = options.fetcher ?? getPersonaJson
  try {
    const raw = await fetcher<unknown>(`/api/projects/${encodeURIComponent(cleanId)}/orca`, {
      signal: options.signal,
    })
    return normalizeProjectOrcaOverview(raw)
  } catch (error) {
    if (error instanceof PersonaApiError) {
      if (error.status === 404) {
        return createDegradedProjectOrcaOverview("unsupported", options.fallbackBinding ?? null)
      }
      if (!error.status || error.status === 503) {
        return createDegradedProjectOrcaOverview("offline", options.fallbackBinding ?? null)
      }
      throw error
    }
    return createDegradedProjectOrcaOverview("offline", options.fallbackBinding ?? null)
  }
}

export async function fetchProjectOrcaCommands(
  projectId: string,
  options: {
    limit?: number
    fetcher?: RuntimeApiFetcher
    signal?: AbortSignal
  } = {},
): Promise<ProjectOrcaCommandsPage> {
  const cleanId = projectId.trim()
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 20)))
  if (!cleanId) return { items: [], limit }
  const fetcher = options.fetcher ?? getPersonaJson
  try {
    const raw = await fetcher<unknown>(
      `/api/projects/${encodeURIComponent(cleanId)}/orca/commands?limit=${limit}`,
      { signal: options.signal },
    )
    const obj = isPlainObject(raw) ? raw : {}
    const items = Array.isArray(obj.items)
      ? obj.items
          .map(normalizeProjectOrcaCommand)
          .filter((item): item is ProjectOrcaCommand => item !== null)
      : []
    const effectiveLimit = typeof obj.limit === "number" && Number.isFinite(obj.limit) && obj.limit > 0
      ? Math.floor(obj.limit)
      : limit
    return { items, limit: effectiveLimit }
  } catch (error) {
    if (error instanceof PersonaApiError && (error.status === 404 || !error.status)) {
      return { items: [], limit }
    }
    if (!(error instanceof PersonaApiError)) {
      return { items: [], limit }
    }
    throw error
  }
}

export async function updateProjectOrcaBinding(
  projectId: string,
  binding: ProjectOrcaBinding | null,
  options: { mutator?: RuntimeApiMutator; reason?: string } = {},
): Promise<{ eventId: string; project: RuntimeProject }> {
  const patch: Record<string, unknown> = buildProjectOrcaBindingPatch(binding)
  const cleanReason = options.reason?.trim()
  if (cleanReason) {
    patch.reason = truncateCodeUnits(cleanReason, MAX_RUNTIME_REASON_LENGTH)
  }
  const mutator = options.mutator ?? patchPersonaJson
  const raw = await mutator<{ eventId?: unknown; project: unknown }>(
    `/api/projects/${encodeURIComponent(projectId.trim())}`,
    patch,
  )
  notifyRuntimeWorkChanged()
  return {
    eventId: readTrimmedString(raw?.eventId),
    project: normalizeRuntimeProject(raw?.project),
  }
}

export async function sendProjectOrcaCommand(
  projectId: string,
  command: ProjectOrcaCommandRequest,
  options: { mutator?: RuntimeApiMutator } = {},
): Promise<ProjectOrcaCommandResult> {
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<{ eventId?: unknown; command?: unknown }>(
    `/api/projects/${encodeURIComponent(projectId.trim())}/orca/commands`,
    command,
  )
  return {
    eventId: readTrimmedString(raw?.eventId),
    command: normalizeProjectOrcaCommand(raw?.command),
  }
}

/**
 * Copywriting iron law:
 * `succeeded` MUST always display as "已投递" (NEVER "已完成");
 * real item completion is strictly determined by refreshed `matchedItems`.
 */
export function formatOrcaCommandStatus(
  status: ProjectOrcaCommandStatus,
): ProjectOrcaCommandStatusBadge {
  switch (status) {
    case "pending":
      return { label: "排队中", tone: "pending" }
    case "claimed":
      return { label: "执行中", tone: "claimed" }
    case "succeeded":
      return { label: "已投递", tone: "succeeded" }
    case "failed":
      return { label: "失败", tone: "failed" }
    case "expired":
      return { label: "已过期", tone: "expired" }
  }
}

export function formatOrcaCommandActionLabel(action: string): string {
  if (action === "answer_needs_you") return "答复待确认"
  if (action === "dispatch_task") return "派发任务"
  if (action === "request_sync") return "请求同步"
  return action
}

export function formatOrcaRequestedByLabel(requestedBy: string): string {
  if (requestedBy === "web") return "Web"
  if (requestedBy === "windows") return "桌面"
  if (requestedBy === "android") return "手机"
  return requestedBy || "Web"
}

export function formatProjectOrcaStatusBadge(
  orcaStatus: ProjectOrcaStatus,
): ProjectOrcaStatusBadge {
  if (orcaStatus.connected && orcaStatus.status === "fresh") {
    return { label: "在线 · 新鲜", tone: "ok" }
  }
  if (orcaStatus.status === "stale") {
    return { label: "快照已过期", tone: "warn" }
  }
  if (orcaStatus.status === "unsynced") {
    return { label: "等待同步", tone: "muted" }
  }
  if (orcaStatus.status === "disabled") {
    return { label: "已停用", tone: "muted" }
  }
  if (orcaStatus.status === "error") {
    return { label: "同步异常", tone: "error" }
  }
  return { label: "未配置", tone: "muted" }
}

export function formatProjectOrcaTime(value: string | null | undefined): string {
  const clean = readTrimmedString(value)
  if (!clean) return ""
  const normalized = clean.includes("T") || clean.endsWith("Z")
    ? clean
    : `${clean.replace(" ", "T")}Z`
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return clean
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

export function describeProjectOrcaError(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    const code = (error.code || error.message || "").trim()
    switch (code) {
      case "windows_required":
        return "仅 Web 或已配对 Windows 桌面端可修改 Orca 绑定。"
      case "invalid_binding":
        return "绑定配置格式无效，请检查目标类型、名称与成员。"
      case "invalid_target":
        return "目标群组或 Bot 不在当前 Orca 快照中，请先同步后再绑定。"
      case "invalid_command":
        return "指令内容不符合规范（须单行文本，且不含路径、凭据、CLI 参数或命令连接符）。"
      case "invalid_recipient":
        return "所选接收 Bot 不在当前绑定允许范围内。"
      case "binding_required":
        return "请先为该项目绑定 Orca 群组或 Bot。"
      case "orca_unavailable":
        return "Orca 快照已过期或目标不可用，请先请求同步或确认本机桥接在线。"
      case "decision_unavailable":
        return "该待确认事项已发生变化或无需答复，请刷新后再核对。"
      case "already_answered":
        return "该问题已提交过答复，请等待本机回执或回 Orca 核对。"
      case "bot_paused":
        return "目标 Bot 当前已暂停，暂无法投递指令。"
      case "orca_sync_disabled":
        return "服务端尚未配置或已停用 Orca 同步，请先在系统拓扑中启用。"
      default:
        break
    }
    if (error.status === 400 && error.message && error.message !== "invalid_command") {
      return error.message
    }
    if (error.status === 403) return "当前来源或平台无权执行该 Orca 操作。"
    if (error.status === 404) return "服务端暂不支持项目 Orca 桥接接口，或项目已不存在。"
    if (error.status === 409) return "当前状态冲突，请刷新 Orca 状态后重试。"
    if (error.status === 413) return "提交内容超出限制，请精简后再试。"
    if (error.status === 503) return "Orca 同步未配置或已停用。"
  }
  return fallback
}
