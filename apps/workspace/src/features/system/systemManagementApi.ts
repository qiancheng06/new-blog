import {
  getPersonaJson,
  PersonaApiError,
  postPersonaJson,
  putPersonaJson,
} from "../../shared/api/personaApi"
import {
  normalizeLlmConfig,
  normalizeMaimemoTopology,
  normalizeOrcaConfig,
  normalizeQueueActionResult,
  normalizeQueueFailuresResponse,
  normalizeSchedulerItem,
  normalizeSchedulerList,
  normalizeTelegramConfig,
  type LlmConfigPayload,
  type LlmTestResult,
  type MaimemoConfigPayload,
  type MaimemoRefreshResult,
  type MaimemoTestResult,
  type OrcaConfigPayload,
  type SchedulerId,
  type SchedulerItemPayload,
  type SchedulerRunResult,
  type SystemQueueActionResult,
  type SystemQueueFailureItem,
  type SystemQueueFilter,
  type SystemQueueName,
  type TelegramConfigPayload,
  type TelegramTestResult,
} from "./systemStatus"

export type SystemApiFetcher = <T>(path: string, init?: RequestInit) => Promise<T>
export type SystemApiMutator = <T>(path: string, body: unknown, init?: RequestInit) => Promise<T>

export interface MaimemoConfigUpdateInput {
  apiKey?: string
  clearApiKey?: boolean
  refreshToken?: string | null
  clearRefreshToken?: boolean
  accessToken?: string
  accessTokenExpiresAt?: string
  refreshTokenExpiresAt?: string
  book?: string | null
  dailyGoal?: number | null
  cacheSeconds?: number | null
}

export interface OrcaConfigUpdateInput {
  enabled?: boolean
  staleAfterSeconds?: number
  syncToken?: string | null
}

export interface TelegramConfigUpdateInput {
  enabled?: boolean
  botToken?: string | null
  allowedChatIds?: number[] | null
}

export interface LlmConfigUpdateInput {
  model?: string
  baseUrl?: string
  apiKey?: string | null
}

export interface SchedulerUpdateInput {
  enabled?: boolean
  scheduleTime?: string
}

export interface SystemQueueFailuresPage {
  items: SystemQueueFailureItem[]
  limit: number
}

/**
 * Rejects masked secret placeholders (e.g. `********`) so UI inputs never
 * submit server-masked values back as real credentials.
 */
export function isMaskedSecretPlaceholder(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.length > 0 && /^\*+$/.test(trimmed)
}

/**
 * Generates a cryptographically strong 64-char lowercase hex syncToken (32 random bytes).
 */
export function generateOrcaSyncToken(
  cryptoObj: Pick<Crypto, "getRandomValues"> | null = typeof globalThis !== "undefined" && globalThis.crypto
    ? globalThis.crypto
    : null,
): string {
  const bytes = new Uint8Array(32)
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== "function") {
    throw new Error("crypto_unavailable")
  }
  cryptoObj.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

/**
 * Builds a copy-ready PowerShell launch snippet for the local Orca bridge script.
 * Never embeds masked placeholders (`********`); falls back to `<你的 syncToken>`.
 */
