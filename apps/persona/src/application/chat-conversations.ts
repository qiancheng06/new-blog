import { randomUUID } from "node:crypto"
import { conversationSummaries } from "../domain/conversation-job/personal.js"
import { insertEvent } from "../domain/event/store.js"
import { PERSONAL_CHAT } from "../domain/event/types.js"
import { queryOne, run, withImmediateTransaction } from "../infra/db/pool.js"

export class ChatConversationError extends Error {
  constructor(public status: 400 | 404 | 409, code = "invalid_conversation_parameters") {
    super(code)
  }
}

export function requireChatConversation(id: string, sending = false) {
  const row = queryOne<{ title: string; title_source: string; archived_at: string | null }>(
    "SELECT title, title_source, archived_at FROM chat_conversations WHERE id = ?", [id])
  if (!row) throw new ChatConversationError(404, "conversation_not_found")
  if (sending && row.archived_at) throw new ChatConversationError(409, "conversation_archived")
  return row
}

export function listChatConversations(params: URLSearchParams) {
  for (const key of params.keys()) {
    if (!["includeArchived", "limit", "q"].includes(key) || params.getAll(key).length !== 1) {
      throw new ChatConversationError(400)
    }
  }
  const archived = params.get("includeArchived") ?? "0"
  const limit = params.get("limit") ?? "50"
  if (!["0", "1"].includes(archived) || !/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100) {
    throw new ChatConversationError(400)
  }
  return {
    defaultConversationId: PERSONAL_CHAT,
    items: conversationSummaries({ includeArchived: archived === "1", limit: Number(limit), q: params.get("q")?.trim() }),
  }
}

function readTitle(value: unknown) {
  if (typeof value !== "string") throw new ChatConversationError(400)
  const title = value.trim()
  if ([...title].length > 60 || /[\0\p{Cs}]/u.test(title)) throw new ChatConversationError(400)
  return title
}

// Reserve a gap in the same AUTOINCREMENT sequence as the turn triggers.
// No synthetic job is needed. A rollback also rolls back the reservation.
function recordChange(id: string, created: boolean, changes: { title?: string; archived?: boolean }) {
  const timestamp = new Date().toISOString()
  insertEvent({
    source: "web", type: created ? "chat_conversation_created" : "chat_conversation_updated",
    payload: { conversation_id: id, ...changes }, timestamp,
    metadata: { purpose: "chat_conversation", visibility: "private" },
  })
  const { seq } = queryOne<{ seq: number }>(
    "UPDATE sqlite_sequence SET seq = seq + 1 WHERE name = 'chat_turn_sync' RETURNING seq")!
  return { timestamp, seq }
}

function summary(id: string) {
  return conversationSummaries({ id, includeArchived: true, limit: 1 })[0]
}

export function createChatConversation(body: Record<string, unknown>) {
  if (Object.keys(body).some(key => key !== "title")) throw new ChatConversationError(400)
  const title = body.title === undefined ? "" : readTitle(body.title)
  return withImmediateTransaction(() => {
    const id = "personal:" + randomUUID()
    const { timestamp, seq } = recordChange(id, true, title ? { title } : {})
    run(`INSERT INTO chat_conversations(id, title, title_source, created_at, updated_at, sync_seq)
      VALUES (?, ?, ?, ?, ?, ?)`, [id, title || "新对话", title ? "manual" : "default", timestamp, timestamp, seq])
    return summary(id)
  })
}

export function changeChatConversation(id: string, body: Record<string, unknown>) {
  const keys = Object.keys(body)
  if (!keys.length || keys.some(key => key !== "title" && key !== "archived")) throw new ChatConversationError(400)
  const title = body.title === undefined ? undefined : readTitle(body.title)
  const archived = body.archived
  if (title === "" || (archived !== undefined && typeof archived !== "boolean")) throw new ChatConversationError(400)
  if (id === PERSONAL_CHAT && archived) throw new ChatConversationError(400, "default_conversation_protected")
  return withImmediateTransaction(() => {
    const current = requireChatConversation(id)
    if ((title !== undefined && (title !== current.title || current.title_source !== "manual")) ||
        (archived !== undefined && archived !== Boolean(current.archived_at))) {
      const { timestamp, seq } = recordChange(id, false, { title, archived })
      const archivedAt = archived === false ? null : current.archived_at ?? (archived ? timestamp : null)
      run(`UPDATE chat_conversations SET title = ?, title_source = ?, archived_at = ?, updated_at = ?, sync_seq = ?
        WHERE id = ?`, [title ?? current.title, title ? "manual" : current.title_source, archivedAt, timestamp, seq, id])
    }
    return summary(id)
  })
}
