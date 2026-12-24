import { PersonaApiError, postPersonaJson } from "../../shared/api/personaApi"
import { getInclusiveAllDayEndDate, toLocalDateKey } from "../workspace/dateUtils"
import { notifyMemoryProposalsChanged } from "../workspace/followUpApi"
import { notifyRuntimeWorkChanged } from "../workspace/runtimeWorkApi"
import { createChatRequestId } from "./conversationId"

export type ChatActionKind = "todo" | "calendar" | "memoryProposal"
export type ChatActionStatus = "pending" | "confirmed" | "dismissed" | "expired"
export type ChatActionOperation = "confirm" | "dismiss" | "undo"

export interface TodoActionDraft {
  title: string
  dueDate?: string
  projectId?: string
}

export type CalendarActionSchedule =
  | { kind: "allDay"; startDate: string; endDate: string }
  | { kind: "timed"; startsAt: string; endsAt: string; timeZone?: string }

export interface CalendarActionDraft {
  title: string
  tagId: string
  schedule: CalendarActionSchedule
}

export interface MemoryProposalActionDraft {
  key: string
  proposedValue: string
}

export interface ChatActionResult {
  kind: ChatActionKind
  targetId: string
  directApply?: boolean
  autoApplied?: boolean
}

interface ChatActionBase {
  actionId: string
  sourceEventId: string
  status: ChatActionStatus
  expiresAt?: string
  canConfirm: boolean
  canDismiss: boolean
  canUndo?: boolean
  autoApplied?: boolean
  undone?: boolean
  confirmedAt?: string
  dismissedAt?: string
  result?: ChatActionResult
}

export type ChatActionItem =
  | (ChatActionBase & { kind: "todo"; draft: TodoActionDraft })
  | (ChatActionBase & { kind: "calendar"; draft: CalendarActionDraft })
  | (ChatActionBase & { kind: "memoryProposal"; draft: MemoryProposalActionDraft })

export interface ConfirmChatActionResponse {
  eventId: string
  kind: ChatActionKind
  targetId: string
  duplicate: boolean
  directApply?: boolean
}

export interface DismissChatActionResponse {
  eventId: string
  actionId: string
  status: "dismissed"
  dismissedAt: string | null
  duplicate: boolean
}

export interface UndoChatActionResponse {
  eventId: string
  kind: ChatActionKind
  targetId: string
  duplicate: boolean
  undone: boolean
}

export interface ChatActionSummaryDetail {
  label: string
  value: string
}

export interface ChatActionSummary {
  kind: ChatActionKind
  kindLabel: string
  title: string
  details: ChatActionSummaryDetail[]
}

/** Transient-only client UI state; authoritative terminal outcomes live on the server. */
export type ChatActionTransientStatus =
  | "confirming"
  | "dismissing"
  | "undoing"
  | "undone"
  | "conflict"
  | "error"

export interface ChatActionTransientState {
  status: ChatActionTransientStatus
  operation?: ChatActionOperation
  directApply?: boolean
  requestId?: string
  errorMessage?: string
}

export type ChatActionDisplayMode =
  | "undone"
  | "auto_applied"
  | "confirmed"
  | "dismissed"
  | "expired"
  | "readonly_pending"
  | "pending"

export interface ChatActionDisplayState {
  mode: ChatActionDisplayMode
  statusLabel: string | null
  showUndoButton: boolean
  visualStatus: string
}

export const CHAT_ACTION_STATE_EVENT = "persona-chat-action-state-change"

const sharedActionStateMap = new Map<string, ChatActionTransientState>()

export function getSharedChatActionState(actionId: string): ChatActionTransientState | undefined {
  return sharedActionStateMap.get(actionId)
}

export function setSharedChatActionState(actionId: string, state: ChatActionTransientState | null): void {
  if (state === null) {
    sharedActionStateMap.delete(actionId)
  } else {
    sharedActionStateMap.set(actionId, state)
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CHAT_ACTION_STATE_EVENT, { detail: { actionId, state } }))
  }
}

export function isChatActionKind(value: unknown): value is ChatActionKind {
  return value === "todo" || value === "calendar" || value === "memoryProposal"
}

export function isChatActionStatus(value: unknown): value is ChatActionStatus {
  return value === "pending" || value === "confirmed" || value === "dismissed" || value === "expired"
}

