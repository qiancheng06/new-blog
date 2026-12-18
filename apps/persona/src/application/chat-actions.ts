import { randomUUID } from "node:crypto"
import { z } from "zod"
import { hasActionCue, suggestActions } from "../ai-runtime/operators/suggest-actions.js"
import { getConversationJobBySourceEventId } from "../domain/conversation-job/store.js"
import { isUserReadable, parseObject } from "../domain/event/feed.js"
import { getEventById, getEventsByIds, insertEvent, isWebConversationId, type EventRow } from "../domain/event/store.js"
import { createChatActionConfirmedEvent } from "../domain/event/types.js"
import { createCoolingProfileProposals } from "../domain/memory-proposal/store.js"
import { isTodoDueDate, MAX_TODO_TITLE_LENGTH } from "../domain/todo/validation.js"
import { query, queryOne, run, withImmediateTransaction } from "../infra/db/pool.js"
import type { CompanionCompletionOptions } from "../infra/llm/deepseek.js"
import { createCalendarEvent, listCalendarTags, validateCalendarCreation } from "./calendar.js"
import { getCurrentDailySummaryDate } from "./daily-summary.js"
import { createTodo, validateTodoCreation } from "./todos.js"
import { isReviewableText } from "./visible-content.js"

const ACTION_VERSION = 1
const ACTION_TTL_MS = 24 * 60 * 60 * 1000
const text = (max: number) => z.string().trim().min(1).max(max)
  .regex(/[\p{L}\p{N}]/u).regex(/^[^\p{Cc}\p{Cf}\p{Cs}{}<>]+$/u).refine(isReviewableText)
const date = z.string().refine(isTodoDueDate)
const timestamp = z.iso.datetime({ offset: true })
const candidate = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("todo"), draft: z.strictObject({
    title: text(MAX_TODO_TITLE_LENGTH), dueDate: date.optional(), projectId: z.uuid().optional(),
  }) }),
  z.strictObject({ kind: z.literal("calendar"), draft: z.strictObject({
    title: text(80), tagId: z.string().max(64).regex(/^[\w-]+$/),
    schedule: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("allDay"), startDate: date, endDate: date }),
      z.strictObject({ kind: z.literal("timed"), startsAt: timestamp, endsAt: timestamp, timeZone: text(64) }),
    ]),
  }) }),
  z.strictObject({ kind: z.literal("memoryProposal"), draft: z.strictObject({
    key: text(64).regex(/^[\p{L}][\p{L}\p{N}_.-]*$/u), proposedValue: text(500),
  }) }),
])

type Candidate = z.infer<typeof candidate>
interface ActionRow {
  id: string
  origin: "web" | "android"
  device_id: string | null
  source_event_id: string
  reply_event_id: string
  kind: Candidate["kind"]
  draft_json: string
  version: number
  expires_at: string
  status: "pending" | "confirmed"
  confirmation_event_id: string | null
  target_id: string | null
}

export class ChatActionConflictError extends Error {}
export class ChatActionNotFoundError extends Error {}

function actionInput(event: EventRow) {
  if (event.source !== "web" || event.type !== "message") return null
  const metadata = parseObject(event.metadata)
  const payload = parseObject(event.payload)
  if (!isUserReadable(metadata) || typeof payload?.text !== "string") return null
  const conversation = metadata?.conversation_id
  if (conversation !== undefined && (typeof conversation !== "string" || !isWebConversationId(conversation))) return null
  // Only createWorkspaceEvent's authenticated mobileDeviceId can set this namespace.
  if (payload.page === "android") {
    if (!conversation?.startsWith("mobile:")) return null
    return { text: payload.text, origin: "android", deviceId: conversation.slice("mobile:".length) }
  }
  if (conversation && !conversation.startsWith("workspace:")) return null
  return { text: payload.text, origin: "web", deviceId: null }
}