export function buildOrcaBridgePowerShellCommand(options: {
  syncToken?: string
  apiBaseUrl?: string
} = {}): string {
  const rawToken = typeof options.syncToken === "string" ? options.syncToken.trim() : ""
  const safeToken = rawToken && !isMaskedSecretPlaceholder(rawToken)
    ? rawToken.replace(/'/g, "''")
    : "<你的 syncToken>"
  const rawRoot = typeof options.apiBaseUrl === "string" && options.apiBaseUrl.trim()
    ? options.apiBaseUrl.trim().replace(/\/+$/, "")
    : "http://127.0.0.1:4318"
  const safeRoot = rawRoot.replace(/'/g, "''")
  return [
    `$env:ORCA_BRIDGE_ROOT = '${safeRoot}'`,
    `$env:ORCA_SYNC_TOKEN = '${safeToken}'`,
    `$env:ORCA_BRIDGE_CONFIG = '{"sourceHost":"local-pc","bots":["your-bot"],"groups":[]}'`,
    "node apps/persona/scripts/orca-bridge.mjs --poll 30",
  ].join("\n")
}

function assertNotMaskedSecret(value: string): void {
  if (isMaskedSecretPlaceholder(value)) {
    throw new PersonaApiError("invalid_config", 400, { error: "invalid_config" }, "invalid_config")
  }
}

export function isValidScheduleTimeHm(value: string): boolean {
  const trimmed = value.trim()
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)
}

export function parseTelegramAllowedChatIds(raw: string): {
  valid: boolean
  ids: number[]
  error: string | null
} {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { valid: true, ids: [], error: null }
  }
  const tokens = trimmed.split(/[\s,，;；]+/).filter(Boolean)
  if (tokens.length > 500) {
    return { valid: false, ids: [], error: "允许列表最多包含 500 个 Chat ID。" }
  }
  const ids: number[] = []
  const seen = new Set<number>()
  for (const token of tokens) {
    if (!/^-?\d+$/.test(token)) {
      return { valid: false, ids: [], error: `无效的 Chat ID「${token}」，仅支持非零整数。` }
    }
    const num = Number(token)
    if (!Number.isSafeInteger(num) || num === 0) {
      return { valid: false, ids: [], error: `无效的 Chat ID「${token}」，仅支持非零安全整数。` }
    }
    if (!seen.has(num)) {
      seen.add(num)
      ids.push(num)
    }
  }
  return { valid: true, ids, error: null }
}

// ===== Maimemo =====

export async function fetchMaimemoConfig(options: {
  fetcher?: SystemApiFetcher
  signal?: AbortSignal
} = {}): Promise<MaimemoConfigPayload | null> {
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<unknown>("/api/integrations/maimemo/config", { signal: options.signal })
  return normalizeMaimemoTopology(raw)
}

export async function updateMaimemoConfig(
  input: MaimemoConfigUpdateInput,
  options: { mutator?: SystemApiMutator } = {},
): Promise<MaimemoConfigPayload | null> {
  const body: Record<string, unknown> = {}
  const trimmedApiKey = typeof input.apiKey === "string" ? input.apiKey.trim() : ""
  const trimmedRefreshToken = typeof input.refreshToken === "string" ? input.refreshToken.trim() : ""

  if (trimmedApiKey && trimmedRefreshToken) {
    throw new PersonaApiError("invalid_config", 400, { error: "invalid_config" }, "invalid_config")
  }
  if (input.clearApiKey === true && trimmedApiKey) {
    throw new PersonaApiError("invalid_config", 400, { error: "invalid_config" }, "invalid_config")
  }
  if (input.clearRefreshToken === true && trimmedRefreshToken) {
    throw new PersonaApiError("invalid_config", 400, { error: "invalid_config" }, "invalid_config")
  }

  if (input.clearApiKey === true) {
    body.clearApiKey = true
  } else if (input.apiKey !== undefined) {
    assertNotMaskedSecret(trimmedApiKey)
    body.apiKey = trimmedApiKey
  }

  if (input.clearRefreshToken === true) {
    body.clearRefreshToken = true
  } else if (input.refreshToken === null) {
    body.refreshToken = null
  } else if (input.refreshToken !== undefined) {
    assertNotMaskedSecret(trimmedRefreshToken)
    body.refreshToken = trimmedRefreshToken
  }

  if (input.accessToken !== undefined) {
    const trimmedAccess = input.accessToken.trim()
    assertNotMaskedSecret(trimmedAccess)
    if (trimmedAccess) {
      body.accessToken = trimmedAccess
    }
  }
  if (typeof input.accessTokenExpiresAt === "string" && input.accessTokenExpiresAt.trim()) {
    body.accessTokenExpiresAt = input.accessTokenExpiresAt.trim()
  }
  if (typeof input.refreshTokenExpiresAt === "string" && input.refreshTokenExpiresAt.trim()) {
    body.refreshTokenExpiresAt = input.refreshTokenExpiresAt.trim()
  }

  if (input.book !== undefined) {
    body.book = input.book === null ? null : input.book.trim() || null
  }
  if (input.dailyGoal !== undefined) {
    body.dailyGoal = input.dailyGoal
  }
  if (input.cacheSeconds !== undefined) {
    body.cacheSeconds = input.cacheSeconds
  }
  if (Object.keys(body).length === 0) {
    throw new PersonaApiError("invalid_config", 400, { error: "invalid_config" }, "invalid_config")
  }
  const mutator = options.mutator ?? putPersonaJson
  const raw = await mutator<unknown>("/api/integrations/maimemo/config", body)
  return normalizeMaimemoTopology(raw)
}

