import { randomUUID } from "node:crypto"
import { z } from "zod"
import { hasActionCue, suggestActions } from "../ai-runtime/operators/suggest-actions.js"
import { getConversationJobBySourceEventId } from "../domain/conversation-job/store.js"
import { isUserReadable, parseObject } from "../domain/event/feed.js"
import { getEventById, getEventsByIds, insertEvent, isPersonalChat, isWebConversationId, type EventRow } from "../domain/event/store.js"
import { createChatActionEvent } from "../domain/event/types.js"
import { createCoolingProfileProposals } from "../domain/memory-proposal/store.js"
import { isTodoDueDate, MAX_TODO_TITLE_LENGTH } from "../domain/todo/validation.js"
import { query, queryOne, run, withImmediateTransaction } from "../infra/db/pool.js"
import type { CompanionCompletionOptions } from "../infra/llm/deepseek.js"
import { createCalendarEvent, listCalendarTags, validateCalendarCreation } from "./calendar.js"
import { getCurrentDailySummaryDate } from "./daily-summary.js"
import { createTodo, validateTodoCreation } from "./todos.js"
import { correctMemoryProfile, MemoryValidationError } from "./memory.js"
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
  origin: "web" | "android" | "windows"
  device_id: string | null
  source_event_id: string
  reply_event_id: string
  kind: Candidate["kind"]
  draft_json: string
  version: number
  expires_at: string
  status: "pending" | "confirmed" | "dismissed" | "expired"
  confirmation_event_id: string | null
  dismissal_event_id: string | null
  dismissed_at: string | null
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
  if (conversation !== undefined && !isPersonalChat(conversation) &&
      (typeof conversation !== "string" || !isWebConversationId(conversation))) return null
  // Only createWorkspaceEvent's authenticated mobileDeviceId can set this namespace.
  if (payload.page === "android" || payload.page === "windows") {
    if (!conversation?.startsWith("mobile:")) return null
    return { text: payload.text, origin: payload.page, deviceId: conversation.slice("mobile:".length) }
  }
  if (conversation && !isPersonalChat(conversation) && !conversation.startsWith("workspace:")) return null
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

function readBoundDraft(value: unknown, input: string): Candidate | null {
  const result = candidate.safeParse(value)
  if (!result.success) return null
  const action = result.data
  if (action.kind === "memoryProposal") {
    if (!/记住|偏好|\bremember\b/i.test(input) || !isReviewableText(input)) return null
    // This tool sees only this input. Permit paraphrases with an anchor in it.
    const compact = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
    const source = compact(input.replace(/记住|偏好|\bremember\b/gi, ""))
    const value = compact(action.draft.proposedValue)
    if (!source.includes(value) && ![...value.matchAll(/(?=(..))/gu)].some(m => source.includes(m[1]))) return null
  } else if (!relatedTitle(input, action.draft.title)) return null
  if (action.kind === "todo" && action.draft.projectId && !input.includes(action.draft.projectId)) return null
  return action
}

function validateCandidate(value: unknown, input: string): Candidate | null {
  const action = readBoundDraft(value, input)
  if (!action) return null
  try {
    if (action.kind === "todo") {
      action.draft.title = validateTodoCreation(action.draft).title
    }
    if (action.kind === "calendar") validateCalendarCreation(action.draft)
    return action
  } catch {
    return null
  }
}

