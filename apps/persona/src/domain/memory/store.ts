import { parseObject } from "../event/feed.js"
import { isDeepStrictEqual } from "node:util"
import { isReviewableText } from "../event/visibility.js"
import { getEventById, isPersonalChat, isWebConversationId } from "../event/store.js"
import { topicVisibility, visibleMemory } from "./visibility.js"
import { randomUUID } from "crypto"
import { iterate, query, queryOne, run, withTransaction } from "../../infra/db/pool.js"
import {
  createCoolingProfileProposals,
  pageMemoryProposals,
  type MemoryProposalRow,
} from "../memory-proposal/store.js"
import type { MemoryPatch, MemoryPatchWriteOptions, ProfileUpdate, TimelineEventPatch, TopicUpdate } from "./types.js"
import type { MemoryProjectionState } from "../event/types.js"
import { searchMemory, type MemorySearchResult } from "./search.js"

export type MemoryListState = MemoryProjectionState | "all"

interface ReferenceFields {
  pinned: number
  last_referenced_at: string | null
  reference_count: number
}

export interface TopicRow extends ReferenceFields {
  visibility: string
  source_event_id: string | null
  id: string
  name: string
  first_seen_at: string
  last_active_at: string
  message_count: number
  summary: string
  related_topics: string
  state: MemoryProjectionState
  state_event_id: string | null
  state_reason: string
  state_updated_at: string | null
}

export interface ProfileRow extends ReferenceFields {
  confidence: number
  manual: number
  memory_tier: string
  id: string
  key: string
  value: string
  source_event_id: string | null
  updated_at: string
  state: MemoryProjectionState
  state_event_id: string | null
  state_reason: string
  state_updated_at: string | null
}

export interface TimelineEventRow extends ReferenceFields {
  state: MemoryProjectionState
  state_event_id: string | null
  state_reason: string | null
  id: string
  date: string
  type: "insight" | "shift" | "milestone"
  summary: string
  source_event_id: string | null
  created_at: string
}

export interface MemoryPatchWriteResult {
  topics: TopicRow[]
  profile: ProfileRow[]
  timelineEvents: TimelineEventRow[]
  proposals: MemoryProposalRow[]
}

export interface MemoryContext {
  topics: TopicRow[]
  profile: ProfileRow[]
  timelineEvents: TimelineEventRow[]
  relevant: MemorySearchResult[]
}

export interface MemoryStats {
  topics: number
  profile: number
  timelineEvents: number
  pendingProposals: number
}

export interface MemoryListOptions {
  limit?: number
  offset?: number
}

export interface TopicListOptions extends MemoryListOptions {
  name?: string
  state?: MemoryListState
}

export interface ProfileListOptions extends MemoryListOptions {
  key?: string
  state?: MemoryListState
}

export interface TimelineListOptions extends MemoryListOptions {
  state?: MemoryListState
  type?: TimelineEventRow["type"]
  date?: string
  sourceEventId?: string
}

export interface MemoryInspection {
  stats: MemoryStats
  topics: TopicRow[]
  profile: ProfileRow[]
  timelineEvents: TimelineEventRow[]
}

export interface MemorySourceInspection {
  profileWithSource: number
  profileMissingSource: number
  timelineWithSource: number
  timelineMissingSource: number
}

export function applyMemoryPatch(patch: MemoryPatch, options: MemoryPatchWriteOptions = {}): MemoryPatchWriteResult {
  return withTransaction(() => applyMemoryPatchWithinTransaction(patch, options))
}

export function applyMemoryPatchWithinTransaction(
  patch: MemoryPatch,
  options: MemoryPatchWriteOptions = {},
): MemoryPatchWriteResult {
  const proposals: MemoryProposalRow[] = []
  return {
    topics: upsertTopicUpdates(patch.topic_updates, options),
    profile: upsertProfileUpdates(patch.profile_updates, options, proposals),
    timelineEvents: appendTimelineEvents(patch.timeline_events, options),
    proposals,
  }
}