export async function refreshMaimemoOidcToken(options: {
  mutator?: SystemApiMutator
} = {}): Promise<MaimemoRefreshResult> {
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<Record<string, unknown>>("/api/integrations/maimemo/refresh", {})
  const ok = raw?.ok === true
  return {
    ok,
    status: typeof raw?.status === "string" && raw.status.trim() ? raw.status.trim() : ok ? "ok" : "error",
    accessTokenExpiresAt:
      typeof raw?.accessTokenExpiresAt === "string" && raw.accessTokenExpiresAt.trim()
        ? raw.accessTokenExpiresAt.trim()
        : null,
    lastRefreshAt:
      typeof raw?.lastRefreshAt === "string" && raw.lastRefreshAt.trim()
        ? raw.lastRefreshAt.trim()
        : null,
    errorMessage:
      typeof raw?.errorMessage === "string" && raw.errorMessage.trim()
        ? raw.errorMessage.trim()
        : null,
  }
}

export async function testMaimemoConnection(
  input: { apiKey?: string } = {},
  options: { mutator?: SystemApiMutator } = {},
): Promise<MaimemoTestResult> {
  const trimmedKey = typeof input.apiKey === "string" ? input.apiKey.trim() : ""
  if (trimmedKey) {
    assertNotMaskedSecret(trimmedKey)
  }
  const body: Record<string, unknown> = trimmedKey ? { apiKey: trimmedKey } : {}
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<Record<string, unknown>>("/api/integrations/maimemo/test", body)
  return {
    ok: raw?.ok === true,
    status: typeof raw?.status === "string" && raw.status.trim() ? raw.status.trim() : raw?.ok === true ? "ok" : "error",
    errorMessage: typeof raw?.errorMessage === "string" && raw.errorMessage.trim() ? raw.errorMessage.trim() : null,
  }
}

export async function syncMaimemoNow(options: {
  fetcher?: SystemApiFetcher
  signal?: AbortSignal
} = {}): Promise<unknown> {
  const fetcher = options.fetcher ?? getPersonaJson
  return fetcher<unknown>("/api/study/maimemo?refresh=1", { signal: options.signal })
}

// ===== Schedulers =====

export async function fetchSystemSchedulers(options: {
  fetcher?: SystemApiFetcher
  signal?: AbortSignal
} = {}): Promise<SchedulerItemPayload[]> {
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<unknown>("/api/system/schedulers", { signal: options.signal })
  return normalizeSchedulerList(raw)
}

export async function updateSystemScheduler(
  id: SchedulerId,
  input: SchedulerUpdateInput,
  options: { mutator?: SystemApiMutator } = {},
): Promise<SchedulerItemPayload | null> {
  const body: Record<string, unknown> = {}
  if (typeof input.enabled === "boolean") {
    body.enabled = input.enabled
  }
  if (input.scheduleTime !== undefined) {
    const trimmed = input.scheduleTime.trim()
    if (!isValidScheduleTimeHm(trimmed)) {
      throw new PersonaApiError("invalid_config", 400, { error: "invalid_config" }, "invalid_config")
    }
    body.scheduleTime = trimmed
  }
  if (Object.keys(body).length === 0) {
    throw new PersonaApiError("invalid_config", 400)
  }
  const mutator = options.mutator ?? putPersonaJson
  const raw = await mutator<unknown>(`/api/system/schedulers/${encodeURIComponent(id)}`, body)
  return normalizeSchedulerItem(raw)
}

export async function runSystemScheduler(
  id: SchedulerId,
  options: { mutator?: SystemApiMutator } = {},
): Promise<SchedulerRunResult> {
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<Record<string, unknown>>(
    `/api/system/schedulers/${encodeURIComponent(id)}/run`,
    {},
  )
  const scheduler = normalizeSchedulerItem(raw)
  if (!scheduler) {
    throw new PersonaApiError("invalid_scheduler_response", 500)
  }
  return {
    ok: raw?.ok !== false,
    scheduler,
  }
}

