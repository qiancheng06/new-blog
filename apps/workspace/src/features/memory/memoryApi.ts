import {
  deletePersonaJson,
  getPersonaJson,
  patchPersonaJson,
  PersonaApiError,
  postPersonaJson,
} from "../../shared/api/personaApi"
import { notifyMemoryProposalsChanged } from "../workspace/followUpApi"
import { notifyRuntimeWorkChanged } from "../workspace/runtimeWorkApi"

export type MemoryProjectionState = "active" | "archived" | "suppressed"
export type MemoryStateFilter = MemoryProjectionState | "all"
export type MemoryTimelineType = "insight" | "shift" | "milestone"
export type MemorySearchEntityType = "profile" | "topic" | "timeline" | "daily_note"
export type MemoryProposalStatus = "pending" | "accepted" | "rejected"
export type MemoryGovernanceTarget = "profile" | "topics" | "timeline"

export const DEFAULT_MEMORY_PAGE_SIZE = 20
export const DEFAULT_MEMORY_SEARCH_SIZE = 20
export const MEMORY_OVERVIEW_CHANGED_EVENT = "persona-memory-overview-change"

export const QUICK_PROPOSAL_REASONS = ["符合事实", "临时情绪", "不准确"] as const

export const QUICK_STATE_REASONS: Record<MemoryProjectionState, readonly string[]> = {
  archived: ["已过时", "阶段结束"],
  suppressed: ["不准确", "无需引用"],
  active: ["重新启用"],
}

export interface MemoryPagedResult<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface MemoryOverviewCounts {
  profile: number
  topics: number
  timelineEvents: number
  pendingProposals: number
  workingState: number
}

export interface MemoryOverviewResult {
  counts: MemoryOverviewCounts
  degraded: boolean
}

export interface MemoryProfileRow {
  id: string
  key: string
  value: string
  confidence: number
  pinned: 0 | 1
  manual: 0 | 1
  memory_tier: string
  source_event_id: string | null
  updated_at: string
  state: MemoryProjectionState
  state_event_id: string | null
  state_reason: string | null
  reference_count: number
  last_referenced_at: string | null
}

export interface MemoryTopicRow {
  id: string
  name: string
  summary: string
  message_count: number
  visibility: string
  pinned: 0 | 1
  source_event_id: string | null
  last_active_at: string
  state: MemoryProjectionState
  state_event_id: string | null
  state_reason: string | null
  reference_count: number
  last_referenced_at: string | null
}

export interface MemoryTimelineRow {
  id: string
  date: string
  type: MemoryTimelineType
  summary: string
  source_event_id: string | null
  pinned: 0 | 1
  created_at: string
  state: MemoryProjectionState
  state_event_id: string | null
  state_reason: string | null
  reference_count: number
  last_referenced_at: string | null
}

export interface MemoryWorkingStateRow {
  id: "primary"
  current_project_id: string | null
  active_topics: string[]
  current_questions: string[]
  mode: "S1"
  state: MemoryProjectionState
  pinned: 0 | 1
  state_event_id: string | null
  state_reason: string | null
  updated_at: string
}

export interface MemorySearchItem {
  entityType: MemorySearchEntityType
  entityId: string
  title: string
  text: string
  sourceEventId: string | null
  date: string | null
  state: MemoryProjectionState
}

export interface MemoryProposalRow {
  id: string
  proposal_type: string
  proposal_key: string
  proposed_value: string
  confidence: number
  status: MemoryProposalStatus
  source_event_id: string | null
  source_text: string | null
  conflict_reason: string | null
  previous_value: string | null
  previous_source_event_id: string | null
  review_event_id: string | null
  review_reason: string | null
  created_at: string
  reviewed_at: string | null
}

export interface MemoryEventSource {
  id: string
  source: string
  type: string
  timestamp: string
  preview: string
  purpose: string | null
}

export type MemoryFetcher = <T>(path: string, init?: RequestInit) => Promise<T>
export type MemoryMutator = <T>(path: string, body: unknown, init?: RequestInit) => Promise<T>
export type MemoryDeleter = <T>(path: string, body?: unknown, init?: RequestInit) => Promise<T>