export function getMemoryContext(options: {
  topicLimit?: number
  profileLimit?: number
  timelineLimit?: number
  query?: string
  relevantLimit?: number
} = {}): MemoryContext {
  const topicLimit = normalizeLimit(options.topicLimit ?? 8)
  const profileLimit = normalizeLimit(options.profileLimit ?? 12)
  const timelineLimit = normalizeLimit(options.timelineLimit ?? 8)

  return {
    topics: listMemoryTopics({ limit: topicLimit }),
    profile: listMemoryProfile({ limit: profileLimit }),
    timelineEvents: listMemoryTimelineEvents({ limit: timelineLimit }),
    relevant: readRelevantMemory(options.query, options.relevantLimit),
  }
}

export function getMemoryStats(): MemoryStats {
  return {
    topics: readCount("topics"),
    profile: readCount("profile"),
    timelineEvents: readCount("timeline_events"),
    pendingProposals: pageMemoryProposals({ status: "pending", limit: 1 }).total,
  }
}

export function inspectMemory(options: {
  topicLimit?: number
  profileLimit?: number
  timelineLimit?: number
} = {}): MemoryInspection {
  const context = getMemoryContext(options)
  return {
    stats: getMemoryStats(),
    topics: context.topics,
    profile: context.profile,
    timelineEvents: context.timelineEvents,
  }
}

function visiblePage<T extends ProfileRow | TopicRow | TimelineEventRow>(
  sql: string, params: unknown[], options: MemoryListOptions, count: boolean,
) {
  const items: T[] = []
  const limit = normalizeLimit(options.limit ?? 20)
  const offset = normalizeOffset(options.offset ?? 0)
  let total = 0
  for (const row of iterate<T>(sql, params)) {
    if (!visibleMemory(row)) continue
    if (total++ >= offset && items.length < limit) items.push(row)
    if (!count && items.length >= limit) break
  }
  return { items, total, limit, offset }
}

export function listMemoryTopics(options: TopicListOptions = {}): TopicRow[] {
  return pageMemoryTopics(options, false).items
}

export function pageMemoryTopics(options: TopicListOptions = {}, count = true) {
  const params: unknown[] = []
  const where: string[] = ["visibility = 'user'"]

  if (options.name?.trim()) {
    where.push("name LIKE ?")
    params.push(`%${options.name.trim()}%`)
  }
  applyStateFilter(where, params, options.state)

  return visiblePage<TopicRow>(`SELECT * FROM topics
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY pinned DESC, last_active_at DESC, message_count DESC, name ASC, id ASC`, params, options, count)
}

export function listMemoryProfile(options: ProfileListOptions = {}): ProfileRow[] {
  return pageMemoryProfile(options, false).items
}

export function pageMemoryProfile(options: ProfileListOptions = {}, count = true) {
  const params: unknown[] = []
  const where: string[] = []

  if (options.key?.trim()) {
    where.push("key LIKE ?")
    params.push(`%${options.key.trim()}%`)
  }
  applyStateFilter(where, params, options.state)

  return visiblePage<ProfileRow>(`SELECT * FROM profile
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY pinned DESC, updated_at DESC, key ASC, id ASC`, params, options, count)
}

export function listMemoryTimelineEvents(options: TimelineListOptions = {}): TimelineEventRow[] {
  return pageMemoryTimelineEvents(options, false).items
}

export function pageMemoryTimelineEvents(options: TimelineListOptions = {}, count = true) {
  const params: unknown[] = []
  const where: string[] = []

  if (options.type) {
    where.push("type = ?")
    params.push(options.type)
  }
  if (options.date?.trim()) {
    where.push("date = ?")
    params.push(options.date.trim())
  }
  if (options.sourceEventId?.trim()) {
    where.push("source_event_id = ?")
    params.push(options.sourceEventId.trim())
  }

  applyStateFilter(where, params, options.state)
  return visiblePage<TimelineEventRow>(`SELECT * FROM timeline_events
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY pinned DESC, date DESC, created_at DESC, id DESC`, params, options, count)
}