export function chatActionKindLabel(kind: ChatActionKind): string {
  if (kind === "todo") return "待办"
  if (kind === "calendar") return "日程"
  return "记忆提案"
}

function readTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function normalizeCalendarSchedule(raw: unknown): CalendarActionSchedule | null {
  if (!raw || typeof raw !== "object") return null
  const schedule = raw as Record<string, unknown>
  if (schedule.kind === "allDay") {
    const startDate = readTrimmedString(schedule.startDate)
    if (!startDate) return null
    const endDate = readTrimmedString(schedule.endDate) || startDate
    return { kind: "allDay", startDate, endDate }
  }
  if (schedule.kind === "timed") {
    const startsAt = readTrimmedString(schedule.startsAt)
    const endsAt = readTrimmedString(schedule.endsAt)
    if (!startsAt || !endsAt) return null
    const timeZone = readTrimmedString(schedule.timeZone)
    return timeZone ? { kind: "timed", startsAt, endsAt, timeZone } : { kind: "timed", startsAt, endsAt }
  }
  return null
}

function stringifyProposedValue(value: unknown): string {
  if (typeof value === "string") return value.trim()
  if (value === null || value === undefined) return ""
  try {
    return JSON.stringify(value)
  } catch {
    return ""
  }
}

function normalizeActionResult(raw: unknown): ChatActionResult | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const record = raw as Record<string, unknown>
  const targetId = readTrimmedString(record.targetId)
  if (!isChatActionKind(record.kind) || !targetId) return undefined
  return {
    kind: record.kind,
    targetId,
    ...(typeof record.directApply === "boolean" ? { directApply: record.directApply } : {}),
    ...(typeof record.autoApplied === "boolean" ? { autoApplied: record.autoApplied } : {}),
  }
}

/**
 * Defensively normalizes `actions[]` from `GET /api/chat/sync` or `POST /api/chat`.
 * Drops malformed entries, preserves authoritative 4-state sync fields, and strips
 * any non-whitelisted internal analysis fields.
 */
export function normalizeChatActions(raw: unknown, fallbackSourceEventId = ""): ChatActionItem[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const normalized: ChatActionItem[] = []

  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const record = item as Record<string, unknown>
    const actionId = readTrimmedString(record.actionId)
    const kind = record.kind
    const rawDraft = record.draft
    if (!actionId || seen.has(actionId) || !isChatActionKind(kind) || !rawDraft || typeof rawDraft !== "object") {
      continue
    }
    const sourceEventId = readTrimmedString(record.sourceEventId) || fallbackSourceEventId
    const status: ChatActionStatus = isChatActionStatus(record.status) ? record.status : "pending"
    const canConfirm = typeof record.canConfirm === "boolean" ? record.canConfirm : status === "pending"
    const canDismiss = typeof record.canDismiss === "boolean" ? record.canDismiss : status === "pending"
    const expiresAt = readTrimmedString(record.expiresAt) || undefined
    const confirmedAt = readTrimmedString(record.confirmedAt) || undefined
    const dismissedAt = readTrimmedString(record.dismissedAt) || undefined
    const result = normalizeActionResult(record.result)
    const autoApplied = typeof record.autoApplied === "boolean"
      ? record.autoApplied
      : result?.autoApplied === true
        ? true
        : undefined
    const canUndo = typeof record.canUndo === "boolean" ? record.canUndo : undefined
    const undone = typeof record.undone === "boolean" ? record.undone : undefined

    const base: ChatActionBase = {
      actionId,
      sourceEventId,
      status,
      canConfirm,
      canDismiss,
      ...(typeof canUndo === "boolean" ? { canUndo } : {}),
      ...(typeof autoApplied === "boolean" ? { autoApplied } : {}),
      ...(typeof undone === "boolean" ? { undone } : {}),
      ...(expiresAt ? { expiresAt } : {}),
      ...(confirmedAt ? { confirmedAt } : {}),
      ...(dismissedAt ? { dismissedAt } : {}),
      ...(result ? { result } : {}),
    }

    const draftObj = rawDraft as Record<string, unknown>

    if (kind === "todo") {
      const title = readTrimmedString(draftObj.title)
      if (!title) continue
      const dueDate = readTrimmedString(draftObj.dueDate)
      const projectId = readTrimmedString(draftObj.projectId)
      seen.add(actionId)
      normalized.push({
        ...base,
        kind: "todo",
        draft: {
          title,
          ...(dueDate ? { dueDate } : {}),
          ...(projectId ? { projectId } : {}),
        },
      })
      continue
    }

    if (kind === "calendar") {
      const title = readTrimmedString(draftObj.title)
      const schedule = normalizeCalendarSchedule(draftObj.schedule)
      if (!title || !schedule) continue
      const tagId = readTrimmedString(draftObj.tagId)
      seen.add(actionId)
      normalized.push({
        ...base,
        kind: "calendar",
        draft: { title, tagId, schedule },
      })
      continue
    }

    if (kind === "memoryProposal") {
      const key = readTrimmedString(draftObj.key)
      const proposedValue = stringifyProposedValue(draftObj.proposedValue)
      if (!key || !proposedValue) continue
      seen.add(actionId)
      normalized.push({
        ...base,
        kind: "memoryProposal",
        draft: { key, proposedValue },
      })
    }
  }

  return normalized
}

