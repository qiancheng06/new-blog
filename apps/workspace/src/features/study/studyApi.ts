import {
  deletePersonaJson,
  getPersonaJson,
  patchPersonaJson,
  PersonaApiError,
  postPersonaJson,
} from "../../shared/api/personaApi"
import { parseLocalDateKey, shiftLocalDateKey, toLocalDateKey } from "../workspace/dateUtils"

export const STUDY_DATA_CHANGED_EVENT = "persona-study-data-changed"

export type StudyStage = "foundation" | "reinforcement" | "sprint"
export type StudyPreferredSlot = "morning" | "afternoon" | "evening"
export type StudyBlockStatus = "scheduled" | "done" | "skipped"
export type StudyBlockSource = "manual" | "auto"
export type StudyConflictType = "course" | "calendar" | "block"

export interface StudyPlan {
  id: string
  title: string
  examYear: number
  examDate: string
  targetSchool: string | null
  targetMajor: string | null
  stage: StudyStage
  dailyTargetMinutes: number
  createdAt: string
  updatedAt: string
}

export interface StudySubject {
  id: string
  planId: string
  key: string
  name: string
  color: string
  weeklyTargetMinutes: number
  preferredSlot: StudyPreferredSlot
  unitLabel: string
  totalUnits: number
  completedUnits: number
  currentFocus: string
  sortOrder: number
  archived: boolean
  updatedAt: string
  weekScheduledMinutes: number
  weekDoneMinutes: number
  totalDoneMinutes: number
}

export interface StudyPeriodTime {
  period: number
  startTime: string
  endTime: string
}

export interface StudySemester {
  id: string
  name: string
  startDate: string
  totalWeeks: number
  isActive: boolean
  periodTimes: StudyPeriodTime[]
  createdAt: string
  updatedAt: string
}

export interface StudyBlock {
  id: string
  planId: string
  subjectId: string
  title: string
  date: string
  startsAt: string
  endsAt: string
  dayOffset: number
  durationMinutes: number
  status: StudyBlockStatus
  notes: string
  source: StudyBlockSource
  completedAt: string | null
  createdAt: string
  updatedAt: string
}

export type MaimemoStatus =
  | "ok"
  | "unconfigured"
  | "stale"
  | "error"
  | "rate_limited"
  | "unauthorized"

export type MaimemoSource = "env" | "config_file" | "none"

export interface MaimemoProgress {
  finished: number
  total: number
  remaining: number
  completionPercent: number
  studyTimeMs: number
  studyMinutes: number
}

export interface MaimemoCarryoverSummary {
  yesterdayDate: string | null
  yesterdayFinished: number
  yesterdayTotal: number
  yesterdayRemaining: number
  recentUnfinishedDays: number
  recentRemainingTotal: number
}

export interface MaimemoCarryoverHint {
  primary: string
  recentNote: string | null
  title: string
}

export interface MaimemoReferenceRhythm {
  isSunday: boolean
  label: string
  segments: readonly string[]
  text: string
}

export interface MaimemoProgressResponse {
  configured: boolean
  status: MaimemoStatus
  source: MaimemoSource
  progress: MaimemoProgress | null
  fetchedAt: string | null
  cached: boolean
  stale: boolean
  errorMessage: string | null
  carryover: MaimemoCarryoverSummary | null
}

export interface MaimemoDisplayModel {
  mode: "loading" | "ok" | "stale" | "unconfigured" | "error"
  headline: string
  badge: string | null
  fetchedTimeLabel: string | null
  detail: string | null
  percent: number | null
  remainingWords: number | null
  showRetry: boolean
}

export interface StudyDayMinutesSummary {
  scheduledBlocks: number
  doneBlocks: number
  plannedMinutes: number
  doneMinutes: number
}

export interface StudyCourseOccurrence {
  occurrenceId: string
  courseId: string
  name: string
  teacher: string
  location: string
  date: string
  startsAt: string
  endsAt: string
  weekNumber: number
  overridden: boolean
  color: string
}

export interface StudyFreeSlot {
  date: string
  startsAt: string
  endsAt: string
  durationMinutes: number
}

export interface StudyWeekSummary {
  weekStart: string
  weekEnd: string
  scheduledBlocks: number
  doneBlocks: number
  scheduledMinutes: number
  doneMinutes: number
}

export interface StudyCarryoverBlock {
  id: string
  date: string
  subjectId: string
  subjectName: string
  title: string
  startsAt: string
  endsAt: string
  dayOffset: number
  durationMinutes: number
  status: StudyBlockStatus
  notes: string | null
}

export interface StudyCarryoverBySubject {
  subjectId: string
  subjectName: string
  unfinishedCount: number
  unfinishedMinutes: number
}

export interface StudyCarryoverQueue {
  windowDays: number
  unfinishedCount: number
  unfinishedMinutes: number
  blocks: StudyCarryoverBlock[]
  bySubject: StudyCarryoverBySubject[]
}

export type StudyCarryoverAction = "reschedule" | "complete" | "dismiss"

export interface CarryoverBlockActionInput {
  action: StudyCarryoverAction
  targetDate?: string
  startsAt?: string
  endsAt?: string
}

export interface CarryoverBlockActionResponse {
  block: StudyBlock
  replacement: StudyBlock | null
}

export interface CarryoverBatchRescheduleInput {
  targetDate?: string
  blockIds?: string[]
}

export interface CarryoverBatchUnplacedItem {
  id: string
  reason: string
}

export interface CarryoverBatchRescheduleResponse {
  targetDate: string
  rescheduledCount: number
  unplacedCount: number
  rescheduled: CarryoverBlockActionResponse[]
  unplaced: CarryoverBatchUnplacedItem[]
}

export interface StudyOverviewResponse {
  plan: StudyPlan
  daysUntilExam: number
  subjects: StudySubject[]
  activeSemester: StudySemester | null
  todayBlocks: StudyBlock[]
  todayCourses: StudyCourseOccurrence[]
  weekSummary: StudyWeekSummary
  streakDays: number
  carryover: StudyCarryoverQueue
  maimemo: MaimemoProgressResponse | null
  maimemoCarryover: MaimemoCarryoverSummary | null
}

export interface StudyBlocksRangeResponse {
  blocks: StudyBlock[]
  courses: StudyCourseOccurrence[]
  freeSlots: StudyFreeSlot[]
}

export interface StudyConflictItem {
  type: StudyConflictType
  id: string
  startsAt: string
  endsAt: string
}