export function getTimelineById(id: string) {
  return queryOne<TimelineEventRow>("SELECT * FROM timeline_events WHERE id = ?", [id])
}

export function changeTimelineState(options: { id: string; state: MemoryProjectionState; reason: string; eventId: string }) {
  run("UPDATE timeline_events SET state=?, state_event_id=?, state_reason=? WHERE id=?",
    [options.state, options.eventId, options.reason, options.id])
  return getTimelineById(options.id)
}

export function editTimeline(row: Pick<TimelineEventRow, "id" | "date" | "type" | "summary">, eventId: string) {
  run("UPDATE timeline_events SET date=?,type=?,summary=?,source_event_id=? WHERE id=?",
    [row.date, row.type, row.summary, eventId, row.id])
}

export function pinMemory(table: "profile" | "topics" | "timeline_events", id: string, pinned: boolean) {
  run(`UPDATE ${table} SET pinned=? WHERE id=?`, [Number(pinned), id])
}

export function getMemoryProfileById(id: string): ProfileRow | null {
  return queryOne<ProfileRow>("SELECT * FROM profile WHERE id = ?", [id])
}

export function getMemoryTopicById(id: string): TopicRow | null {
  return queryOne<TopicRow>("SELECT * FROM topics WHERE id = ?", [id])
}

export function inspectMemorySources(): MemorySourceInspection {
  return {
    profileWithSource: readSourceCount("profile", true),
    profileMissingSource: readSourceCount("profile", false),
    timelineWithSource: readSourceCount("timeline_events", true),
    timelineMissingSource: readSourceCount("timeline_events", false),
  }
}

export function updateProfileState(options: {
  id: string
  state: MemoryProjectionState
  eventId: string
  reason: string
}): ProfileRow | null {
  const existing = queryOne<ProfileRow>("SELECT * FROM profile WHERE id = ?", [options.id])
  if (!existing) return null

  run(
    `UPDATE profile
     SET state = ?,
         state_event_id = ?,
         state_reason = ?,
         state_updated_at = datetime('now')
     WHERE id = ?`,
    [options.state, options.eventId, options.reason, options.id]
  )
  return queryOne<ProfileRow>("SELECT * FROM profile WHERE id = ?", [options.id])
}

export function updateTopicState(options: {
  id: string
  state: MemoryProjectionState
  eventId: string
  reason: string
}): TopicRow | null {
  const existing = queryOne<TopicRow>("SELECT * FROM topics WHERE id = ?", [options.id])
  if (!existing) return null

  run(
    `UPDATE topics
     SET state = ?,
         state_event_id = ?,
         state_reason = ?,
         state_updated_at = datetime('now')
     WHERE id = ?`,
    [options.state, options.eventId, options.reason, options.id]
  )
  return queryOne<TopicRow>("SELECT * FROM topics WHERE id = ?", [options.id])
}

export function buildMemoryContextText(context: MemoryContext = getMemoryContext()): string {
  return renderMemoryContext(context, Infinity).text
}

export interface InjectedMemory {
  tier: "profile" | "topic" | "timeline" | "conversation" | "workspace" | "study"
  id: string
  label: string
}

const tables = { profile: "profile", topic: "topics", timeline: "timeline_events" } as const

export function recordReferences(items: InjectedMemory[]) {
  for (const { tier, id } of items) {
    if (tier !== "profile" && tier !== "topic" && tier !== "timeline") continue
    run(`UPDATE ${tables[tier]} SET reference_count = reference_count + 1, last_referenced_at = datetime('now') WHERE id = ?`, [id])
  }
}

export const workspaceLabels = {
  todos: "今日待办", projects: "活跃项目", working_state: "当前工作态", all: "今日待办与项目",
} as const
export const diagnosisReference: InjectedMemory = { tier: "study", id: "maimemo-diagnosis", label: "墨墨背词诊断" }
export const studyReference: InjectedMemory = { tier: "study", id: "study-plan", label: "28 考研进度" }

