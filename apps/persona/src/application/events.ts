import {
  isUserReadable, parseObject, getEventFeedRecordById,
  listEventFeedRecords,
  type EventFeedRecord,
} from "../domain/event/feed.js"
import { EventSource, type EventSource as EventSourceValue } from "../domain/event/types.js"

import { getEventById, isPersonalChat, isWebConversationId, type EventRow } from "../domain/event/store.js"
import { unsafeDisplayText } from "./visible-content.js"

// Devices may inspect personal sources, never raw feeds, hidden parents,
// independent Workspace conversations or Telegram identifiers/messages.
export function deviceEventVisible(event: EventRow | null, depth = 0): boolean {
  if (!event || depth > 8) return false
  const metadata = parseObject(event.metadata)
  const payload = parseObject(event.payload)
  if (!metadata || !isUserReadable(metadata) || !payload) return false
  if (event.source !== "web" && !(event.source === "system" &&
      (event.type === "companion_reply" || event.type === "summary_ready"))) return false
  if ("chat_scope" in metadata && !isPersonalChat(metadata.chat_scope)) return false
  const id = metadata.conversation_id
  if (id !== undefined && !isPersonalChat(id) && !(typeof id === "string" && isWebConversationId(id))) return false
  if ([payload.text, payload.reason, payload.summary, metadata.purpose].some(
    value => typeof value === "string" && unsafeDisplayText(value))) return false
  const parent = event.type === "companion_reply" ? payload.in_reply_to : payload.source_event_id
  if (parent == null) return event.type !== "companion_reply"
  return typeof parent === "string" && deviceEventVisible(getEventById(parent), depth + 1)
}

export function deviceSourceVisible(id: string): boolean {
  return deviceEventVisible(getEventById(id))
}

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100
const MAX_QUERY_LENGTH = 500
const EVENT_TYPE_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/

export interface EventFeedPage {
  items: EventFeedRecord[]
  events: EventFeedRecord[]
  limit: number
  offset: number
}

export class EventFeedValidationError extends Error {}
export class EventFeedNotFoundError extends Error {}

export function getEventFeed(options: {
  source?: EventSourceValue
  type?: string
  query?: string
  since?: string
  before?: string
  limit?: number
  offset?: number
} = {}): EventFeedPage {
  const limit = clampLimit(options.limit)
  const offset = normalizeOffset(options.offset)
  const type = normalizeEventType(options.type)
  const query = normalizeQuery(options.query)
  const since = normalizeTimestamp(options.since, "since")
  const before = normalizeTimestamp(options.before, "before")
  if (since && before && since >= before) {
    throw new EventFeedValidationError("event time range is invalid")
  }
  const items = listEventFeedRecords({
    source: options.source,
    type,
    query,
    since,
    before,
    limit,
    offset,
  })
  return { items, events: items, limit, offset }
}

export function getEventFeedItem(idValue: string, device = false): EventFeedRecord {
  const id = idValue.trim()
  if (!id) throw new EventFeedValidationError("event id is required")
  const event = getEventFeedRecordById(id)
  if (!event || (device && !deviceSourceVisible(id))) throw new EventFeedNotFoundError("event not found")
  return event
}

export function parseEventFeedSource(value: string | undefined): EventSourceValue | undefined {
  if (value === undefined || value === "all") return undefined
  const parsed = EventSource.safeParse(value)
  if (!parsed.success) throw new EventFeedValidationError("event source is invalid")
  return parsed.data
}

function normalizeEventType(value: string | undefined): string | undefined {
  const type = value?.trim()
  if (!type || type === "all") return undefined
  if (!EVENT_TYPE_PATTERN.test(type)) throw new EventFeedValidationError("event type is invalid")
  return type
}

function normalizeQuery(value: string | undefined): string | undefined {
  const query = value?.trim()
  if (!query) return undefined
  if (query.length > MAX_QUERY_LENGTH) throw new EventFeedValidationError("event query is too long")
  return query
}

function normalizeTimestamp(value: string | undefined, field: "since" | "before"): string | undefined {
  const timestamp = value?.trim()
  if (!timestamp) return undefined
  const milliseconds = Date.parse(timestamp)
  if (!Number.isFinite(milliseconds)) throw new EventFeedValidationError(`${field} timestamp is invalid`)
  return new Date(milliseconds).toISOString()
}

function clampLimit(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_LIMIT
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(value)))
}

function normalizeOffset(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0
  return Math.max(0, Math.floor(value))
}