export interface StudySchedulePreviewBlock {
  id: string | null
  planId: string
  subjectId: string
  title: string
  date: string
  startsAt: string
  endsAt: string
  durationMinutes: number
  status: StudyBlockStatus
  notes: string
  source: StudyBlockSource
  completedAt: string | null
  createdAt: string | null
  updatedAt: string | null
}

export interface StudyScheduleWeekRemaining {
  weekStart: string
  bySubject: Array<{
    subjectId: string
    remainingMinutes: number
  }>
}

export interface StudyScheduleGenerateResponse {
  dryRun: boolean
  replaceAuto: boolean
  startDate: string
  endDate: string
  dayStart: string
  dayEnd: string
  replacedIds: string[]
  blocks: StudySchedulePreviewBlock[]
  generatedMinutes: number
  weeks: StudyScheduleWeekRemaining[]
}

export interface PatchStudyPlanInput {
  targetSchool?: string | null
  targetMajor?: string | null
  examDate?: string
  stage?: StudyStage
  dailyTargetMinutes?: number
}

export interface PatchStudySubjectInput {
  name?: string
  color?: string
  weeklyTargetMinutes?: number
  preferredSlot?: StudyPreferredSlot
  unitLabel?: string
  totalUnits?: number
  completedUnits?: number
  currentFocus?: string
  sortOrder?: number
  archived?: boolean
}

export interface CreateStudyBlockInput {
  subjectId: string
  date: string
  startsAt: string
  endsAt: string
  title?: string
  notes?: string
  status?: StudyBlockStatus
  incrementUnits?: number
  allowOverlap?: boolean
}

export interface PatchStudyBlockInput {
  subjectId?: string
  title?: string
  date?: string
  startsAt?: string
  endsAt?: string
  notes?: string
  status?: StudyBlockStatus
  incrementUnits?: number
  allowOverlap?: boolean
}

export interface GenerateStudyScheduleInput {
  startDate?: string
  endDate?: string
  dayStart?: string
  dayEnd?: string
  dryRun?: boolean
  replaceAuto?: boolean
}

export const STUDY_STAGE_OPTIONS: ReadonlyArray<{ value: StudyStage; label: string }> = [
  { value: "foundation", label: "基础" },
  { value: "reinforcement", label: "强化" },
  { value: "sprint", label: "冲刺" },
]

export const STUDY_SLOT_LABELS: Record<StudyPreferredSlot, string> = {
  morning: "上午",
  afternoon: "下午",
  evening: "晚间",
}

export function notifyStudyDataChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(STUDY_DATA_CHANGED_EVENT))
  }
}

export function studyStageLabel(stage: StudyStage): string {
  switch (stage) {
    case "reinforcement":
      return "强化"
    case "sprint":
      return "冲刺"
    default:
      return "基础"
  }
}

export function studySlotLabel(slot: StudyPreferredSlot): string {
  return STUDY_SLOT_LABELS[slot] ?? "上午"
}

export function formatStudyMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes))
  if (safe < 60) return `${safe}m`
  const hours = Math.floor(safe / 60)
  const mins = safe % 60
  return mins === 0 ? `${hours}h` : `${hours}h${mins}m`
}

export function formatIsoTimeHm(iso: string): string {
  if (typeof iso !== "string" || !iso.trim()) return "--:--"
  const parsed = new Date(iso)
  if (!Number.isNaN(parsed.getTime())) {
    return `${String(parsed.getHours()).padStart(2, "0")}:${String(parsed.getMinutes()).padStart(2, "0")}`
  }
  const match = iso.match(/T(\d{2}:\d{2})/)
  return match ? match[1] : "--:--"
}

/**
 * Formats a study schedule RFC3339 timestamp to HH:MM, preserving the explicit
 * offset clock time (e.g. +08:00) so overnight blocks display deterministically
 * regardless of the host runtime timezone.
 */
export function formatStudyClockHm(iso: string): string {
  if (typeof iso !== "string" || !iso.trim()) return "--:--"
  const explicitOffsetMatch = iso.trim().match(/T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?[+-]\d{2}:\d{2}$/)
  if (explicitOffsetMatch) {
    return explicitOffsetMatch[1]
  }
  return formatIsoTimeHm(iso)
}

export function computeStudyBlockDayOffset(date: string, startsAt: string): number {
  const cleanDate = typeof date === "string" ? date.slice(0, 10) : ""
  const startDate = typeof startsAt === "string" ? startsAt.slice(0, 10) : ""
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    return 0
  }
  const [dy, dm, dd] = cleanDate.split("-").map(Number)
  const [sy, sm, sd] = startDate.split("-").map(Number)
  const diffDays = Math.round((Date.UTC(sy, sm - 1, sd) - Date.UTC(dy, dm - 1, dd)) / 86_400_000)
  return Number.isFinite(diffDays) ? diffDays : 0
}

export function formatStudyBlockTimeRange(
  block: Pick<StudyBlock, "startsAt" | "endsAt" | "dayOffset">,
): string {
  const range = `${formatStudyClockHm(block.startsAt)}–${formatStudyClockHm(block.endsAt)}`
  if (block.dayOffset === 1) {
    return `次日 ${range}`
  }
  if (block.dayOffset > 1) {
    return `+${block.dayOffset}日 ${range}`
  }
  return range
}

export function formatStudyBlockStartLabel(
  block: Pick<StudyBlock, "startsAt" | "dayOffset">,
): string {
  const start = formatStudyClockHm(block.startsAt)
  if (block.dayOffset === 1) {
    return `次日 ${start}`
  }
  if (block.dayOffset > 1) {
    return `+${block.dayOffset}日 ${start}`
  }
  return start
}

/**
 * Builds a deterministic chronological sort key within a study date that keeps
 * overnight blocks (`dayOffset >= 1`, e.g. 次日 00:30–00:40) strictly after
 * same-day evening items and never moves them into morning slots.
 */
export function getStudyEntrySortKey(input: {
  date: string
  startsAt: string
  dayOffset?: number
}): string {
  const offset = typeof input.dayOffset === "number" && Number.isFinite(input.dayOffset)
    ? Math.max(0, Math.trunc(input.dayOffset))
    : 0
  const offsetBucket = String(Math.min(9, offset))
  const clockHm = formatStudyClockHm(input.startsAt)
  return `${input.date.slice(0, 10)}|${offsetBucket}|${clockHm}`
}

/**
 * Summarizes planned and completed study minutes strictly from `durationMinutes`
 * (excluding skipped blocks), never recalculating from `endsAt - startsAt`.
 */