export function conversationTitle(id: string) {
  if (!isPersonalChat(id)) return
  const title = queryOne<{ title: string }>("SELECT title FROM chat_conversations WHERE id=? AND archived_at IS NULL", [id])?.title
  return title && isReviewableText(title) ? title : undefined
}

export function uniqueReferences(items: InjectedMemory[]) {
  return [...new Map(items.map(item => [item.tier + ":" + item.id, item])).values()]
}

// A visible projection can still descend from an unscoped legacy chat.
// Follow explicit provenance through manual review and correction events.
export function personalEvidence(id: string | null, depth = 0): boolean {
  const source = id && depth <= 8 && getEventById(id)
  if (!source || source.source !== "web") return false
  const metadata = parseObject(source.metadata)
  const payload = parseObject(source.payload)
  if (!metadata || !payload) return false
  if (typeof payload.text === "string" && !isReviewableText(payload.text)) return false
  if (source.type !== "message") {
    const parent = payload.source_event_id
    return parent == null || (typeof parent === "string" && personalEvidence(parent, depth + 1))
  }
  const { chat_scope: scope, conversation_id: identity } = metadata
  if (!isPersonalChat(scope) || typeof payload.text !== "string") return false
  if (identity === scope) return payload.page !== "android" && payload.page !== "windows"
  if (typeof identity !== "string" || !identity.startsWith("mobile:") || !isWebConversationId(identity)) return false
  return Boolean(queryOne("SELECT 1 FROM mobile_devices WHERE id=? AND platform=?", [identity.slice(7), payload.page ?? null]))
}

export function pinnedContext(budget: number) {
  const profile: ProfileRow[] = []
  for (const row of iterate<ProfileRow>(`SELECT * FROM profile WHERE pinned=1 AND state='active'
      ORDER BY updated_at DESC, key, id`, [])) {
    if (visibleMemory(row) && personalEvidence(row.source_event_id) && isReviewableText(row.key) && isReviewableText(formatProfileValue(row.value))) profile.push(row)
    if (profile.length === 2) break
  }
  return renderMemoryContext({ profile, topics: [], timelineEvents: [], relevant: [] }, budget)
}

// Never trust a cached title or accept arbitrary workspace labels.
export function readableReferences(stored: string): InjectedMemory[] {
  try {
    const items = JSON.parse(stored) as InjectedMemory[]
    return uniqueReferences(items.flatMap<InjectedMemory>(({ tier, id, label }) => {
      if (typeof tier !== "string" || typeof id !== "string" || typeof label !== "string") return []
      if (tier === "conversation") {
        const live = conversationTitle(id)
        return live ? [{ tier, id, label: live }] : []
      }
      if (tier === "study") return [studyReference, diagnosisReference].filter(ref => ref.id === id && ref.label === label)
      if (tier === "workspace") return Object.hasOwn(workspaceLabels, id) &&
        workspaceLabels[id as keyof typeof workspaceLabels] === label ? [{ tier, id, label }] : []
      if (!Object.hasOwn(tables, tier) || !isReviewableText(label)) return []
      const row = queryOne(`SELECT * FROM ${tables[tier]} WHERE id=? AND state='active'`, [id])
      if (!row || !visibleMemory(row)) return []
      const current = tier === "profile" ? row.key : tier === "topic" ? row.name : row.date + " " + row.type
      return (isReviewableText(current) ? current : tier) === label ? [{ tier, id, label }] : []
    }))
  } catch { return [] }
}