export function formatCalendarTagLabel(tagId: string): string {
  if (tagId === "focus") return "专注"
  if (tagId === "meeting") return "会议"
  if (tagId === "personal") return "个人"
  if (tagId === "reminder") return "提醒"
  return tagId
}

export function formatActionScheduleSummary(schedule: CalendarActionSchedule): string {
  if (schedule.kind === "allDay") {
    const inclusiveEnd = getInclusiveAllDayEndDate(schedule.startDate, schedule.endDate)
    return inclusiveEnd > schedule.startDate
      ? `${schedule.startDate} 至 ${inclusiveEnd} 全天`
      : `${schedule.startDate} 全天`
  }

  const start = new Date(schedule.startsAt)
  const end = new Date(schedule.endsAt)
  if (Number.isNaN(start.getTime())) {
    return schedule.timeZone ? `${schedule.startsAt} (${schedule.timeZone})` : schedule.startsAt
  }
  const startDate = toLocalDateKey(start)
  const startTime = start.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })
  if (Number.isNaN(end.getTime())) {
    return `${startDate} ${startTime}${schedule.timeZone ? ` · ${schedule.timeZone}` : ""}`
  }
  const endDate = toLocalDateKey(end)
  const endTime = end.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })
  const range = endDate === startDate
    ? `${startDate} ${startTime}–${endTime}`
    : `${startDate} ${startTime} 至 ${endDate} ${endTime}`
  return schedule.timeZone ? `${range} · ${schedule.timeZone}` : range
}

function formatMemoryDraftValue(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as unknown
    return typeof parsed === "string" ? parsed : JSON.stringify(parsed)
  } catch {
    return raw
  }
}

export function summarizeChatAction(action: ChatActionItem): ChatActionSummary {
  if (action.kind === "todo") {
    const details: ChatActionSummaryDetail[] = []
    if (action.draft.dueDate) details.push({ label: "截止", value: action.draft.dueDate })
    if (action.draft.projectId) details.push({ label: "项目", value: action.draft.projectId })
    return {
      kind: "todo",
      kindLabel: chatActionKindLabel("todo"),
      title: action.draft.title,
      details,
    }
  }

  if (action.kind === "calendar") {
    const details: ChatActionSummaryDetail[] = [
      { label: "时间", value: formatActionScheduleSummary(action.draft.schedule) },
    ]
    if (action.draft.tagId) {
      details.push({ label: "标签", value: formatCalendarTagLabel(action.draft.tagId) })
    }
    return {
      kind: "calendar",
      kindLabel: chatActionKindLabel("calendar"),
      title: action.draft.title,
      details,
    }
  }

  return {
    kind: "memoryProposal",
    kindLabel: chatActionKindLabel("memoryProposal"),
    title: action.draft.key,
    details: [{ label: "拟写入", value: formatMemoryDraftValue(action.draft.proposedValue) }],
  }
}

/**
 * Resolves the strict rendering state priority for ChatActionCards.
 * Auto-apply & undo states apply exclusively to `kind === "todo"`;
 * `calendar` and `memoryProposal` retain their exact existing behavior.
 */