export function summarizeStudyBlocksDuration(
  blocks: readonly Pick<StudyBlock, "durationMinutes" | "status">[],
): StudyDayMinutesSummary {
  let scheduledBlocks = 0
  let doneBlocks = 0
  let plannedMinutes = 0
  let doneMinutes = 0
  for (const block of blocks) {
    if (block.status === "skipped") continue
    const minutes = Math.max(0, Math.trunc(block.durationMinutes))
    scheduledBlocks += 1
    plannedMinutes += minutes
    if (block.status === "done") {
      doneBlocks += 1
      doneMinutes += minutes
    }
  }
  return {
    scheduledBlocks,
    doneBlocks,
    plannedMinutes,
    doneMinutes,
  }
}

export function buildLocalRfc3339(dateKey: string, hhmm: string): string {
  const [year, month, day] = dateKey.slice(0, 10).split("-").map(Number)
  const [hour, minute] = hhmm.slice(0, 5).split(":").map(Number)
  const local = new Date(year, (month || 1) - 1, day || 1, hour || 0, minute || 0, 0, 0)
  const offsetMinutes = -local.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? "+" : "-"
  const absOffset = Math.abs(offsetMinutes)
  const offH = String(Math.floor(absOffset / 60)).padStart(2, "0")
  const offM = String(absOffset % 60).padStart(2, "0")
  const hh = String(hour || 0).padStart(2, "0")
  const mm = String(minute || 0).padStart(2, "0")
  return `${dateKey.slice(0, 10)}T${hh}:${mm}:00${sign}${offH}:${offM}`
}

export function getWeekStartMonday(dateKey: string): string {
  const date = parseLocalDateKey(dateKey)
  const offset = (date.getDay() + 6) % 7
  return shiftLocalDateKey(toLocalDateKey(date), -offset)
}

export function getWeekEndSunday(dateKey: string): string {
  return shiftLocalDateKey(getWeekStartMonday(dateKey), 6)
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function readNullableString(value: unknown): string | null {
  const text = readString(value)
  return text || null
}

function readInt(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback
}

function readNonNegativeInt(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : fallback
}

function readStage(value: unknown): StudyStage {
  if (value === "foundation" || value === "reinforcement" || value === "sprint") {
    return value
  }
  return "foundation"
}

function readPreferredSlot(value: unknown): StudyPreferredSlot {
  if (value === "morning" || value === "afternoon" || value === "evening") {
    return value
  }
  return "morning"
}

function readBlockStatus(value: unknown): StudyBlockStatus {
  if (value === "scheduled" || value === "done" || value === "skipped") {
    return value
  }
  return "scheduled"
}

function readBlockSource(value: unknown): StudyBlockSource {
  return value === "auto" ? "auto" : "manual"
}

function readHexColor(value: unknown, fallback = "#4A6349"): string {
  const text = readString(value)
  return /^#[0-9a-fA-F]{6}$/.test(text) ? text : fallback
}

export function normalizeStudyPlan(raw: unknown): StudyPlan | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  if (!id) return null
  return {
    id,
    title: readString(row.title) || "2028 考研",
    examYear: readInt(row.examYear, 2028),
    examDate: readString(row.examDate) || "2027-12-18",
    targetSchool: readNullableString(row.targetSchool),
    targetMajor: readNullableString(row.targetMajor),
    stage: readStage(row.stage),
    dailyTargetMinutes: readNonNegativeInt(row.dailyTargetMinutes, 360),
    createdAt: readString(row.createdAt),
    updatedAt: readString(row.updatedAt),
  }
}

export function normalizeStudySubject(raw: unknown): StudySubject | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const name = readString(row.name)
  if (!id || !name) return null
  const totalUnits = Math.max(1, readNonNegativeInt(row.totalUnits, 1))
  const completedUnits = Math.min(totalUnits, readNonNegativeInt(row.completedUnits, 0))
  return {
    id,
    planId: readString(row.planId),
    key: readString(row.key),
    name,
    color: readHexColor(row.color, "#4A6349"),
    weeklyTargetMinutes: readNonNegativeInt(row.weeklyTargetMinutes, 0),
    preferredSlot: readPreferredSlot(row.preferredSlot),
    unitLabel: readString(row.unitLabel) || "章",
    totalUnits,
    completedUnits,
    currentFocus: typeof row.currentFocus === "string" ? row.currentFocus : "",
    sortOrder: readNonNegativeInt(row.sortOrder, 0),
    archived: row.archived === true,
    updatedAt: readString(row.updatedAt),
    weekScheduledMinutes: readNonNegativeInt(row.weekScheduledMinutes, 0),
    weekDoneMinutes: readNonNegativeInt(row.weekDoneMinutes, 0),
    totalDoneMinutes: readNonNegativeInt(row.totalDoneMinutes, 0),
  }
}

export function normalizeStudySemester(raw: unknown): StudySemester | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const name = readString(row.name)
  if (!id || !name) return null
  const rawPeriods = Array.isArray(row.periodTimes) ? row.periodTimes : []
  const periodTimes: StudyPeriodTime[] = []
  for (const item of rawPeriods) {
    if (!item || typeof item !== "object") continue
    const p = item as Record<string, unknown>
    const period = readNonNegativeInt(p.period, 0)
    const startTime = readString(p.startTime)
    const endTime = readString(p.endTime)
    if (period > 0 && startTime && endTime) {
      periodTimes.push({ period, startTime, endTime })
    }
  }
  return {
    id,
    name,
    startDate: readString(row.startDate),
    totalWeeks: Math.max(1, readNonNegativeInt(row.totalWeeks, 16)),
    isActive: row.isActive !== false,
    periodTimes,
    createdAt: readString(row.createdAt),
    updatedAt: readString(row.updatedAt),
  }
}

export function normalizeStudyBlock(raw: unknown): StudyBlock | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const subjectId = readString(row.subjectId)
  const startsAt = readString(row.startsAt)
  const endsAt = readString(row.endsAt)
  if (!id || !subjectId || !startsAt || !endsAt) return null
  const date = readString(row.date) || startsAt.slice(0, 10)
  const dayOffset = typeof row.dayOffset === "number" && Number.isFinite(row.dayOffset)
    ? Math.trunc(row.dayOffset)
    : computeStudyBlockDayOffset(date, startsAt)
  return {
    id,
    planId: readString(row.planId),
    subjectId,
    title: readString(row.title) || "学习块",
    date,
    startsAt,
    endsAt,
    dayOffset,
    durationMinutes: readNonNegativeInt(row.durationMinutes, 60),
    status: readBlockStatus(row.status),
    notes: typeof row.notes === "string" ? row.notes : "",
    source: readBlockSource(row.source),
    completedAt: readNullableString(row.completedAt),
    createdAt: readString(row.createdAt),
    updatedAt: readString(row.updatedAt),
  }
}