// ===== Orca Integration =====

export async function fetchOrcaConfig(options: {
  fetcher?: SystemApiFetcher
  signal?: AbortSignal
} = {}): Promise<OrcaConfigPayload | null> {
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<unknown>("/api/integrations/orca/config", { signal: options.signal })
  return normalizeOrcaConfig(raw)
}

export async function updateOrcaConfig(
  input: OrcaConfigUpdateInput,
  options: { mutator?: SystemApiMutator } = {},
): Promise<OrcaConfigPayload | null> {
  const body: Record<string, unknown> = {}
  if (typeof input.enabled === "boolean") {
    body.enabled = input.enabled
  }
  if (input.staleAfterSeconds !== undefined) {
    if (!Number.isInteger(input.staleAfterSeconds) || input.staleAfterSeconds <= 0) {
      throw new PersonaApiError("invalid_config", 400)
    }
    body.staleAfterSeconds = input.staleAfterSeconds
  }
  if (input.syncToken === null) {
    body.syncToken = null
  } else if (typeof input.syncToken === "string") {
    const trimmed = input.syncToken.trim()
    if (trimmed) {
      assertNotMaskedSecret(trimmed)
      body.syncToken = trimmed
    }
  }
  if (Object.keys(body).length === 0) {
    throw new PersonaApiError("invalid_config", 400)
  }
  const mutator = options.mutator ?? putPersonaJson
  const raw = await mutator<unknown>("/api/integrations/orca/config", body)
  return normalizeOrcaConfig(raw)
}

// ===== Telegram Integration =====

export async function fetchTelegramConfig(options: {
  fetcher?: SystemApiFetcher
  signal?: AbortSignal
} = {}): Promise<TelegramConfigPayload | null> {
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<unknown>("/api/integrations/telegram/config", { signal: options.signal })
  return normalizeTelegramConfig(raw)
}

export async function updateTelegramConfig(
  input: TelegramConfigUpdateInput,
  options: { mutator?: SystemApiMutator } = {},
): Promise<TelegramConfigPayload | null> {
  const body: Record<string, unknown> = {}
  if (typeof input.enabled === "boolean") {
    body.enabled = input.enabled
  }
  if (input.botToken === null) {
    body.botToken = null
  } else if (typeof input.botToken === "string") {
    const trimmed = input.botToken.trim()
    if (trimmed) {
      assertNotMaskedSecret(trimmed)
      body.botToken = trimmed
    }
  }
  if (input.allowedChatIds === null) {
    body.allowedChatIds = null
  } else if (Array.isArray(input.allowedChatIds)) {
    body.allowedChatIds = input.allowedChatIds
  }
  if (Object.keys(body).length === 0) {
    throw new PersonaApiError("invalid_config", 400)
  }
  const mutator = options.mutator ?? putPersonaJson
  const raw = await mutator<unknown>("/api/integrations/telegram/config", body)
  return normalizeTelegramConfig(raw)
}

export async function testTelegramConnection(options: {
  mutator?: SystemApiMutator
} = {}): Promise<TelegramTestResult> {
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<Record<string, unknown>>("/api/integrations/telegram/test", {})
  return {
    ok: raw?.ok === true,
    username: typeof raw?.username === "string" && raw.username.trim() ? raw.username.trim() : null,
    errorMessage: typeof raw?.errorMessage === "string" && raw.errorMessage.trim() ? raw.errorMessage.trim() : null,
  }
}

// ===== LLM / Agent Integration =====

export async function fetchLlmConfig(options: {
  fetcher?: SystemApiFetcher
  signal?: AbortSignal
} = {}): Promise<LlmConfigPayload | null> {
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<unknown>("/api/integrations/llm/config", { signal: options.signal })
  return normalizeLlmConfig(raw)
}

