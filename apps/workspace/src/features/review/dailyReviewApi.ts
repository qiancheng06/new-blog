import { getPersonaJson, PersonaApiError, postPersonaJson } from "../../shared/api/personaApi"
import {
  isCaptureOnLocalDate,
  normalizeCaptureItems,
  parseCaptureDate,
  type CaptureRecord,
} from "../captures/capturesApi"
import { toLocalDateKey } from "../workspace/dateUtils"
import {
  notifyMemoryProposalsChanged,
  type PendingMemoryProposal,
} from "../workspace/followUpApi"

export interface DailySummaryNote {
  id: string
  date: string
  summary: string
  highlights: string[]
  topicDistribution: Record<string, number>
  sourceEventId: string | null
  archivePath: string | null
  archiveEventId: string | null
  archivedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface DailyReviewPage<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface DailyReviewStudySubjectSummary {
  subjectId: string
  name: string
  scheduledBlocks: number
  doneBlocks: number
  scheduledMinutes: number
  doneMinutes: number
}

export interface DailyReviewStudyCarryover {
  unfinishedCount: number
  unfinishedMinutes: number
  yesterdayRemaining: number
}

export interface DailyReviewStudySummary {
  daysUntilExam: number
  stage: "foundation" | "reinforcement" | "sprint"
  scheduledBlocks: number
  doneBlocks: number
  doneMinutes: number
  targetMinutes: number
  carryover: DailyReviewStudyCarryover | null
  bySubject: DailyReviewStudySubjectSummary[]
}

export interface DailyReviewData {
  life?: { date: string; completed: number; deferred: number }
  date: string
  timeZone: string
  captures: DailyReviewPage<CaptureRecord>
  dailySummary: DailySummaryNote | null
  pendingProposals: DailyReviewPage<PendingMemoryProposal>
  studySummary: DailyReviewStudySummary | null
  degraded: boolean
}

export interface DailySummaryGenerationResult {
  note: DailySummaryNote
  summaryEventId: string
  eventCount: number
}

export interface DailySummaryArchiveResult {
  note: DailySummaryNote
  archiveEventId: string
  relativePath: string
  status: "created" | "updated" | "unchanged"
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function readNullableString(value: unknown): string | null {
  const s = readString(value)
  return s || null
}

function readConfidence(value: unknown, fallback = 0): number {
  const num = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim()
      ? Number(value)
      : Number.NaN
  if (!Number.isFinite(num)) return fallback
  return Math.max(0, Math.min(1, num))
}

function readNonNegativeInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback
}

function readSignedInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.trunc(value)
    : fallback
}

export function normalizeDailyReviewStudyCarryover(raw: unknown): DailyReviewStudyCarryover | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const hasMetric =
    typeof row.unfinishedCount === "number"
    || typeof row.unfinishedMinutes === "number"
    || typeof row.yesterdayRemaining === "number"
  if (!hasMetric) return null
  return {
    unfinishedCount: readNonNegativeInt(row.unfinishedCount, 0),
    unfinishedMinutes: readNonNegativeInt(row.unfinishedMinutes, 0),
    yesterdayRemaining: readNonNegativeInt(row.yesterdayRemaining, 0),
  }
}

export function formatDailyReviewStudyCarryoverLine(
  carryover: DailyReviewStudyCarryover | null | undefined,
): string | null {
  if (!carryover) return null
  const parts: string[] = []
  if (carryover.unfinishedCount > 0) {
    parts.push(`待弹性补学 ${carryover.unfinishedCount} 项（${carryover.unfinishedMinutes}分）`)
  }
  if (carryover.yesterdayRemaining > 0) {
    parts.push(`墨墨昨日余 ${carryover.yesterdayRemaining} 词`)
  }
  return parts.length > 0 ? parts.join(" · ") : null
}