const MAIMEMO_FALLBACK_MESSAGES: Record<"error" | "rate_limited" | "unauthorized", string> = {
  unauthorized: "墨墨授权失效，请检查服务端配置",
  rate_limited: "墨墨请求过于频繁，请稍后重试",
  error: "墨墨进度暂时不可用，请稍后重试",
}

function readMaimemoStatus(value: unknown, configured: boolean): MaimemoStatus {
  if (
    value === "ok"
    || value === "unconfigured"
    || value === "stale"
    || value === "error"
    || value === "rate_limited"
    || value === "unauthorized"
  ) {
    return value
  }
  return configured ? "error" : "unconfigured"
}

function readMaimemoSource(value: unknown): MaimemoSource {
  if (value === "env" || value === "config_file" || value === "none") {
    return value
  }
  return "none"
}

export function sanitizeMaimemoErrorMessage(message: string | null | undefined): string | null {
  if (typeof message !== "string") return null
  const trimmed = message.trim()
  if (!trimmed) return null
  if (/bearer\s+\S+|memo-api\.json|open\.maimemo\.com|apiToken|MAIMEMO_API_TOKEN/i.test(trimmed)) {
    return MAIMEMO_FALLBACK_MESSAGES.error
  }
  return trimmed.slice(0, 120)
}

export function normalizeMaimemoProgress(raw: unknown): MaimemoProgress | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  if (
    typeof row.finished !== "number"
    || !Number.isFinite(row.finished)
    || row.finished < 0
    || typeof row.total !== "number"
    || !Number.isFinite(row.total)
    || row.total < 0
  ) {
    return null
  }
  const finished = Math.trunc(row.finished)
  const total = Math.trunc(row.total)
  const remaining = typeof row.remaining === "number" && Number.isFinite(row.remaining) && row.remaining >= 0
    ? Math.trunc(row.remaining)
    : Math.max(0, total - finished)
  const completionPercent = typeof row.completionPercent === "number" && Number.isFinite(row.completionPercent)
    ? Math.max(0, Math.min(100, Math.round(row.completionPercent)))
    : total > 0
      ? Math.min(100, Math.round((100 * finished) / total))
      : 0
  const studyTimeMs = readNonNegativeInt(row.studyTimeMs, 0)
  const studyMinutes = typeof row.studyMinutes === "number" && Number.isFinite(row.studyMinutes) && row.studyMinutes >= 0
    ? Math.trunc(row.studyMinutes)
    : Math.round(studyTimeMs / 60000)
  return {
    finished,
    total,
    remaining,
    completionPercent,
    studyTimeMs,
    studyMinutes,
  }
}

const WEEKDAY_MAIMEMO_SEGMENTS = [
  "10:00 基础新学",
  "14:30 核心新学",
  "19:30 基础复习",
  "21:30 核心复习",
  "次日 00:30 错词快刷",
] as const

const SUNDAY_MAIMEMO_SEGMENTS = [
  "19:30 基础复习",
  "21:30 核心复习",
  "次日 00:30 错词快刷",
] as const

function resolveShanghaiDateKey(now = new Date()): string {
  try {
    const formatted = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now)
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
      return formatted
    }
  } catch {
    // Fallback to local date key when Intl timeZone is unavailable.
  }
  return toLocalDateKey(now)
}

/**
 * Pure reference rhythm helper for Plan 1 MaiMemo pace (read-only guidance, never writes DB).
 * Mon–Sat: 5 segments; Sunday: 3 review-only segments.
 */
export function getMaimemoReferenceRhythm(dateKey?: string): MaimemoReferenceRhythm {
  const cleanDate = typeof dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateKey.trim().slice(0, 10))
    ? dateKey.trim().slice(0, 10)
    : resolveShanghaiDateKey()
  const [year, month, day] = cleanDate.split("-").map(Number)
  const dayOfWeek = new Date(Date.UTC(year, (month || 1) - 1, day || 1)).getUTCDay()
  const isSunday = dayOfWeek === 0
  const segments = isSunday ? SUNDAY_MAIMEMO_SEGMENTS : WEEKDAY_MAIMEMO_SEGMENTS
  return {
    isSunday,
    label: isSunday ? "周日 · 纯复习 3 段" : "周一至周六 · 5 段参考",
    segments,
    text: segments.join(" · "),
  }
}

export function normalizeMaimemoCarryover(raw: unknown): MaimemoCarryoverSummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const hasMetric =
    typeof row.yesterdayRemaining === "number"
    || typeof row.yesterdayFinished === "number"
    || typeof row.yesterdayTotal === "number"
    || typeof row.recentUnfinishedDays === "number"
    || typeof row.recentRemainingTotal === "number"
  if (!hasMetric) return null
  return {
    yesterdayDate: readNullableString(row.yesterdayDate),
    yesterdayFinished: readNonNegativeInt(row.yesterdayFinished, 0),
    yesterdayTotal: readNonNegativeInt(row.yesterdayTotal, 0),
    yesterdayRemaining: readNonNegativeInt(row.yesterdayRemaining, 0),
    recentUnfinishedDays: readNonNegativeInt(row.recentUnfinishedDays, 0),
    recentRemainingTotal: readNonNegativeInt(row.recentRemainingTotal, 0),
  }
}

export function formatMaimemoCarryoverHint(
  carryover: MaimemoCarryoverSummary | null | undefined,
): MaimemoCarryoverHint | null {
  if (!carryover || carryover.yesterdayRemaining <= 0) return null
  const primary = `昨日余 ${carryover.yesterdayRemaining} 词可弹性补学`
  const recentNote = carryover.recentUnfinishedDays > 1 && carryover.recentRemainingTotal > 0
    ? `近7天余 ${carryover.recentRemainingTotal} 词`
    : null
  return {
    primary,
    recentNote,
    title: recentNote ? `${primary} · ${recentNote}` : primary,
  }
}

export function hasMaimemoStatusPayload(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false
  const row = raw as Record<string, unknown>
  return (
    typeof row.configured === "boolean"
    || typeof row.status === "string"
    || normalizeMaimemoProgress(row.progress) !== null
  )
}

export function normalizeMaimemoResponse(raw: unknown): MaimemoProgressResponse | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  // Cold-start overview.maimemo may contain only `{ carryover: {...} }` without status/progress/configured.
  // Never misclassify such partial payloads as `unconfigured` or `0/0`.
  if (!hasMaimemoStatusPayload(row)) return null
  const configured = row.configured === true
  const status = readMaimemoStatus(row.status, configured)
  const source = readMaimemoSource(row.source)
  const progress = configured && status !== "unconfigured"
    ? normalizeMaimemoProgress(row.progress)
    : null
  const fetchedAt = readNullableString(row.fetchedAt)
  const cached = row.cached === true
  const stale = row.stale === true || status === "stale"
  const errorMessage = sanitizeMaimemoErrorMessage(readNullableString(row.errorMessage))
  const carryover = normalizeMaimemoCarryover(row.carryover)
  return {
    configured,
    status,
    source,
    progress,
    fetchedAt,
    cached,
    stale,
    errorMessage,
    carryover,
  }
}