export async function updateLlmConfig(
  input: LlmConfigUpdateInput,
  options: { mutator?: SystemApiMutator } = {},
): Promise<LlmConfigPayload | null> {
  const body: Record<string, unknown> = {}
  if (typeof input.model === "string" && input.model.trim()) {
    body.model = input.model.trim()
  }
  if (typeof input.baseUrl === "string" && input.baseUrl.trim()) {
    body.baseUrl = input.baseUrl.trim()
  }
  if (input.apiKey === null) {
    body.apiKey = null
  } else if (typeof input.apiKey === "string") {
    const trimmed = input.apiKey.trim()
    if (trimmed) {
      assertNotMaskedSecret(trimmed)
      body.apiKey = trimmed
    }
  }
  if (Object.keys(body).length === 0) {
    throw new PersonaApiError("invalid_config", 400)
  }
  const mutator = options.mutator ?? putPersonaJson
  const raw = await mutator<unknown>("/api/integrations/llm/config", body)
  return normalizeLlmConfig(raw)
}

export async function testLlmConnection(options: {
  mutator?: SystemApiMutator
} = {}): Promise<LlmTestResult> {
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<Record<string, unknown>>("/api/integrations/llm/test", {})
  return {
    ok: raw?.ok === true,
    status: typeof raw?.status === "string" && raw.status.trim() ? raw.status.trim() : raw?.ok === true ? "ok" : "llm_test_failed",
    latencyMs: typeof raw?.latencyMs === "number" && Number.isFinite(raw.latencyMs) ? Math.round(raw.latencyMs) : null,
    model: typeof raw?.model === "string" && raw.model.trim() ? raw.model.trim() : null,
    errorMessage: typeof raw?.errorMessage === "string" && raw.errorMessage.trim() ? raw.errorMessage.trim() : null,
  }
}

// ===== Queues =====

export async function fetchSystemQueueFailures(options: {
  queue?: SystemQueueFilter
  limit?: number
  fetcher?: SystemApiFetcher
  signal?: AbortSignal
} = {}): Promise<SystemQueueFailuresPage> {
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 30)))
  const queue = options.queue ?? "all"
  const fetcher = options.fetcher ?? getPersonaJson
  const params = new URLSearchParams({
    queue,
    limit: String(limit),
  })
  const raw = await fetcher<unknown>(`/api/system/queues/failures?${params.toString()}`, {
    signal: options.signal,
  })
  return normalizeQueueFailuresResponse(raw, limit)
}

export async function retrySystemQueueFailure(
  queue: SystemQueueName,
  target: { jobId: string } | { all: true },
  options: { mutator?: SystemApiMutator } = {},
): Promise<SystemQueueActionResult> {
  const body = "all" in target ? { all: true } : { jobId: target.jobId.trim() }
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<unknown>(`/api/system/queues/${encodeURIComponent(queue)}/retry`, body)
  return normalizeQueueActionResult(raw, queue)
}

export async function clearSystemQueueFailures(
  queue: SystemQueueName,
  target: { jobId: string } | { all: true },
  options: { mutator?: SystemApiMutator } = {},
): Promise<SystemQueueActionResult> {
  const body = "all" in target ? { all: true } : { jobId: target.jobId.trim() }
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<unknown>(`/api/system/queues/${encodeURIComponent(queue)}/clear-failed`, body)
  return normalizeQueueActionResult(raw, queue)
}

// ===== Error Descriptions =====

export function describeMaimemoConfigError(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    const code = (error.code || error.message).trim()
    if (error.status === 503 || code === "oidc_encryption_key_required") {
      return "服务端尚未配置有效加密密钥，需先在 VM 配置 MAIMEMO_TOKEN_ENCRYPTION_KEY（至少 32 字节随机值）。"
    }
    if (code === "decryption_failed") {
      return "已保存的 OIDC 凭据解密失败，请确认加密密钥或先清除授权后重新导入。"
    }
    if (error.status === 429 || code === "rate_limited") return "测试过于频繁，请 5 秒后再试。"
    if (code === "unconfigured") return "尚未配置墨墨凭据（请先导入 OIDC refresh_token 或配置静态 API Key）。"
    if (code === "invalid_config" || error.status === 400) {
      return "配置参数格式无效，请检查令牌/密钥（不可提交掩码或混用）、每日目标（1–100000）与缓存时间（15–86400）。"
    }
    if (error.status === 409 || code === "configuration_changed") return "墨墨配置已变更，请刷新后重试。"
    if (code === "windows_required") return "此管理能力仅对 Web 或已配对 Windows 桌面端开放。"
    if (error.status === 403) return "当前来源无权修改墨墨配置。"
  }
  return fallback
}

