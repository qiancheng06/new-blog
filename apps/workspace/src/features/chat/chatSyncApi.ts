import { getPersonaJson } from "../../shared/api/personaApi"
import { normalizeChatActions, type ChatActionItem, type ChatActionStatus } from "./chatActionsApi"
import { PERSONAL_CONVERSATION_ID } from "./conversationId"

export const DEFAULT_CHAT_SYNC_LIMIT = 30
export const MAX_CHAT_DELTA_PAGES = 20

export type ChatTurnStatus = "queued" | "running" | "succeeded" | "failed"

export interface ChatTurnOrigin {
  channel: string
  label: string
  deviceId?: string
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
}

export type ChatSyncFetcher = <T>(path: string, init?: RequestInit) => Promise<T>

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

  return {
    jobId,
    sourceEventId,
    replyEventId,
    clientRequestId,
    syncSeq: readSafeNonNegativeInt(record.syncSeq, 0),
    createdAt: readString(record.createdAt).trim() || new Date().toISOString(),
    updatedAt: readString(record.updatedAt).trim() || readString(record.createdAt).trim() || new Date().toISOString(),
    conversationId: readString(record.conversationId).trim() || PERSONAL_CONVERSATION_ID,
    status: normalizeStatus(record.status),
    origin: normalizeOrigin(record.origin),
    userText,
    replyText,
    errorMessage,
    actions: normalizeChatActions(record.actions, sourceEventId),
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
  query.set("conversationId", params.conversationId ?? PERSONAL_CONVERSATION_ID)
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
  limit?: number
  before?: string
  signal?: AbortSignal
  fetcher?: ChatSyncFetcher
} = {}): Promise<ChatSyncInitialPage> {
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildChatSyncPath({
    conversationId: PERSONAL_CONVERSATION_ID,
    limit: options.limit ?? DEFAULT_CHAT_SYNC_LIMIT,
    ...(options.before ? { before: options.before } : {}),
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizeInitialSyncPage(raw)
}

export async function fetchChatSyncDelta(options: {
  afterSeq: number
  limit?: number
  signal?: AbortSignal
  fetcher?: ChatSyncFetcher
}): Promise<ChatSyncDeltaPage> {
  const fetcher = options.fetcher ?? getPersonaJson
  const path = buildChatSyncPath({
    conversationId: PERSONAL_CONVERSATION_ID,
    limit: options.limit ?? 50,
    afterSeq: options.afterSeq,
  })
  const raw = await fetcher<unknown>(path, { signal: options.signal })
  return normalizeDeltaSyncPage(raw, options.afterSeq)
}

/**
 * Loops `GET /api/chat/sync?afterSeq=...` across all pages while `hasMoreAfter === true`
 * using `nextAfterSeq`, and ONLY returns the advanced `latestSyncSeq` after every delta
 * page has been drained so no intermediate events can ever be skipped.
 */
export async function fetchAllChatSyncDeltas(options: {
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
            }
          : action,
      ),
    }
  })
  return changed ? nextTurns : turns
}

export function formatOriginBadge(origin?: ChatTurnOrigin | null): string | null {
  if (!origin) return null
  const channel = origin.channel.toLowerCase()
  const label = origin.label.toLowerCase()
  if (channel === "web" && !label.includes("android") && !label.includes("mobile")) {
    return null
  }
  if (channel === "mobile" || label.includes("android") || label.includes("mobile")) {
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
