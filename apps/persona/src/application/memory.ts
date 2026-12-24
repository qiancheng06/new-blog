import { z } from "zod"
import { unsafeDisplayText } from "./visible-content.js"
import { visibleMemory } from "../domain/memory/visibility.js"
import { isTodoDueDate } from "../domain/todo/validation.js"
import { requireDeviceSummary } from "./daily-review.js"
import {
  getMemoryStats,
  getMemoryProfileById,
  getMemoryTopicById,
  inspectMemory,
  inspectMemorySources,
  pageMemoryProfile, pageMemoryTimelineEvents, pageMemoryTopics,
  appendTimelineEvents, editTimeline, getTimelineById, changeTimelineState,
  getProfileByKey, getTopicByName, pinMemory, upsertTopicUpdates,
  upsertProfileUpdates,
  updateProfileState,
  updateTopicState,
  type MemoryListState,
  type MemoryInspection,
  type MemorySourceInspection,
  type ProfileListOptions,
  type ProfileRow,
  type TimelineEventRow,
  type TimelineListOptions,
  type TopicListOptions,
  type TopicRow,
  searchMemoryPage,
  normalizeMemorySearchQuery,
  type MemorySearchResult,
} from "../domain/memory/index.js"
import {
  getMemoryProposalById,
  pageMemoryProposals,
  markMemoryProposalReviewed,
  type MemoryProposalDecision,
  type MemoryProposalListOptions,
  type MemoryProposalRow,
  type MemoryProposalStatus,
} from "../domain/memory-proposal/store.js"
import { insertEvent, type EventRow } from "../domain/event/store.js"
import { withTransaction } from "../infra/db/pool.js"
import {
  createMemoryEditEvent,
  createMemoryProfileCorrectionEvent,
  createMemoryProfileStateEvent,
  createMemoryProposalReviewEvent,
  createMemoryTopicStateEvent,
  type MemoryProjectionState,
} from "../domain/event/types.js"

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100

export interface PagedMemoryResult<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface ProfileCorrectionInput {
  pinned?: boolean
  confidence?: number
  key: string
  value: unknown
  reason?: string
}

export interface ProfileCorrectionResult {
  event: EventRow
  profile: ProfileRow
}

export interface MemoryStateChangeInput {
  id: string
  state: MemoryProjectionState
  reason: string
}

export interface ProfileStateChangeResult {
  event: EventRow
  profile: ProfileRow
}

export interface TopicStateChangeResult {
  event: EventRow
  topic: TopicRow
}

export interface MemoryProposalReviewInput {
  id: string
  decision: MemoryProposalDecision
  reason?: string
  proposedValue?: unknown
  key?: string
}

export interface MemoryProposalReviewResult {
  event: EventRow
  proposal: MemoryProposalRow
  profile: ProfileRow | null
}

export interface MemorySearchResponse {
  items: MemorySearchResult[]
  offset: number
  total: number
  limit: number
}

export function getMemoryOverview(options: {
  topicLimit?: number
  profileLimit?: number
  timelineLimit?: number
} = {}, device = false): MemoryInspection {
  return inspectMemory({
    topicLimit: clampLimit(options.topicLimit),
    profileLimit: clampLimit(options.profileLimit),
    timelineLimit: clampLimit(options.timelineLimit),
  })
}

export function getMemoryStatusStats() {
  return getMemoryStats()
}

export function getMemoryTopics(options: TopicListOptions = {}, device = false): PagedMemoryResult<TopicRow> {
  const paging = normalizePaging(options)
  return pageMemoryTopics({ ...options, ...paging })
}

export function getMemoryProfile(options: ProfileListOptions = {}, device = false): PagedMemoryResult<ProfileRow> {
  const paging = normalizePaging(options)
  return pageMemoryProfile({ ...options, ...paging })
}

export function getMemoryTimelineEvents(options: TimelineListOptions = {}, device = false): PagedMemoryResult<TimelineEventRow> {
  const paging = normalizePaging(options)
  return pageMemoryTimelineEvents({ ...options, ...paging })
}

export function getMemorySourceInspection(): MemorySourceInspection {
  return inspectMemorySources()
}

export function getMemoryProposals(
  options: MemoryProposalListOptions = {}, device = false,
): PagedMemoryResult<MemoryProposalRow> {
  const paging = normalizePaging(options)
  return pageMemoryProposals({ ...options, ...paging })
}