export function renderMemoryContext(context: MemoryContext, maxChars: number, focus: MemorySearchResult[] = []) {
  let text = ""
  let section = ""
  const injectedMemories: InjectedMemory[] = []
  const seen = new Set<string>()
  function add(group: string, tier: InjectedMemory["tier"], id: string, label: string, line: string) {
    const key = tier + ":" + id
    if (seen.has(key)) return
    if (!isReviewableText(label)) label = tier
    const prefix = (text ? "\n" : "") + (group === section ? "" : group + ":\n") + "- "
    const available = Math.min(800, maxChars - text.length - prefix.length)
    if (available <= 0 || (available < line.length && available < label.length + 12)) return
    const rendered = line.length <= available ? line : line.slice(0, available - 1).replace(/[\uD800-\uDBFF]$/, "") + "…"
    text += prefix + rendered
    section = group
    seen.add(key)
    injectedMemories.push({ tier, id, label })
  }
  const profile = (item: ProfileRow) => add("Profile", "profile", item.id, item.key,
    `${item.key}: ${formatProfileValue(item.value)}`)
  const topic = (item: TopicRow) => add("Topics", "topic", item.id, item.name,
    item.name + (item.summary ? " - " + item.summary : ""))
  const hit = (item: MemorySearchResult, group: string) => {
    if (item.entityType === "daily_note") return
    add(group, item.entityType, item.entityId, item.entityType === "timeline" ? item.date + " " + item.title : item.title,
      formatRelevantMemory(item))
  }
  context.profile.filter(item => item.pinned).forEach(profile)
  context.topics.filter(item => item.pinned).forEach(topic)
  focus.forEach(item => hit(item, "Working memory"))
  context.relevant.forEach(item => hit(item, "Relevant memory"))
  context.profile.forEach(profile)
  context.topics.forEach(topic)
  context.timelineEvents.forEach(item => add("Timeline", "timeline", item.id, item.date + " " + item.type,
    `${item.date} [${item.type}] ${item.summary}`))
  return { text, injectedMemories }
}

export function upsertTopicUpdates(updates: TopicUpdate[], options: MemoryPatchWriteOptions = {}): TopicRow[] {
  return updates
    .map(normalizeTopicUpdate)
    .filter((update): update is TopicUpdate => update !== null)
    .map((update) => upsertTopic(update, options))
}

export function upsertProfileUpdates(
  updates: ProfileUpdate[],
  options: MemoryPatchWriteOptions = {},
  proposals: MemoryProposalRow[] = [],
): ProfileRow[] {
  const written: ProfileRow[] = []
  const pending: Parameters<typeof createCoolingProfileProposals>[0] = []
  for (const update of updates) {
    const key = update.key.trim()
    if (!key) continue
    const existing = getProfileByKey(key)
    const confidence = update.confidence
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error("invalid confidence")
    let value = update.value
    let manual = Boolean(options.manual)
    if (!manual) {
      if (existing && existing.state !== "active") continue
      if (existing && (topicVisibility(options.sourceEventId) !== topicVisibility(existing.source_event_id ?? undefined) ||
          isStaleProfileSource(existing.source_event_id, options.sourceEventId))) {
        // A cooled suggestion is independent evidence. Never copy an
        // inaccessible or newer value into a proposal from this source.
        if (update.cooling_required) pending.push({ ...update, key })
        continue
      }
      const previous = existing && JSON.parse(existing.value)
      const source = existing?.source_event_id && getEventById(existing.source_event_id)
      const corrected = existing?.manual || (source && ["memory_profile_correction", "memory_proposal_accepted"].includes(source.type))
      const protectedBy = corrected ? "manual" : existing?.pinned ? "pinned" :
        existing && existing.confidence >= 0.8 ? "high_confidence" : null
      if (Array.isArray(value)) {
        const merged: unknown[] = []
        for (const item of [...(Array.isArray(previous) ? previous : []), ...value]) {
          if (!merged.some(old => isDeepStrictEqual(old, item))) merged.push(item)
        }
        value = merged
      }
      if (existing && !update.cooling_required && isDeepStrictEqual(previous, value)) continue
      const additive = Array.isArray(previous) && Array.isArray(value) &&
        !value.slice(previous.length).some(v => typeof v === "string" && /不再|讨厌|不喜欢|放弃|取消|^not /i.test(v))
      const conflict = existing && protectedBy && !additive
        ? { reason: protectedBy, previous: existing.value, source: existing.source_event_id } : undefined
      if (conflict || update.cooling_required || confidence < 0.3) {
        if (options.sourceEventId || update.cooling_required) pending.push({ ...update, key, conflict, cooling_required: true })
        continue
      }
      manual = Boolean(corrected)
    }
    const storedConfidence = !options.manual && existing && Array.isArray(value)
      ? Math.max(existing.confidence, confidence) : confidence
    run(`INSERT INTO profile (id,key,value,confidence,source_event_id,manual,pinned)
      VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value, confidence=excluded.confidence,
        source_event_id=excluded.source_event_id, manual=excluded.manual, pinned=excluded.pinned, updated_at=datetime('now')`,
    [existing?.id ?? randomUUID(), key, JSON.stringify(value), storedConfidence,
      options.sourceEventId ?? existing?.source_event_id ?? null, Number(manual),
      options.pinned === undefined ? existing?.pinned ?? 0 : Number(options.pinned)])
    written.push(getProfileByKey(key)!)
  }
  proposals.push(...createCoolingProfileProposals(pending, options.sourceEventId))
  return written
}