// Permit removing separators or intervening scheduling phrases, never adding
// words from private history or a model explanation.
function relatedTitle(input: string, title: string): boolean {
  const compact = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[\s，,。！、:]+/gu, "")
  const original = compact(input)
  const normalized = compact(title)
  return original.includes(normalized) || original
    .replace(/(?:今天|明天|后天|[本这下]?(?:星期|周)[一二三四五六日天])(?:上午|早上|下午|晚上|晚)?(?:\d{1,2}点半?)?/gu, "")
    .includes(normalized)
}

function validateCandidate(value: unknown, input: string): Candidate | null {
  const result = candidate.safeParse(value)
  if (!result.success) return null
  const action = result.data
  if (action.kind === "memoryProposal") {
    if (!/记住|偏好|\bremember\b/i.test(input) || !input.includes(action.draft.proposedValue)) return null
  } else if (!relatedTitle(input, action.draft.title)) return null
  try {
    if (action.kind === "todo") {
      if (action.draft.projectId && !input.includes(action.draft.projectId)) return null
      action.draft.title = validateTodoCreation(action.draft).title
    }
    if (action.kind === "calendar") validateCalendarCreation(action.draft)
    return action
  } catch {
    return null
  }
}

export { hasActionCue }

export function isActionTurn(source: EventRow): boolean {
  const input = actionInput(source)
  return Boolean(input && hasActionCue(input.text))
}

export async function proposeChatActions(source: EventRow, connection: CompanionCompletionOptions, parent?: AbortSignal): Promise<Candidate[]> {
  try {
    const input = actionInput(source)?.text
    if (!input || !hasActionCue(input) || !isReviewableText(input) || (connection.apiKey && input.includes(connection.apiKey))) return []
    const tags = listCalendarTags()
    const tagId = (tags.find(tag => tag.id === "personal") ?? tags[0])?.id ?? ""
    const date = getCurrentDailySummaryDate(new Date(source.timestamp))
    const timeout = AbortSignal.timeout(15_000)
    const signal = parent ? AbortSignal.any([timeout, parent]) : timeout
    if (signal.aborted) return []
    // Abort the transport and bound the caller even if a provider ignores cancellation.
    const raw = await Promise.race([
      suggestActions(input, date, tagId, connection, signal),
      new Promise<null>(resolve => signal.addEventListener("abort", () => resolve(null), { once: true })),
    ])
    if (signal.aborted) return []
    const parsed = z.object({ actions: z.array(z.unknown()) }).safeParse(raw)
    if (!parsed.success) return []
    const valid = new Map<string, Candidate>()
    for (const item of parsed.data.actions) {
      const action = validateCandidate(item, input)
      if (!action) continue
      const key = JSON.stringify(action)
      if (!connection.apiKey || !key.includes(connection.apiKey)) valid.set(key, action)
      if (valid.size === 5) break
    }
    return [...valid.values()]
  } catch {
    // The separate structured completion may fail without failing Companion.
    return []
  }
}

