import { query, queryOne, run } from "../../infra/db/pool.js"
import type { EventRow } from "../event/store.js"
import { PERSONAL_CHAT } from "../event/types.js"
import type { ConversationJobStatus } from "./store.js"

// Only a job-backed chat input establishes a turn. Old inputs have no
// chat_scope. A new, explicitly selected Workspace must stay separate.
const hex = "[0-9a-f]"
const uuid = `${hex.repeat(8)}-${hex.repeat(4)}-[1-8]${hex.repeat(3)}-[89ab]${hex.repeat(3)}-${hex.repeat(12)}`
const namespace = "lower(json_extract(input.metadata, '$.conversation_id'))"
// Old mobile turns may predate platform recording. Only the authenticated
// mobile namespace can designate a Windows turn.
const mobileLabel = `CASE
  WHEN ${namespace} LIKE 'mobile:%' AND json_extract(input.payload, '$.page') = 'windows' THEN 'Windows'
  WHEN ${namespace} LIKE 'mobile:%' OR json_extract(input.payload, '$.page') = 'android' THEN 'Android' END`
const scope = `CASE WHEN json_valid(input.metadata)
  THEN coalesce(json_extract(input.metadata, '$.chat_scope'), '${PERSONAL_CHAT}') END`
// Keep the revision range as the outer loop. Otherwise SQLite can prefer
// the source index and scan every Web event on an empty poll.
const bySequence = `
  FROM chat_turn_sync sync
  CROSS JOIN conversation_jobs job ON job.id = sync.job_id
  CROSS JOIN events input ON input.id = job.source_event_id`
const jobJoins = `
  JOIN conversation_jobs job ON job.source_event_id = input.id
  JOIN chat_turn_sync sync ON sync.job_id = job.id`
const byInput = `FROM events input ${jobJoins}`
const byTime = `FROM events input INDEXED BY idx_events_chat_scope ${jobJoins}`
const personalTurns = `
  LEFT JOIN events reply ON job.status = 'succeeded' AND reply.id = job.reply_event_id
    AND reply.source = 'system' AND reply.type = 'companion_reply'
    AND CASE WHEN json_valid(reply.payload) AND json_valid(reply.metadata) THEN
      json_type(reply.metadata) = 'object'
      AND (json_type(reply.metadata, '$.visibility') IS NULL OR json_extract(reply.metadata, '$.visibility') = 'user')
      AND json_extract(reply.payload, '$.in_reply_to') = input.id
      AND json_type(reply.payload, '$.text') = 'text' END
  WHERE input.source = 'web' AND input.type = 'message'
    AND CASE WHEN json_valid(input.metadata) AND json_valid(input.payload) THEN
      json_type(input.metadata) = 'object' AND json_type(input.payload, '$.text') = 'text'
      AND length(trim(json_extract(input.payload, '$.text'))) > 0
      AND (json_type(input.metadata, '$.visibility') IS NULL OR json_extract(input.metadata, '$.visibility') = 'user')
      AND (json_type(input.metadata, '$.chat_scope') IS NULL OR json_type(input.metadata, '$.chat_scope') = 'text')
      AND ((${scope} = '${PERSONAL_CHAT}' AND
          (json_type(input.metadata, '$.conversation_id') IS NULL OR ${namespace} = '${PERSONAL_CHAT}'
            OR ${namespace} GLOB 'workspace:${uuid}' OR ${namespace} GLOB 'mobile:${uuid}'))
        OR (${scope} GLOB 'personal:${uuid}' AND (${namespace} = ${scope} OR ${namespace} GLOB 'mobile:${uuid}')))
    END`
const inConversation = `${personalTurns} AND ${scope} = ?`

