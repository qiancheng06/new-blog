import { randomUUID } from "crypto"
import { query, queryOne, run } from "../../infra/db/pool.js"
import type { Event } from "./types.js"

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

export function getEventsForConversation(
  conversationId: string,
  limit = 50,
  beforeEventId?: string,
  includeLegacyWorkspace = false,
): EventRow[] {
  const telegramChatId = conversationId.startsWith("telegram:")
    ? conversationId.slice("telegram:".length)
    : null
  const beforeClause = beforeEventId ? "AND event.rowid < (SELECT rowid FROM events WHERE id = ?)" : ""
  return query<EventRow>(
    `SELECT event.*
     FROM events AS event
     LEFT JOIN events AS source_event
       ON event.type = 'companion_reply'
       AND json_extract(event.payload, '$.in_reply_to') = source_event.id
     WHERE event.type IN ('message', 'companion_reply')
       AND (
         json_extract(event.metadata, '$.conversation_id') = ?
         OR json_extract(source_event.metadata, '$.conversation_id') = ?
        OR (? IS NOT NULL AND (
           (event.source = 'telegram' AND CAST(json_extract(event.payload, '$.chat_id') AS TEXT) = ?)
           OR (source_event.source = 'telegram' AND CAST(json_extract(source_event.payload, '$.chat_id') AS TEXT) = ?)
          ))
        OR (? = 1 AND (
          (event.source = 'web' AND event.type = 'message'
           AND json_extract(event.metadata, '$.conversation_id') IS NULL)
          OR (event.type = 'companion_reply' AND source_event.source = 'web'
              AND source_event.type = 'message'
              AND json_extract(source_event.metadata, '$.conversation_id') IS NULL)
        ))
        )
        ${beforeClause}
      ORDER BY event.rowid DESC
      LIMIT ?`,
    [
      conversationId,
      conversationId,
      telegramChatId,
      telegramChatId,
      telegramChatId,
      includeLegacyWorkspace ? 1 : 0,
      ...(beforeEventId ? [beforeEventId] : []),
      normalizeEventLimit(limit),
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
  const workspaceConversationChanged = event.source === "web"
    && event.type === "message"
    && readMetadataConversationId(row.metadata) !== readMetadataConversationId(JSON.stringify(event.metadata))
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
