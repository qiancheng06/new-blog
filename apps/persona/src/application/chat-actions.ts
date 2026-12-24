import { requireChatConversation } from "./chat-conversations.js"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { hasActionCue, requestedTodos, suggestActions } from "../ai-runtime/operators/suggest-actions.js"
import { recordChatActivity } from "../domain/conversation-job/personal.js"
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
import { changeTodoStatus, createTodo, validateTodoCreation } from "./todos.js"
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
  request_id: string | null
  undo_event_id: string | null
  undo_request_id: string | null
  undone_at: string | null
  confirmed_at: string | null
  audit: string | null
  todo_status: string | null
}

export class ChatActionConflictError extends Error {}
export class ChatActionNotFoundError extends Error {}

function actionInput(event: EventRow) {
  if (event.source !== "web" || event.type !== "message") return null
  const metadata = parseObject(event.metadata)
  const payload = parseObject(event.payload)
  if (!metadata || !isUserReadable(metadata) || typeof payload?.text !== "string" || !isReviewableText(payload.text)) return null
  // createWorkspaceEvent stores authenticated identity in conversation_id,
  // independently of the shared chat_scope. Old device events lack a scope.
  const { conversation_id: identity, chat_scope: scope } = metadata
  if ("device_id" in metadata || "mobile_device_id" in metadata || "deviceId" in payload || "platform" in payload) return null
  if (identity !== undefined && !isPersonalChat(identity) &&
      (typeof identity !== "string" || !isWebConversationId(identity))) return null
  const namespace = identity?.toLowerCase()
  if (namespace?.startsWith("mobile:")) {
    if (scope !== undefined && !isPersonalChat(scope)) return null
    const deviceId = namespace.slice("mobile:".length)
    const device = queryOne<{ platform: "android" | "windows" }>("SELECT platform FROM mobile_devices WHERE id = ?", [deviceId])
    const platform = scope === undefined && payload.page === undefined ? "android" : payload.page
    if (!device || device.platform !== platform) return null
    return { conversationId: scope ?? "personal:main", text: payload.text, origin: device.platform, deviceId }
  }
  if ((scope !== undefined && (!isPersonalChat(scope) || scope !== identity)) || payload.page === "android" || payload.page === "windows") return null
  return { conversationId: scope ?? "personal:main", text: payload.text, origin: "web", deviceId: null }
}