export function resolveMaimemoDisplay(
  data: MaimemoProgressResponse | null,
  options: { loading?: boolean } = {},
): MaimemoDisplayModel {
  if (!data || !hasMaimemoStatusPayload(data)) {
    if (options.loading) {
      return {
        mode: "loading",
        headline: "墨墨同步中…",
        badge: null,
        fetchedTimeLabel: null,
        detail: null,
        percent: null,
        remainingWords: null,
        showRetry: false,
      }
    }
    return {
      mode: "error",
      headline: MAIMEMO_FALLBACK_MESSAGES.error,
      badge: "异常",
      fetchedTimeLabel: null,
      detail: null,
      percent: null,
      remainingWords: null,
      showRetry: true,
    }
  }

  if (!data.configured || data.status === "unconfigured") {
    return {
      mode: "unconfigured",
      headline: "墨墨未配置",
      badge: null,
      fetchedTimeLabel: null,
      detail: null,
      percent: null,
      remainingWords: null,
      showRetry: false,
    }
  }

  const fetchedTimeLabel = data.fetchedAt ? `更新 ${formatIsoTimeHm(data.fetchedAt)}` : null

  if (data.progress && (data.stale || data.status === "stale")) {
    const p = data.progress
    return {
      mode: "stale",
      headline: `墨墨 ${p.finished}/${p.total} 词（${p.completionPercent}%）· ${p.studyMinutes} 分钟`,
      badge: "缓存",
      fetchedTimeLabel,
      detail: data.errorMessage || "进度为缓存快照",
      percent: p.completionPercent,
      remainingWords: p.remaining,
      showRetry: false,
    }
  }

  if (data.status === "ok" && data.progress) {
    const p = data.progress
    return {
      mode: "ok",
      headline: `墨墨 ${p.finished}/${p.total} 词（${p.completionPercent}%）· ${p.studyMinutes} 分钟`,
      badge: null,
      fetchedTimeLabel,
      detail: null,
      percent: p.completionPercent,
      remainingWords: p.remaining,
      showRetry: false,
    }
  }

  const fallback = data.status === "unauthorized"
    ? MAIMEMO_FALLBACK_MESSAGES.unauthorized
    : data.status === "rate_limited"
      ? MAIMEMO_FALLBACK_MESSAGES.rate_limited
      : MAIMEMO_FALLBACK_MESSAGES.error
  const badge = data.status === "unauthorized"
    ? "授权失效"
    : data.status === "rate_limited"
      ? "限流"
      : "异常"

  return {
    mode: "error",
    headline: data.errorMessage || fallback,
    badge,
    fetchedTimeLabel,
    detail: null,
    percent: null,
    remainingWords: null,
    showRetry: true,
  }
}

export function normalizeStudyCourseOccurrence(raw: unknown): StudyCourseOccurrence | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const occurrenceId = readString(row.occurrenceId)
  const name = readString(row.name)
  const startsAt = readString(row.startsAt)
  const endsAt = readString(row.endsAt)
  if (!occurrenceId || !name || !startsAt || !endsAt) return null
  return {
    occurrenceId,
    courseId: readString(row.courseId),
    name,
    teacher: readString(row.teacher),
    location: readString(row.location),
    date: readString(row.date) || startsAt.slice(0, 10),
    startsAt,
    endsAt,
    weekNumber: readNonNegativeInt(row.weekNumber, 1),
    overridden: row.overridden === true,
    color: readHexColor(row.color, "#4A6349"),
  }
}

export function normalizeStudyFreeSlot(raw: unknown): StudyFreeSlot | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const startsAt = readString(row.startsAt)
  const endsAt = readString(row.endsAt)
  if (!startsAt || !endsAt) return null
  return {
    date: readString(row.date) || startsAt.slice(0, 10),
    startsAt,
    endsAt,
    durationMinutes: readNonNegativeInt(row.durationMinutes, 0),
  }
}

export function emptyStudyCarryoverQueue(windowDays = 7): StudyCarryoverQueue {
  return {
    windowDays,
    unfinishedCount: 0,
    unfinishedMinutes: 0,
    blocks: [],
    bySubject: [],
  }
}

export function normalizeStudyCarryoverBlock(raw: unknown): StudyCarryoverBlock | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const subjectId = readString(row.subjectId)
  const startsAt = readString(row.startsAt)
  const endsAt = readString(row.endsAt)
  if (!id || !subjectId || !startsAt || !endsAt) return null
  const date = readString(row.date) || startsAt.slice(0, 10)
  const dayOffset = typeof row.dayOffset === "number" && Number.isFinite(row.dayOffset)
    ? Math.trunc(row.dayOffset)
    : computeStudyBlockDayOffset(date, startsAt)
  return {
    id,
    date,
    subjectId,
    subjectName: readString(row.subjectName) || "科目",
    title: readString(row.title) || "学习块",
    startsAt,
    endsAt,
    dayOffset,
    durationMinutes: readNonNegativeInt(row.durationMinutes, 60),
    status: readBlockStatus(row.status),
    notes: readNullableString(row.notes),
  }
}

export function normalizeStudyCarryoverQueue(raw: unknown): StudyCarryoverQueue {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return emptyStudyCarryoverQueue()
  }
  const obj = raw as Record<string, unknown>
  const windowDays = Math.max(1, readNonNegativeInt(obj.windowDays, 7))
  const blocks = (Array.isArray(obj.blocks) ? obj.blocks : [])
    .map(normalizeStudyCarryoverBlock)
    .filter((item): item is StudyCarryoverBlock => item !== null)

  const bySubject: StudyCarryoverBySubject[] = []
  if (Array.isArray(obj.bySubject)) {
    for (const item of obj.bySubject) {
      if (!item || typeof item !== "object") continue
      const row = item as Record<string, unknown>
      const subjectId = readString(row.subjectId)
      const subjectName = readString(row.subjectName)
      if (!subjectId || !subjectName) continue
      bySubject.push({
        subjectId,
        subjectName,
        unfinishedCount: readNonNegativeInt(row.unfinishedCount, 0),
        unfinishedMinutes: readNonNegativeInt(row.unfinishedMinutes, 0),
      })
    }
  }

  const computedMinutes = blocks.reduce((sum, item) => sum + item.durationMinutes, 0)
  return {
    windowDays,
    unfinishedCount: typeof obj.unfinishedCount === "number" && Number.isFinite(obj.unfinishedCount)
      ? Math.max(0, Math.trunc(obj.unfinishedCount))
      : blocks.length,
    unfinishedMinutes: typeof obj.unfinishedMinutes === "number" && Number.isFinite(obj.unfinishedMinutes)
      ? Math.max(0, Math.trunc(obj.unfinishedMinutes))
      : computedMinutes,
    blocks,
    bySubject,
  }
}

