import {
  deletePersonaJson,
  getPersonaJson,
  patchPersonaJson,
  PersonaApiError,
  postPersonaJson,
} from "../../shared/api/personaApi"
import {
  normalizeChatActions,
  type ChatActionItem,
  type ChatActionResult,
  type ChatActionStatus,
} from "./chatActionsApi"
import {
  isValidPersonalConversationId,
  normalizePersonalConversationId,
  PERSONAL_CONVERSATION_ID,
} from "./conversationId"

export const DEFAULT_CHAT_SYNC_LIMIT = 30
export const MAX_CHAT_DELTA_PAGES = 20
export const DEFAULT_CONVERSATIONS_LIMIT = 50
export const MAX_CONVERSATION_TITLE_LENGTH = 60

export type ChatTurnStatus = "queued" | "running" | "succeeded" | "failed"
export type ChatSyncStatus = "syncing" | "synced" | "offline"
export type ConversationTitleSource = "default" | "auto" | "manual"

export interface ChatTurnOrigin {
  channel: string
  label: string
  deviceId?: string
}

export interface ChatConversationSummary {
  conversationId: string
  title: string
  titleSource: ConversationTitleSource
  isDefault: boolean
  turnCount: number
  lastMessagePreview: string | null
  lastOrigin: ChatTurnOrigin | null
  createdAt: string
  updatedAt: string
  archivedAt: string | null
  /**
   * Server-side conversation list revision sequence.
   * STRICT RULE: NEVER use this value to initialize, overwrite, or advance
   * `ConversationSyncState.latestSyncSeq` used by `GET /api/chat/sync`.
   */
  latestSyncSeq: number
}

export interface ChatConversationsResponse {
  defaultConversationId: string
  items: ChatConversationSummary[]
}

export interface ArchiveConversationResponse {
  ok: boolean
  conversationId: string
  archivedAt: string | null
}

export const INJECTED_MEMORY_TIERS = [
  "profile",
  "topic",
  "timeline",
  "conversation",
  "study",
  "workspace",
] as const

export type InjectedMemoryTier = (typeof INJECTED_MEMORY_TIERS)[number]

const INJECTED_MEMORY_TIER_SET: ReadonlySet<string> = new Set(INJECTED_MEMORY_TIERS)

export function isInjectedMemoryTier(value: unknown): value is InjectedMemoryTier {
  return typeof value === "string" && INJECTED_MEMORY_TIER_SET.has(value)
}

export interface InjectedMemoryRef {
  tier: InjectedMemoryTier
  id: string
  label: string
}

export interface SyncedChatTurn {
  jobId: string
  sourceEventId: string
  replyEventId: string | null
  clientRequestId: string | null
  syncSeq: number
  createdAt: string
  updatedAt: string
  conversationId: string
  status: ChatTurnStatus
  origin: ChatTurnOrigin
  userText: string
  replyText: string | null
  errorMessage: string | null
  actions: ChatActionItem[]
  injectedMemories?: InjectedMemoryRef[]
  /** True only for an in-flight local send that has not yet been acknowledged by the server. */
  optimistic?: boolean
}

export interface ChatSyncInitialPage {
  turns: SyncedChatTurn[]
  latestSyncSeq: number
  hasMoreBefore: boolean
  nextBeforeCursor: string | null
}

export interface ChatSyncDeltaPage {
  turns: SyncedChatTurn[]
  latestSyncSeq: number
  hasMoreAfter: boolean
  nextAfterSeq: number
}

export interface ChatMessage {
  id: string
  jobId?: string
  sourceEventId?: string
  clientRequestId?: string | null
  syncSeq?: number
  role: "user" | "assistant"
  text: string
  time: string
  error?: boolean
  pending?: boolean
  originBadge?: string | null
  actions?: ChatActionItem[]
  injectedMemories?: InjectedMemoryRef[]
}

export interface ConversationSyncState {
  conversationId: string
  turns: SyncedChatTurn[]
  localAlerts: ChatMessage[]
  latestSyncSeq: number
  hasMoreBefore: boolean
  nextBeforeCursor: string | null
  hydrated: boolean
  historyLoading: boolean
  loadingOlder: boolean
  syncStatus: ChatSyncStatus
  syncError: string
}

export type ChatSyncFetcher = <T>(path: string, init?: RequestInit) => Promise<T>
export type ChatPostMutator = <T>(path: string, body: unknown, init?: RequestInit) => Promise<T>
export type ChatPatchMutator = <T>(path: string, body: unknown, init?: RequestInit) => Promise<T>
export type ChatDeleteMutator = <T>(path: string, body?: unknown, init?: RequestInit) => Promise<T>

