import { isCaptureSource, isCaptureType, MAX_CAPTURE_TEXT_LENGTH } from "../domain/capture/validation.js"
import { isUserReadable, parseObject } from "../domain/event/feed.js"
import { getEventById, type EventRow } from "../domain/event/store.js"
import { config } from "../infra/config/index.js"
import { query, withTransaction } from "../infra/db/pool.js"
import {
  DailySummaryNotFoundError, DailySummaryValidationError, getDailySummary, getUtcRangeForDate, resolveDailySummaryDate,
} from "./daily-summary.js"
import { deviceEventVisible } from "./events.js"
import { isReviewableText } from "./visible-content.js"
import { studySummary } from "../domain/study/progress.js"
import { addDays, dateField, dayCutoffHour, instant, studyDay } from "../domain/study/time.js"

interface ReviewOptions {
  lifeDate?: string
  date?: string
  limit?: number
  captureOffset?: number
  proposalOffset?: number
}

// Count the last action per life task for this study day, even if it was
// subsequently completed on another day. No titles or event details leave here.
function lifeReview(value: string) {
  const date = resolveDailySummaryDate(value)
  if (date !== value || !dateField.safeParse(date).success) throw new DailySummaryValidationError("invalid date")
  const cutoff = String(dayCutoffHour).padStart(2, "0") + ":00"
  const start = new Date(instant(date, cutoff)).toISOString()
  const end = new Date(instant(addDays(date, 1), cutoff)).toISOString()
  const rows = query<{ type: string }>(`SELECT type FROM (
    SELECT e.type, ROW_NUMBER() OVER (PARTITION BY t.id ORDER BY e.timestamp DESC, e.rowid DESC) AS position
    FROM events e JOIN todos t ON t.id = json_extract(e.payload, '$.todo_id')
    JOIN events origin ON origin.id = t.source_event_id
    WHERE e.timestamp >= ? AND e.timestamp < ? AND e.source = 'web'
      AND e.type IN ('todo_completed','todo_deferred','todo_reopened','todo_cancelled')
      AND json_valid(e.payload) AND json_extract(e.payload, '$.source_event_id') = origin.id
      AND json_extract(e.metadata, '$.visibility') = 'user'
      AND json_extract(origin.metadata, '$.visibility') = 'user'
      AND json_extract(origin.metadata, '$.life_kind') IS NOT NULL
    ) WHERE position = 1`, [start, end])
  return { date, completed: rows.filter(r => r.type === "todo_completed").length,
    deferred: rows.filter(r => r.type === "todo_deferred").length }
}

interface Proposal {
  id: string
  sourceEventId: string
  key: string
  proposedValue: string
  confidence: number
  createdAt: string
}

// Keep an indexed window, then compare instants including offsets, fractional
// seconds and legacy SQLite UTC timestamps.
const inDay = `e.timestamp >= date(?, '-1 day') AND e.timestamp < date(?, '+2 days')
  AND julianday(e.timestamp) >= julianday(?) AND julianday(e.timestamp) < julianday(?)`

export function getDailyReview(options: ReviewOptions, device = false) {
  return readDailyReview(options, device).review
}

// Check the same inputs as the review before generation, and the actual
// persisted summary before returning or archiving any derived content.
export function requireDeviceSummary(date: string, generating = false) {
  const { summaryAllowed, review } = readDailyReview({ date }, true)
  if (!summaryAllowed || (!generating && !review.dailySummary)) {
    throw new DailySummaryNotFoundError("daily summary not found")
  }
}