export function normalizeCarryoverBlockActionResponse(raw: unknown): CarryoverBlockActionResponse {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const block = normalizeStudyBlock(obj.block)
  if (!block) {
    throw new PersonaApiError("弹性补学返回数据异常")
  }
  const replacement = obj.replacement !== undefined && obj.replacement !== null
    ? normalizeStudyBlock(obj.replacement)
    : null
  return { block, replacement }
}

export function normalizeCarryoverBatchRescheduleResponse(raw: unknown): CarryoverBatchRescheduleResponse {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const rescheduled: CarryoverBlockActionResponse[] = []
  if (Array.isArray(obj.rescheduled)) {
    for (const item of obj.rescheduled) {
      if (!item || typeof item !== "object") continue
      const row = item as Record<string, unknown>
      const block = normalizeStudyBlock(row.block)
      if (!block) continue
      const replacement = row.replacement !== undefined && row.replacement !== null
        ? normalizeStudyBlock(row.replacement)
        : null
      rescheduled.push({ block, replacement })
    }
  }

  const unplaced: CarryoverBatchUnplacedItem[] = []
  if (Array.isArray(obj.unplaced)) {
    for (const item of obj.unplaced) {
      if (!item || typeof item !== "object") continue
      const row = item as Record<string, unknown>
      const id = readString(row.id)
      const reason = readString(row.reason) || "目标日可用空档不足，请改选日期或手动调整时间"
      if (id) {
        unplaced.push({ id, reason })
      }
    }
  }

  return {
    targetDate: readString(obj.targetDate),
    rescheduledCount: typeof obj.rescheduledCount === "number" && Number.isFinite(obj.rescheduledCount)
      ? Math.max(0, Math.trunc(obj.rescheduledCount))
      : rescheduled.length,
    unplacedCount: typeof obj.unplacedCount === "number" && Number.isFinite(obj.unplacedCount)
      ? Math.max(0, Math.trunc(obj.unplacedCount))
      : unplaced.length,
    rescheduled,
    unplaced,
  }
}

export function extractStudyCarryoverErrorMessage(
  error: unknown,
  fallback = "操作失败，请稍后重试",
): string {
  const payload = error instanceof PersonaApiError
    ? error.payload
    : error && typeof error === "object"
      ? (error as { payload?: unknown }).payload
      : undefined
  if (payload && typeof payload === "object") {
    const p = payload as Record<string, unknown>
    if (typeof p.error === "string" && p.error.trim()) {
      return p.error.trim()
    }
    if (typeof p.message === "string" && p.message.trim()) {
      return p.message.trim()
    }
  }
  const status = error instanceof PersonaApiError
    ? error.status
    : error && typeof error === "object" && typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : undefined
  if (error instanceof Error && error.message.trim() && !error.message.startsWith("Persona API request failed:")) {
    return error.message.trim()
  }
  if (status === 409) {
    return "目标日可用空档不足或该项已被处理，请刷新重试"
  }
  return fallback
}

export function formatCarryoverBatchSummary(
  result: Pick<CarryoverBatchRescheduleResponse, "rescheduledCount" | "unplacedCount">,
): { tone: "ok" | "warn"; text: string } {
  if (result.unplacedCount > 0) {
    return {
      tone: "warn",
      text: `已顺延 ${result.rescheduledCount} 项，${result.unplacedCount} 项空档不足保留待补`,
    }
  }
  if (result.rescheduledCount > 0) {
    return {
      tone: "ok",
      text: `已顺延 ${result.rescheduledCount} 项至目标日`,
    }
  }
  return {
    tone: "ok",
    text: "暂无可顺延项",
  }
}

export function normalizeStudyOverview(raw: unknown): StudyOverviewResponse | null {
  if (!raw || typeof raw !== "object") return null
  const obj = raw as Record<string, unknown>
  const plan = normalizeStudyPlan(obj.plan)
  if (!plan) return null

  const subjects = (Array.isArray(obj.subjects) ? obj.subjects : [])
    .map(normalizeStudySubject)
    .filter((item): item is StudySubject => item !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder)

  // Preserve exact backend order so overnight blocks (dayOffset === 1, e.g. 次日 00:30–00:40)
  // stay anchored after same-day evening slots on their owning study date.
  const todayBlocks = (Array.isArray(obj.todayBlocks) ? obj.todayBlocks : [])
    .map(normalizeStudyBlock)
    .filter((item): item is StudyBlock => item !== null)

  const todayCourses = (Array.isArray(obj.todayCourses) ? obj.todayCourses : [])
    .map(normalizeStudyCourseOccurrence)
    .filter((item): item is StudyCourseOccurrence => item !== null)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))

  const rawWeek = obj.weekSummary && typeof obj.weekSummary === "object"
    ? (obj.weekSummary as Record<string, unknown>)
    : {}

  const weekSummary: StudyWeekSummary = {
    weekStart: readString(rawWeek.weekStart),
    weekEnd: readString(rawWeek.weekEnd),
    scheduledBlocks: readNonNegativeInt(rawWeek.scheduledBlocks, 0),
    doneBlocks: readNonNegativeInt(rawWeek.doneBlocks, 0),
    scheduledMinutes: readNonNegativeInt(rawWeek.scheduledMinutes, 0),
    doneMinutes: readNonNegativeInt(rawWeek.doneMinutes, 0),
  }

  const rawMaimemo = obj.maimemo && typeof obj.maimemo === "object" && !Array.isArray(obj.maimemo)
    ? (obj.maimemo as Record<string, unknown>)
    : null
  const maimemo = rawMaimemo ? normalizeMaimemoResponse(rawMaimemo) : null
  const maimemoCarryover = maimemo?.carryover ?? normalizeMaimemoCarryover(rawMaimemo?.carryover)

  return {
    plan,
    daysUntilExam: readInt(obj.daysUntilExam, 0),
    subjects,
    activeSemester: normalizeStudySemester(obj.activeSemester),
    todayBlocks,
    todayCourses,
    weekSummary,
    streakDays: readNonNegativeInt(obj.streakDays, 0),
    carryover: normalizeStudyCarryoverQueue(obj.carryover),
    maimemo,
    maimemoCarryover,
  }
}