export function saveChatActions(source: EventRow, reply: EventRow, actions: Candidate[]) {
  const input = actionInput(source)
  if (!input) return
  const expiresAt = new Date(Date.parse(reply.timestamp) + ACTION_TTL_MS).toISOString()
  for (const { kind, draft } of actions) {
    run(`INSERT INTO chat_actions (id, source_event_id, reply_event_id, kind, draft_json, version, expires_at, origin, device_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomUUID(), source.id, reply.id, kind, JSON.stringify(draft), ACTION_VERSION, expiresAt, input.origin, input.deviceId])
  }
}

function pendingDraft(row: ActionRow, input: string): Candidate | null {
  if (row.status !== "pending" || row.version !== ACTION_VERSION || !(Date.parse(row.expires_at) > Date.now())) return null
  return validateCandidate({ kind: row.kind, draft: parseObject(row.draft_json) }, input)
}

export type ChatAction = Candidate & { actionId: string; sourceEventId: string }

// Use the same projection for live replies, idempotent replay and Workspace history.
export function chatActionsByReply(replyIds: string[], deviceId: string | null = null) {
  const results = new Map<string, ChatAction[]>()
  if (!replyIds.length) return results
  const rows = query<ActionRow>(`SELECT a.* FROM chat_actions a
    JOIN conversation_jobs j ON j.source_event_id = a.source_event_id AND j.reply_event_id = a.reply_event_id
    WHERE j.status = 'succeeded' AND a.status = 'pending' AND a.origin = ? AND a.device_id IS ?
      AND a.reply_event_id IN (${replyIds.map(() => "?").join(",")}) ORDER BY a.rowid`,
    [deviceId ? "android" : "web", deviceId, ...replyIds])
  const sources = new Map(getEventsByIds(rows.map(row => row.source_event_id)).map(event => [event.id, event]))
  const replies = new Map(getEventsByIds(rows.map(row => row.reply_event_id)).map(event => [event.id, event]))
  for (const row of rows) {
    const source = sources.get(row.source_event_id)
    const input = source && actionInput(source)
    if (!input || input.origin !== row.origin || input.deviceId !== deviceId) continue
    const reply = replies.get(row.reply_event_id)
    if (reply?.source !== "system" || reply.type !== "companion_reply" || !isUserReadable(parseObject(reply.metadata)) ||
      parseObject(reply.payload)?.in_reply_to !== row.source_event_id) continue
    const action = pendingDraft(row, input.text)
    if (!action) continue
    const items = results.get(reply.id) ?? []
    items.push({ actionId: row.id, sourceEventId: row.source_event_id, ...action })
    results.set(reply.id, items)
  }
  return results
}

export function listChatActions(replyId: string, deviceId?: string) {
  return chatActionsByReply([replyId], deviceId).get(replyId) ?? []
}

export function confirmChatAction(actionId: string, requestId: string, deviceId: string | null = null) {
  return withImmediateTransaction(() => {
    const row = queryOne<ActionRow>("SELECT * FROM chat_actions WHERE id = ?", [actionId])
    if (!row || row.device_id !== deviceId) throw new ChatActionNotFoundError()
    const source = getEventById(row.source_event_id)
    const input = source && actionInput(source)
    if (!input || input.origin !== row.origin || input.deviceId !== deviceId) throw new ChatActionNotFoundError()
    const reply = getEventById(row.reply_event_id)
    const job = getConversationJobBySourceEventId(row.source_event_id)
    if (!reply || !isUserReadable(parseObject(reply.metadata))) throw new ChatActionNotFoundError()
    if (job?.status !== "succeeded" || job.reply_event_id !== reply.id ||
        reply.source !== "system" || reply.type !== "companion_reply" ||
        parseObject(reply.payload)?.in_reply_to !== row.source_event_id ||
        queryOne("SELECT 1 FROM chat_actions WHERE request_id = ? AND id <> ?", [requestId, actionId])) {
      throw new ChatActionConflictError()
    }
    if (row.status === "confirmed") {
      return { eventId: row.confirmation_event_id, kind: row.kind, targetId: row.target_id, duplicate: true }
    }
    const action = pendingDraft(row, input.text)
    if (!action) throw new ChatActionConflictError()
    const event = insertEvent(createChatActionConfirmedEvent({
      action_id: row.id, source_event_id: row.source_event_id, reply_event_id: reply.id,
      kind: action.kind, version: row.version,
    }))
    const targetId = createTarget(action, row.source_event_id)
    const result = run(`UPDATE chat_actions SET status = 'confirmed', request_id = ?, confirmation_event_id = ?, target_id = ?
      WHERE id = ? AND status = 'pending' AND version = ?`, [requestId, event.id, targetId, row.id, ACTION_VERSION])
    if (result.changes !== 1) throw new ChatActionConflictError()
    return { eventId: event.id, kind: action.kind, targetId, duplicate: false }
  })
}

function createTarget(action: Candidate, sourceEventId: string): string {
  switch (action.kind) {
    case "todo": return createTodo(action.draft).todo.id
    case "calendar": return createCalendarEvent(action.draft).id
    case "memoryProposal": {
      const [proposal] = createCoolingProfileProposals([{
        key: action.draft.key, value: action.draft.proposedValue, cooling_required: true, confidence: 0.5,
      }], sourceEventId)
      if (proposal?.status !== "pending") throw new ChatActionConflictError()
      return proposal.id
    }
  }
}
