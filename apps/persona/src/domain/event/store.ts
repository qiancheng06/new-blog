import { randomUUID } from "crypto"
import { query, queryOne, run } from "../../infra/db/pool.js"
import { PERSONAL_CHAT, type Event } from "./types.js"
import { isUserReadable, parseObject } from "./feed.js"

export interface EventRow {
  id: string
  source: string
  type: string
  payload: string
  timestamp: string
  metadata: string
  created_at: string
}

export interface EventInsertResult {
  event: EventRow
  inserted: boolean
}

export class EventIdentityConflictError extends Error {}

export function insertEvent(event: Event): EventRow {
  const id = event.id || randomUUID()
  run(
    `INSERT INTO events (id, source, type, payload, "timestamp", metadata)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, event.source, event.type, JSON.stringify(event.payload), event.timestamp, JSON.stringify(event.metadata)]
  )
  return queryOne<EventRow>("SELECT * FROM events WHERE id = ?", [id])!
}

export function insertEventOnce(event: Event): EventInsertResult {
  const id = event.id || randomUUID()
  const payload = JSON.stringify(event.payload)
  const metadata = JSON.stringify(event.metadata)
  const existingExternalEvent = findExistingExternalEvent(event)
  if (existingExternalEvent) {
    assertIdentityContent(existingExternalEvent, event)
    return { event: existingExternalEvent, inserted: false }
  }
  const result = run(
    `INSERT INTO events (id, source, type, payload, "timestamp", metadata)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
    [id, event.source, event.type, payload, event.timestamp, metadata],
  )
  const saved = queryOne<EventRow>("SELECT * FROM events WHERE id = ?", [id])
  if (!saved) throw new Error("event insert did not produce a stored row")
  if (result.changes === 0) assertIdentityContent(saved, event)
  return { event: saved, inserted: result.changes === 1 }
}

export function getRecentEvents(limit = 50, offset = 0): EventRow[] {
  return query<EventRow>(
    `SELECT * FROM events ORDER BY "timestamp" DESC LIMIT ? OFFSET ?`,
    [limit, offset]
  )
}

const conversationUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isWebConversationId(id: string): boolean {
  return /^(workspace|mobile):/i.test(id) && conversationUuid.test(id.slice(id.indexOf(":") + 1))
}

export function isPersonalChat(id: unknown): id is `personal:${string}` {
  return id === PERSONAL_CHAT || (typeof id === "string" && id.startsWith("personal:") &&
    conversationUuid.test(id.slice("personal:".length)))
}

export function getEventConversationId(event: EventRow): string | undefined {
  if (event.source === "web") {
    const metadata = parseObject(event.metadata)
    if (event.type !== "message" || !isUserReadable(metadata)) return undefined
    if (isPersonalChat(metadata?.chat_scope)) return metadata.chat_scope
    const id = readMetadataConversationId(event.metadata)
    if (id === PERSONAL_CHAT) return id
    return id && isWebConversationId(id) ? id.toLowerCase() : undefined
  }
  if (event.source !== "telegram") return undefined
  try {
    const { chat_id } = JSON.parse(event.payload)
    return Number.isSafeInteger(chat_id) ? `telegram:${chat_id}` : undefined
  } catch {
    return undefined
  }
}

// Both the history API and prompt builder scope each turn by its input Event.
// Replies do not carry conversation IDs, and Telegram uses payload.chat_id.
export function conversationInputFilter(conversationId: string, legacyThroughEventId?: string) {
  if (conversationId.startsWith("telegram:")) {
    return {
      sql: `input.source = 'telegram' AND CASE WHEN json_valid(input.payload) THEN
        json_type(input.payload, '$.chat_id') = 'integer'
        AND CAST(json_extract(input.payload, '$.chat_id') AS TEXT) = ? END`,
      params: [conversationId.slice("telegram:".length)],
    }
  }
  const legacy = legacyThroughEventId && conversationId.startsWith("workspace:")
    ? `OR (json_type(input.metadata, '$.conversation_id') IS NULL
       AND json_extract(input.payload, '$.page') IS NOT 'android'
       AND input.rowid <= (SELECT rowid FROM events WHERE id = ?))`
    : ""
  return {
    sql: `input.source = 'web' AND CASE WHEN json_valid(input.metadata) AND json_valid(input.payload) THEN
      json_type(input.metadata) = 'object'
      AND (json_extract(input.metadata, '$.conversation_id') = ? COLLATE NOCASE ${legacy}) END`,
    params: legacy ? [conversationId, legacyThroughEventId] : [conversationId],
  }
}

function visibleEvent(alias: "input" | "event"): string {
  return `CASE WHEN json_valid(${alias}.metadata) AND json_valid(${alias}.payload) THEN
    json_type(${alias}.metadata) = 'object'
    AND (json_type(${alias}.metadata, '$.visibility') IS NULL
      OR json_extract(${alias}.metadata, '$.visibility') = 'user') END`
}