export function personalContext(conversationId: string, beforeEventId: string, limit: number) {
  return query<EventRow>(`WITH turns AS (
    SELECT input.id, input.rowid AS position, reply.id AS reply_id ${byInput} ${inConversation}
      AND json_extract(input.metadata, '$.chat_scope') IS NOT NULL
      AND (${namespace} = ${scope} OR ${namespace} GLOB 'mobile:${uuid}')
      AND input.rowid < (SELECT rowid FROM events WHERE id = ?)
    ORDER BY input.rowid DESC LIMIT ?
  )
  SELECT e.* FROM turns JOIN events e ON e.id IN (turns.id, turns.reply_id)
  ORDER BY turns.position DESC, e.id = turns.reply_id DESC LIMIT ?`, [conversationId, beforeEventId, limit, limit])
}

export interface HistoryCursor {
  time: string
  id: string
  fence: number
}

interface PersonalTurn {
  injected: string | null
  jobId: string
  sourceEventId: string
  replyEventId: string | null
  clientRequestId: string | null
  syncSeq: number
  createdAt: string
  updatedAt: string
  status: ConversationJobStatus
  deviceId: string | null
  mobile: string | null
  userText: string
  replyText: string | null
}

export function latestPersonalSequence(conversationId: string): number {
  return queryOne<{ seq: number }>(`SELECT sync.sync_seq AS seq ${bySequence} ${inConversation}
    ORDER BY sync.sync_seq DESC LIMIT 1`, [conversationId])?.seq ?? 0
}

const inSnapshot = "coalesce(sync.first_seq, sync.sync_seq) <= ?"

export function validHistoryAnchor(conversationId: string, cursor: HistoryCursor): boolean {
  return Boolean(queryOne(`SELECT 1 ${byInput} ${inConversation}
    AND input.timestamp = ? AND job.id = ? AND ${inSnapshot}`, [conversationId, cursor.time, cursor.id, cursor.fence]))
}

export function readPersonalTurns(conversationId: string, limit: number, before?: HistoryCursor, afterSeq?: number) {
  const boundary = before ? `AND (input.timestamp, job.id) < (?, ?) AND ${inSnapshot}`
    : afterSeq !== undefined ? "AND sync.sync_seq > ?" : ""
  const params = before ? [before.time, before.id, before.fence] : afterSeq !== undefined ? [afterSeq] : []
  return query<PersonalTurn>(`SELECT job.injected_memories AS injected, job.id AS jobId, input.id AS sourceEventId, reply.id AS replyEventId,
      CASE WHEN json_type(input.metadata, '$.client_request_id') = 'text'
        THEN json_extract(input.metadata, '$.client_request_id') END AS clientRequestId,
      sync.sync_seq AS syncSeq, input.timestamp AS createdAt, sync.updated_at AS updatedAt, job.status,
      CASE WHEN ${namespace} LIKE 'mobile:%' THEN substr(${namespace}, 8) END AS deviceId,
      ${mobileLabel} AS mobile,
      json_extract(input.payload, '$.text') AS userText, json_extract(reply.payload, '$.text') AS replyText
    ${afterSeq !== undefined ? bySequence : byTime} ${inConversation} ${boundary}
    ORDER BY ${afterSeq !== undefined ? "sync.sync_seq ASC" : "input.timestamp DESC, job.id DESC"}
    LIMIT ?`, [conversationId, ...params, limit])
}

export function jobSyncSequence(jobId: string): number {
  return queryOne<{ sync_seq: number }>("SELECT sync_seq FROM chat_turn_sync WHERE job_id = ?", [jobId])!.sync_seq
}