export function normalizeStudyBlocksResponse(raw: unknown): StudyBlocksRangeResponse {
  if (!raw || typeof raw !== "object") {
    return { blocks: [], courses: [], freeSlots: [] }
  }
  const obj = raw as Record<string, unknown>
  // Preserve exact backend order (date, julianday(starts_at), id) for overnight dayOffset fidelity.
  const blocks = (Array.isArray(obj.blocks) ? obj.blocks : [])
    .map(normalizeStudyBlock)
    .filter((item): item is StudyBlock => item !== null)

  const courses = (Array.isArray(obj.courses) ? obj.courses : [])
    .map(normalizeStudyCourseOccurrence)
    .filter((item): item is StudyCourseOccurrence => item !== null)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))

  const freeSlots = (Array.isArray(obj.freeSlots) ? obj.freeSlots : [])
    .map(normalizeStudyFreeSlot)
    .filter((item): item is StudyFreeSlot => item !== null)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))

  return { blocks, courses, freeSlots }
}

export function normalizeStudyScheduleGenerateResponse(raw: unknown): StudyScheduleGenerateResponse {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const replacedIds = Array.isArray(obj.replacedIds)
    ? obj.replacedIds.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : []

  const rawBlocks = Array.isArray(obj.blocks) ? obj.blocks : []
  const blocks: StudySchedulePreviewBlock[] = []
  for (const item of rawBlocks) {
    if (!item || typeof item !== "object") continue
    const row = item as Record<string, unknown>
    const subjectId = readString(row.subjectId)
    const startsAt = readString(row.startsAt)
    const endsAt = readString(row.endsAt)
    if (!subjectId || !startsAt || !endsAt) continue
    blocks.push({
      id: readNullableString(row.id),
      planId: readString(row.planId),
      subjectId,
      title: readString(row.title) || "学习块",
      date: readString(row.date) || startsAt.slice(0, 10),
      startsAt,
      endsAt,
      durationMinutes: readNonNegativeInt(row.durationMinutes, 60),
      status: readBlockStatus(row.status),
      notes: typeof row.notes === "string" ? row.notes : "",
      source: readBlockSource(row.source),
      completedAt: readNullableString(row.completedAt),
      createdAt: readNullableString(row.createdAt),
      updatedAt: readNullableString(row.updatedAt),
    })
  }

  const rawWeeks = Array.isArray(obj.weeks) ? obj.weeks : []
  const weeks: StudyScheduleWeekRemaining[] = []
  for (const item of rawWeeks) {
    if (!item || typeof item !== "object") continue
    const row = item as Record<string, unknown>
    const weekStart = readString(row.weekStart)
    const rawBySubject = Array.isArray(row.bySubject) ? row.bySubject : []
    const bySubject: Array<{ subjectId: string; remainingMinutes: number }> = []
    for (const sub of rawBySubject) {
      if (!sub || typeof sub !== "object") continue
      const s = sub as Record<string, unknown>
      const subjectId = readString(s.subjectId)
      if (!subjectId) continue
      bySubject.push({
        subjectId,
        remainingMinutes: readNonNegativeInt(s.remainingMinutes, 0),
      })
    }
    weeks.push({ weekStart, bySubject })
  }

  return {
    dryRun: obj.dryRun !== false,
    replaceAuto: obj.replaceAuto === true,
    startDate: readString(obj.startDate),
    endDate: readString(obj.endDate),
    dayStart: readString(obj.dayStart) || "08:00",
    dayEnd: readString(obj.dayEnd) || "22:30",
    replacedIds,
    blocks,
    generatedMinutes: readNonNegativeInt(obj.generatedMinutes, 0),
    weeks,
  }
}

export function extractStudyBlockConflicts(error: unknown): StudyConflictItem[] {
  if (!error || typeof error !== "object") return []
  const status = error instanceof PersonaApiError
    ? error.status
    : typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : undefined
  if (status !== 409) return []
  const payload = error instanceof PersonaApiError
    ? error.payload
    : (error as { payload?: unknown }).payload
  if (!payload || typeof payload !== "object") return []
  const rawConflicts = (payload as { conflicts?: unknown }).conflicts
  if (!Array.isArray(rawConflicts)) return []

  const items: StudyConflictItem[] = []
  for (const item of rawConflicts) {
    if (!item || typeof item !== "object") continue
    const row = item as Record<string, unknown>
    const type = row.type === "course" || row.type === "calendar" || row.type === "block"
      ? row.type
      : null
    const id = readString(row.id)
    const startsAt = readString(row.startsAt)
    const endsAt = readString(row.endsAt)
    if (!type || !id || !startsAt || !endsAt) continue
    items.push({ type, id, startsAt, endsAt })
  }
  return items
}

export function describeStudyConflict(
  conflict: StudyConflictItem,
  context: {
    courses?: StudyCourseOccurrence[]
    blocks?: StudyBlock[]
    calendarEvents?: Array<{ id: string; title: string }>
  } = {},
): { typeLabel: string; name: string; timeRange: string } {
  const timeRange = `${formatIsoTimeHm(conflict.startsAt)}–${formatIsoTimeHm(conflict.endsAt)}`
  if (conflict.type === "course") {
    const matched = context.courses?.find((item) => item.occurrenceId === conflict.id)
    return {
      typeLabel: "课程",
      name: matched?.name || "课程安排",
      timeRange,
    }
  }
  if (conflict.type === "calendar") {
    const matched = context.calendarEvents?.find((item) => item.id === conflict.id)
    return {
      typeLabel: "日程",
      name: matched?.title || "日历日程",
      timeRange,
    }
  }
  const matched = context.blocks?.find((item) => item.id === conflict.id)
  return {
    typeLabel: "学习块",
    name: matched?.title || "已有学习块",
    timeRange,
  }
}

export async function fetchMaimemoProgress(
  options: {
    refresh?: boolean
    fetcher?: <T>(path: string) => Promise<T>
  } = {},
): Promise<MaimemoProgressResponse> {
  const fetcher = options.fetcher ?? (<T,>(path: string) => getPersonaJson<T>(path))
  const path = options.refresh ? "/api/study/maimemo?refresh=1" : "/api/study/maimemo"
  const raw = await fetcher<unknown>(path)
  const normalized = normalizeMaimemoResponse(raw)
  if (!normalized) {
    return {
      configured: true,
      status: "error",
      source: "none",
      progress: null,
      fetchedAt: null,
      cached: false,
      stale: false,
      errorMessage: MAIMEMO_FALLBACK_MESSAGES.error,
      carryover: raw && typeof raw === "object"
        ? normalizeMaimemoCarryover((raw as Record<string, unknown>).carryover)
        : null,
    }
  }
  return normalized
}