export function notifyMemoryOverviewChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(MEMORY_OVERVIEW_CHANGED_EVENT))
  }
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function readNullableString(value: unknown): string | null {
  const s = readString(value)
  return s || null
}

function readBinaryFlag(value: unknown): 0 | 1 {
  return value === 1 || value === true ? 1 : 0
}

function readNonNegativeInt(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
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

function normalizeProjectionState(value: unknown): MemoryProjectionState {
  if (value === "archived" || value === "suppressed" || value === "active") return value
  return "active"
}

function normalizeTimelineType(value: unknown): MemoryTimelineType {
  if (value === "milestone" || value === "shift" || value === "insight") return value
  return "insight"
}

function normalizeProposalStatus(value: unknown): MemoryProposalStatus {
  if (value === "accepted" || value === "rejected" || value === "pending") return value
  return "pending"
}

function normalizeSearchEntityType(value: unknown): MemorySearchEntityType {
  if (value === "profile" || value === "topic" || value === "timeline" || value === "daily_note") {
    return value
  }
  return "profile"
}

function normalizeSerializedJsonString(raw: unknown): string {
  if (typeof raw === "string") return raw
  if (raw === null || raw === undefined) return ""
  try {
    return JSON.stringify(raw)
  } catch {
    return String(raw)
  }
}

export function isMemoryPinned(value: 0 | 1 | boolean | undefined | null): boolean {
  return value === 1 || value === true
}

export function memoryStateLabel(state: MemoryStateFilter | string): string {
  if (state === "archived") return "已归档"
  if (state === "suppressed") return "已抑制"
  if (state === "all") return "全部"
  return "活跃"
}

export function memoryTimelineTypeLabel(type: MemoryTimelineType | string): string {
  if (type === "milestone") return "里程碑"
  if (type === "shift") return "转变"
  return "洞察"
}

export function memoryEntityTypeLabel(type: MemorySearchEntityType | string): string {
  if (type === "profile") return "画像"
  if (type === "topic") return "主题"
  if (type === "timeline") return "时间线"
  if (type === "daily_note") return "日记"
  return "记忆"
}

export function memoryProposalStatusLabel(status: MemoryProposalStatus | string): string {
  if (status === "accepted") return "已通过"
  if (status === "rejected") return "已拒绝"
  return "待审核"
}

/**
 * Formats a JSON-encoded value string returned by Persona Memory v2 into concise readable text.
 */
export function formatMemoryJsonValue(raw: string): string {
  if (!raw) return ""
  try {
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed === "string") return parsed
    if (Array.isArray(parsed)) {
      if (parsed.every((item) => typeof item === "string" || typeof item === "number" || typeof item === "boolean")) {
        return parsed.map((item) => String(item)).join(" · ")
      }
      return JSON.stringify(parsed)
    }
    if (parsed && typeof parsed === "object") return JSON.stringify(parsed)
    return String(parsed)
  } catch {
    return raw
  }
}

/**
 * Prepares a JSON-encoded profile/proposal value string for clean inline editing.
 * Plain JSON strings decode directly without wrapping quotes; structured arrays/objects stay valid JSON.
 */
export function formatMemoryValueForEdit(raw: string): string {
  if (!raw) return ""
  try {
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed === "string") return parsed
    return JSON.stringify(parsed, null, 2)
  } catch {
    return raw
  }
}

/**
 * Parses user text input into a JSON value for Persona Memory v2 write endpoints.
 * JSON containers/booleans/numbers/quoted strings parse as JSON; plain text stays a trimmed string.
 */
export function parseMemoryValueInput(raw: string): unknown {
  const trimmed = raw.trim()
  if (!trimmed) return ""
  const first = trimmed[0]
  const looksLikeJson =
    first === "["
    || first === "{"
    || first === '"'
    || trimmed === "true"
    || trimmed === "false"
    || /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed)
  if (looksLikeJson) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed !== null && parsed !== undefined) return parsed
    } catch {
      // Fall back to plain text when user input only resembles JSON.
    }
  }
  return trimmed
}