export { hasActionCue }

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
  if (!input) return false
  let savedMemory = false
  const expiresAt = new Date(Date.parse(reply.timestamp) + ACTION_TTL_MS).toISOString()
  for (const { kind, draft } of actions) {
    const result = run(`INSERT INTO chat_actions (id, source_event_id, reply_event_id, kind, draft_json, version, expires_at, origin, device_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomUUID(), source.id, reply.id, kind, JSON.stringify(draft), ACTION_VERSION, expiresAt, input.origin, input.deviceId])
    if (kind === "memoryProposal" && result.changes === 1) savedMemory = true
  }
  return savedMemory
}

function pendingDraft(row: ActionRow, input: string): Candidate | null {
  if (row.status !== "pending" || row.version !== ACTION_VERSION || !(Date.parse(row.expires_at) > Date.now())) return null
  return validateCandidate({ kind: row.kind, draft: parseObject(row.draft_json) }, input)
}

export type ChatAction = Candidate & { actionId: string; sourceEventId: string }

// Sync sees all bound cards. The legacy projection still returns only the
// caller's pending, currently valid drafts.
function boundActions(replyIds: string[]) {
  if (!replyIds.length) return []
  const rows = query<ActionRow & { confirmed_at: string | null; audit: string | null }>(`SELECT a.*, audit.timestamp AS confirmed_at, audit.payload AS audit FROM chat_actions a
    JOIN conversation_jobs j ON j.source_event_id = a.source_event_id AND j.reply_event_id = a.reply_event_id
    LEFT JOIN events audit ON audit.id = a.confirmation_event_id
    WHERE j.status = 'succeeded'
      AND a.reply_event_id IN (${replyIds.map(() => "?").join(",")}) ORDER BY a.rowid`,
    replyIds)
  const sources = new Map(getEventsByIds(rows.map(row => row.source_event_id)).map(event => [event.id, event]))
  const replies = new Map(getEventsByIds(rows.map(row => row.reply_event_id)).map(event => [event.id, event]))
  return rows.flatMap(row => {
    const source = sources.get(row.source_event_id)
    const input = source && actionInput(source)
    if (!input || input.origin !== row.origin || input.deviceId !== row.device_id) return []
    const reply = replies.get(row.reply_event_id)
    if (reply?.source !== "system" || reply.type !== "companion_reply" || !isUserReadable(parseObject(reply.metadata)) ||
      parseObject(reply.payload)?.in_reply_to !== row.source_event_id) return []
    return [{ row, input }]
  })
}

export function chatActionsByReply(replyIds: string[], deviceId: string | null = null) {
  const results = new Map<string, ChatAction[]>()
  for (const { row, input } of boundActions(replyIds)) {
    if (input.deviceId !== deviceId) continue
    const action = pendingDraft(row, input.text)
    if (!action) continue
    const items = results.get(row.reply_event_id) ?? []
    items.push({ actionId: row.id, sourceEventId: row.source_event_id, ...action })
    results.set(row.reply_event_id, items)
  }
  return results
}

export function listChatActions(replyId: string, deviceId?: string) {
  return chatActionsByReply([replyId], deviceId).get(replyId) ?? []
}

export type SyncedAction = Candidate & {
  actionId: string
  status: ActionRow["status"]
  expiresAt: string
  canConfirm: boolean
  canDismiss: boolean
  confirmedAt?: string
  dismissedAt?: string
  result?: { kind: Candidate["kind"]; targetId: string; directApply?: boolean }
}

export function syncedActionsByReply(replyIds: string[], deviceId: string | null) {
  const results = new Map<string, SyncedAction[]>()
  for (const { row, input } of boundActions(replyIds)) {
    // A deleted calendar tag can prevent confirmation but must not erase
    // an already saved draft or prevent dismissal.
    const action = readBoundDraft({ kind: row.kind, draft: parseObject(row.draft_json) }, input.text)
    if (!action) continue
    const allowed = input.deviceId === deviceId && row.status === "pending" && row.version === ACTION_VERSION
    const items = results.get(row.reply_event_id) ?? []
    items.push({
      ...action, actionId: row.id, status: row.status, expiresAt: row.expires_at,
      canDismiss: allowed, canConfirm: allowed,
      ...(row.confirmed_at ? { confirmedAt: row.confirmed_at } : {}),
      ...(row.dismissed_at ? { dismissedAt: row.dismissed_at } : {}),
      ...(row.target_id ? { result: { kind: row.kind, targetId: row.target_id,
        ...(row.audit && parseObject(row.audit)?.direct_apply === true ? { directApply: true } : {}) } } : {}),
    })
    results.set(row.reply_event_id, items)
  }
  return results
}

export function expirePendingChatActions() {
  run("UPDATE chat_actions SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?", [new Date().toISOString()])
}

export function resolveChatAction(
  operation: "confirm" | "dismiss", actionId: string, requestId: string, deviceId: string | null = null, directApply?: boolean,
) {
  const outcome = withImmediateTransaction(() => {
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
    if (directApply !== undefined && (operation !== "confirm" || row.kind !== "memoryProposal")) {
      throw new MemoryValidationError("directApply requires memoryProposal")
    }
    if (row.status === "confirmed" && operation === "confirm") {
      const audit = row.confirmation_event_id && getEventById(row.confirmation_event_id)
      const applied = audit && parseObject(audit.payload)?.direct_apply === true
      return { eventId: row.confirmation_event_id, kind: row.kind, targetId: row.target_id, duplicate: true,
        ...(applied ? { directApply: true } : {}) }
    }
    if (row.status === "dismissed" && operation === "dismiss") {
      return { eventId: row.dismissal_event_id, actionId, status: row.status, dismissedAt: row.dismissed_at, duplicate: true }
    }
    if (row.status !== "pending" || row.version !== ACTION_VERSION) throw new ChatActionConflictError()
    if (!(Date.parse(row.expires_at) > Date.now())) {
      run("UPDATE chat_actions SET status = 'expired' WHERE id = ? AND status = 'pending'", [actionId])
      return null // Commit expiration before reporting the conflict.
    }
    const audit = {
      action_id: row.id, source_event_id: row.source_event_id, reply_event_id: reply.id,
      kind: row.kind, version: row.version,
    }
    if (operation === "dismiss") {
      const event = insertEvent(createChatActionEvent("chat_action_dismissed", audit))
      const result = run(`UPDATE chat_actions SET status = 'dismissed', request_id = ?, dismissal_event_id = ?, dismissed_at = ?
        WHERE id = ? AND status = 'pending'`, [requestId, event.id, event.timestamp, row.id])
      if (result.changes !== 1) throw new ChatActionConflictError()
      return { eventId: event.id, actionId, status: "dismissed", dismissedAt: event.timestamp, duplicate: false }
    }
    const action = pendingDraft(row, input.text)
    if (!action) throw new ChatActionConflictError()
    if (directApply && (!hasActionCue(input.text) ||
        !/^(?:请\s*)?(?:帮我|给我|替我)?\s*(?:记住|remember\b|(?:我的?)?偏好[：:])/iu.test(input.text.trim()) ||
        !/偏好|习惯|喜欢|希望|以后|总是|优先|倾向|prefer|always|like/i.test(input.text) ||
        /倾向|好像|不确定|情绪|心情|也许|可能|暂时|难过|焦虑|生气|伤心/.test(input.text))) {
      throw new ChatActionConflictError()
    }
    const event = insertEvent(createChatActionEvent("chat_action_confirmed",
      { ...audit, ...(directApply ? { direct_apply: true } : {}) }))
    const targetId = directApply && action.kind === "memoryProposal"
      ? correctMemoryProfile({ key: action.draft.key, value: action.draft.proposedValue, reason: "用户确认直接记住偏好" },
        row.source_event_id).profile.id
      : createTarget(action, row.source_event_id)
    const result = run(`UPDATE chat_actions SET status = 'confirmed', request_id = ?, confirmation_event_id = ?, target_id = ?
      WHERE id = ? AND status = 'pending' AND version = ?`, [requestId, event.id, targetId, row.id, ACTION_VERSION])
    if (result.changes !== 1) throw new ChatActionConflictError()
    return { eventId: event.id, kind: action.kind, targetId, duplicate: false, ...(directApply ? { directApply: true } : {}) }
  })
  if (!outcome) throw new ChatActionConflictError()
  return outcome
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