export async function fetchStudyOverview(
  options: {
    date?: string
    weekStart?: string
    fetcher?: <T>(path: string) => Promise<T>
  } = {},
): Promise<StudyOverviewResponse> {
  const fetcher = options.fetcher ?? (<T,>(path: string) => getPersonaJson<T>(path))
  const params = new URLSearchParams()
  if (options.date) params.set("date", options.date)
  if (options.weekStart) params.set("weekStart", options.weekStart)
  const query = params.toString()
  const raw = await fetcher<unknown>(query ? `/api/study/overview?${query}` : "/api/study/overview")
  const normalized = normalizeStudyOverview(raw)
  if (!normalized) {
    throw new PersonaApiError("考研概览数据格式异常")
  }
  return normalized
}

export async function patchStudyPlan(
  input: PatchStudyPlanInput,
  options: { mutator?: <T>(path: string, body: unknown) => Promise<T> } = {},
): Promise<StudyPlan> {
  const mutator = options.mutator ?? (<T,>(path: string, body: unknown) => patchPersonaJson<T>(path, body))
  const raw = await mutator<{ plan?: unknown }>("/api/study/plan", input)
  const plan = normalizeStudyPlan(raw?.plan)
  if (!plan) {
    throw new PersonaApiError("更新考研计划返回异常")
  }
  notifyStudyDataChanged()
  return plan
}

export async function patchStudySubject(
  subjectId: string,
  input: PatchStudySubjectInput,
  options: { mutator?: <T>(path: string, body: unknown) => Promise<T> } = {},
): Promise<StudySubject> {
  const mutator = options.mutator ?? (<T,>(path: string, body: unknown) => patchPersonaJson<T>(path, body))
  const raw = await mutator<{ subject?: unknown }>(`/api/study/subjects/${encodeURIComponent(subjectId)}`, input)
  const subject = normalizeStudySubject(raw?.subject)
  if (!subject) {
    throw new PersonaApiError("更新科目返回异常")
  }
  notifyStudyDataChanged()
  return subject
}

export async function fetchStudyBlocks(
  params: {
    startDate: string
    endDate: string
    dayStart?: string
    dayEnd?: string
  },
  options: { fetcher?: <T>(path: string) => Promise<T> } = {},
): Promise<StudyBlocksRangeResponse> {
  const fetcher = options.fetcher ?? (<T,>(path: string) => getPersonaJson<T>(path))
  const query = new URLSearchParams({
    startDate: params.startDate,
    endDate: params.endDate,
  })
  if (params.dayStart) query.set("dayStart", params.dayStart)
  if (params.dayEnd) query.set("dayEnd", params.dayEnd)
  const raw = await fetcher<unknown>(`/api/study/blocks?${query.toString()}`)
  return normalizeStudyBlocksResponse(raw)
}

export async function createStudyBlock(
  input: CreateStudyBlockInput,
  options: { mutator?: <T>(path: string, body: unknown) => Promise<T> } = {},
): Promise<StudyBlock> {
  const mutator = options.mutator ?? (<T,>(path: string, body: unknown) => postPersonaJson<T>(path, body))
  const raw = await mutator<{ block?: unknown }>("/api/study/blocks", input)
  const block = normalizeStudyBlock(raw?.block)
  if (!block) {
    throw new PersonaApiError("创建时间块返回异常")
  }
  notifyStudyDataChanged()
  return block
}

export async function patchStudyBlock(
  blockId: string,
  input: PatchStudyBlockInput,
  options: { mutator?: <T>(path: string, body: unknown) => Promise<T> } = {},
): Promise<StudyBlock> {
  const mutator = options.mutator ?? (<T,>(path: string, body: unknown) => patchPersonaJson<T>(path, body))
  const raw = await mutator<{ block?: unknown }>(`/api/study/blocks/${encodeURIComponent(blockId)}`, input)
  const block = normalizeStudyBlock(raw?.block)
  if (!block) {
    throw new PersonaApiError("更新时间块返回异常")
  }
  notifyStudyDataChanged()
  return block
}

export async function deleteStudyBlock(
  blockId: string,
  options: { deleter?: <T>(path: string) => Promise<T> } = {},
): Promise<{ id: string; deleted: boolean }> {
  const deleter = options.deleter ?? (<T,>(path: string) => deletePersonaJson<T>(path))
  const raw = await deleter<{ id?: unknown; deleted?: unknown }>(`/api/study/blocks/${encodeURIComponent(blockId)}`)
  notifyStudyDataChanged()
  return {
    id: readString(raw?.id) || blockId,
    deleted: raw?.deleted === true,
  }
}

export async function generateStudySchedule(
  input: GenerateStudyScheduleInput,
  options: { mutator?: <T>(path: string, body: unknown) => Promise<T> } = {},
): Promise<StudyScheduleGenerateResponse> {
  const mutator = options.mutator ?? (<T,>(path: string, body: unknown) => postPersonaJson<T>(path, body))
  const raw = await mutator<unknown>("/api/study/schedule/generate", input)
  const result = normalizeStudyScheduleGenerateResponse(raw)
  if (!result.dryRun) {
    notifyStudyDataChanged()
  }
  return result
}

export async function carryStudyBlock(
  blockId: string,
  input: CarryoverBlockActionInput,
  options: { mutator?: <T>(path: string, body: unknown) => Promise<T> } = {},
): Promise<CarryoverBlockActionResponse> {
  const mutator = options.mutator ?? (<T,>(path: string, body: unknown) => postPersonaJson<T>(path, body))
  const raw = await mutator<unknown>(
    `/api/study/blocks/${encodeURIComponent(blockId)}/carryover`,
    input,
  )
  const result = normalizeCarryoverBlockActionResponse(raw)
  notifyStudyDataChanged()
  return result
}

export async function rescheduleStudyCarryoverBatch(
  input: CarryoverBatchRescheduleInput = {},
  options: { mutator?: <T>(path: string, body: unknown) => Promise<T> } = {},
): Promise<CarryoverBatchRescheduleResponse> {
  const mutator = options.mutator ?? (<T,>(path: string, body: unknown) => postPersonaJson<T>(path, body))
  const raw = await mutator<unknown>("/api/study/carryover/reschedule", input)
  const result = normalizeCarryoverBatchRescheduleResponse(raw)
  notifyStudyDataChanged()
  return result
}
