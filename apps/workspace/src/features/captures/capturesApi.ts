import { getPersonaJson, PersonaApiError, postPersonaJson } from "../../shared/api/personaApi"
import { toLocalDateKey } from "../workspace/dateUtils"

export type CaptureType = "note" | "idea" | "journal"
export type CaptureSource = "telegram" | "web"

export const MAX_CAPTURE_TEXT_LENGTH = 16_000

export interface CaptureRecord {
  id: string
  source: CaptureSource
  type: CaptureType
  text: string
  timestamp: string
  createdAt: string
  analysis: {
    jobId: string
    status: string
    errorCode: string | null
  } | null
}

export interface CaptureListResponse {
  items: CaptureRecord[]
  limit: number
  offset: number
}

export interface CaptureCreateResponse {
  capture: CaptureRecord
  duplicate: boolean
}

export function isCaptureType(value: unknown): value is CaptureType {
  return value === "note" || value === "idea" || value === "journal"
}

export function isCaptureSource(value: unknown): value is CaptureSource {
  return value === "telegram" || value === "web"
}

export function captureTypeLabel(type: CaptureType): string {
  if (type === "idea") return "灵感"
  if (type === "journal") return "日记"
  return "随记"
}

export function captureSourceLabel(source: CaptureSource): string {
  return source === "telegram" ? "TG" : "网页"
}

/**
 * Safely normalizes `GET /api/captures` payloads so unexpected/partial responses
 * never crash the home dashboard.
 */
export function normalizeCaptureItems(payload: unknown): CaptureRecord[] {
  if (!payload || typeof payload !== "object") return []
  const rawItems = (payload as { items?: unknown }).items
  if (!Array.isArray(rawItems)) return []

  const items: CaptureRecord[] = []
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue
    const record = raw as Record<string, unknown>
    const id = typeof record.id === "string" ? record.id.trim() : ""
    const text = typeof record.text === "string" ? record.text.trim() : ""
    if (!id || !text) continue

    const type: CaptureType = isCaptureType(record.type) ? record.type : "note"
    const source: CaptureSource = isCaptureSource(record.source) ? record.source : "web"
    const timestamp = typeof record.timestamp === "string" ? record.timestamp : ""
    const createdAt = typeof record.createdAt === "string"
      ? record.createdAt
      : typeof record.created_at === "string"
        ? record.created_at
        : timestamp

    const rawAnalysis = record.analysis
    const analysis = rawAnalysis && typeof rawAnalysis === "object"
      && typeof (rawAnalysis as Record<string, unknown>).jobId === "string"
      && typeof (rawAnalysis as Record<string, unknown>).status === "string"
      ? {
          jobId: (rawAnalysis as Record<string, unknown>).jobId as string,
          status: (rawAnalysis as Record<string, unknown>).status as string,
          errorCode: typeof (rawAnalysis as Record<string, unknown>).errorCode === "string"
            ? (rawAnalysis as Record<string, unknown>).errorCode as string
            : null,
        }
      : null

    items.push({ id, source, type, text, timestamp, createdAt, analysis })
  }
  return items
}

export function parseCaptureDate(value: string): Date | null {
  if (!value) return null
  const normalized = value.includes("T") || value.endsWith("Z")
    ? value
    : `${value.replace(" ", "T")}Z`
  const parsed = new Date(normalized)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function isCaptureOnLocalDate(capture: Pick<CaptureRecord, "timestamp" | "createdAt">, dateKey: string): boolean {
  if (!dateKey) return false
  const parsed = parseCaptureDate(capture.timestamp || capture.createdAt)
  return parsed ? toLocalDateKey(parsed) === dateKey : false
}

export function formatCaptureTimestamp(value: string, todayKey: string): string {
  const parsed = parseCaptureDate(value)
  if (!parsed) return ""
  const hhmm = parsed.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })
  const dateKey = toLocalDateKey(parsed)
  return todayKey && dateKey === todayKey ? hhmm : `${dateKey.slice(5)} ${hhmm}`
}

export function captureApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    if (error.status === 400) return "随手记内容不能为空或超出长度限制。"
    if (error.status === 409) return "请求冲突，请重试。"
    if (error.status && error.status >= 500) return "服务暂时不可用，请稍后重试。"
  }
  return fallback
}

export async function listRecentCaptures(limit = 20): Promise<CaptureRecord[]> {
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)))
  const response = await getPersonaJson<unknown>(`/api/captures?limit=${safeLimit}&offset=0`)
  return normalizeCaptureItems(response)
}

export async function createQuickCapture(input: {
  text: string
  type?: CaptureType
  requestId?: string
}): Promise<CaptureCreateResponse> {
  const text = input.text.trim()
  const type: CaptureType = input.type && isCaptureType(input.type) ? input.type : "note"
  return postPersonaJson<CaptureCreateResponse>("/api/captures", {
    type,
    text,
    ...(input.requestId ? { requestId: input.requestId } : {}),
  })
}
