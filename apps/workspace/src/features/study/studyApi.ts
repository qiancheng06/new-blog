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
  durationMinutes: number
  status: StudyBlockStatus
  notes: string
  source: StudyBlockSource
  completedAt: string | null
  createdAt: string
  updatedAt: string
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

export interface StudyOverviewResponse {
  plan: StudyPlan
  daysUntilExam: number
  subjects: StudySubject[]
  activeSemester: StudySemester | null
  todayBlocks: StudyBlock[]
  todayCourses: StudyCourseOccurrence[]
  weekSummary: StudyWeekSummary
  streakDays: number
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
  return {
    id,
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
    createdAt: readString(row.createdAt),
    updatedAt: readString(row.updatedAt),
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

export function normalizeStudyOverview(raw: unknown): StudyOverviewResponse | null {
  if (!raw || typeof raw !== "object") return null
  const obj = raw as Record<string, unknown>
  const plan = normalizeStudyPlan(obj.plan)
  if (!plan) return null

  const subjects = (Array.isArray(obj.subjects) ? obj.subjects : [])
    .map(normalizeStudySubject)
    .filter((item): item is StudySubject => item !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder)

  const todayBlocks = (Array.isArray(obj.todayBlocks) ? obj.todayBlocks : [])
    .map(normalizeStudyBlock)
    .filter((item): item is StudyBlock => item !== null)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))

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

  return {
    plan,
    daysUntilExam: readInt(obj.daysUntilExam, 0),
    subjects,
    activeSemester: normalizeStudySemester(obj.activeSemester),
    todayBlocks,
    todayCourses,
    weekSummary,
    streakDays: readNonNegativeInt(obj.streakDays, 0),
  }
}

export function normalizeStudyBlocksResponse(raw: unknown): StudyBlocksRangeResponse {
  if (!raw || typeof raw !== "object") {
    return { blocks: [], courses: [], freeSlots: [] }
  }
  const obj = raw as Record<string, unknown>
  const blocks = (Array.isArray(obj.blocks) ? obj.blocks : [])
    .map(normalizeStudyBlock)
    .filter((item): item is StudyBlock => item !== null)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))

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