// Allow paraphrases, but command words and dates alone cannot anchor a title.
function relatedTitle(input: string, title: string): boolean {
  const anchors = (value: string) => {
    const words = value.normalize("NFKC").toLowerCase()
      .replace(/今天|明天|后天|[本这下]?(?:星期|周)[一二三四五六日天]|上午|下午|早上|晚上|\d{1,2}点半?/gu, " ")
      .replace(/(?:加|建|记|创建|添加|新增|新建)(?:一?[个项条])?(?=待办)|待办(?:事项)?|任务|日程|日历|提醒我?|别忘了|安排|记一下|记录|记住|偏好|添加|新建|创建|顺便|帮我|给我|麻烦|一下|看看|提交|处理/gu, " ")
      .replace(/\b(?:todo|task|remind|schedule|add|create|please|me|the|to|tomorrow|today)\b/gu, " ")
    return [...words.matchAll(/[a-z][a-z0-9_-]+|(?=(\p{Script=Han}{2}))/gu)].map(m => m[1] ?? m[0])
  }
  const source = new Set(anchors(input))
  return anchors(title).some(word => source.has(word))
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
    if (!input || !hasActionCue(input) || (connection.apiKey && input.includes(connection.apiKey))) return []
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
  const requests = requestedTodos(input.text)
  let savedMemory = false
  const expiresAt = new Date(Date.parse(reply.timestamp) + ACTION_TTL_MS).toISOString()
  for (const value of actions) {
    const action = validateCandidate(value, input.text)
    if (!action) continue
    const id = randomUUID()
    const { kind, draft } = action
    let confirmation = null
    if (kind === "todo" && requests.some(request => relatedTitle(request, draft.title))) {
      confirmation = confirmTodo(draft, {
        action_id: id, source_event_id: source.id, reply_event_id: reply.id, kind, version: ACTION_VERSION, auto_applied: true,
      })
    }
    const result = run(`INSERT INTO chat_actions (id, source_event_id, reply_event_id, kind, draft_json, version, expires_at,
        origin, device_id, status, request_id, confirmation_event_id, target_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, source.id, reply.id, kind, JSON.stringify(draft), ACTION_VERSION, expiresAt, input.origin, input.deviceId,
      confirmation ? "confirmed" : "pending", confirmation ? "auto/" + id : null,
      confirmation?.event.id ?? null, confirmation?.targetId ?? null])
    if (result.changes !== 1) throw new ChatActionConflictError()
    if (kind === "memoryProposal") savedMemory = true
  }
  return savedMemory
}

function confirmTodo(draft: Extract<Candidate, { kind: "todo" }>["draft"], audit: Parameters<typeof createChatActionEvent>[1]) {
  const targetId = createTodo(draft).todo.id
  const event = insertEvent(createChatActionEvent("chat_action_confirmed", { ...audit, target_id: targetId }))
  return { event, targetId }
}

function pendingDraft(row: ActionRow, input: string): Candidate | null {
  if (row.status !== "pending" || row.version !== ACTION_VERSION || !(Date.parse(row.expires_at) > Date.now())) return null
  return validateCandidate({ kind: row.kind, draft: parseObject(row.draft_json) }, input)
}

type DraftCard = Candidate & { actionId: string; sourceEventId: string }
export type ChatAction = DraftCard & Partial<CardState>

const actionQuery = `SELECT a.*, audit.timestamp AS confirmed_at, audit.payload AS audit,
    undo.timestamp AS undone_at, CASE WHEN creation.id IS NOT NULL THEN todo.status END AS todo_status
  FROM chat_actions a
  LEFT JOIN events audit ON audit.id = a.confirmation_event_id AND audit.type = 'chat_action_confirmed' AND audit.source = 'web'
  LEFT JOIN events undo ON undo.id = a.undo_event_id
  LEFT JOIN todos todo ON a.kind = 'todo' AND todo.id = a.target_id
  LEFT JOIN events creation ON creation.id = todo.source_event_id AND creation.source = 'web' AND creation.type = 'todo'
    AND todo.title = json_extract(a.draft_json, '$.title')`

function undoableTodo(row: ActionRow): boolean {
  if (row.kind !== "todo" || row.status !== "confirmed" || row.undo_event_id || row.version !== ACTION_VERSION ||
      !row.todo_status || !["open", "waiting", "cancelled"].includes(row.todo_status)) return false
  const audit = row.audit && parseObject(row.audit)
  // Older manual confirmations stored the target only on chat_actions.
  return Boolean(audit && audit.action_id === row.id && audit.source_event_id === row.source_event_id &&
    audit.reply_event_id === row.reply_event_id && audit.kind === row.kind && audit.version === row.version &&
    (audit.target_id === undefined || audit.target_id === row.target_id))
}

function boundActions(replyIds: string[]) {
  if (!replyIds.length) return []
  const rows = query<ActionRow>(`${actionQuery}
    JOIN conversation_jobs j ON j.source_event_id = a.source_event_id AND j.reply_event_id = a.reply_event_id
    WHERE j.status = 'succeeded'
      AND a.reply_event_id IN (${replyIds.map(() => "?").join(",")}) ORDER BY a.rowid`,
    replyIds)
  const sources = new Map(getEventsByIds(rows.map(row => row.source_event_id)).map(event => [event.id, actionInput(event)]))
  const replies = new Map(getEventsByIds(rows.map(row => row.reply_event_id)).map(event => [event.id, event]))
  return rows.flatMap(row => {
    const input = sources.get(row.source_event_id)
    if (!input || input.origin !== row.origin || input.deviceId !== row.device_id) return []
    const reply = replies.get(row.reply_event_id)
    if (reply?.source !== "system" || reply.type !== "companion_reply" || !isUserReadable(parseObject(reply.metadata)) ||
      parseObject(reply.payload)?.in_reply_to !== row.source_event_id) return []
    return [{ row, input }]
  })
}

export type SyncedAction = DraftCard & CardState
interface CardState {
  status: ActionRow["status"]
  expiresAt: string
  canConfirm: boolean
  canDismiss: boolean
  canUndo: boolean
  autoApplied?: true
  undone?: true
  confirmedAt?: string
  dismissedAt?: string
  result?: { kind: Candidate["kind"]; targetId: string; directApply?: boolean; autoApplied?: true }
}

function projectCard(row: ActionRow, action: Candidate, owner: boolean): SyncedAction {
  const allowed = owner && row.status === "pending" && row.version === ACTION_VERSION
  const audit = row.audit && parseObject(row.audit)
  const auto = audit && audit.auto_applied === true && row.kind === "todo" ? { autoApplied: true as const } : {}
  const dismissedAt = row.undone_at ?? row.dismissed_at
  return {
    ...action, actionId: row.id, sourceEventId: row.source_event_id, expiresAt: row.expires_at,
    status: row.undo_event_id ? "dismissed" : row.status,
    canDismiss: allowed, canConfirm: allowed, canUndo: owner && undoableTodo(row),
    ...auto, ...(row.undo_event_id ? { undone: true } : {}),
    ...(row.confirmed_at ? { confirmedAt: row.confirmed_at } : {}),
    ...(dismissedAt ? { dismissedAt } : {}),
    ...(row.target_id ? { result: { kind: row.kind, targetId: row.target_id, ...auto,
      ...(audit && audit.direct_apply === true ? { directApply: true } : {}) } } : {}),
  }
}

// Keep the four-field pending receipt. Include the current state of a created
// Todo on first delivery and replay, even after an undo.
export function chatActionsByReply(replyIds: string[], deviceId: string | null = null) {
  const results = new Map<string, ChatAction[]>()
  for (const { row, input } of boundActions(replyIds)) {
    if (input.deviceId !== deviceId) continue
    const created = row.kind === "todo" && row.status === "confirmed"
    const action = created ? readBoundDraft({ kind: row.kind, draft: parseObject(row.draft_json) }, input.text)
      : pendingDraft(row, input.text)
    if (!action) continue
    const items = results.get(row.reply_event_id) ?? []
    items.push(created ? projectCard(row, action, true) : { actionId: row.id, sourceEventId: row.source_event_id, ...action })
    results.set(row.reply_event_id, items)
  }
  return results
}

export function listChatActions(replyId: string, deviceId?: string) {
  return chatActionsByReply([replyId], deviceId).get(replyId) ?? []
}

export function syncedActionsByReply(replyIds: string[], deviceId: string | null) {
  const results = new Map<string, SyncedAction[]>()
  for (const { row, input } of boundActions(replyIds)) {
    // A deleted calendar tag can prevent confirmation but must not erase
    // an already saved draft or prevent dismissal.
    const action = readBoundDraft({ kind: row.kind, draft: parseObject(row.draft_json) }, input.text)
    if (!action) continue
    const items = results.get(row.reply_event_id) ?? []
    items.push(projectCard(row, action, input.deviceId === deviceId))
    results.set(row.reply_event_id, items)
  }
  return results
}

export function expirePendingChatActions() {
  run("UPDATE chat_actions SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?", [new Date().toISOString()])
}

export function resolveChatAction(
  operation: "confirm" | "dismiss" | "undo", actionId: string, requestId: string, deviceId: string | null = null, directApply?: boolean,
) {
  const outcome = withImmediateTransaction(() => {
    const row = queryOne<ActionRow>(actionQuery + " WHERE a.id = ?", [actionId])
    if (!row || row.device_id !== deviceId) throw new ChatActionNotFoundError()
    const source = getEventById(row.source_event_id)
    const input = source && actionInput(source)
    if (!input || input.origin !== row.origin || input.deviceId !== deviceId) throw new ChatActionNotFoundError()
    const reply = getEventById(row.reply_event_id)
    const job = getConversationJobBySourceEventId(row.source_event_id)
    if (!reply || !isUserReadable(parseObject(reply.metadata))) throw new ChatActionNotFoundError()
    if (job?.status !== "succeeded" || job.reply_event_id !== reply.id ||
        reply.source !== "system" || reply.type !== "companion_reply" ||
        parseObject(reply.payload)?.in_reply_to !== row.source_event_id) throw new ChatActionConflictError()
    requireChatConversation(input.conversationId, true)
    if (queryOne("SELECT 1 FROM chat_actions WHERE (request_id = ? OR undo_request_id = ?) AND id <> ?", [requestId, requestId, actionId])) {
      throw new ChatActionConflictError()
    }
    if (directApply !== undefined && (operation !== "confirm" || row.kind !== "memoryProposal")) {
      throw new MemoryValidationError("directApply requires memoryProposal")
    }
    const audit = {
      action_id: row.id, source_event_id: row.source_event_id, reply_event_id: reply.id,
      kind: row.kind, version: row.version,
    }
    if (row.undo_event_id) {
      if (operation !== "undo" || row.undo_request_id !== requestId) throw new ChatActionConflictError()
      return { eventId: row.undo_event_id, kind: row.kind, targetId: row.target_id, duplicate: true, undone: true }
    }
    if (operation === "undo") {
      if (row.request_id === requestId || !row.target_id || !row.confirmation_event_id || !undoableTodo(row) ||
          !readBoundDraft({ kind: row.kind, draft: parseObject(row.draft_json) }, input.text)) throw new ChatActionConflictError()
      const reason = "用户撤销对话创建的待办"
      if (row.todo_status !== "cancelled") changeTodoStatus({ id: row.target_id, status: "cancelled", reason })
      const event = insertEvent(createChatActionEvent("chat_action_undone", {
        ...audit, reason, target_id: row.target_id, confirmation_event_id: row.confirmation_event_id,
      }))
      const result = run(`UPDATE chat_actions SET undo_request_id = ?, undo_event_id = ?
        WHERE id = ? AND status = 'confirmed' AND kind = 'todo' AND undo_event_id IS NULL`, [requestId, event.id, row.id])
      if (result.changes !== 1) throw new ChatActionConflictError()
      recordChatActivity(job.id, "action")
      return { eventId: event.id, kind: row.kind, targetId: row.target_id, duplicate: false, undone: true }
    }
    if (row.status === "confirmed" && operation === "confirm") {
      const applied = row.audit && parseObject(row.audit)?.direct_apply === true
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
    const { event, targetId } = action.kind === "todo" ? confirmTodo(action.draft, audit) : {
      event: insertEvent(createChatActionEvent("chat_action_confirmed", { ...audit, ...(directApply ? { direct_apply: true } : {}) })),
      targetId: directApply && action.kind === "memoryProposal"
        ? correctMemoryProfile({ key: action.draft.key, value: action.draft.proposedValue, reason: "用户确认直接记住偏好" },
          row.source_event_id).profile.id
        : createTarget(action, row.source_event_id),
    }
    const result = run(`UPDATE chat_actions SET status = 'confirmed', request_id = ?, confirmation_event_id = ?, target_id = ?
      WHERE id = ? AND status = 'pending' AND version = ?`, [requestId, event.id, targetId, row.id, ACTION_VERSION])
    if (result.changes !== 1) throw new ChatActionConflictError()
    return { eventId: event.id, kind: action.kind, targetId, duplicate: false, ...(directApply ? { directApply: true } : {}) }
  })
  if (!outcome) throw new ChatActionConflictError()
  return outcome
}

function createTarget(action: Exclude<Candidate, { kind: "todo" }>, sourceEventId: string): string {
  switch (action.kind) {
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