export function getProfileByKey(key: string) {
  return queryOne<ProfileRow>("SELECT * FROM profile WHERE key = ?", [key])
}

function formatRelevantMemory(item: MemorySearchResult): string {
  const text = item.text.replace(/\s+/g, " ").trim().slice(0, 600)
  if (item.entityType === "profile") return `[Profile] ${item.title}: ${formatProfileValue(item.text).slice(0, 600)}`
  if (item.entityType === "topic") return `[Topic] ${item.title}${text ? ` - ${text}` : ""}`
  if (item.entityType === "timeline") return `[Timeline ${item.date ?? ""}] ${item.title}: ${text}`
  return `[Daily note ${item.date ?? item.title}] ${text}`
}

export function appendTimelineEvents(
  events: TimelineEventPatch[],
  options: MemoryPatchWriteOptions = {}
): TimelineEventRow[] {
  return events
    .map(normalizeTimelineEvent)
    .filter((event): event is TimelineEventPatch => event !== null)
    .map((event) => appendTimelineEvent(event, options))
}

export function getTopicByName(name: string, visibility = "user") {
  return queryOne<TopicRow>("SELECT * FROM topics WHERE name = ? AND visibility = ?", [name, visibility])
}

function upsertTopic(update: TopicUpdate, options: MemoryPatchWriteOptions): TopicRow {
  const visibility = topicVisibility(options.sourceEventId)
  const existing = getTopicByName(update.name, visibility)
  if (existing && !options.manual && (existing.state !== "active" ||
      (visibility === "user" && !visibleMemory(existing)))) return existing
  const summary = update.summary ?? existing?.summary ?? ""
  const id = existing?.id ?? randomUUID()
  run(`INSERT INTO topics (id, name, summary, message_count, source_event_id, visibility, pinned)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(name,visibility) DO UPDATE SET last_active_at=datetime('now'),
      message_count=topics.message_count + excluded.message_count, summary=excluded.summary,
      source_event_id=excluded.source_event_id, pinned=excluded.pinned`,
  [id, update.name, summary, options.manual ? 0 : 1, options.sourceEventId ?? existing?.source_event_id ?? null,
    visibility, options.pinned === undefined ? existing?.pinned ?? 0 : Number(options.pinned)])
  return getMemoryTopicById(id)!
}