export function normalizeMemoryOverview(raw: unknown): MemoryOverviewCounts {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const counts = obj.counts && typeof obj.counts === "object"
    ? (obj.counts as Record<string, unknown>)
    : obj
  return {
    profile: readNonNegativeInt(counts.profile, 0),
    topics: readNonNegativeInt(counts.topics, 0),
    timelineEvents: readNonNegativeInt(counts.timelineEvents ?? counts.timeline, 0),
    pendingProposals: readNonNegativeInt(counts.pendingProposals, 0),
    workingState: readNonNegativeInt(counts.workingState, 0),
  }
}

export function normalizeMemoryProfileRow(raw: unknown): MemoryProfileRow | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const key = readString(row.key)
  if (!id || !key) return null
  return {
    id,
    key,
    value: normalizeSerializedJsonString(row.value),
    confidence: readConfidence(row.confidence, 1),
    pinned: readBinaryFlag(row.pinned),
    manual: readBinaryFlag(row.manual),
    memory_tier: readString(row.memory_tier) || "profile",
    source_event_id: readNullableString(row.source_event_id ?? row.sourceEventId),
    updated_at: readString(row.updated_at ?? row.updatedAt),
    state: normalizeProjectionState(row.state),
    state_event_id: readNullableString(row.state_event_id ?? row.stateEventId),
    state_reason: readNullableString(row.state_reason ?? row.stateReason),
    reference_count: readNonNegativeInt(row.reference_count ?? row.referenceCount, 0),
    last_referenced_at: readNullableString(row.last_referenced_at ?? row.lastReferencedAt),
  }
}

export function normalizeMemoryTopicRow(raw: unknown): MemoryTopicRow | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const name = readString(row.name)
  if (!id || !name) return null
  return {
    id,
    name,
    summary: typeof row.summary === "string" ? row.summary : "",
    message_count: readNonNegativeInt(row.message_count ?? row.messageCount, 0),
    visibility: readString(row.visibility) || "user",
    pinned: readBinaryFlag(row.pinned),
    source_event_id: readNullableString(row.source_event_id ?? row.sourceEventId),
    last_active_at: readString(row.last_active_at ?? row.lastActiveAt),
    state: normalizeProjectionState(row.state),
    state_event_id: readNullableString(row.state_event_id ?? row.stateEventId),
    state_reason: readNullableString(row.state_reason ?? row.stateReason),
    reference_count: readNonNegativeInt(row.reference_count ?? row.referenceCount, 0),
    last_referenced_at: readNullableString(row.last_referenced_at ?? row.lastReferencedAt),
  }
}

export function normalizeMemoryTimelineRow(raw: unknown): MemoryTimelineRow | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const summary = typeof row.summary === "string" ? row.summary.trim() : ""
  if (!id || !summary) return null
  return {
    id,
    date: readString(row.date),
    type: normalizeTimelineType(row.type),
    summary,
    source_event_id: readNullableString(row.source_event_id ?? row.sourceEventId),
    pinned: readBinaryFlag(row.pinned),
    created_at: readString(row.created_at ?? row.createdAt),
    state: normalizeProjectionState(row.state),
    state_event_id: readNullableString(row.state_event_id ?? row.stateEventId),
    state_reason: readNullableString(row.state_reason ?? row.stateReason),
    reference_count: readNonNegativeInt(row.reference_count ?? row.referenceCount, 0),
    last_referenced_at: readNullableString(row.last_referenced_at ?? row.lastReferencedAt),
  }
}

export function normalizeMemoryWorkingStateRow(raw: unknown): MemoryWorkingStateRow | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  return {
    id: "primary",
    current_project_id: readNullableString(row.current_project_id ?? row.currentProjectId),
    active_topics: readStringArray(row.active_topics ?? row.activeTopics),
    current_questions: readStringArray(row.current_questions ?? row.currentQuestions),
    mode: "S1",
    state: normalizeProjectionState(row.state),
    pinned: readBinaryFlag(row.pinned),
    state_event_id: readNullableString(row.state_event_id ?? row.stateEventId),
    state_reason: readNullableString(row.state_reason ?? row.stateReason),
    updated_at: readString(row.updated_at ?? row.updatedAt),
  }
}

export function isWorkingStatePopulated(row: MemoryWorkingStateRow | null | undefined): boolean {
  if (!row) return false
  return Boolean(row.current_project_id || row.active_topics.length > 0 || row.current_questions.length > 0)
}

