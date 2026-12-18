import { queryOne, run } from "../../infra/db/pool.js"

export interface HermesConversationSessionRow {
  conversation_id: string
  hermes_session_id: string
  last_event_id: string
  created_at: string
  updated_at: string
}

export function getHermesConversationSession(conversationId: string): HermesConversationSessionRow | null {
  return queryOne<HermesConversationSessionRow>(
    "SELECT * FROM hermes_conversation_sessions WHERE conversation_id = ?",
    [conversationId],
  )
}

export function rememberHermesConversationSession(input: {
  conversationId: string
  sessionId: string
  eventId: string
}): void {
  run(
    `INSERT INTO hermes_conversation_sessions (conversation_id, hermes_session_id, last_event_id)
     VALUES (?, ?, ?)
     ON CONFLICT(conversation_id) DO UPDATE SET
       hermes_session_id = excluded.hermes_session_id,
       last_event_id = excluded.last_event_id,
       updated_at = datetime('now')`,
    [input.conversationId, input.sessionId, input.eventId],
  )
}
