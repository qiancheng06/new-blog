import { query, queryOne } from "../../infra/db/pool.js"
import type { EventRow } from "../event/store.js"
import { PERSONAL_CHAT } from "../event/types.js"
import type { ConversationJobStatus } from "./store.js"

// Only a job-backed chat input establishes a turn. Old inputs have no
// chat_scope. A new, explicitly selected Workspace must stay separate.
const hex = "[0-9a-f]"
const uuid = `${hex.repeat(8)}-${hex.repeat(4)}-[1-8]${hex.repeat(3)}-[89ab]${hex.repeat(3)}-${hex.repeat(12)}`
const namespace = "lower(json_extract(input.metadata, '$.conversation_id'))"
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
const byTime = `FROM events input INDEXED BY idx_events_timestamp ${jobJoins}`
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
      AND (json_type(input.metadata, '$.chat_scope') IS NULL OR json_extract(input.metadata, '$.chat_scope') = '${PERSONAL_CHAT}')
      AND (json_type(input.metadata, '$.conversation_id') IS NULL OR ${namespace} = '${PERSONAL_CHAT}'
        OR ${namespace} GLOB 'workspace:${uuid}' OR ${namespace} GLOB 'mobile:${uuid}')
    END`

export function personalContext(beforeEventId: string, limit: number) {
  return query<EventRow>(`WITH turns AS (
    SELECT input.id, input.rowid AS position, reply.id AS reply_id ${byInput} ${personalTurns}
      AND input.rowid < (SELECT rowid FROM events WHERE id = ?)
    ORDER BY input.rowid DESC LIMIT ?
  )
  SELECT e.* FROM turns JOIN events e ON e.id IN (turns.id, turns.reply_id)
  ORDER BY turns.position DESC, e.id = turns.reply_id DESC LIMIT ?`, [beforeEventId, limit, limit])
}

export interface HistoryCursor {
  time: string
  id: string
  fence: number
}

interface PersonalTurn {
  jobId: string
  sourceEventId: string
  replyEventId: string | null
  clientRequestId: string | null
  syncSeq: number
  createdAt: string
  updatedAt: string
  status: ConversationJobStatus
  deviceId: string | null
  android: number
  userText: string
  replyText: string | null
}

export function latestPersonalSequence(): number {
  return queryOne<{ seq: number }>(`SELECT sync.sync_seq AS seq ${bySequence} ${personalTurns}
    ORDER BY sync.sync_seq DESC LIMIT 1`)?.seq ?? 0
}

const inSnapshot = "coalesce(sync.first_seq, sync.sync_seq) <= ?"

export function validHistoryAnchor(cursor: HistoryCursor): boolean {
  return Boolean(queryOne(`SELECT 1 ${byInput} ${personalTurns}
    AND input.timestamp = ? AND job.id = ? AND ${inSnapshot}`, [cursor.time, cursor.id, cursor.fence]))
}

export function readPersonalTurns(limit: number, before?: HistoryCursor, afterSeq?: number) {
  const boundary = before ? `AND (input.timestamp, job.id) < (?, ?) AND ${inSnapshot}`
    : afterSeq !== undefined ? "AND sync.sync_seq > ?" : ""
  const params = before ? [before.time, before.id, before.fence] : afterSeq !== undefined ? [afterSeq] : []
  return query<PersonalTurn>(`SELECT job.id AS jobId, input.id AS sourceEventId, reply.id AS replyEventId,
      CASE WHEN json_type(input.metadata, '$.client_request_id') = 'text'
        THEN json_extract(input.metadata, '$.client_request_id') END AS clientRequestId,
      sync.sync_seq AS syncSeq, input.timestamp AS createdAt, sync.updated_at AS updatedAt, job.status,
      CASE WHEN ${namespace} LIKE 'mobile:%' THEN substr(${namespace}, 8) END AS deviceId,
      json_extract(input.payload, '$.page') IS 'android' AS android,
      json_extract(input.payload, '$.text') AS userText, json_extract(reply.payload, '$.text') AS replyText
    ${afterSeq !== undefined ? bySequence : byTime} ${personalTurns} ${boundary}
    ORDER BY ${afterSeq !== undefined ? "sync.sync_seq ASC" : "input.timestamp DESC, job.id DESC"}
    LIMIT ?`, [...params, limit])
}

export function jobSyncSequence(jobId: string): number {
  return queryOne<{ sync_seq: number }>("SELECT sync_seq FROM chat_turn_sync WHERE job_id = ?", [jobId])!.sync_seq
}