// Called inside the input/reply/action transaction, never on replay. Reuse the
// job's revision and visibility rules, including ownership of the reply.
export function recordChatActivity(jobId: string, kind: "input" | "reply" | "action") {
  // Undo and changes to canUndo leave the original confirmed status intact,
  // so they do not fire chat_sync_action_status.
  if (kind === "action") {
    run("UPDATE chat_turn_sync SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE job_id = ?", [jobId])
  }
  const turn = queryOne<{ id: string; text: string; seq: number; time: string }>(`
    SELECT ${scope} AS id, json_extract(input.payload, '$.text') AS text,
           sync.sync_seq AS seq, sync.updated_at AS time
    ${byInput} ${personalTurns} AND job.id = ? ${kind !== "input" ? "AND reply.id IS NOT NULL" : ""}`, [jobId])
  if (!turn) return
  const title = kind === "input" && turn.id !== PERSONAL_CHAT
    ? [...turn.text.trim().replace(/\s+/gu, space => /[\r\n\u2028\u2029]/u.test(space) ? " " : space)].slice(0, 24).join("")
    : null
  run(`UPDATE chat_conversations SET updated_at = ?, sync_seq = ?,
    title = CASE WHEN title_source = 'default' AND ? IS NOT NULL THEN ? ELSE title END,
    title_source = CASE WHEN title_source = 'default' AND ? IS NOT NULL THEN 'auto' ELSE title_source END
    WHERE id = ?`, [turn.time, turn.seq, title, title, title, turn.id])
}

interface SummaryRow {
  conversationId: string
  title: string
  titleSource: "default" | "auto" | "manual"
  createdAt: string
  updatedAt: string
  archivedAt: string | null
  latestSyncSeq: number
  turnCount: number
  lastMessagePreview: string | null
  mobile: string | null
}

export function conversationSummaries(options: {
  includeArchived: boolean; limit: number; q?: string; id?: string
}) {
  const { includeArchived, limit, q, id } = options
  // Rank before matching so an old hit never changes the preview or count.
  const rows = query<SummaryRow>(`WITH candidates AS (
    SELECT * FROM chat_conversations
    WHERE ${includeArchived ? "1" : "archived_at IS NULL"} ${id ? "AND id = ?" : ""}
    ORDER BY updated_at DESC, created_at DESC, id ${q ? "" : "LIMIT ?"}
  ), visible AS (
    SELECT ${scope} AS conversation, input.timestamp AS time, job.id AS jobId, sync.sync_seq AS seq,
      json_extract(input.payload, '$.text') AS userText, json_extract(reply.payload, '$.text') AS replyText,
      ${mobileLabel} AS mobile
    ${byInput} ${personalTurns} AND ${scope} IN (SELECT id FROM candidates)
  ), ranked AS (
    SELECT conversation, mobile, substr(coalesce(nullif(replyText, ''), userText), 1, 160) AS preview,
      row_number() OVER (PARTITION BY conversation ORDER BY time DESC, jobId DESC) AS position,
      count(*) OVER (PARTITION BY conversation) AS turns, max(seq) OVER (PARTITION BY conversation) AS latest
      ${q ? `, max(instr(lower(userText), lower(?)) > 0 OR instr(lower(replyText), lower(?)) > 0)
        OVER (PARTITION BY conversation) AS matched` : ""}
    FROM visible
  )
  SELECT c.id AS conversationId, c.title, c.title_source AS titleSource, c.created_at AS createdAt,
    c.updated_at AS updatedAt, c.archived_at AS archivedAt, max(c.sync_seq, coalesce(r.latest, 0)) AS latestSyncSeq,
    coalesce(r.turns, 0) AS turnCount, r.preview AS lastMessagePreview, r.mobile
  FROM candidates c LEFT JOIN ranked r ON r.conversation = c.id AND r.position = 1
  ${q ? "WHERE instr(lower(c.title), lower(?)) OR r.matched" : ""}
  ORDER BY c.updated_at DESC, c.created_at DESC, c.id LIMIT ?`,
  [...(id ? [id] : []), ...(q ? [q, q, q] : [limit]), limit])
  return rows.map(({ mobile, ...row }) => ({
    ...row,
    isDefault: row.conversationId === PERSONAL_CHAT,
    lastOrigin: !row.turnCount ? null : mobile
      ? { channel: "mobile", label: mobile }
      : { channel: "web", label: "Workspace" },
  }))
}