function readString(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function readSafeNonNegativeInt(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : fallback
}

function normalizeStatus(value: unknown): ChatTurnStatus {
  if (value === "queued" || value === "running" || value === "succeeded" || value === "failed") return value
  if (value === "pending") return "queued"
  return "succeeded"
}

function normalizeTitleSource(value: unknown): ConversationTitleSource {
  if (value === "default" || value === "auto" || value === "manual") return value
  return "default"
}

function normalizeOrigin(raw: unknown): ChatTurnOrigin {
  if (!raw || typeof raw !== "object") {
    return { channel: "web", label: "Workspace" }
  }
  const obj = raw as Record<string, unknown>
  const channel = readString(obj.channel).trim() || "web"
  const label = readString(obj.label).trim() || (channel === "mobile" ? "Android" : "Workspace")
  const deviceId = readString(obj.deviceId).trim()
  return deviceId ? { channel, label, deviceId } : { channel, label }
}

export function normalizeConversationSummary(raw: unknown): ChatConversationSummary | null {
  if (!raw || typeof raw !== "object") return null
  const record = raw as Record<string, unknown>
  const rawConversationId = readString(record.conversationId).trim()
  if (!isValidPersonalConversationId(rawConversationId)) return null
  const conversationId = rawConversationId.toLowerCase()

  const isDefault = Boolean(record.isDefault) || conversationId === PERSONAL_CONVERSATION_ID
  const rawTitle = readString(record.title).trim()
  const title = rawTitle || (isDefault ? "默认对话" : "新对话")
  const lastMessagePreview = typeof record.lastMessagePreview === "string" && record.lastMessagePreview.trim()
    ? record.lastMessagePreview
    : null
  const archivedAt = typeof record.archivedAt === "string" && record.archivedAt.trim()
    ? record.archivedAt.trim()
    : null
  const createdAt = readString(record.createdAt).trim() || new Date().toISOString()
  const updatedAt = readString(record.updatedAt).trim() || createdAt
  const lastOrigin = record.lastOrigin && typeof record.lastOrigin === "object"
    ? normalizeOrigin(record.lastOrigin)
    : null

  return {
    conversationId,
    title,
    titleSource: normalizeTitleSource(record.titleSource),
    isDefault,
    turnCount: readSafeNonNegativeInt(record.turnCount, 0),
    lastMessagePreview,
    lastOrigin,
    createdAt,
    updatedAt,
    archivedAt,
    latestSyncSeq: readSafeNonNegativeInt(record.latestSyncSeq, 0),
  }
}

export function normalizeConversationsResponse(raw: unknown): ChatConversationsResponse {
  if (!raw || typeof raw !== "object") {
    return { defaultConversationId: PERSONAL_CONVERSATION_ID, items: [] }
  }
  const obj = raw as Record<string, unknown>
  const defaultConversationId = normalizePersonalConversationId(
    obj.defaultConversationId,
    PERSONAL_CONVERSATION_ID,
  )
  const items = Array.isArray(obj.items)
    ? obj.items
        .map(normalizeConversationSummary)
        .filter((item): item is ChatConversationSummary => item !== null)
    : []
  return { defaultConversationId, items }
}

export function sortConversations(items: ChatConversationSummary[]): ChatConversationSummary[] {
  return [...items].sort((left, right) => {
    const updatedCmp = right.updatedAt.localeCompare(left.updatedAt)
    if (updatedCmp !== 0) return updatedCmp
    const createdCmp = right.createdAt.localeCompare(left.createdAt)
    if (createdCmp !== 0) return createdCmp
    return left.conversationId.localeCompare(right.conversationId)
  })
}

export function upsertConversationSummary(
  items: ChatConversationSummary[],
  next: ChatConversationSummary,
): ChatConversationSummary[] {
  const filtered = items.filter((item) => item.conversationId !== next.conversationId)
  return sortConversations([next, ...filtered])
}

export function isProtectedDefaultConversation(
  conversationId: string,
  summary?: Pick<ChatConversationSummary, "isDefault"> | null,
): boolean {
  return conversationId === PERSONAL_CONVERSATION_ID || Boolean(summary?.isDefault)
}

export function isConversationArchivedError(error: unknown): boolean {
  if (!(error instanceof PersonaApiError) || error.status !== 409) return false
  if (error.message.trim().toLowerCase() === "conversation_archived") return true
  const payloadError =
    error.payload && typeof error.payload === "object" && "error" in error.payload
      ? (error.payload as { error?: unknown }).error
      : undefined
  return typeof payloadError === "string" && payloadError.trim().toLowerCase() === "conversation_archived"
}

export function isConversationNotFoundError(error: unknown): boolean {
  return (
    error instanceof PersonaApiError
    && error.status === 404
    && error.message.trim().toLowerCase() === "conversation_not_found"
  )
}

export function validateConversationTitle(rawTitle: string): { valid: true; title: string } | { valid: false; error: string } {
  const title = rawTitle.trim()
  if (!title) return { valid: false, error: "标题不能为空" }
  if ([...title].length > MAX_CONVERSATION_TITLE_LENGTH) {
    return { valid: false, error: `标题最多 ${MAX_CONVERSATION_TITLE_LENGTH} 字` }
  }
  if (/[\0\p{Cs}]/u.test(title)) {
    return { valid: false, error: "标题包含不支持的字符" }
  }
  return { valid: true, title }
}

export function resolveActiveConversationId(
  preferredId: string | null | undefined,
  conversations: ChatConversationSummary[],
  defaultConversationId: string = PERSONAL_CONVERSATION_ID,
  knownById?: Record<string, ChatConversationSummary>,
): string {
  const safeDefault = normalizePersonalConversationId(defaultConversationId, PERSONAL_CONVERSATION_ID)
  const rawCandidate = typeof preferredId === "string" ? preferredId.trim() : ""
  if (!isValidPersonalConversationId(rawCandidate)) return safeDefault
  const candidate = rawCandidate.toLowerCase()
  if (candidate === safeDefault || candidate === PERSONAL_CONVERSATION_ID) {
    return candidate
  }
  if (conversations.some((item) => item.conversationId === candidate)) {
    return candidate
  }
  if (knownById?.[candidate]) {
    return candidate
  }
  return safeDefault
}

export function buildChatConversationsPath(params: {
  includeArchived?: boolean
  limit?: number
  q?: string
} = {}): string {
  const query = new URLSearchParams()
  query.set("includeArchived", params.includeArchived ? "1" : "0")
  const limit = typeof params.limit === "number" && Number.isInteger(params.limit) && params.limit > 0
    ? Math.min(100, params.limit)
    : DEFAULT_CONVERSATIONS_LIMIT
  query.set("limit", String(limit))
  const trimmedQ = params.q?.trim()
  if (trimmedQ) {
    query.set("q", trimmedQ)
  }
  return `/api/chat/conversations?${query.toString()}`
}

export async function fetchChatConversations(options: {
  includeArchived?: boolean
  limit?: number
  q?: string
  signal?: AbortSignal
  fetcher?: ChatSyncFetcher
} = {}): Promise<ChatConversationsResponse> {
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildChatConversationsPath({
    includeArchived: options.includeArchived,
    limit: options.limit,
    q: options.q,
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizeConversationsResponse(raw)
}

export async function createChatConversation(options: {
  title?: string
  signal?: AbortSignal
  mutator?: ChatPostMutator
} = {}): Promise<ChatConversationSummary> {
  const mutator = options.mutator ?? postPersonaJson
  const trimmed = options.title?.trim()
  const body = trimmed ? { title: trimmed } : {}
  const raw = await mutator<{ conversation?: unknown }>("/api/chat/conversations", body, {
    signal: options.signal,
  })
  const normalized = normalizeConversationSummary(raw?.conversation)
  if (!normalized) {
    throw new PersonaApiError("invalid_conversation_response", 500)
  }
  return normalized
}

export async function updateChatConversation(
  conversationId: string,
  patch: { title?: string; archived?: boolean },
  options: { signal?: AbortSignal; mutator?: ChatPatchMutator } = {},
): Promise<ChatConversationSummary> {
  if (!isValidPersonalConversationId(conversationId)) {
    throw new PersonaApiError("invalid conversationId", 400)
  }
  const safeConversationId = conversationId.trim().toLowerCase()
  if (safeConversationId === PERSONAL_CONVERSATION_ID && patch.archived === true) {
    throw new PersonaApiError("default_conversation_protected", 400)
  }
  const mutator = options.mutator ?? patchPersonaJson
  const body: { title?: string; archived?: boolean } = {}
  if (patch.title !== undefined) {
    const validated = validateConversationTitle(patch.title)
    if (!validated.valid) {
      throw new PersonaApiError(validated.error, 400)
    }
    body.title = validated.title
  }
  if (patch.archived !== undefined) {
    body.archived = patch.archived
  }
  const path = `/api/chat/conversations/${encodeURIComponent(safeConversationId)}`
  const raw = await mutator<{ conversation?: unknown }>(path, body, { signal: options.signal })
  const normalized = normalizeConversationSummary(raw?.conversation)
  if (!normalized) {
    throw new PersonaApiError("invalid_conversation_response", 500)
  }
  return normalized
}

export async function archiveChatConversation(
  conversationId: string,
  options: { signal?: AbortSignal; deleter?: ChatDeleteMutator } = {},
): Promise<ArchiveConversationResponse> {
  if (!isValidPersonalConversationId(conversationId)) {
    throw new PersonaApiError("invalid conversationId", 400)
  }
  const safeConversationId = conversationId.trim().toLowerCase()
  if (safeConversationId === PERSONAL_CONVERSATION_ID) {
    throw new PersonaApiError("default_conversation_protected", 400)
  }
  const deleter = options.deleter ?? deletePersonaJson
  const path = `/api/chat/conversations/${encodeURIComponent(safeConversationId)}`
  const raw = await deleter<{ ok?: unknown; conversationId?: unknown; archivedAt?: unknown }>(
    path,
    undefined,
    { signal: options.signal },
  )
  return {
    ok: Boolean(raw?.ok ?? true),
    conversationId: normalizePersonalConversationId(raw?.conversationId, safeConversationId),
    archivedAt: typeof raw?.archivedAt === "string" && raw.archivedAt.trim()
      ? raw.archivedAt.trim()
      : new Date().toISOString(),
  }
}

export function injectedMemoryTierLabel(tier: InjectedMemoryTier): string {
  switch (tier) {
    case "profile":
      return "画像"
    case "topic":
      return "主题"
    case "timeline":
      return "时间线"
    case "conversation":
      return "对话"
    case "study":
      return "考研"
    case "workspace":
      return "工作台"
  }
}

export function normalizeInjectedMemories(raw: unknown): InjectedMemoryRef[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: InjectedMemoryRef[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const record = item as Record<string, unknown>
    const tier = record.tier
    if (!isInjectedMemoryTier(tier)) continue
    const id = readString(record.id).trim()
    const label = readString(record.label).trim()
    if (!id || !label) continue
    const dedupeKey = `${tier}:${id}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    out.push({ tier, id, label })
  }
  return out
}

export interface PostChatReceiptPayload {
  reply?: unknown
  eventId?: unknown
  sourceEventId?: unknown
  replyEventId?: unknown
  jobId?: unknown
  conversationJobId?: unknown
  conversationId?: unknown
  syncSeq?: unknown
  actions?: unknown
  injectedMemories?: unknown
}

/**
 * Builds a normalized local `SyncedChatTurn` directly from a `POST /api/chat`
 * (or desktop `/api/mobile/v1/chat`) response so `reply`, `actions`, and top-level
 * `injectedMemories` render immediately without waiting for `GET /api/chat/sync`.
 */
export function buildTurnFromPostChatResponse(
  data: PostChatReceiptPayload,
  context: {
    conversationId: string
    clientRequestId: string
    optimisticJobId: string
    userText: string
    origin: ChatTurnOrigin
    createdAt: string
    updatedAt?: string
    normalizeActions?: typeof normalizeChatActions
  },
): SyncedChatTurn | null {
  const reply = typeof data?.reply === "string" ? data.reply : ""
  if (!reply.trim()) return null

  const jobId = readString(data.jobId).trim()
    || readString(data.conversationJobId).trim()
    || context.optimisticJobId
  const sourceEventId = readString(data.sourceEventId).trim()
    || readString(data.eventId).trim()
    || jobId
  const replyEventId = typeof data.replyEventId === "string" && data.replyEventId.trim()
    ? data.replyEventId.trim()
    : null
  const syncSeq = readSafeNonNegativeInt(data.syncSeq, 0)
  const actions = (context.normalizeActions ?? normalizeChatActions)(data.actions, sourceEventId)
  const injectedMemories = normalizeInjectedMemories(data.injectedMemories)
  const conversationId = normalizePersonalConversationId(
    data.conversationId,
    normalizePersonalConversationId(context.conversationId, PERSONAL_CONVERSATION_ID),
  )

  return {
    jobId,
    sourceEventId,
    replyEventId,
    clientRequestId: context.clientRequestId,
    syncSeq,
    createdAt: context.createdAt,
    updatedAt: context.updatedAt ?? new Date().toISOString(),
    conversationId,
    status: "succeeded",
    origin: context.origin,
    userText: context.userText,
    replyText: reply,
    errorMessage: null,
    actions,
    ...(injectedMemories.length > 0 ? { injectedMemories } : {}),
  }
}

export function normalizeSyncedTurn(raw: unknown): SyncedChatTurn | null {
  if (!raw || typeof raw !== "object") return null
  const record = raw as Record<string, unknown>
  const jobId = readString(record.jobId).trim()
  const sourceEventId = readString(record.sourceEventId).trim()
  const userText = readString(record.userText)
  if (!jobId || !sourceEventId || !userText.trim()) return null

  const replyEventId = typeof record.replyEventId === "string" && record.replyEventId.trim()
    ? record.replyEventId.trim()
    : null
  const clientRequestId = typeof record.clientRequestId === "string" && record.clientRequestId.trim()
    ? record.clientRequestId.trim()
    : null
  const replyText = typeof record.replyText === "string" ? record.replyText : null
  const errorMessage = typeof record.errorMessage === "string" && record.errorMessage.trim()
    ? record.errorMessage.trim()
    : null
  const injectedMemories = normalizeInjectedMemories(record.injectedMemories)

  return {
    jobId,
    sourceEventId,
    replyEventId,
    clientRequestId,
    syncSeq: readSafeNonNegativeInt(record.syncSeq, 0),
    createdAt: readString(record.createdAt).trim() || new Date().toISOString(),
    updatedAt: readString(record.updatedAt).trim() || readString(record.createdAt).trim() || new Date().toISOString(),
    conversationId: normalizePersonalConversationId(record.conversationId, PERSONAL_CONVERSATION_ID),
    status: normalizeStatus(record.status),
    origin: normalizeOrigin(record.origin),
    userText,
    replyText,
    errorMessage,
    actions: normalizeChatActions(record.actions, sourceEventId),
    ...(injectedMemories.length > 0 ? { injectedMemories } : {}),
  }
}

export function normalizeInitialSyncPage(raw: unknown): ChatSyncInitialPage {
  if (!raw || typeof raw !== "object") {
    return { turns: [], latestSyncSeq: 0, hasMoreBefore: false, nextBeforeCursor: null }
  }
  const obj = raw as Record<string, unknown>
  const turns = Array.isArray(obj.turns)
    ? obj.turns.map(normalizeSyncedTurn).filter((turn): turn is SyncedChatTurn => turn !== null)
    : []
  const nextBeforeCursor = typeof obj.nextBeforeCursor === "string" && obj.nextBeforeCursor.trim()
    ? obj.nextBeforeCursor.trim()
    : null
  return {
    turns,
    latestSyncSeq: readSafeNonNegativeInt(obj.latestSyncSeq, 0),
    hasMoreBefore: Boolean(obj.hasMoreBefore) && Boolean(nextBeforeCursor),
    nextBeforeCursor,
  }
}

export function normalizeDeltaSyncPage(raw: unknown, fallbackAfterSeq = 0): ChatSyncDeltaPage {
  if (!raw || typeof raw !== "object") {
    return { turns: [], latestSyncSeq: fallbackAfterSeq, hasMoreAfter: false, nextAfterSeq: fallbackAfterSeq }
  }
  const obj = raw as Record<string, unknown>
  const turns = Array.isArray(obj.turns)
    ? obj.turns.map(normalizeSyncedTurn).filter((turn): turn is SyncedChatTurn => turn !== null)
    : []
  const latestSyncSeq = readSafeNonNegativeInt(obj.latestSyncSeq, fallbackAfterSeq)
  const nextAfterSeq = readSafeNonNegativeInt(obj.nextAfterSeq, latestSyncSeq)
  return {
    turns,
    latestSyncSeq,
    hasMoreAfter: Boolean(obj.hasMoreAfter),
    nextAfterSeq,
  }
}

export function buildChatSyncPath(params: {
  conversationId?: string
  limit?: number
  before?: string
  afterSeq?: number
}): string {
  const query = new URLSearchParams()
  query.set("conversationId", normalizePersonalConversationId(params.conversationId, PERSONAL_CONVERSATION_ID))
  if (typeof params.limit === "number" && Number.isInteger(params.limit) && params.limit > 0) {
    query.set("limit", String(Math.min(100, params.limit)))
  }
  if (params.before) {
    query.set("before", params.before)
  } else if (typeof params.afterSeq === "number" && Number.isSafeInteger(params.afterSeq) && params.afterSeq >= 0) {
    query.set("afterSeq", String(params.afterSeq))
  }
  return `/api/chat/sync?${query.toString()}`
}

export async function fetchChatSyncInitial(options: {
  conversationId?: string
  limit?: number
  before?: string
  signal?: AbortSignal
  fetcher?: ChatSyncFetcher
} = {}): Promise<ChatSyncInitialPage> {
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildChatSyncPath({
    conversationId: options.conversationId ?? PERSONAL_CONVERSATION_ID,
    limit: options.limit ?? DEFAULT_CHAT_SYNC_LIMIT,
    ...(options.before ? { before: options.before } : {}),
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizeInitialSyncPage(raw)
}

export async function fetchChatSyncDelta(options: {
  conversationId?: string
  afterSeq: number
  limit?: number
  signal?: AbortSignal
  fetcher?: ChatSyncFetcher
}): Promise<ChatSyncDeltaPage> {
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildChatSyncPath({
    conversationId: options.conversationId ?? PERSONAL_CONVERSATION_ID,
    limit: options.limit ?? 50,
    afterSeq: options.afterSeq,
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizeDeltaSyncPage(raw, options.afterSeq)
}

/**
 * Loops `GET /api/chat/sync?conversationId=...&afterSeq=...` across all pages while
 * `hasMoreAfter === true` using `nextAfterSeq`, and ONLY returns the advanced
 * `latestSyncSeq` after every delta page has been drained so no intermediate events
 * can ever be skipped.
 */
export async function fetchAllChatSyncDeltas(options: {
  conversationId?: string
  afterSeq: number
  limit?: number
  signal?: AbortSignal
  fetcher?: ChatSyncFetcher
}): Promise<{ turns: SyncedChatTurn[]; latestSyncSeq: number; pagesFetched: number }> {
  let cursor = options.afterSeq
  const collected: SyncedChatTurn[] = []
  let pagesFetched = 0

  while (pagesFetched < MAX_CHAT_DELTA_PAGES) {
    const page = await fetchChatSyncDelta({
      conversationId: options.conversationId ?? PERSONAL_CONVERSATION_ID,
      afterSeq: cursor,
      limit: options.limit ?? 50,
      signal: options.signal,
      fetcher: options.fetcher,
    })
    pagesFetched += 1
    if (page.turns.length > 0) {
      collected.push(...page.turns)
    }
    if (!page.hasMoreAfter) {
      return {
        turns: collected,
        latestSyncSeq: Math.max(options.afterSeq, page.latestSyncSeq),
        pagesFetched,
      }
    }
    if (page.nextAfterSeq <= cursor) {
      // Defensive guard against a non-advancing cursor: do NOT advance watermark past cursor.
      return { turns: collected, latestSyncSeq: cursor, pagesFetched }
    }
    cursor = page.nextAfterSeq
  }

  return { turns: collected, latestSyncSeq: cursor, pagesFetched }
}

export function createEmptyConversationSyncState(conversationId: string): ConversationSyncState {
  return {
    conversationId,
    turns: [],
    localAlerts: [],
    latestSyncSeq: 0,
    hasMoreBefore: false,
    nextBeforeCursor: null,
    hydrated: false,
    historyLoading: false,
    loadingOlder: false,
    syncStatus: "syncing",
    syncError: "",
  }
}

export function getOrCreateConversationSyncState(
  stateMap: Record<string, ConversationSyncState>,
  conversationId: string,
): ConversationSyncState {
  return stateMap[conversationId] ?? createEmptyConversationSyncState(conversationId)
}

/**
 * Applies a first-screen `GET /api/chat/sync` response to a single conversation's isolated state.
 */
export function applyInitialSyncPage(
  state: ConversationSyncState,
  page: ChatSyncInitialPage,
): ConversationSyncState {
  return {
    ...state,
    turns: mergeSyncedTurns(state.turns, page.turns),
    latestSyncSeq: state.hydrated ? Math.max(state.latestSyncSeq, page.latestSyncSeq) : page.latestSyncSeq,
    hasMoreBefore: page.hasMoreBefore,
    nextBeforeCursor: page.nextBeforeCursor,
    hydrated: true,
    historyLoading: false,
    syncStatus: "synced",
    syncError: "",
  }
}

/**
 * Applies an older-history `GET /api/chat/sync?before=...` response.
 * STRICT WATERMARK RULE: Never advances or overwrites `state.latestSyncSeq`.
 */
export function applyOlderSyncPage(
  state: ConversationSyncState,
  page: ChatSyncInitialPage,
): ConversationSyncState {
  return {
    ...state,
    turns: page.turns.length > 0 ? mergeSyncedTurns(state.turns, page.turns) : state.turns,
    // Strictly preserve latestSyncSeq from initial/afterSeq sync only.
    latestSyncSeq: state.latestSyncSeq,
    hasMoreBefore: page.hasMoreBefore,
    nextBeforeCursor: page.nextBeforeCursor,
    loadingOlder: false,
  }
}

/**
 * Applies a completed `fetchAllChatSyncDeltas` result (all pages drained with `hasMoreAfter=false`).
 */
export function applyDeltaSyncResult(
  state: ConversationSyncState,
  result: { turns: SyncedChatTurn[]; latestSyncSeq: number },
): ConversationSyncState {
  return {
    ...state,
    turns: result.turns.length > 0 ? mergeSyncedTurns(state.turns, result.turns) : state.turns,
    latestSyncSeq: Math.max(state.latestSyncSeq, result.latestSyncSeq),
    hydrated: true,
    syncStatus: "synced",
    syncError: "",
  }
}

/**
 * Reconciles a local `POST /api/chat` response turn into the conversation's turn list.
 * STRICT WATERMARK RULE: Never advances `state.latestSyncSeq` from a single send receipt.
 */
export function applyLocalSendReceipt(
  state: ConversationSyncState,
  turn: SyncedChatTurn,
): ConversationSyncState {
  return {
    ...state,
    turns: mergeSyncedTurns(state.turns, [turn]),
    latestSyncSeq: state.latestSyncSeq,
  }
}

export function removeOptimisticTurn(
  state: ConversationSyncState,
  clientRequestId: string,
): ConversationSyncState {
  return {
    ...state,
    turns: state.turns.filter(
      (turn) => !(turn.optimistic && turn.clientRequestId === clientRequestId),
    ),
  }
}

function compareTurnsChronologically(left: SyncedChatTurn, right: SyncedChatTurn): number {
  const timeCmp = left.createdAt.localeCompare(right.createdAt)
  if (timeCmp !== 0) return timeCmp
  return left.jobId.localeCompare(right.jobId)
}

function shouldReplaceTurn(current: SyncedChatTurn, incoming: SyncedChatTurn): boolean {
  if (current.optimistic && !incoming.optimistic) return true
  if (!current.optimistic && incoming.optimistic) return false
  if (incoming.syncSeq > current.syncSeq) return true
  if (incoming.syncSeq < current.syncSeq) return false
  // Equal syncSeq: prefer the richer / more resolved snapshot.
  if (!current.replyText && incoming.replyText) return true
  if ((!current.injectedMemories || current.injectedMemories.length === 0) && incoming.injectedMemories && incoming.injectedMemories.length > 0) return true
  if (current.status !== incoming.status && incoming.status === "succeeded") return true
  if (incoming.updatedAt > current.updatedAt) return true
  return false
}

/**
 * Merges synced turns strictly by `jobId` (and reconciles optimistic turns by
 * `clientRequestId` / `sourceEventId`), always retaining the higher `syncSeq`
 * version for the same `jobId` without text-matching or 50-item truncation.
 */
export function mergeSyncedTurns(
  existing: SyncedChatTurn[],
  incoming: SyncedChatTurn[],
): SyncedChatTurn[] {
  const byJobId = new Map<string, SyncedChatTurn>()

  for (const turn of existing) {
    byJobId.set(turn.jobId, turn)
  }

  for (const next of incoming) {
    // Reconcile an optimistic local placeholder whose clientRequestId or sourceEventId matches.
    if (!next.optimistic) {
      for (const [existingJobId, candidate] of byJobId.entries()) {
        if (existingJobId === next.jobId) continue
        const matchesRequest = Boolean(
          next.clientRequestId && candidate.clientRequestId && next.clientRequestId === candidate.clientRequestId,
        )
        const matchesSource = Boolean(
          next.sourceEventId && candidate.sourceEventId && next.sourceEventId === candidate.sourceEventId,
        )
        if ((candidate.optimistic && matchesRequest) || matchesSource) {
          byJobId.delete(existingJobId)
        }
      }
    }

    const prev = byJobId.get(next.jobId)
    if (!prev || shouldReplaceTurn(prev, next)) {
      byJobId.set(next.jobId, next)
    }
  }

  return Array.from(byJobId.values()).sort(compareTurnsChronologically)
}

export function patchTurnActionStatus(
  turns: SyncedChatTurn[],
  actionId: string,
  status: ChatActionStatus,
  result?: ChatActionResult,
  meta?: { undone?: boolean; canUndo?: boolean },
): SyncedChatTurn[] {
  let changed = false
  const nextTurns = turns.map((turn) => {
    if (!turn.actions.some((action) => action.actionId === actionId)) return turn
    changed = true
    return {
      ...turn,
      actions: turn.actions.map((action) =>
        action.actionId === actionId
          ? {
              ...action,
              status,
              canConfirm: status === "pending" ? action.canConfirm : false,
              canDismiss: status === "pending" ? action.canDismiss : false,
              ...(meta?.undone !== undefined ? { undone: meta.undone } : {}),
              ...(meta?.canUndo !== undefined
                ? { canUndo: meta.canUndo }
                : status !== "confirmed"
                  ? { canUndo: false }
                  : {}),
              ...(result ? { result } : {}),
            }
          : action,
      ),
    }
  })
  return changed ? nextTurns : turns
}

export function formatOriginBadge(origin?: ChatTurnOrigin | null): string | null {
  if (!origin) return null
  const channel = origin.channel.trim().toLowerCase()
  const label = origin.label.trim().toLowerCase()
  const isDesktopLabel = label.includes("windows") || label.includes("desktop")
  const isMobileLabel = label.includes("android") || label.includes("mobile") || label.includes("ios") || label.includes("phone")

  if (channel === "web" && !isMobileLabel && !isDesktopLabel) {
    return null
  }
  if (channel === "desktop" || isDesktopLabel) {
    return "桌面"
  }
  if (channel === "mobile" || isMobileLabel) {
    return "手机"
  }
  if (channel === "telegram" || label.includes("telegram")) {
    return "Telegram"
  }
  return origin.label || origin.channel
}

export function formatChatTime(value = new Date().toISOString()): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? "刚刚"
    : date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })
}

export function turnsToChatMessages(
  turns: SyncedChatTurn[],
  localAlerts: ChatMessage[] = [],
): ChatMessage[] {
  const result: ChatMessage[] = []
  for (const turn of turns) {
    const originBadge = formatOriginBadge(turn.origin)
    result.push({
      id: `${turn.jobId}-user`,
      jobId: turn.jobId,
      sourceEventId: turn.sourceEventId,
      clientRequestId: turn.clientRequestId,
      syncSeq: turn.syncSeq,
      role: "user",
      text: turn.userText,
      time: formatChatTime(turn.createdAt),
      originBadge,
    })

    if (turn.replyText && turn.replyText.trim()) {
      result.push({
        id: `${turn.jobId}-assistant`,
        jobId: turn.jobId,
        sourceEventId: turn.sourceEventId,
        clientRequestId: turn.clientRequestId,
        syncSeq: turn.syncSeq,
        role: "assistant",
        text: turn.replyText,
        time: formatChatTime(turn.updatedAt || turn.createdAt),
        originBadge,
        ...(turn.actions.length > 0 ? { actions: turn.actions } : {}),
        ...(turn.injectedMemories && turn.injectedMemories.length > 0
          ? { injectedMemories: turn.injectedMemories }
          : {}),
      })
    } else if (turn.status === "failed") {
      result.push({
        id: `${turn.jobId}-assistant`,
        jobId: turn.jobId,
        sourceEventId: turn.sourceEventId,
        clientRequestId: turn.clientRequestId,
        syncSeq: turn.syncSeq,
        role: "assistant",
        text: turn.errorMessage || "消息处理失败",
        time: formatChatTime(turn.updatedAt || turn.createdAt),
        error: true,
        originBadge,
      })
    } else if (!turn.optimistic && (turn.status === "queued" || turn.status === "running")) {
      result.push({
        id: `${turn.jobId}-assistant`,
        jobId: turn.jobId,
        sourceEventId: turn.sourceEventId,
        clientRequestId: turn.clientRequestId,
        syncSeq: turn.syncSeq,
        role: "assistant",
        text: "正在处理…",
        time: formatChatTime(turn.updatedAt || turn.createdAt),
        pending: true,
        originBadge,
      })
    }
  }

  return localAlerts.length > 0 ? [...result, ...localAlerts] : result
}