export function getEventsForConversation(
  conversationId: string,
  limit = 50,
  beforeEventId?: string,
  legacyThroughEventId?: string,
): EventRow[] {
  const scope = conversationInputFilter(conversationId, legacyThroughEventId)
  // The next input can be persisted while the previous turn is still running.
  // Order by the input even if its reply arrives later.
  const beforeClause = beforeEventId ? "AND input.rowid < (SELECT rowid FROM events WHERE id = ?)" : ""
  // Rebuilding a pre-sync mobile session must not import the same device's
  // later turns from independent personal conversations.
  const mobileHistory = conversationId.startsWith("mobile:")
    ? `AND CASE WHEN json_valid(input.metadata) THEN
        coalesce(json_extract(input.metadata, '$.chat_scope'), '${PERSONAL_CHAT}') = '${PERSONAL_CHAT}' END`
    : ""
  const eventLimit = normalizeEventLimit(limit)
  return query<EventRow>(
    `WITH inputs AS (
       SELECT input.id, input.rowid AS position
       FROM events AS input
       WHERE input.type = 'message' AND ${scope.sql}
         AND ${visibleEvent("input")} ${beforeClause} ${mobileHistory}
       ORDER BY input.rowid DESC LIMIT ?
     )
     SELECT event.*
     FROM inputs
     LEFT JOIN events AS reply ON reply.source = 'system' AND reply.type = 'companion_reply'
       AND json_valid(reply.payload)
       AND CAST(json_extract(reply.payload, '$.in_reply_to') AS TEXT) = inputs.id
     JOIN events AS event ON event.id IN (inputs.id, reply.id)
     WHERE ${visibleEvent("event")}
     ORDER BY inputs.position DESC, event.rowid DESC LIMIT ?`,
    [
      ...scope.params,
      ...(beforeEventId ? [beforeEventId] : []),
      eventLimit,
      eventLimit,
    ],
  )
}

export function getEventById(id: string): EventRow | null {
  return queryOne<EventRow>("SELECT * FROM events WHERE id = ?", [id])
}

export function getEventsByIds(ids: string[]): EventRow[] {
  const uniqueIds = [...new Set(ids)].slice(0, 100)
  if (uniqueIds.length === 0) return []
  const rows = query<EventRow>(
    `SELECT * FROM events WHERE id IN (${uniqueIds.map(() => "?").join(", ")})`,
    uniqueIds,
  )
  const byId = new Map(rows.map((row) => [row.id, row]))
  return uniqueIds.flatMap((id) => byId.get(id) ?? [])
}

export function getEventsBySource(source: string, limit = 50): EventRow[] {
  return query<EventRow>(
    `SELECT * FROM events WHERE source = ? ORDER BY "timestamp" DESC LIMIT ?`,
    [source, limit]
  )
}

export function getEventsSince(since: string, limit = 100): EventRow[] {
  return query<EventRow>(
    `SELECT * FROM events WHERE "timestamp" >= ? ORDER BY "timestamp" ASC LIMIT ?`,
    [since, limit]
  )
}

export function getEventsBetween(start: string, end: string, limit = 200): EventRow[] {
  return query<EventRow>(
    `SELECT * FROM events
     WHERE "timestamp" >= ? AND "timestamp" < ?
     ORDER BY "timestamp" ASC
     LIMIT ?`,
    [start, end, limit]
  )
}

export function countEventsToday(): number {
  const row = queryOne<{ count: number }>(
    `SELECT COUNT(*) as count FROM events WHERE date(created_at) = date('now')`
  )
  return row ? Number(row.count) : 0
}

function findExistingExternalEvent(event: Event): EventRow | null {
  if (event.source !== "telegram") return null
  const chatId = event.payload.chat_id
  const messageId = event.payload.message_id
  if (typeof chatId !== "number" || typeof messageId !== "number") return null
  return queryOne<EventRow>(
    `SELECT * FROM events
     WHERE source = 'telegram'
       AND json_extract(payload, '$.chat_id') = ?
       AND json_extract(payload, '$.message_id') = ?
     ORDER BY created_at ASC
     LIMIT 1`,
    [chatId, messageId],
  )
}

function assertIdentityContent(row: EventRow, event: Event): void {
  const contentChanged = row.source !== event.source
    || row.type !== event.type
    || row.payload !== JSON.stringify(event.payload)
  const stored = parseObject(row.metadata)
  const workspaceConversationChanged = event.source === "web" && event.type === "message" && (
    !isUserReadable(stored) ||
    (stored?.chat_scope !== undefined && stored.chat_scope !== event.metadata.chat_scope) ||
    (readMetadataConversationId(row.metadata) ?? PERSONAL_CHAT) !== (event.metadata.conversation_id ?? PERSONAL_CHAT)
  )
  if (contentChanged || workspaceConversationChanged) {
    throw new EventIdentityConflictError(`event identity conflict: ${row.id}`)
  }
}

function readMetadataConversationId(metadata: string): string | undefined {
  try {
    const value = (JSON.parse(metadata) as Record<string, unknown>).conversation_id
    return typeof value === "string" ? value : undefined
  } catch {
    return undefined
  }
}

function normalizeEventLimit(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(100, Math.max(1, Math.floor(value)))
}