export function describeMaimemoRefreshError(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    const code = (error.code || error.message).trim()
    if (error.status === 400 || code === "unconfigured") {
      return "尚未配置 OIDC refresh_token，无法执行刷新。"
    }
    if (error.status === 409 || code === "configuration_changed") {
      return "刷新期间墨墨配置已变更，请刷新状态后重试。"
    }
    if (error.status === 503 || code === "oidc_encryption_key_required") {
      return "服务端未配置 MAIMEMO_TOKEN_ENCRYPTION_KEY，无法解密或写入 OIDC 凭据。"
    }
    if (code === "decryption_failed") {
      return "已保存的 OIDC 凭据解密失败，请先清除 OIDC 授权后重新导入。"
    }
    if (code === "windows_required") {
      return "Token 刷新仅对 Web 或已配对 Windows 桌面端开放。"
    }
    if (error.status === 403) {
      return "当前来源无权刷新墨墨 Token。"
    }
  }
  return fallback
}

export function describeSchedulerError(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    const code = (error.code || error.message).trim()
    if (error.status === 409 || code === "scheduler_busy") return "该定时任务正在运行中，请等待本次完成后再操作。"
    if (code === "vault_required") return "尚未配置 Obsidian Vault，无法启用快照定时任务。"
    if (error.status === 404 || code === "unknown_scheduler") return "未找到对应定时任务。"
    if (code === "invalid_config" || error.status === 400) return "触发时间格式无效，请使用 HH:mm（例如 00:05）。"
    if (code === "windows_required") return "定时任务管理仅对 Web 或已配对 Windows 桌面端开放。"
    if (error.status === 403) return "当前来源无权调整定时任务。"
  }
  return fallback
}

export function describeOrcaConfigError(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    const code = (error.code || error.message).trim()
    if (code === "sync_token_required") {
      return "请先点击「一键生成」或输入至少 16 字节的 syncToken 后再启用 Orca 协同。"
    }
    if (code === "invalid_config" || error.status === 400) return "配置无效：请确认新鲜度阈值为正整数秒，且 syncToken 至少 16 字节（不可提交掩码）。"
    if (code === "windows_required") return "Orca 配置仅对 Web 或已配对 Windows 桌面端开放。"
    if (error.status === 403) return "当前来源无权修改 Orca 配置。"
  }
  return fallback
}

export function describeTelegramConfigError(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    const code = (error.code || error.message).trim()
    if (code === "unconfigured") return "尚未配置 Telegram Bot Token，无法测试连通。"
    if (code === "invalid_config" || error.status === 400) return "配置无效：请检查 Bot Token（不可提交掩码）及非零整数 Chat ID 列表。"
    if (code === "windows_required") return "Telegram 配置仅对 Web 或已配对 Windows 桌面端开放。"
    if (error.status === 403) return "当前来源无权修改 Telegram 配置。"
  }
  return fallback
}

export function describeLlmConfigError(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    const code = (error.code || error.message).trim()
    if (code === "unconfigured") return "尚未配置 LLM API Key，无法测试连通。"
    if (code === "invalid_config" || error.status === 400) return "配置无效：请检查模型名、已授权的完整端点地址及新 API Key（更换地址须同时提交新密钥，不可提交掩码）。"
    if (code === "windows_required") return "LLM 配置仅对 Web 或已配对 Windows 桌面端开放。"
    if (error.status === 403) return "当前来源无权修改 LLM 配置。"
  }
  return fallback
}

export function describeQueueActionResult(
  action: "retry" | "clear",
  result: SystemQueueActionResult,
): string {
  const verb = action === "retry" ? "重试" : "清理"
  if (result.succeeded === 0 && result.skipped === 0 && result.failed === 0) {
    return `当前无可${verb}的失败任务。`
  }
  const parts: string[] = []
  if (result.succeeded > 0) parts.push(`已${verb} ${result.succeeded} 项`)
  if (result.skipped > 0) parts.push(`跳过 ${result.skipped} 项`)
  if (result.failed > 0) parts.push(`失败 ${result.failed} 项`)
  return parts.join(" · ")
}