export function normalizeDailyReviewStudySummary(raw: unknown): DailyReviewStudySummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const hasCoreMetric =
    typeof row.daysUntilExam === "number"
    || typeof row.scheduledBlocks === "number"
    || typeof row.doneBlocks === "number"
    || typeof row.doneMinutes === "number"
    || typeof row.targetMinutes === "number"
  if (!hasCoreMetric) return null

  const stage = row.stage === "reinforcement" || row.stage === "sprint" ? row.stage : "foundation"
  const rawSubjects = Array.isArray(row.bySubject) ? row.bySubject : []
  const bySubject: DailyReviewStudySubjectSummary[] = []
  for (const item of rawSubjects) {
    if (!item || typeof item !== "object") continue
    const sub = item as Record<string, unknown>
    const subjectId = readString(sub.subjectId)
    const name = readString(sub.name)
    if (!subjectId || !name) continue
    bySubject.push({
      subjectId,
      name,
      scheduledBlocks: readNonNegativeInt(sub.scheduledBlocks, 0),
      doneBlocks: readNonNegativeInt(sub.doneBlocks, 0),
      scheduledMinutes: readNonNegativeInt(sub.scheduledMinutes, 0),
      doneMinutes: readNonNegativeInt(sub.doneMinutes, 0),
    })
  }

  return {
    daysUntilExam: readSignedInt(row.daysUntilExam, 0),
    stage,
    scheduledBlocks: readNonNegativeInt(row.scheduledBlocks, 0),
    doneBlocks: readNonNegativeInt(row.doneBlocks, 0),
    doneMinutes: readNonNegativeInt(row.doneMinutes, 0),
    targetMinutes: readNonNegativeInt(row.targetMinutes, 0),
    carryover: normalizeDailyReviewStudyCarryover(row.carryover),
    bySubject,
  }
}

export function normalizeDailySummaryNote(raw: unknown): DailySummaryNote | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const date = readString(row.date)
  const summary = typeof row.summary === "string" ? row.summary.trim() : ""
  if (!id || !date || !summary) return null

  const rawHighlights = row.highlights
  const highlights = Array.isArray(rawHighlights)
    ? rawHighlights.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : []

  const rawTopics = row.topicDistribution ?? row.topic_distribution
  const topicDistribution: Record<string, number> = {}
  if (rawTopics && typeof rawTopics === "object" && !Array.isArray(rawTopics)) {
    for (const [key, val] of Object.entries(rawTopics as Record<string, unknown>)) {
      if (typeof val === "number" && Number.isFinite(val)) {
        topicDistribution[key] = val
      }
    }
  }

  return {
    id,
    date,
    summary,
    highlights,
    topicDistribution,
    sourceEventId: readNullableString(row.sourceEventId ?? row.source_event_id),
    archivePath: readNullableString(row.archivePath ?? row.archive_path),
    archiveEventId: readNullableString(row.archiveEventId ?? row.archive_event_id),
    archivedAt: readNullableString(row.archivedAt ?? row.archived_at),
    createdAt: readString(row.createdAt ?? row.created_at),
    updatedAt: readString(row.updatedAt ?? row.updated_at),
  }
}

export function normalizeDailyReviewProposals(payload: unknown): PendingMemoryProposal[] {
  if (!payload || typeof payload !== "object") return []
  const rawItems = (payload as { items?: unknown }).items
  if (!Array.isArray(rawItems)) return []

  const items: PendingMemoryProposal[] = []
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue
    const row = raw as Record<string, unknown>
    const id = readString(row.id)
    const key = readString(row.proposal_key ?? row.proposalKey ?? row.key)
    const rawValue = row.proposed_value ?? row.proposedValue
    const value = typeof rawValue === "string"
      ? rawValue.trim()
      : rawValue !== null && rawValue !== undefined
        ? JSON.stringify(rawValue)
        : ""
    if (!id || (!key && !value)) continue

    items.push({
      id,
      proposal_type: readString(row.proposal_type ?? row.proposalType) || "profile",
      proposal_key: key || "记忆更新",
      proposed_value: value,
      confidence: readConfidence(row.confidence, 0),
      source_event_id: readString(row.source_event_id ?? row.sourceEventId),
      source_text: readNullableString(row.source_text ?? row.sourceText),
      created_at: readString(row.created_at ?? row.createdAt),
    })
  }
  return items
}

export function formatProposalDisplayValue(value: string): string {
  try {
    const parsed = JSON.parse(value) as unknown
    if (typeof parsed === "string") return parsed
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string" || typeof item === "number" || typeof item === "boolean")) {
      return parsed.map((item) => String(item)).join(" · ")
    }
    return JSON.stringify(parsed)
  } catch {
    return value
  }
}