export function normalizeMemorySearchItem(raw: unknown): MemorySearchItem | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const entityId = readString(row.entityId ?? row.entity_id)
  const title = readString(row.title)
  const text = typeof row.text === "string" ? row.text : ""
  if (!entityId && !title && !text) return null
  return {
    entityType: normalizeSearchEntityType(row.entityType ?? row.entity_type),
    entityId: entityId || title,
    title: title || entityId,
    text,
    sourceEventId: readNullableString(row.sourceEventId ?? row.source_event_id),
    date: readNullableString(row.date),
    state: normalizeProjectionState(row.state),
  }
}

export function normalizeMemoryProposalRow(raw: unknown): MemoryProposalRow | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const key = readString(row.proposal_key ?? row.proposalKey ?? row.key)
  const value = normalizeSerializedJsonString(row.proposed_value ?? row.proposedValue)
  if (!id || (!key && !value)) return null
  return {
    id,
    proposal_type: readString(row.proposal_type ?? row.proposalType) || "profile",
    proposal_key: key || "记忆更新",
    proposed_value: value,
    confidence: readConfidence(row.confidence, 0),
    status: normalizeProposalStatus(row.status),
    source_event_id: readNullableString(row.source_event_id ?? row.sourceEventId),
    source_text: readNullableString(row.source_text ?? row.sourceText),
    conflict_reason: readNullableString(row.conflict_reason ?? row.conflictReason),
    previous_value: row.previous_value != null
      ? normalizeSerializedJsonString(row.previous_value)
      : row.previousValue != null
        ? normalizeSerializedJsonString(row.previousValue)
        : null,
    previous_source_event_id: readNullableString(row.previous_source_event_id ?? row.previousSourceEventId),
    review_event_id: readNullableString(row.review_event_id ?? row.reviewEventId),
    review_reason: readNullableString(row.review_reason ?? row.reviewReason),
    created_at: readString(row.created_at ?? row.createdAt),
    reviewed_at: readNullableString(row.reviewed_at ?? row.reviewedAt),
  }
}

function normalizePagedResult<T>(
  raw: unknown,
  itemNormalizer: (row: unknown) => T | null,
  fallbackLimit: number,
  fallbackOffset: number,
): MemoryPagedResult<T> {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const items = Array.isArray(obj.items)
    ? obj.items.map(itemNormalizer).filter((item): item is T => item !== null)
    : []
  return {
    items,
    total: readNonNegativeInt(obj.total, items.length),
    limit: readNonNegativeInt(obj.limit, fallbackLimit),
    offset: readNonNegativeInt(obj.offset, fallbackOffset),
  }
}

export function buildMemoryQueryPath(
  basePath: string,
  params: Record<string, string | number | undefined>,
): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue
    const str = String(value).trim()
    if (!str) continue
    search.set(key, str)
  }
  const qs = search.toString()
  return qs ? `${basePath}?${qs}` : basePath
}

export async function getMemoryOverview(options: {
  signal?: AbortSignal
  fetcher?: MemoryFetcher
} = {}): Promise<MemoryOverviewResult> {
  const fetcher = options.fetcher ?? getPersonaJson
  try {
    const raw = await fetcher<unknown>("/api/memory/overview", { signal: options.signal })
    return {
      counts: normalizeMemoryOverview(raw),
      degraded: false,
    }
  } catch (error) {
    if (!(error instanceof PersonaApiError) || (error.status !== 404 && error.status !== 405 && error.status !== 501)) {
      throw error
    }
    const [profileRes, topicsRes, timelineRes, proposalsRes, workingRes] = await Promise.allSettled([
      listMemoryProfile({ state: "active", limit: 1, offset: 0, signal: options.signal, fetcher }),
      listMemoryTopics({ state: "active", limit: 1, offset: 0, signal: options.signal, fetcher }),
      listMemoryTimeline({ state: "active", limit: 1, offset: 0, signal: options.signal, fetcher }),
      listMemoryProposals({ status: "pending", limit: 1, offset: 0, signal: options.signal, fetcher }),
      fetcher<{ workingState?: unknown }>("/api/working-state", { signal: options.signal }),
    ])
    const workingRow = workingRes.status === "fulfilled"
      ? normalizeMemoryWorkingStateRow(workingRes.value?.workingState)
      : null
    const workingCount = workingRow && workingRow.state === "active" && isWorkingStatePopulated(workingRow) ? 1 : 0
    return {
      counts: {
        profile: profileRes.status === "fulfilled" ? profileRes.value.total : 0,
        topics: topicsRes.status === "fulfilled" ? topicsRes.value.total : 0,
        timelineEvents: timelineRes.status === "fulfilled" ? timelineRes.value.total : 0,
        pendingProposals: proposalsRes.status === "fulfilled" ? proposalsRes.value.total : 0,
        workingState: workingCount,
      },
      degraded: true,
    }
  }
}