export function getMemorySearch(input: { query: string; limit?: number; offset?: number; state?: MemoryListState }): MemorySearchResponse {
  const rawQuery = input.query.trim()
  if (!rawQuery) throw new MemoryValidationError("memory search query is required")
  if (rawQuery.length > 500) throw new MemoryValidationError("memory search query is too long")
  const query = normalizeMemorySearchQuery(rawQuery)
  const limit = clampSearchLimit(input.limit)
  return searchMemoryPage(query, { limit, offset: normalizeOffset(input.offset), state: input.state,
    allowDailyNote(date) {
      try { requireDeviceSummary(date); return true } catch { return false }
    },
  })
}

const field = (size: number) => z.string().trim().min(1).max(size).refine(value => !unsafeDisplayText(value))
const keyField = field(255).refine(value => !/^(?:password|api[_ -]?key|token|secret|密钥|密码|令牌)$/i.test(value)).regex(/^[\p{L}\p{N}_][\p{L}\p{N}_. -]*$/u)
const reasonField = field(1000)
const pin = z.boolean().optional()

function validValue(value: unknown, depth = 0): boolean {
  if (value == null || depth > 12) return false
  if (typeof value === "string") return Boolean(value.trim()) && !unsafeDisplayText(value)
  if (Array.isArray(value)) return value.length > 0 && value.every(item => validValue(item, depth + 1))
  if (typeof value === "object") {
    const entries = Object.entries(value)
    return entries.length > 0 && entries.every(([key, item]) => validValue(key, depth + 1) && validValue(item, depth + 1))
  }
  return typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))
}
const valueField = z.unknown().refine(value => {
  if (!validValue(value)) return false
  const encoded = JSON.stringify(value)
  return encoded.length <= 16000 && !unsafeDisplayText(encoded.replaceAll('\\"', '"'))
})
const profileSchema = z.strictObject({
  key: keyField, value: valueField, reason: reasonField.optional(), pinned: pin,
  confidence: z.number().min(0).max(1).optional(),
})
const topicSchema = z.strictObject({ name: field(255), summary: field(4000), pinned: pin, reason: reasonField.optional() })
const timelineSchema = z.strictObject({
  date: z.string().refine(isTodoDueDate), type: z.enum(["insight", "shift", "milestone"]),
  summary: field(4000), pinned: pin, reason: reasonField.optional(),
})
const stateSchema = z.strictObject({
  id: field(255), state: z.enum(["active", "archived", "suppressed"]), reason: reasonField,
})

function validate<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (!result.success) throw new MemoryValidationError("invalid memory fields")
  return result.data
}

function requireVisible<T extends ProfileRow | TopicRow | TimelineEventRow>(row: T | null): T {
  if (!row || !visibleMemory(row)) throw new MemoryNotFoundError("memory not found")
  return row
}

function checkProfileTarget(key: string) {
  const row = getProfileByKey(key)
  return row && requireVisible(row)
}

export function correctMemoryProfile(input: unknown, directSource?: string): ProfileCorrectionResult {
  const fields = validate(profileSchema, input)
  return withTransaction(() => {
    const previous = checkProfileTarget(fields.key)
    if (directSource && previous && previous.state !== "active") throw new MemoryConflictError("restore profile first")
    const confidence = fields.confidence ?? 1
    const event = insertEvent(createMemoryProfileCorrectionEvent({
      ...fields, confidence, reason: fields.reason ?? "用户手动修正", source_event_id: directSource,
    }))
    const [profile] = upsertProfileUpdates(
      [{ key: fields.key, value: fields.value, confidence }],
      { sourceEventId: event.id, manual: true, pinned: fields.pinned },
    )
    return { event, profile: requireVisible(profile) }
  })
}

export function editMemoryTimeline(id: string, body: unknown) {
  const fields = validate(timelineSchema.partial().refine(v => Object.keys(v).some(k => k !== "reason")), body)
  return withTransaction(() => {
    const row = requireVisible(getTimelineById(id))
    const event = insertEvent(createMemoryEditEvent("memory_timeline_edit", { ...fields, target_id: id }))
    if (fields.date || fields.summary || fields.type) editTimeline({ ...row, ...fields }, event.id)
    if (fields.pinned !== undefined) pinMemory("timeline_events", id, fields.pinned)
    return { eventId: event.id, timeline: requireVisible(getTimelineById(id)) }
  })
}