function readDailyReview(options: ReviewOptions, device: boolean) {
  const date = resolveDailySummaryDate(options.date)
  if (options.date !== undefined && options.date !== date) throw new DailySummaryValidationError("invalid date")
  const timeZone = config.timeZone
  const { start, end } = getUtcRangeForDate(date, timeZone)
  const range = [start, end, start, end]
  const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 20)))
  const page = <T>(items: T[], requested = 0) => {
    const offset = Math.max(0, Math.floor(requested))
    return { items: items.slice(offset, offset + limit), total: items.length, limit, offset }
  }

  return withTransaction(() => {
    const events = query<EventRow>(`SELECT e.* FROM events e WHERE ${inDay}
      AND (e.source IN ('web','telegram') OR e.type = 'companion_reply')
      ORDER BY julianday(e.timestamp), e.id`, range)
    const proposals = query<Proposal>(`SELECT p.id, p.source_event_id AS sourceEventId,
        p.confidence, p.proposal_key AS key, p.proposed_value AS proposedValue, p.created_at AS createdAt
      FROM events e JOIN memory_proposals p ON p.source_event_id = e.id
      WHERE ${inDay} AND p.status = 'pending' AND e.source IN ('web','telegram')
      ORDER BY julianday(e.timestamp), e.id, p.id`, range)

    // A Daily Note can also derive from earlier inputs via replies or Timeline.
    const sources = query<EventRow>(`SELECT source.* FROM events source WHERE source.id IN (
      SELECT t.source_event_id FROM timeline_events t WHERE t.date = ?
      UNION SELECT json_extract(e.payload, '$.in_reply_to') FROM events e
        WHERE e.type = 'companion_reply' AND json_valid(e.payload) AND ${inDay}
    )`, [date, ...range])
    const safe = reviewFilter([...events, ...sources])
    const visible = new Map<string, string>()
    const captures = []
    const readable = (source: EventRow) => device ? deviceEventVisible(source) : isUserReadable(parseObject(source.metadata))
    let summaryAllowed = sources.every(readable)
    for (const event of events) {
      const { id, source, type, timestamp } = event
      const payload = parseObject(event.payload)
      const text = payload?.text
      if (!readable(event) || typeof text !== "string" || !safe(text)) {
        if (["message", "note", "idea", "journal", "todo", "companion_reply"].includes(type)) summaryAllowed = false
        continue
      }
      if (!isCaptureSource(source)) continue
      if (readable(event) && (event.source === "telegram" || deviceEventVisible(event))) visible.set(id, text)
      if (isCaptureType(type)) captures.push({ id, source, type, timestamp, text: text.slice(0, MAX_CAPTURE_TEXT_LENGTH) })
    }
    const pending = proposals.flatMap(row => {
      if (!visible.has(row.sourceEventId) || !safe(row.key)) return []
      try {
        const proposedValue: unknown = JSON.parse(row.proposedValue)
        if (!safeValue(proposedValue, safe)) return []
        return [{ ...row, proposedValue, sourceText: visible.get(row.sourceEventId)! }]
      } catch {
        return []
      }
    })

    const review = {
      date, timeZone,
      ...(device && options.lifeDate !== undefined ? { life: lifeReview(options.lifeDate) } : {}),
      studySummary: studySummary(options.date ?? studyDay(), safe),
      captures: page(captures, options.captureOffset),
      dailySummary: summaryAllowed ? existingSummary(date, safe) : null,
      pendingProposals: page(pending, options.proposalOffset),
    }
    return { review, summaryAllowed }
  })
}

function reviewFilter(events: EventRow[]) {
  const identifiers = new Set<string>()
  const hidden = new Set<string>()
  for (const event of events) {
    const payload = parseObject(event.payload)
    if (!payload) continue
    if (!isUserReadable(parseObject(event.metadata)) && typeof payload.text === "string" && payload.text.trim()) {
      hidden.add(payload.text.trim())
    }
    if (event.source === "telegram") {
      for (const key of ["chat_id", "user_id", "message_id", "reply_to"]) {
        if (payload[key] != null) identifiers.add(String(payload[key]).replace(/^-/, ""))
      }
    }
  }
  return (value: string) => {
    if (!isReviewableText(value)) return false
    for (const token of value.match(/\d+/g) ?? []) if (identifiers.has(token)) return false
    for (const text of hidden) if (value.includes(text)) return false
    return true
  }
}

function safeValue(value: unknown, safe: (text: string) => boolean): boolean {
  if (Array.isArray(value)) return value.every(item => safeValue(item, safe))
  if (value && typeof value === "object") {
    return Object.entries(value).every(([key, item]) => safe(key) && safeValue(item, safe))
  }
  return safe(String(value))
}

function existingSummary(date: string, safe: (text: string) => boolean) {
  try {
    const { id, summary, highlights, topicDistribution, sourceEventId } = getDailySummary(date)
    const source = sourceEventId && getEventById(sourceEventId)
    if (!source || source.source !== "system" || source.type !== "summary_ready" ||
        !isUserReadable(parseObject(source.metadata)) || !safe(summary) ||
        !highlights.every(safe) || !safeValue(topicDistribution, safe)) return null
    return { id, date, summary, highlights, topicDistribution, sourceEventId }
  } catch (err) {
    if (err instanceof DailySummaryNotFoundError) return null
    throw err
  }
}