function compareCapturesAsc(left: CaptureRecord, right: CaptureRecord): number {
  const leftTime = parseCaptureDate(left.timestamp || left.createdAt)?.getTime() ?? 0
  const rightTime = parseCaptureDate(right.timestamp || right.createdAt)?.getTime() ?? 0
  if (leftTime !== rightTime) return leftTime - rightTime
  return left.id.localeCompare(right.id)
}

export function isProposalOnLocalDate(proposal: Pick<PendingMemoryProposal, "created_at">, dateKey: string): boolean {
  if (!dateKey || !proposal.created_at) return false
  const parsed = parseCaptureDate(proposal.created_at)
  if (parsed) return toLocalDateKey(parsed) === dateKey
  return proposal.created_at.slice(0, 10) === dateKey
}

/**
 * Normalizes `GET /api/reviews/daily?date=YYYY-MM-DD` responses into a stable
 * structure without triggering any side effects.
 */
export function normalizeDailyReviewResponse(raw: unknown, fallbackDate: string): DailyReviewData {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const date = readString(obj.date) || fallbackDate
  const timeZone = readString(obj.timeZone) || Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"

  const rawCaptures = obj.captures && typeof obj.captures === "object"
    ? (obj.captures as Record<string, unknown>)
    : {}
  const captureItems = normalizeCaptureItems(rawCaptures).sort(compareCapturesAsc)
  const captures: DailyReviewPage<CaptureRecord> = {
    items: captureItems,
    total: readNonNegativeInt(rawCaptures.total, captureItems.length),
    limit: readNonNegativeInt(rawCaptures.limit, 50),
    offset: readNonNegativeInt(rawCaptures.offset, 0),
  }

  const dailySummary = normalizeDailySummaryNote(obj.dailySummary)

  const rawProposals = obj.pendingProposals && typeof obj.pendingProposals === "object"
    ? (obj.pendingProposals as Record<string, unknown>)
    : {}
  const proposalItems = normalizeDailyReviewProposals(rawProposals)
  const pendingProposals: DailyReviewPage<PendingMemoryProposal> = {
    items: proposalItems,
    total: readNonNegativeInt(rawProposals.total, proposalItems.length),
    limit: readNonNegativeInt(rawProposals.limit, 50),
    offset: readNonNegativeInt(rawProposals.offset, 0),
  }

  const studySummary = normalizeDailyReviewStudySummary(obj.studySummary)
  const life = obj.life && typeof obj.life === "object" ? obj.life as Record<string, unknown> : null

  return {
    date,
    timeZone,
    captures,
    dailySummary,
    pendingProposals,
    studySummary,
    ...(life ? { life: { date: readString(life.date), completed: readNonNegativeInt(life.completed, 0),
      deferred: readNonNegativeInt(life.deferred, 0) } } : {}),
    degraded: false,
  }
}

/**
 * Assembles the exact same `DailyReviewData` structure from legacy Sprint 1
 * endpoints when `GET /api/reviews/daily` returns 404 (not yet merged).
 */
export function assembleFallbackDailyReview(
  date: string,
  inputs: {
    capturesPayload?: unknown
    summariesPayload?: unknown
    proposalsPayload?: unknown
    limit?: number
  },
): DailyReviewData {
  const limit = inputs.limit ?? 50
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai"

  const dayCaptures = normalizeCaptureItems(inputs.capturesPayload)
    .filter((item) => isCaptureOnLocalDate(item, date))
    .sort(compareCapturesAsc)

  const summaryRows = inputs.summariesPayload && typeof inputs.summariesPayload === "object"
    && Array.isArray((inputs.summariesPayload as { items?: unknown }).items)
    ? ((inputs.summariesPayload as { items: unknown[] }).items)
    : []
  let matchedSummary: DailySummaryNote | null = null
  for (const row of summaryRows) {
    const note = normalizeDailySummaryNote(row)
    if (note && note.date === date) {
      matchedSummary = note
      break
    }
  }

  const dayProposals = normalizeDailyReviewProposals(inputs.proposalsPayload)
    .filter((item) => isProposalOnLocalDate(item, date))

  return {
    date,
    timeZone,
    captures: {
      items: dayCaptures.slice(0, limit),
      total: dayCaptures.length,
      limit,
      offset: 0,
    },
    dailySummary: matchedSummary,
    pendingProposals: {
      items: dayProposals.slice(0, limit),
      total: dayProposals.length,
      limit,
      offset: 0,
    },
    studySummary: null,
    degraded: true,
  }
}