function isStaleProfileSource(currentSourceEventId: string | null, incomingSourceEventId: string | undefined): boolean {
  if (!currentSourceEventId || !incomingSourceEventId || currentSourceEventId === incomingSourceEventId) return false
  const ordering = queryOne<{
    current_timestamp: string
    incoming_timestamp: string
    current_order: number
    incoming_order: number
  }>(
    `SELECT current_event."timestamp" AS current_timestamp,
            incoming_event."timestamp" AS incoming_timestamp,
            current_event.rowid AS current_order,
            incoming_event.rowid AS incoming_order
     FROM events current_event, events incoming_event
     WHERE current_event.id = ? AND incoming_event.id = ?`,
    [currentSourceEventId, incomingSourceEventId],
  )
  return Boolean(ordering && (
    ordering.incoming_timestamp < ordering.current_timestamp ||
    (
      ordering.incoming_timestamp === ordering.current_timestamp &&
      ordering.incoming_order < ordering.current_order
    )
  ))
}

function appendTimelineEvent(event: TimelineEventPatch, options: MemoryPatchWriteOptions): TimelineEventRow {
  const id = randomUUID()
  run(
    `INSERT INTO timeline_events (id, date, type, summary, source_event_id)
     VALUES (?, ?, ?, ?, ?)`,
    [id, event.date, event.type, event.summary, options.sourceEventId ?? null]
  )
  return queryOne<TimelineEventRow>("SELECT * FROM timeline_events WHERE id = ?", [id])!
}

function normalizeTopicUpdate(update: TopicUpdate): TopicUpdate | null {
  const name = update.name.trim()
  if (!name) return null

  const summary = update.summary?.trim()
  return summary ? { name, summary } : { name }
}

function normalizeTimelineEvent(event: TimelineEventPatch): TimelineEventPatch | null {
  const date = event.date.trim()
  const summary = event.summary.trim()
  if (!date || !summary) return null
  const type = normalizeTimelineType((event as { type?: unknown }).type)

  return {
    date,
    type,
    summary,
  }
}

function normalizeTimelineType(type: unknown): TimelineEventPatch["type"] {
  if (type === "insight" || type === "shift" || type === "milestone") return type
  return "insight"
}

function formatProfileValue(value: string): string {
  try {
    const parsed = JSON.parse(value) as unknown
    if (Array.isArray(parsed)) return parsed.join(", ")
    if (parsed && typeof parsed === "object") return JSON.stringify(parsed)
    return String(parsed)
  } catch {
    return value
  }
}

function normalizeLimit(limit: number): number {
  if (!Number.isFinite(limit)) return 1
  return Math.max(1, Math.floor(limit))
}

function normalizeOffset(offset: number): number {
  if (!Number.isFinite(offset)) return 0
  return Math.max(0, Math.floor(offset))
}

function applyStateFilter(where: string[], params: unknown[], state: MemoryListState | undefined): void {
  const normalized = state ?? "active"
  if (normalized === "all") return
  where.push("state = ?")
  params.push(normalized)
}

function readCount(tableName: "topics" | "profile" | "timeline_events"): number {
  let total = 0
  for (const row of iterate<ProfileRow | TopicRow | TimelineEventRow>(`SELECT * FROM ${tableName} WHERE state = 'active'`, [])) {
    if (visibleMemory(row)) total++
  }
  return total
}

function readSourceCount(tableName: "profile" | "timeline_events", sourceExists: boolean): number {
  const rows = iterate<ProfileRow | TimelineEventRow>(
    `SELECT m.* FROM ${tableName} m LEFT JOIN events e ON e.id=m.source_event_id
       WHERE m.source_event_id IS NOT NULL AND e.id IS ${sourceExists ? "NOT" : ""} NULL`, [],
  )
  let count = 0
  for (const row of rows) {
    // Missing-source diagnostics expose a count only, never detached values.
    if (!sourceExists || visibleMemory(row)) count++
  }
  return count
}

function readRelevantMemory(searchText: string | undefined, limit: number | undefined): MemorySearchResult[] {
  if (!searchText?.trim()) return []
  try {
    return searchMemory(searchText, { limit: limit ?? 6, allowDailyNote: () => false })
  } catch {
    console.error("[memory search] retrieval unavailable; using recent Memory fallback")
    return []
  }
}
