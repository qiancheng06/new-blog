import {
  getPersonaJson,
  PersonaApiError,
  postPersonaJson,
  putPersonaJson,
} from "../../shared/api/personaApi"
import { isDesktopBundle } from "../../shared/desktop/desktopBridge"
import {
  normalizeMaimemoTopology,
  normalizeQueueActionResult,
  normalizeQueueFailuresResponse,
  type MaimemoConfigPayload,
  type MaimemoTestResult,
  type SystemQueueActionResult,
  type SystemQueueFailureItem,
  type SystemQueueFilter,
  type SystemQueueName,
} from "./systemStatus"

export type SystemApiFetcher = <T>(path: string, init?: RequestInit) => Promise<T>
export type SystemApiMutator = <T>(path: string, body: unknown, init?: RequestInit) => Promise<T>

export interface MaimemoConfigUpdateInput {
  apiKey?: string
  clearApiKey?: boolean
  book?: string | null
  dailyGoal?: number | null
  cacheSeconds?: number | null
}

export interface SystemQueueFailuresPage {
  items: SystemQueueFailureItem[]
  limit: number
}

export async function fetchMaimemoConfig(options: {
  fetcher?: SystemApiFetcher
  signal?: AbortSignal
} = {}): Promise<MaimemoConfigPayload | null> {
  if (!options.fetcher && isDesktopBundle()) return null
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<unknown>("/api/integrations/maimemo/config", { signal: options.signal })
  return normalizeMaimemoTopology(raw)
}

export async function updateMaimemoConfig(
  input: MaimemoConfigUpdateInput,
  options: { mutator?: SystemApiMutator } = {},
): Promise<MaimemoConfigPayload | null> {
  if (!options.mutator && isDesktopBundle()) {
    throw new PersonaApiError("桌面端不支持修改服务端墨墨配置", 404)
  }
  const body: Record<string, unknown> = {}
  if (input.clearApiKey === true) {
    body.clearApiKey = true
  } else if (input.apiKey !== undefined) {
    body.apiKey = input.apiKey.trim()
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
    throw new PersonaApiError("invalid_config", 400)
  }
  const mutator = options.mutator ?? putPersonaJson
  const raw = await mutator<unknown>("/api/integrations/maimemo/config", body)
  return normalizeMaimemoTopology(raw)
}

export async function testMaimemoConnection(
  input: { apiKey?: string } = {},
  options: { mutator?: SystemApiMutator } = {},
): Promise<MaimemoTestResult> {
  if (!options.mutator && isDesktopBundle()) {
    throw new PersonaApiError("桌面端不支持测试服务端墨墨配置", 404)
  }
  const trimmedKey = typeof input.apiKey === "string" ? input.apiKey.trim() : ""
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

export async function fetchSystemQueueFailures(options: {
  queue?: SystemQueueFilter
  limit?: number
  fetcher?: SystemApiFetcher
  signal?: AbortSignal
} = {}): Promise<SystemQueueFailuresPage> {
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 30)))
  if (!options.fetcher && isDesktopBundle()) {
    return { items: [], limit }
  }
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
  if (!options.mutator && isDesktopBundle()) {
    throw new PersonaApiError("桌面端不支持重试队列任务", 404)
  }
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
  if (!options.mutator && isDesktopBundle()) {
    throw new PersonaApiError("桌面端不支持清理失败队列", 404)
  }
  const body = "all" in target ? { all: true } : { jobId: target.jobId.trim() }
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<unknown>(`/api/system/queues/${encodeURIComponent(queue)}/clear-failed`, body)
  return normalizeQueueActionResult(raw, queue)
}

export function describeMaimemoConfigError(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    const code = error.message.trim()
    if (error.status === 429 || code === "rate_limited") return "测试过于频繁，请 5 秒后再试。"
    if (code === "unconfigured") return "尚未配置墨墨 API Key。"
    if (code === "invalid_config" || error.status === 400) return "配置参数格式无效，请检查 Key、每日目标（1–100000）与缓存时间（15–86400）。"
    if (error.status === 409 || code === "configuration_changed") return "配置已变更，请重新同步。"
    if (error.status === 403) return "当前来源无权修改墨墨配置。"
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