export const memoryWriters = {
  "/memory/profile": (body: unknown) => correctMemoryProfile(body),
  "/memory/profile/corrections": (body: unknown) => correctMemoryProfile(body),
  "/memory/profile/state": (body: unknown) => changeMemoryProfileState(validate(stateSchema, body)),
  "/memory/topics/state": (body: unknown) => changeMemoryTopicState(validate(stateSchema, body)),
  "/memory/profile/pin": (body: unknown) => withTransaction(() => {
    const fields = validate(z.strictObject({ key: keyField, pinned: z.boolean(), reason: reasonField.optional() }), body)
    const row = requireVisible(getProfileByKey(fields.key))
    const event = insertEvent(createMemoryEditEvent("memory_profile_pin", { ...fields, target_id: row.id }))
    pinMemory("profile", row.id, fields.pinned)
    return { event, profile: getMemoryProfileById(row.id)! }
  }),
  "/memory/topics": (body: unknown) => withTransaction(() => {
    const fields = validate(topicSchema, body)
    const row = getTopicByName(fields.name)
    if (row) requireVisible(row)
    const event = insertEvent(createMemoryEditEvent("memory_topic_edit", { ...fields, target_id: row?.id }))
    const [topic] = upsertTopicUpdates([fields], { sourceEventId: event.id, manual: true, pinned: fields.pinned })
    return { event, topic: requireVisible(topic) }
  }),
  "/memory/topics/pin": (body: unknown) => withTransaction(() => {
    const fields = validate(z.strictObject({
      id: field(255).optional(), name: field(255).optional(), pinned: z.boolean(), reason: reasonField.optional(),
    }).refine(data => Boolean(data.id) !== Boolean(data.name)), body)
    const row = requireVisible(fields.id ? getMemoryTopicById(fields.id) : getTopicByName(fields.name!))
    const event = insertEvent(createMemoryEditEvent("memory_topic_pin", { ...fields, target_id: row.id }))
    pinMemory("topics", row.id, fields.pinned)
    return { event, topic: getMemoryTopicById(row.id)! }
  }),
  "/memory/timeline": (body: unknown) => withTransaction(() => {
    const fields = validate(timelineSchema, body)
    const event = insertEvent(createMemoryEditEvent("memory_timeline_added", fields))
    const [timeline] = appendTimelineEvents([fields], { sourceEventId: event.id })
    if (fields.pinned) pinMemory("timeline_events", timeline.id, true)
    return { event, timeline: requireVisible(getTimelineById(timeline.id)) }
  }),
  "/memory/timeline/pin": (body: unknown) => withTransaction(() => {
    const fields = validate(z.strictObject({ id: field(255), pinned: z.boolean(), reason: reasonField.optional() }), body)
    requireVisible(getTimelineById(fields.id))
    const event = insertEvent(createMemoryEditEvent("memory_timeline_pin", { ...fields, target_id: fields.id }))
    pinMemory("timeline_events", fields.id, fields.pinned)
    return { event, timeline: requireVisible(getTimelineById(fields.id)) }
  }),
  "/memory/timeline/state": (body: unknown) => withTransaction(() => {
    const fields = validate(stateSchema, body)
    requireVisible(getTimelineById(fields.id))
    const event = insertEvent(createMemoryEditEvent("memory_timeline_state", { ...fields, target_id: fields.id }))
    return { event, timeline: changeTimelineState({ ...fields, eventId: event.id })! }
  }),
}

export function changeMemoryProfileState(input: MemoryStateChangeInput): ProfileStateChangeResult {
  const normalized = normalizeStateChangeInput(input)
  return withTransaction(() => {
    const current = requireVisible(getMemoryProfileById(normalized.id))
    const event = insertEvent(createMemoryProfileStateEvent({
      target_id: current.id,
      target_key: current.key,
      reason: normalized.reason,
      mode: stateToMode(normalized.state),
    }))
    const profile = updateProfileState({ ...normalized, eventId: event.id })
    if (!profile) throw new MemoryNotFoundError("profile not found")
    return { event, profile }
  })
}