export async function listMemoryProfile(options: {
  key?: string
  state?: MemoryStateFilter
  limit?: number
  offset?: number
  signal?: AbortSignal
  fetcher?: MemoryFetcher
} = {}): Promise<MemoryPagedResult<MemoryProfileRow>> {
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? DEFAULT_MEMORY_PAGE_SIZE)))
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildMemoryQueryPath("/api/memory/profile", {
    key: options.key,
    state: options.state ?? "active",
    limit,
    offset,
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizePagedResult(raw, normalizeMemoryProfileRow, limit, offset)
}

export async function listMemoryTopics(options: {
  name?: string
  state?: MemoryStateFilter
  limit?: number
  offset?: number
  signal?: AbortSignal
  fetcher?: MemoryFetcher
} = {}): Promise<MemoryPagedResult<MemoryTopicRow>> {
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? DEFAULT_MEMORY_PAGE_SIZE)))
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildMemoryQueryPath("/api/memory/topics", {
    name: options.name,
    state: options.state ?? "active",
    limit,
    offset,
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizePagedResult(raw, normalizeMemoryTopicRow, limit, offset)
}

export async function listMemoryTimeline(options: {
  date?: string
  type?: MemoryTimelineType
  sourceEventId?: string
  state?: MemoryStateFilter
  limit?: number
  offset?: number
  signal?: AbortSignal
  fetcher?: MemoryFetcher
} = {}): Promise<MemoryPagedResult<MemoryTimelineRow>> {
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? DEFAULT_MEMORY_PAGE_SIZE)))
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildMemoryQueryPath("/api/memory/timeline", {
    date: options.date,
    type: options.type,
    sourceEventId: options.sourceEventId,
    state: options.state ?? "active",
    limit,
    offset,
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizePagedResult(raw, normalizeMemoryTimelineRow, limit, offset)
}

export async function listMemoryWorkingState(options: {
  state?: MemoryStateFilter
  limit?: number
  offset?: number
  signal?: AbortSignal
  fetcher?: MemoryFetcher
} = {}): Promise<MemoryPagedResult<MemoryWorkingStateRow>> {
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? DEFAULT_MEMORY_PAGE_SIZE)))
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildMemoryQueryPath("/api/memory/working-state", {
    state: options.state ?? "active",
    limit,
    offset,
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizePagedResult(raw, normalizeMemoryWorkingStateRow, limit, offset)
}

export async function getMemoryWorkingState(options: {
  signal?: AbortSignal
  fetcher?: MemoryFetcher
} = {}): Promise<MemoryWorkingStateRow> {
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<{ workingState?: unknown }>("/api/working-state", { signal: options.signal })
  const normalized = normalizeMemoryWorkingStateRow(raw?.workingState)
  if (!normalized) {
    return {
      id: "primary",
      current_project_id: null,
      active_topics: [],
      current_questions: [],
      mode: "S1",
      state: "active",
      pinned: 0,
      state_event_id: null,
      state_reason: null,
      updated_at: "",
    }
  }
  return normalized
}

export async function searchMemory(options: {
  q: string
  state?: MemoryStateFilter
  limit?: number
  offset?: number
  signal?: AbortSignal
  fetcher?: MemoryFetcher
}): Promise<MemoryPagedResult<MemorySearchItem>> {
  const q = options.q.trim()
  const limit = Math.min(50, Math.max(1, Math.floor(options.limit ?? DEFAULT_MEMORY_SEARCH_SIZE)))
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  if (!q) {
    return { items: [], total: 0, limit, offset }
  }
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildMemoryQueryPath("/api/memory/search", {
    q: q.slice(0, 500),
    state: options.state ?? "active",
    limit,
    offset,
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizePagedResult(raw, normalizeMemorySearchItem, limit, offset)
}

export async function listMemoryProposals(options: {
  status?: MemoryProposalStatus
  sourceEventId?: string
  limit?: number
  offset?: number
  signal?: AbortSignal
  fetcher?: MemoryFetcher
} = {}): Promise<MemoryPagedResult<MemoryProposalRow>> {
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? DEFAULT_MEMORY_PAGE_SIZE)))
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildMemoryQueryPath("/api/memory/proposals", {
    status: options.status,
    sourceEventId: options.sourceEventId,
    limit,
    offset,
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizePagedResult(raw, normalizeMemoryProposalRow, limit, offset)
}

export async function getMemoryEventSource(
  eventId: string,
  options: { signal?: AbortSignal; fetcher?: MemoryFetcher } = {},
): Promise<MemoryEventSource | null> {
  const id = eventId.trim()
  if (!id) return null
  const fetcher = options.fetcher ?? getPersonaJson
  const raw = await fetcher<{ event?: unknown }>(`/api/events/${encodeURIComponent(id)}`, {
    signal: options.signal,
  })
  if (!raw?.event || typeof raw.event !== "object") return null
  const ev = raw.event as Record<string, unknown>
  return {
    id: readString(ev.id) || id,
    source: readString(ev.source) || "system",
    type: readString(ev.type) || "event",
    timestamp: readString(ev.timestamp ?? ev.createdAt),
    preview: typeof ev.preview === "string" ? ev.preview : "",
    purpose: readNullableString(ev.purpose),
  }
}

export async function createMemoryProfile(
  input: {
    key: string
    value: unknown
    pinned?: boolean
    confidence?: number
    reason?: string
  },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string; profile: MemoryProfileRow | null }> {
  const mutator = options.mutator ?? postPersonaJson
  const reason = input.reason?.trim()
  const body: Record<string, unknown> = {
    key: input.key.trim(),
    value: input.value,
    ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
    ...(reason ? { reason } : {}),
  }
  const raw = await mutator<{ eventId?: unknown; profile?: unknown }>("/api/memory/profile", body)
  notifyMemoryOverviewChanged()
  return {
    eventId: readString(raw?.eventId),
    profile: normalizeMemoryProfileRow(raw?.profile),
  }
}

export async function correctMemoryProfile(
  input: {
    key: string
    value: unknown
    pinned?: boolean
    confidence?: number
    reason?: string
  },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string; profile: MemoryProfileRow | null }> {
  const mutator = options.mutator ?? postPersonaJson
  const reason = input.reason?.trim()
  const body: Record<string, unknown> = {
    key: input.key.trim(),
    value: input.value,
    ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
    ...(reason ? { reason } : {}),
  }
  const raw = await mutator<{ eventId?: unknown; profile?: unknown }>("/api/memory/profile/corrections", body)
  notifyMemoryOverviewChanged()
  return {
    eventId: readString(raw?.eventId),
    profile: normalizeMemoryProfileRow(raw?.profile),
  }
}

export async function pinMemoryProfile(
  input: { key: string; pinned: boolean; reason?: string },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string; profile: MemoryProfileRow | null }> {
  const mutator = options.mutator ?? postPersonaJson
  const reason = input.reason?.trim()
  const body: Record<string, unknown> = {
    key: input.key.trim(),
    pinned: input.pinned,
    ...(reason ? { reason } : {}),
  }
  const raw = await mutator<{ eventId?: unknown; profile?: unknown }>("/api/memory/profile/pin", body)
  return {
    eventId: readString(raw?.eventId),
    profile: normalizeMemoryProfileRow(raw?.profile),
  }
}

export async function saveMemoryTopic(
  input: { name: string; summary: string; pinned?: boolean; reason?: string },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string; topic: MemoryTopicRow | null }> {
  const mutator = options.mutator ?? postPersonaJson
  const reason = input.reason?.trim()
  const body: Record<string, unknown> = {
    name: input.name.trim(),
    summary: input.summary.trim(),
    ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    ...(reason ? { reason } : {}),
  }
  const raw = await mutator<{ eventId?: unknown; topic?: unknown }>("/api/memory/topics", body)
  notifyMemoryOverviewChanged()
  return {
    eventId: readString(raw?.eventId),
    topic: normalizeMemoryTopicRow(raw?.topic),
  }
}

export async function pinMemoryTopic(
  input: { id?: string; name?: string; pinned: boolean; reason?: string },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string; topic: MemoryTopicRow | null }> {
  const mutator = options.mutator ?? postPersonaJson
  const reason = input.reason?.trim()
  const id = input.id?.trim()
  const name = input.name?.trim()
  const body: Record<string, unknown> = {
    ...(id ? { id } : { name }),
    pinned: input.pinned,
    ...(reason ? { reason } : {}),
  }
  const raw = await mutator<{ eventId?: unknown; topic?: unknown }>("/api/memory/topics/pin", body)
  return {
    eventId: readString(raw?.eventId),
    topic: normalizeMemoryTopicRow(raw?.topic),
  }
}

export async function createMemoryTimeline(
  input: { date: string; type: MemoryTimelineType; summary: string; pinned?: boolean; reason?: string },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string; timeline: MemoryTimelineRow | null }> {
  const mutator = options.mutator ?? postPersonaJson
  const reason = input.reason?.trim()
  const body: Record<string, unknown> = {
    date: input.date.trim(),
    type: input.type,
    summary: input.summary.trim(),
    ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    ...(reason ? { reason } : {}),
  }
  const raw = await mutator<{ eventId?: unknown; timeline?: unknown }>("/api/memory/timeline", body)
  notifyMemoryOverviewChanged()
  return {
    eventId: readString(raw?.eventId),
    timeline: normalizeMemoryTimelineRow(raw?.timeline),
  }
}

export async function updateMemoryTimeline(
  id: string,
  input: {
    date?: string
    type?: MemoryTimelineType
    summary?: string
    pinned?: boolean
    reason?: string
  },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string; timeline: MemoryTimelineRow | null }> {
  const mutator = options.mutator ?? patchPersonaJson
  const reason = input.reason?.trim()
  const body: Record<string, unknown> = {
    ...(input.date !== undefined ? { date: input.date.trim() } : {}),
    ...(input.type !== undefined ? { type: input.type } : {}),
    ...(input.summary !== undefined ? { summary: input.summary.trim() } : {}),
    ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    ...(reason ? { reason } : {}),
  }
  const raw = await mutator<{ eventId?: unknown; timeline?: unknown }>(
    `/api/memory/timeline/${encodeURIComponent(id.trim())}`,
    body,
  )
  notifyMemoryOverviewChanged()
  return {
    eventId: readString(raw?.eventId),
    timeline: normalizeMemoryTimelineRow(raw?.timeline),
  }
}

export async function pinMemoryTimeline(
  input: { id: string; pinned: boolean; reason?: string },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string; timeline: MemoryTimelineRow | null }> {
  const mutator = options.mutator ?? postPersonaJson
  const reason = input.reason?.trim()
  const body: Record<string, unknown> = {
    id: input.id.trim(),
    pinned: input.pinned,
    ...(reason ? { reason } : {}),
  }
  const raw = await mutator<{ eventId?: unknown; timeline?: unknown }>("/api/memory/timeline/pin", body)
  return {
    eventId: readString(raw?.eventId),
    timeline: normalizeMemoryTimelineRow(raw?.timeline),
  }
}

export async function patchMemoryWorkingState(
  input: {
    currentProjectId?: string | null
    activeTopics?: string[]
    currentQuestions?: string[]
    mode?: "S1"
    pinned?: boolean
    state?: MemoryProjectionState
    reason: string
  },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string; workingState: MemoryWorkingStateRow | null }> {
  const reason = input.reason.trim()
  if (!reason) {
    throw new PersonaApiError("更新工作态需要填写变更原因。", 400)
  }
  const mutator = options.mutator ?? patchPersonaJson
  const body: Record<string, unknown> = {
    ...(input.currentProjectId !== undefined ? { currentProjectId: input.currentProjectId } : {}),
    ...(input.activeTopics !== undefined ? { activeTopics: input.activeTopics } : {}),
    ...(input.currentQuestions !== undefined ? { currentQuestions: input.currentQuestions } : {}),
    ...(input.mode !== undefined ? { mode: input.mode } : {}),
    ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    ...(input.state !== undefined ? { state: input.state } : {}),
    reason,
  }
  const raw = await mutator<{ eventId?: unknown; workingState?: unknown }>("/api/memory/working-state", body)
  notifyRuntimeWorkChanged()
  notifyMemoryOverviewChanged()
  return {
    eventId: readString(raw?.eventId),
    workingState: normalizeMemoryWorkingStateRow(raw?.workingState),
  }
}

export async function saveMemoryWorkingState(
  input: {
    currentProjectId?: string | null
    activeTopics?: string[]
    currentQuestions?: string[]
    mode?: "S1"
    pinned?: boolean
    state?: MemoryProjectionState
    reason: string
  },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string; workingState: MemoryWorkingStateRow | null }> {
  return patchMemoryWorkingState(input, { mutator: options.mutator ?? postPersonaJson })
}

export async function resetMemoryWorkingState(
  input: { reason: string },
  options: { deleter?: MemoryDeleter } = {},
): Promise<{ eventId: string; workingState: MemoryWorkingStateRow | null }> {
  const reason = input.reason.trim()
  if (!reason) {
    throw new PersonaApiError("清空重置工作态需要填写原因。", 400)
  }
  const deleter = options.deleter ?? deletePersonaJson
  const raw = await deleter<{ eventId?: unknown; workingState?: unknown }>("/api/memory/working-state", { reason })
  notifyRuntimeWorkChanged()
  notifyMemoryOverviewChanged()
  return {
    eventId: readString(raw?.eventId),
    workingState: normalizeMemoryWorkingStateRow(raw?.workingState),
  }
}

export async function changeMemoryState(
  target: MemoryGovernanceTarget,
  input: { id: string; state: MemoryProjectionState; reason: string },
  options: { mutator?: MemoryMutator } = {},
): Promise<{ eventId: string }> {
  const mutator = options.mutator ?? postPersonaJson
  const reason = input.reason.trim()
  if (!reason) {
    throw new PersonaApiError("状态变更需要填写原因。", 400)
  }
  const raw = await mutator<{ eventId?: unknown }>(`/api/memory/${target}/state`, {
    id: input.id.trim(),
    state: input.state,
    reason,
  })
  notifyMemoryOverviewChanged()
  return { eventId: readString(raw?.eventId) }
}

export async function reviewMemoryProposal(
  proposalId: string,
  input: {
    decision: "accept" | "reject"
    reason?: string
    key?: string
    proposedValue?: unknown
  },
  options: { mutator?: MemoryMutator } = {},
): Promise<{
  eventId: string
  proposal: MemoryProposalRow | null
  profile: MemoryProfileRow | null
}> {
  const mutator = options.mutator ?? postPersonaJson
  const reason = input.reason?.trim()
  const key = input.key?.trim()
  const body: Record<string, unknown> = {
    decision: input.decision,
    ...(reason ? { reason } : {}),
    ...(input.decision === "accept" && key ? { key } : {}),
    ...(input.decision === "accept" && input.proposedValue !== undefined ? { proposedValue: input.proposedValue } : {}),
  }
  const raw = await mutator<{ eventId?: unknown; proposal?: unknown; profile?: unknown }>(
    `/api/memory/proposals/${encodeURIComponent(proposalId)}/review`,
    body,
  )
  notifyMemoryProposalsChanged()
  notifyMemoryOverviewChanged()
  return {
    eventId: readString(raw?.eventId),
    proposal: normalizeMemoryProposalRow(raw?.proposal),
    profile: normalizeMemoryProfileRow(raw?.profile),
  }
}

export function describeMemoryApiError(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    if (error.status === 400) return "输入内容未通过校验，请检查格式后重试。"
    if (error.status === 404) return "目标记录不存在或不可见，请刷新后重试。"
    if (error.status === 409) return "记录状态已变更或无变化，请刷新查看。"
    if (error.status === 413) return "输入内容过长，请精简后重试。"
  }
  return fallback
}
