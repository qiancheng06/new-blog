import {
  jobSyncSequence, latestPersonalSequence, readPersonalTurns, validHistoryAnchor, type HistoryCursor,
} from "../domain/conversation-job/personal.js"
import { readableReferences } from "../domain/memory/store.js"
import { PERSONAL_CHAT } from "../domain/event/types.js"
import { isPersonalChat } from "../domain/event/store.js"
import { requireChatConversation } from "./chat-conversations.js"
import { queryOne, withImmediateTransaction } from "../infra/db/pool.js"
import { expirePendingChatActions, listChatActions, syncedActionsByReply } from "./chat-actions.js"

export class ChatSyncValidationError extends Error {}

function encodeCursor({ time, id, fence }: HistoryCursor) {
  return Buffer.from(JSON.stringify([time, id, fence])).toString("base64url")
}

function decodeCursor(value: string): HistoryCursor {
  if (value.length <= 1024) {
    try {
      const [time, id, fence] = JSON.parse(Buffer.from(value, "base64url").toString())
      const cursor = { time, id, fence }
      if (typeof time === "string" && typeof id === "string" && Number.isSafeInteger(fence) && fence > 0 &&
          encodeCursor(cursor) === value) return cursor
    } catch { /* Malformed or non-canonical cursor. */ }
  }
  throw new ChatSyncValidationError()
}

function numberParameter(value: string) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new ChatSyncValidationError()
  return Number(value)
}

export function syncChat(params: URLSearchParams, deviceId: string | null = null) {
  for (const key of params.keys()) {
    if (!["conversationId", "limit", "before", "afterSeq"].includes(key) || params.getAll(key).length !== 1) {
      throw new ChatSyncValidationError()
    }
  }
  const limit = numberParameter(params.get("limit") ?? "30")
  const before = params.has("before") ? decodeCursor(params.get("before")!) : undefined
  const afterSeq = params.has("afterSeq") ? numberParameter(params.get("afterSeq")!) : undefined
  const raw = params.get("conversationId") ?? PERSONAL_CHAT
  if (limit < 1 || limit > 100 || (before && afterSeq !== undefined) ||
      !isPersonalChat(raw)) throw new ChatSyncValidationError()
  const conversationId = raw.toLowerCase()

  return withImmediateTransaction(() => {
    requireChatConversation(conversationId)
    expirePendingChatActions()
    const latestSyncSeq = latestPersonalSequence(conversationId)
    if (before && (before.fence > latestSyncSeq || !validHistoryAnchor(conversationId, before))) throw new ChatSyncValidationError()
    const rows = readPersonalTurns(conversationId, limit + 1, before, afterSeq)
    const more = rows.length > limit
    if (more) rows.pop()
    const cards = syncedActionsByReply(rows.flatMap(row => row.replyEventId ? [row.replyEventId] : []), deviceId)
    const turns = rows.map(({ deviceId: owner, mobile, status, injected, ...row }) => ({
      ...row,
      injectedMemories: row.replyEventId && injected ? readableReferences(injected) : [],
      conversationId,
      status: status === "pending" ? "queued" : status,
      origin: mobile
        ? { channel: "mobile", label: mobile, ...(owner ? { deviceId: owner } : {}) }
        : { channel: "web", label: "Workspace" },
      errorMessage: status === "failed" ? "processing failed" : null,
      actions: row.replyEventId ? cards.get(row.replyEventId) ?? [] : [],
    }))
    if (afterSeq !== undefined) {
      return { turns, latestSyncSeq, hasMoreAfter: more, nextAfterSeq: more ? turns.at(-1)!.syncSeq : latestSyncSeq }
    }
    turns.reverse()
    const nextBeforeCursor = more ? encodeCursor({
      time: turns[0].createdAt, id: turns[0].jobId, fence: before?.fence ?? latestSyncSeq,
    }) : null
    return { turns, latestSyncSeq, hasMoreBefore: more, nextBeforeCursor }
  })
}

// Replays can observe a card resolved after the original reply.
export function chatReceipt(jobId: string, sourceEventId: string, replyEventId: string | null, deviceId?: string) {
  return withImmediateTransaction(() => {
    expirePendingChatActions()
    return {
      jobId, sourceEventId, replyEventId, syncSeq: jobSyncSequence(jobId),
      injectedMemories: replyEventId ? readableReferences(queryOne<{ refs: string }>(
        "SELECT injected_memories AS refs FROM conversation_jobs WHERE id=? AND source_event_id=? AND reply_event_id=?",
        [jobId, sourceEventId, replyEventId])?.refs ?? "[]") : [],
      actions: replyEventId ? listChatActions(replyEventId, deviceId) : [],
    }
  })
}