export function changeMemoryTopicState(input: MemoryStateChangeInput): TopicStateChangeResult {
  const normalized = normalizeStateChangeInput(input)
  return withTransaction(() => {
    const current = requireVisible(getMemoryTopicById(normalized.id))
    const event = insertEvent(createMemoryTopicStateEvent({
      target_id: current.id,
      target_key: current.name,
      reason: normalized.reason,
      mode: stateToMode(normalized.state),
    }))
    const topic = updateTopicState({ ...normalized, eventId: event.id })
    if (!topic) throw new MemoryNotFoundError("topic not found")
    return { event, topic }
  })
}

export function reviewMemoryProposal(input: MemoryProposalReviewInput, device = false): MemoryProposalReviewResult {
  const id = input.id.trim()
  const reason = input.reason === undefined ? "用户手动确认" : validate(reasonField, input.reason)
  if (!id) throw new MemoryValidationError("proposal id is required")
  if (input.decision !== "accept" && input.decision !== "reject") {
    throw new MemoryValidationError("proposal decision is invalid")
  }

  return withTransaction(() => {
    const current = getMemoryProposalById(id)
    if (!current || !visibleMemory(current)) throw new MemoryNotFoundError("memory proposal not found")
    if (current.status !== "pending") throw new MemoryConflictError("memory proposal is already reviewed")

    const accepted = input.decision === "accept"
    const key = accepted ? validate(keyField, input.key === undefined ? current.proposal_key : input.key) : undefined
    let value = input.proposedValue
    if (accepted) {
      if (value === undefined) {
        try { value = JSON.parse(current.proposed_value) } catch { throw new MemoryValidationError("invalid proposal value") }
      }
      validate(valueField, value)
    } else value = undefined
    if (key) checkProfileTarget(key)
    const event = insertEvent(createMemoryProposalReviewEvent({
      applied_key: key,
      applied_value: value,
      proposal_id: current.id,
      source_event_id: current.source_event_id,
      proposal_key: current.proposal_key,
      decision: input.decision,
      reason,
    }))

    let profile: ProfileRow | null = null
    if (input.decision === "accept") {
      const [written] = upsertProfileUpdates(
        [{
          key: key!,
          value,
          confidence: current.confidence,
        }],
        { sourceEventId: event.id, manual: true },
      )
      if (!written) throw new Error("accepted memory proposal did not write a Profile row")
      profile = written
    }

    const proposal = markMemoryProposalReviewed({
      id: current.id,
      status: input.decision === "accept" ? "accepted" : "rejected",
      reviewEventId: event.id,
      reason,
    })
    if (!proposal) throw new MemoryConflictError("memory proposal is already reviewed")
    return { event, proposal, profile }
  })
}

export class MemoryValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "MemoryValidationError"
  }
}

export class MemoryNotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "MemoryNotFoundError"
  }
}

export class MemoryConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "MemoryConflictError"
  }
}

function normalizePaging(options: { limit?: number; offset?: number }): { limit: number; offset: number } {
  return {
    limit: clampLimit(options.limit),
    offset: normalizeOffset(options.offset),
  }
}

function clampLimit(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_LIMIT
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(value)))
}

function normalizeOffset(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0
  return Math.max(0, Math.floor(value))
}

export function parseMemoryListState(value: string | undefined): MemoryListState | undefined {
  if (value === "active" || value === "archived" || value === "suppressed" || value === "all") return value
  return undefined
}

function clampSearchLimit(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 10
  return Math.min(50, Math.max(1, Math.floor(value)))
}

export function parseMemoryProposalStatus(value: string | undefined): MemoryProposalStatus | undefined {
  if (value === undefined) return undefined
  if (value === "pending" || value === "accepted" || value === "rejected") return value
  throw new MemoryValidationError("memory proposal status is invalid")
}

function normalizeStateChangeInput(input: MemoryStateChangeInput): MemoryStateChangeInput {
  const id = input.id.trim()
  const reason = input.reason.trim()
  if (!id) throw new MemoryValidationError("id is required")
  if (!isProjectionState(input.state)) throw new MemoryValidationError("state is invalid")
  if (!reason) throw new MemoryValidationError("reason is required")
  return { id, state: input.state, reason }
}

function isProjectionState(value: string): value is MemoryProjectionState {
  return value === "active" || value === "archived" || value === "suppressed"
}

function stateToMode(state: MemoryProjectionState): "archive" | "suppress" | "restore" {
  if (state === "archived") return "archive"
  if (state === "suppressed") return "suppress"
  return "restore"
}