export function resolveChatActionDisplayState(
  action: ChatActionItem,
  transient?: ChatActionTransientState,
): ChatActionDisplayState {
  if (action.kind === "todo") {
    if (action.undone === true || transient?.status === "undone") {
      const hasUndoConflict = transient?.operation === "undo" && transient.status === "conflict"
      return {
        mode: "undone",
        statusLabel: "已撤销",
        showUndoButton: false,
        visualStatus: hasUndoConflict ? "conflict" : "undone",
      }
    }

    if (action.status === "confirmed") {
      const undoVisual =
        transient?.operation === "undo"
        && (transient.status === "undoing" || transient.status === "conflict" || transient.status === "error")
          ? transient.status
          : "confirmed"
      if (action.autoApplied === true) {
        return {
          mode: "auto_applied",
          statusLabel: "已加入待办",
          showUndoButton: action.canUndo === true,
          visualStatus: undoVisual,
        }
      }
      return {
        mode: "confirmed",
        statusLabel: "已添加",
        showUndoButton: action.canUndo === true,
        visualStatus: undoVisual,
      }
    }
  } else if (action.status === "confirmed") {
    return {
      mode: "confirmed",
      statusLabel:
        action.kind === "memoryProposal"
          ? (action.result?.directApply ? "已记住" : "已加入待审")
          : "已添加",
      showUndoButton: false,
      visualStatus: "confirmed",
    }
  }

  if (action.status === "dismissed") {
    return {
      mode: "dismissed",
      statusLabel: "已忽略",
      showUndoButton: false,
      visualStatus: "dismissed",
    }
  }

  if (action.status === "expired") {
    return {
      mode: "expired",
      statusLabel: "已过期",
      showUndoButton: false,
      visualStatus: "expired",
    }
  }

  if (!action.canConfirm && !action.canDismiss) {
    return {
      mode: "readonly_pending",
      statusLabel: "待原设备确认",
      showUndoButton: false,
      visualStatus: "pending",
    }
  }

  return {
    mode: "pending",
    statusLabel: null,
    showUndoButton: false,
    visualStatus: transient ? transient.status : "pending",
  }
}

/**
 * Collects unseen active auto-applied todo actionIds and records them in `seenIds`
 * so runtime todo refreshes fire exactly once per newly created/synced auto-todo.
 */
export function collectUnseenAutoAppliedTodoActionIds(
  actions: readonly ChatActionItem[],
  seenIds: Set<string>,
): string[] {
  const newlySeen: string[] = []
  for (const action of actions) {
    if (
      action.kind === "todo"
      && action.status === "confirmed"
      && action.autoApplied === true
      && action.undone !== true
      && !seenIds.has(action.actionId)
    ) {
      seenIds.add(action.actionId)
      newlySeen.push(action.actionId)
    }
  }
  return newlySeen
}

/**
 * Collects unseen undone todo actionIds and records them in `seenIds`
 * so delta sync from another device can also refresh the local todo list once.
 */
export function collectUnseenUndoneTodoActionIds(
  actions: readonly ChatActionItem[],
  seenIds: Set<string>,
): string[] {
  const newlySeen: string[] = []
  for (const action of actions) {
    if (
      action.kind === "todo"
      && action.undone === true
      && !seenIds.has(action.actionId)
    ) {
      seenIds.add(action.actionId)
      newlySeen.push(action.actionId)
    }
  }
  return newlySeen
}

/**
 * Reuses the exact same `requestId` when retrying a failed confirm, dismiss, or undo for
 * a given `(actionId, operation)` so backend idempotency guarantees single execution.
 */
export function getOrCreateActionRequestId(
  actionId: string,
  operation: ChatActionOperation,
  store: Map<string, string>,
): string {
  const key = `${operation}:${actionId}`
  const existing = store.get(key)
  if (existing) return existing
  const created = createChatRequestId()
  store.set(key, created)
  return created
}

export function getOrCreateActionConfirmRequestId(
  actionId: string,
  store: Map<string, string>,
): string {
  return getOrCreateActionRequestId(actionId, "confirm", store)
}

export const CONVERSATION_ARCHIVED_ACTION_MESSAGE = "当前对话已归档，请先恢复后再操作"