export async function fetchDailyReview(
  date: string,
  options: {
    lifeDate?: string
    limit?: number
    captureOffset?: number
    proposalOffset?: number
    fetcher?: <T>(path: string) => Promise<T>
  } = {},
): Promise<DailyReviewData> {
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 50)))
  const captureOffset = Math.max(0, Math.floor(options.captureOffset ?? 0))
  const proposalOffset = Math.max(0, Math.floor(options.proposalOffset ?? 0))
  const fetcher = options.fetcher ?? (<T,>(path: string) => getPersonaJson<T>(path))

  const params = new URLSearchParams({
    date,
    limit: String(limit),
    captureOffset: String(captureOffset),
    proposalOffset: String(proposalOffset),
  })
  if (options.lifeDate) params.set("lifeDate", options.lifeDate)

  try {
    const payload = await fetcher<unknown>(`/api/reviews/daily?${params.toString()}`)
    return normalizeDailyReviewResponse(payload, date)
  } catch (error) {
    const shouldDegrade = error instanceof PersonaApiError
      && (error.status === 404 || error.status === 405 || error.status === 501)
    if (!shouldDegrade) throw error

    const [capturesRes, summariesRes, proposalsRes] = await Promise.allSettled([
      fetcher<unknown>("/api/captures?limit=100&offset=0"),
      fetcher<unknown>("/api/daily-summaries?limit=30&offset=0"),
      fetcher<unknown>("/api/memory/proposals?status=pending&limit=100&offset=0"),
    ])

    if (
      capturesRes.status === "rejected"
      && summariesRes.status === "rejected"
      && proposalsRes.status === "rejected"
    ) {
      throw capturesRes.reason
    }

    return assembleFallbackDailyReview(date, {
      capturesPayload: capturesRes.status === "fulfilled" ? capturesRes.value : null,
      summariesPayload: summariesRes.status === "fulfilled" ? summariesRes.value : null,
      proposalsPayload: proposalsRes.status === "fulfilled" ? proposalsRes.value : null,
      limit,
    })
  }
}

export async function generateDailySummaryForDate(date: string): Promise<DailySummaryGenerationResult> {
  const raw = await postPersonaJson<{
    note?: unknown
    summaryEventId?: unknown
    eventCount?: unknown
  }>("/api/daily-summaries", { date })
  const note = normalizeDailySummaryNote(raw?.note)
  if (!note) throw new PersonaApiError("每日总结返回格式异常。")
  return {
    note,
    summaryEventId: readString(raw?.summaryEventId),
    eventCount: readNonNegativeInt(raw?.eventCount, 0),
  }
}

export async function archiveDailySummaryForDate(date: string): Promise<DailySummaryArchiveResult> {
  const raw = await postPersonaJson<{
    note?: unknown
    archiveEventId?: unknown
    relativePath?: unknown
    status?: unknown
  }>(`/api/daily-summaries/${encodeURIComponent(date)}/archive`, {})
  const note = normalizeDailySummaryNote(raw?.note)
  if (!note) throw new PersonaApiError("归档返回格式异常。")
  const status = raw?.status === "created" || raw?.status === "updated" || raw?.status === "unchanged"
    ? raw.status
    : "updated"
  return {
    note,
    archiveEventId: readString(raw?.archiveEventId),
    relativePath: readString(raw?.relativePath),
    status,
  }
}

export async function reviewDailyMemoryProposal(
  proposalId: string,
  decision: "accept" | "reject",
  reason?: string,
): Promise<void> {
  const trimmedReason = reason?.trim()
  await postPersonaJson(`/api/memory/proposals/${encodeURIComponent(proposalId)}/review`, {
    decision,
    ...(trimmedReason ? { reason: trimmedReason } : {}),
  })
  notifyMemoryProposalsChanged()
}