export function isChatActionConversationArchivedError(error: unknown): boolean {
  if (!(error instanceof PersonaApiError) || error.status !== 409) return false
  if (error.message.trim().toLowerCase() === "conversation_archived") return true
  const payloadError =
    error.payload && typeof error.payload === "object" && "error" in error.payload
      ? (error.payload as { error?: unknown }).error
      : undefined
  return typeof payloadError === "string" && payloadError.trim().toLowerCase() === "conversation_archived"
}

export function classifyChatActionError(
  error: unknown,
  operation: ChatActionOperation = "confirm",
): {
  status: "conflict" | "error"
  message: string
  conversationArchived?: boolean
} {
  const verb = operation === "dismiss" ? "忽略" : operation === "undo" ? "撤销" : "确认"
  if (isChatActionConversationArchivedError(error)) {
    return {
      status: "conflict",
      conversationArchived: true,
      message: CONVERSATION_ARCHIVED_ACTION_MESSAGE,
    }
  }
  if (error instanceof PersonaApiError) {
    if (error.status === 409) {
      return {
        status: "conflict",
        message:
          operation === "undo"
            ? "该待办已撤销或已完成，无法撤销（409）。"
            : "该建议已失效或已被处理（409）。",
      }
    }
    if (error.status === 404) {
      return {
        status: "conflict",
        message:
          operation === "undo"
            ? "该待办记录不存在或无法撤销（404）。"
            : "该建议不存在或已过期（404）。",
      }
    }
    if (error.status === 400) {
      return {
        status: "error",
        message: "请求未通过校验，无法执行。",
      }
    }
    if (error.status && error.status >= 500) {
      return {
        status: "error",
        message: `服务暂时不可用，可点击${verb}重试。`,
      }
    }
  }
  return {
    status: "error",
    message: `网络异常，可点击${verb}重试。`,
  }
}

export function classifyChatActionConfirmError(error: unknown): {
  status: "conflict" | "error"
  message: string
  conversationArchived?: boolean
} {
  return classifyChatActionError(error, "confirm")
}

export function buildConfirmChatActionPayload(
  action: Pick<ChatActionItem, "kind">,
  requestId: string,
  directApply?: boolean,
): { requestId: string; directApply?: boolean } {
  if (action.kind === "memoryProposal" && typeof directApply === "boolean") {
    return { requestId, directApply }
  }
  return { requestId }
}

export async function confirmChatAction(
  action: ChatActionItem,
  requestId: string,
  options: {
    directApply?: boolean
    mutator?: <T>(path: string, body: unknown) => Promise<T>
  } = {},
): Promise<ConfirmChatActionResponse> {
  const mutator = options.mutator ?? postPersonaJson
  const payload = buildConfirmChatActionPayload(action, requestId, options.directApply)
  const response = await mutator<ConfirmChatActionResponse>(
    `/api/chat/actions/${encodeURIComponent(action.actionId)}/confirm`,
    payload,
  )
  notifyRuntimeWorkChanged()
  if (action.kind === "memoryProposal" || response?.kind === "memoryProposal") {
    notifyMemoryProposalsChanged()
  }
  return response
}

export async function dismissChatAction(
  action: ChatActionItem,
  requestId: string,
): Promise<DismissChatActionResponse> {
  return await postPersonaJson<DismissChatActionResponse>(
    `/api/chat/actions/${encodeURIComponent(action.actionId)}/dismiss`,
    { requestId },
  )
}

export async function undoChatAction(
  actionId: string,
  requestId: string,
  options: {
    mutator?: <T>(path: string, body: unknown) => Promise<T>
  } = {},
): Promise<UndoChatActionResponse> {
  const mutator = options.mutator ?? postPersonaJson
  const raw = await mutator<Partial<UndoChatActionResponse>>(
    `/api/chat/actions/${encodeURIComponent(actionId)}/undo`,
    { requestId },
  )
  const response: UndoChatActionResponse = {
    eventId: readTrimmedString(raw?.eventId),
    kind: isChatActionKind(raw?.kind) ? raw.kind : "todo",
    targetId: readTrimmedString(raw?.targetId),
    duplicate: Boolean(raw?.duplicate),
    undone: raw?.undone !== false,
  }
  notifyRuntimeWorkChanged()
  return response
}
