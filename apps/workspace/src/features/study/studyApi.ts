import {
  deletePersonaJson,
  extractPersonaErrorCode,
  getPersonaJson,
  patchPersonaJson,
  PersonaApiError,
  postPersonaJson,
  putPersonaJson,
} from "../../shared/api/personaApi"
import { parseLocalDateKey, shiftLocalDateKey, toLocalDateKey } from "../workspace/dateUtils"

export const STUDY_DATA_CHANGED_EVENT = "persona-study-data-changed"

export type StudyStage = "foundation" | "reinforcement" | "sprint"
export type StudyPreferredSlot = "morning" | "afternoon" | "evening"
export type StudyBlockStatus = "scheduled" | "done" | "skipped"
export type StudyBlockSource = "manual" | "auto"
export type StudyConflictType = "course" | "calendar" | "block"
export type StudySubjectActivationState = "active" | "planned" | "completed"
export type StudyOutlineStep = "lecture" | "practice" | "review"
export type StudyOutlineNodeSource = "default" | "user" | "bot"

export interface StudyStageItem { id: string; name: string; startDate?: string }

export interface StudyPlan {
  stages?: StudyStageItem[]
  stageId?: string
  autoStage?: boolean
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
  activationState: StudySubjectActivationState
  totalNodes: number
  lectureDoneCount: number
  practiceDoneCount: number
  reviewDoneCount: number
  needsReviewCount: number
  weightedProgressPercent: number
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

export interface StudyOutlineAutoProgress {
  percent: number
  checkedInDays: number
  todayCheckedIn: boolean
  todayCompleted: boolean
  todayStudyMinutes: number
  totalStudyMinutes: number
  targetDays: number
  targetTotalWords: number
}

export interface StudyOutlineNode {
  id: string
  subjectId: string
  parentId: string | null
  title: string
  sortOrder: number
  lectureDone: boolean
  practiceDone: boolean
  reviewDone: boolean
  needsReview: boolean
  notes: string | null
  source: StudyOutlineNodeSource
  sourceAuthor: string | null
  autoTrackedBy: "maimemo" | null
  autoProgress: StudyOutlineAutoProgress | null
  createdAt: string
  updatedAt: string
}

export interface StudyOutlineRootNode extends StudyOutlineNode {
  children: StudyOutlineNode[]
}

export interface StudyOutlineProgress {
  totalNodes: number
  lectureDoneCount: number
  practiceDoneCount: number
  reviewDoneCount: number
  needsReviewCount: number
  weightedProgressPercent: number
}

export interface StudyOutlineResponse {
  subjectId: string
  activationState: StudySubjectActivationState
  nodes: StudyOutlineRootNode[]
  progress: StudyOutlineProgress
  needsReview: StudyOutlineNode[]
}

export interface FlattenedStudyOutlineNode extends StudyOutlineNode {
  parentTitle: string | null
  depth: 0 | 1
}

export interface CreateStudyOutlineNodeInput {
  subjectId: string
  id?: string
  parentId?: string | null
  title: string
  notes?: string | null
  sortOrder?: number
  lectureDone?: boolean
  practiceDone?: boolean
  reviewDone?: boolean
  needsReview?: boolean
}

export interface PatchStudyOutlineNodeInput {
  title?: string
  notes?: string | null
  sortOrder?: number
  lectureDone?: boolean
  practiceDone?: boolean
  reviewDone?: boolean
  needsReview?: boolean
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
  outlineNodeId: string | null
  outlineStep: StudyOutlineStep | null
  completedAt: string | null
  createdAt: string
  updatedAt: string
}

export type MaimemoDiagnosisStatus =
  | "ok"
  | "partial"
  | "unconfigured"
  | "error"
  | "rate_limited"
  | "unauthorized"

export type MaimemoBatchKind = "screening" | "high_density" | "mixed"
export type MaimemoRiskLevel = "safe" | "watch" | "avalanche_risk"
export type MaimemoRecommendationLevel = "info" | "watch" | "alert"

export interface MaimemoDiagnosisSummary {
  finished: number
  total: number
  studyMinutes: number
  newCount: number
  reviewCount: number
  unstartedCount: number
  inProgressCount: number
  trueNewCount: number
  knownRate: number
  trueNewDensity: number
}

export interface MaimemoDiagnosisBatch {
  addedAt: string
  total: number
  finished: number
  wellFamiliar: number
  familiar: number
  vague: number
  forget: number
  unstarted: number
  knownRate: number
  trueNewDensity: number
  kind: MaimemoBatchKind
}

export interface MaimemoForecastDay {
  date: string
  due: number
}

export interface MaimemoDiagnosisForecast {
  next3Days: MaimemoForecastDay[]
  next3dTotal: number
  next7dTotal: number
  stickingCount: number
  riskLevel: MaimemoRiskLevel
}

export interface MaimemoDiagnosisRecommendation {
  code: string
  level: MaimemoRecommendationLevel
  title: string
  detail: string
}

export interface LexiconTrackBreakdown {
  lexiconTotal: number
  todayTotal: number
  todayFinished: number
  todayKnown: number
  todayTrueNew: number
  cumulativeMastered: number
}

export interface ExtendedLexiconBreakdown {
  todayTotal: number
  todayFinished: number
}

export interface LexiconBreakdown {
  highschool3500: LexiconTrackBreakdown
  kaoyanCore: LexiconTrackBreakdown
  extended: ExtendedLexiconBreakdown
}

export interface MaimemoDiagnosisResponse {
  configured: boolean
  status: MaimemoDiagnosisStatus
  cached: boolean
  stale: boolean
  errorMessage: string | null
  asOf: string | null
  partial: boolean
  summary: MaimemoDiagnosisSummary | null
  batches: MaimemoDiagnosisBatch[]
  forecast: MaimemoDiagnosisForecast | null
  cognateClusters: string[][]
  recommendations: MaimemoDiagnosisRecommendation[]
  lexiconBreakdown?: LexiconBreakdown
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
  studyTimeMs: number | null
  studyMinutes: number | null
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
  /** Active subjects' combined weekly target minutes (forward-compatible v1.6.0 backend field). */
  activeTargetMinutes?: number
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
  outlineNodeId: string | null
  outlineStep: StudyOutlineStep | null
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

export type VocabPlanPhase =
  | "1A_screening_and_start"
  | "1B_maintain_and_boost"
  | "custom"

export type VocabPlanMode =
  | "normal_dual_track"
  | "sunday_review_only"
  | "avalanche_protect"
  | "goal_completed"
  | "unconfigured"

export type VocabTrackId =
  | "foundation_3500"
  | "exam_core"
  | "anti_forgetting_review"
  | "cognate_wrapup"

export type VocabTrackStatus =
  | "auto_done"
  | "in_progress"
  | "pending"
  | "paused_by_risk"

export interface VocabTrack {
  id: VocabTrackId | (string & {})
  title: string
  recommendedWords: number
  recommendedMinutes: number
  status: VocabTrackStatus
  detail: string
  todayTotal?: number
  completedWords?: number
  knownCount?: number
  trueNewCount?: number
  cumulativeMastered?: number
  lexiconTotal?: number
}

export interface VocabRiskBanner {
  level: "watch" | "avalanche_risk"
  title: string
  reasons: string[]
  action: string
}

export interface VocabAutoCompletion {
  percent: number
  completed: boolean
  finishedWords: number
  totalPlannedWords: number
  /** Raw MaiMemo daily total words when reported by backend (forward-compatible v1.6.0 field). */
  maimemoTotalWords?: number | null
  remainingWords: number
  trueNewCount: number
  trueNewCap: number
  studyMinutes: number
  estimatedRemainingMinutes: number
}

export interface VocabPlanMilestone {
  targetDate: string
  daysRemaining: number
  targetTotalWords: number
}

export interface VocabPlanConfig {
  enabled: boolean
  phase: VocabPlanPhase
  trueNewDailyCap: number
  foundationTrackMinutes: number
  examTrackNewTarget: number
  sundayReviewOnly: boolean
  sleepCutoff: string
  targetMilestoneDate: string
  targetTotalWords: number
  updatedAt: string | null
}

export interface VocabTodayPlan {
  currentStudyDate: string
  dayOfWeek: number
  mode: VocabPlanMode
  headline: string
  dataStatus: string
  degraded: boolean
  cached: boolean
  stale: boolean
  partial: boolean
  asOf: string | null
  autoCompletion: VocabAutoCompletion
  tracks: VocabTrack[]
  lexiconBreakdown?: LexiconBreakdown
  riskBanner: VocabRiskBanner | null
  milestone: VocabPlanMilestone
}

export interface VocabPlanResponse {
  config: VocabPlanConfig
  todayPlan: VocabTodayPlan
}

export interface UpdateVocabPlanInput {
  enabled?: boolean
  phase?: VocabPlanPhase
  trueNewDailyCap?: number
  foundationTrackMinutes?: number
  examTrackNewTarget?: number
  sundayReviewOnly?: boolean
  sleepCutoff?: string
  targetMilestoneDate?: string
  targetTotalWords?: number
}

export interface VocabPlanOverviewSummary {
  enabled: boolean
  phase: VocabPlanPhase
  currentStudyDate: string
  mode: VocabPlanMode
  headline: string
  dataStatus: string
  degraded: boolean
  autoCompletion: VocabAutoCompletion
  lexiconBreakdown?: LexiconBreakdown
  riskBanner: VocabRiskBanner | null
  checkedInToday: boolean
  checkedInDays: number
}

export interface StudyOverviewResponse {
  plan: StudyPlan
  dayCutoffHour: number
  currentStudyDate: string | null
  daysUntilExam: number
  subjects: StudySubject[]
  activeSemester: StudySemester | null
  todayBlocks: StudyBlock[]
  todayCourses: StudyCourseOccurrence[]
  weekSummary: StudyWeekSummary
  streakDays: number
  carryover: StudyCarryoverQueue
  vocabPlan: VocabPlanOverviewSummary | null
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
  outlineNodeId: string | null
  outlineStep: StudyOutlineStep | null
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
  stages?: StudyStageItem[]
  stageId?: string
  autoStage?: boolean
  targetSchool?: string | null
  targetMajor?: string | null
  examDate?: string
  stage?: StudyStage
  dailyTargetMinutes?: number
}

export interface PatchStudySubjectInput {
  name?: string
  activationState?: StudySubjectActivationState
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
  outlineNodeId?: string | null
  outlineStep?: StudyOutlineStep | null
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
  outlineNodeId?: string | null
  outlineStep?: StudyOutlineStep | null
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

export const STUDY_ACTIVATION_STATE_OPTIONS: ReadonlyArray<{
  value: StudySubjectActivationState
  label: string
}> = [
  { value: "active", label: "进行中" },
  { value: "planned", label: "待开启" },
  { value: "completed", label: "已完成" },
]

export const STUDY_OUTLINE_STEP_OPTIONS: ReadonlyArray<{
  value: StudyOutlineStep
  label: string
}> = [
  { value: "lecture", label: "听课" },
  { value: "practice", label: "刷题" },
  { value: "review", label: "二刷" },
]

export function studyActivationStateLabel(state: StudySubjectActivationState): string {
  switch (state) {
    case "planned":
      return "待开启"
    case "completed":
      return "已完成"
    default:
      return "进行中"
  }
}

export function studyOutlineStepLabel(step: StudyOutlineStep): string {
  switch (step) {
    case "practice":
      return "刷题"
    case "review":
      return "二刷"
    default:
      return "听课"
  }
}

export function formatOutlineNodeSourceBadge(
  node: Pick<StudyOutlineNode, "source" | "sourceAuthor">,
): string | null {
  if (node.source !== "bot") return null
  const author = node.sourceAuthor?.trim()
  return author ? `规划师 · ${author}` : "规划师"
}

export function resolveStudyWeekTargetMinutes(
  weekSummary: StudyWeekSummary | null | undefined,
  subjects: readonly StudySubject[] = [],
): number {
  if (
    typeof weekSummary?.activeTargetMinutes === "number"
    && Number.isFinite(weekSummary.activeTargetMinutes)
    && weekSummary.activeTargetMinutes >= 0
  ) {
    return Math.trunc(weekSummary.activeTargetMinutes)
  }
  const activeSum = subjects
    .filter((sub) => !sub.archived && sub.activationState === "active")
    .reduce((sum, sub) => sum + Math.max(0, sub.weeklyTargetMinutes), 0)
  if (activeSum > 0) return activeSum
  return Math.max(0, weekSummary?.scheduledMinutes ?? 0)
}

export function partitionSubjectsByActivation(subjects: readonly StudySubject[]): {
  active: StudySubject[]
  planned: StudySubject[]
  completed: StudySubject[]
} {
  const active: StudySubject[] = []
  const planned: StudySubject[] = []
  const completed: StudySubject[] = []
  for (const subject of subjects) {
    if (subject.archived) continue
    if (subject.activationState === "planned") {
      planned.push(subject)
    } else if (subject.activationState === "completed") {
      completed.push(subject)
    } else {
      active.push(subject)
    }
  }
  return { active, planned, completed }
}

export function flattenStudyOutlineNodes(
  nodes: readonly StudyOutlineRootNode[],
): FlattenedStudyOutlineNode[] {
  const out: FlattenedStudyOutlineNode[] = []
  for (const root of nodes) {
    out.push({
      id: root.id,
      subjectId: root.subjectId,
      parentId: root.parentId,
      title: root.title,
      sortOrder: root.sortOrder,
      lectureDone: root.lectureDone,
      practiceDone: root.practiceDone,
      reviewDone: root.reviewDone,
      needsReview: root.needsReview,
      notes: root.notes,
      source: root.source,
      sourceAuthor: root.sourceAuthor,
      autoTrackedBy: root.autoTrackedBy,
      autoProgress: root.autoProgress,
      createdAt: root.createdAt,
      updatedAt: root.updatedAt,
      parentTitle: null,
      depth: 0,
    })
    for (const child of root.children) {
      out.push({
        ...child,
        parentTitle: root.title,
        depth: 1,
      })
    }
  }
  return out
}

export function formatVocabPercent(percent: number): string {
  if (!Number.isFinite(percent)) return "—"
  if (percent > 0 && percent < 0.1) return "<0.1%"
  if (percent > 0 && percent < 1) return percent.toFixed(1) + "%"
  if (percent < 100 && Math.round(percent) === 100) return "<100%"
  return Math.round(percent) + "%"
}

export function formatMaimemoRatePercent(ratio: number): string {
  return formatVocabPercent(Math.max(0, Math.min(1, ratio)) * 100)
}

export function formatMaimemoBatchKindLabel(kind: MaimemoBatchKind): string {
  switch (kind) {
    case "screening":
      return "高熟词快筛批"
    case "high_density":
      return "高密度生词批"
    default:
      return "混合批"
  }
}

export function formatMaimemoRiskBadge(level: MaimemoRiskLevel): {
  label: string
  tone: "safe" | "watch" | "alert"
} {
  switch (level) {
    case "avalanche_risk":
      return { label: "雪崩红线", tone: "alert" }
    case "watch":
      return { label: "控速警戒", tone: "watch" }
    default:
      return { label: "安全", tone: "safe" }
  }
}

export function resolveEffectiveStudyDate(
  overview: Pick<StudyOverviewResponse, "currentStudyDate"> | null | undefined,
  fallbackDateKey: string,
): string {
  const candidate = typeof overview?.currentStudyDate === "string" ? overview.currentStudyDate.trim() : ""
  if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return candidate
  return fallbackDateKey
}

export function formatStudyCutoffBadge(dayCutoffHour: number | null | undefined = 3): string {
  const hour = typeof dayCutoffHour === "number" && Number.isFinite(dayCutoffHour)
    ? Math.max(0, Math.min(23, Math.trunc(dayCutoffHour)))
    : 3
  return `${String(hour).padStart(2, "0")}:00 切日`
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

function readActivationState(value: unknown): StudySubjectActivationState {
  if (value === "active" || value === "planned" || value === "completed") {
    return value
  }
  return "active"
}

function readOutlineStep(value: unknown): StudyOutlineStep | null {
  if (value === "lecture" || value === "practice" || value === "review") {
    return value
  }
  return null
}

function readOutlineNodeSource(value: unknown): StudyOutlineNodeSource {
  if (value === "default" || value === "user" || value === "bot") {
    return value
  }
  return "user"
}

function readRatio(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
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
    ...(Array.isArray(row.stages) && row.stages.length && row.stages.every(s =>
      s && readString(s.id) && readString(s.name) && (!s.startDate || readString(s.startDate)))
      ? { stages: row.stages.map(s => ({ id: s.id, name: s.name, startDate: s.startDate })),
          stageId: readString(row.stageId), autoStage: row.autoStage === true }
      : {}),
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
  const totalNodes = readNonNegativeInt(row.totalNodes, 0)
  const lectureDoneCount = readNonNegativeInt(row.lectureDoneCount, 0)
  const practiceDoneCount = readNonNegativeInt(row.practiceDoneCount, 0)
  const reviewDoneCount = readNonNegativeInt(row.reviewDoneCount, 0)
  const needsReviewCount = readNonNegativeInt(row.needsReviewCount, 0)
  const weightedProgressPercent = typeof row.weightedProgressPercent === "number" && Number.isFinite(row.weightedProgressPercent)
    ? Math.max(0, Math.min(100, Math.round(row.weightedProgressPercent)))
    : totalNodes > 0
      ? Math.max(0, Math.min(100, Math.round(((lectureDoneCount + practiceDoneCount + reviewDoneCount) * 100) / (3 * totalNodes))))
      : 0
  return {
    id,
    planId: readString(row.planId),
    key: readString(row.key),
    activationState: readActivationState(row.activationState),
    totalNodes,
    lectureDoneCount,
    practiceDoneCount,
    reviewDoneCount,
    needsReviewCount,
    weightedProgressPercent,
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

export function normalizeStudyOutlineAutoProgress(raw: unknown): StudyOutlineAutoProgress | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  if (typeof row.percent !== "number" && typeof row.checkedInDays !== "number") {
    return null
  }
  return {
    percent: typeof row.percent === "number" && Number.isFinite(row.percent)
      ? Math.max(0, Math.min(100, Math.round(row.percent)))
      : 0,
    checkedInDays: readNonNegativeInt(row.checkedInDays, 0),
    todayCheckedIn: row.todayCheckedIn === true,
    todayCompleted: row.todayCompleted === true,
    todayStudyMinutes: readNonNegativeInt(row.todayStudyMinutes, 0),
    totalStudyMinutes: readNonNegativeInt(row.totalStudyMinutes, 0),
    targetDays: Math.max(1, readNonNegativeInt(row.targetDays, 1)),
    targetTotalWords: readNonNegativeInt(row.targetTotalWords, 4800),
  }
}

export function normalizeStudyOutlineNode(raw: unknown): StudyOutlineNode | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const subjectId = readString(row.subjectId)
  const title = readString(row.title)
  if (!id || !subjectId || !title) return null
  const autoTrackedBy = row.autoTrackedBy === "maimemo" ? "maimemo" : null
  const autoProgress = autoTrackedBy ? normalizeStudyOutlineAutoProgress(row.autoProgress) : null
  return {
    id,
    subjectId,
    parentId: readNullableString(row.parentId),
    title,
    sortOrder: readNonNegativeInt(row.sortOrder, 0),
    lectureDone: row.lectureDone === true,
    practiceDone: row.practiceDone === true,
    reviewDone: row.reviewDone === true,
    needsReview: row.needsReview === true,
    notes: typeof row.notes === "string" && row.notes.length > 0 ? row.notes : null,
    source: readOutlineNodeSource(row.source),
    sourceAuthor: readNullableString(row.sourceAuthor),
    autoTrackedBy,
    autoProgress,
    createdAt: readString(row.createdAt),
    updatedAt: readString(row.updatedAt),
  }
}

export function normalizeStudyOutlineResponse(raw: unknown): StudyOutlineResponse | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  const subjectId = readString(obj.subjectId)
  if (!subjectId) return null

  const nodes: StudyOutlineRootNode[] = []
  if (Array.isArray(obj.nodes)) {
    for (const item of obj.nodes) {
      const base = normalizeStudyOutlineNode(item)
      if (!base) continue
      const rawChildren = Array.isArray((item as Record<string, unknown>).children)
        ? ((item as Record<string, unknown>).children as unknown[])
        : []
      const children = rawChildren
        .map(normalizeStudyOutlineNode)
        .filter((child): child is StudyOutlineNode => child !== null)
      nodes.push({
        ...base,
        children,
      })
    }
  }

  const flatCount = nodes.reduce((sum, root) => sum + 1 + root.children.length, 0)
  const rawProgress = obj.progress && typeof obj.progress === "object"
    ? (obj.progress as Record<string, unknown>)
    : {}
  const totalNodes = typeof rawProgress.totalNodes === "number" && Number.isFinite(rawProgress.totalNodes)
    ? Math.max(0, Math.trunc(rawProgress.totalNodes))
    : flatCount
  const lectureDoneCount = readNonNegativeInt(rawProgress.lectureDoneCount, 0)
  const practiceDoneCount = readNonNegativeInt(rawProgress.practiceDoneCount, 0)
  const reviewDoneCount = readNonNegativeInt(rawProgress.reviewDoneCount, 0)
  const needsReviewCount = readNonNegativeInt(rawProgress.needsReviewCount, 0)
  const weightedProgressPercent = typeof rawProgress.weightedProgressPercent === "number"
    && Number.isFinite(rawProgress.weightedProgressPercent)
    ? Math.max(0, Math.min(100, Math.round(rawProgress.weightedProgressPercent)))
    : totalNodes > 0
      ? Math.max(0, Math.min(100, Math.round(((lectureDoneCount + practiceDoneCount + reviewDoneCount) * 100) / (3 * totalNodes))))
      : 0

  const needsReview = (Array.isArray(obj.needsReview) ? obj.needsReview : [])
    .map(normalizeStudyOutlineNode)
    .filter((item): item is StudyOutlineNode => item !== null)

  return {
    subjectId,
    activationState: readActivationState(obj.activationState),
    nodes,
    progress: {
      totalNodes,
      lectureDoneCount,
      practiceDoneCount,
      reviewDoneCount,
      needsReviewCount,
      weightedProgressPercent,
    },
    needsReview,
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
  const outlineNodeId = readNullableString(row.outlineNodeId)
  const outlineStep = outlineNodeId ? readOutlineStep(row.outlineStep) : null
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
    outlineNodeId: outlineNodeId && outlineStep ? outlineNodeId : null,
    outlineStep: outlineNodeId && outlineStep ? outlineStep : null,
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
  const completionPercent = total > 0 ? Math.min(100, (100 * finished) / total) : 0
  const studyTimeMs = readOptionalNonNegativeInt(row.studyTimeMs) ?? null
  const studyMinutes = readOptionalNonNegativeInt(row.studyMinutes)
    ?? (studyTimeMs == null ? null : Math.round(studyTimeMs / 60000))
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

/** Match the plan card's automatic settlement, falling back only on legacy servers. */
export function resolveStudyVocabPercent(
  plan: VocabPlanResponse | null,
  maimemo: MaimemoProgressResponse | null,
): number | null {
  if (!plan) {
    const display = resolveMaimemoDisplay(maimemo)
    return display.mode === "ok" && maimemo?.progress && maimemo.progress.total > 0 ? display.percent : null
  }
  const { mode, dataStatus, degraded, autoCompletion } = plan.todayPlan
  if (!plan.config.enabled || mode === "unconfigured" || dataStatus !== "ok" || degraded) return null
  return autoCompletion.totalPlannedWords > 0 ? autoCompletion.percent : null
}

function progressHeadline(p: MaimemoProgress) {
  const words = p.total > 0 ? `${p.finished}/${p.total} 词（${formatVocabPercent(p.completionPercent)}）` : "今日无目标"
  return `墨墨 ${words}${p.studyMinutes == null ? "" : "· " + p.studyMinutes + " 分钟"}`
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
      headline: progressHeadline(p),
      badge: "缓存",
      fetchedTimeLabel,
      detail: data.errorMessage || "进度为缓存快照",
      percent: p.total > 0 ? p.completionPercent : null,
      remainingWords: p.remaining,
      showRetry: false,
    }
  }

  if (data.status === "ok" && data.progress) {
    const p = data.progress
    return {
      mode: "ok",
      headline: progressHeadline(p),
      badge: null,
      fetchedTimeLabel,
      detail: null,
      percent: p.total > 0 ? p.completionPercent : null,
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
  const outlineNodeId = readNullableString(row.outlineNodeId)
  const outlineStep = outlineNodeId ? readOutlineStep(row.outlineStep) : null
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
    outlineNodeId: outlineNodeId && outlineStep ? outlineNodeId : null,
    outlineStep: outlineNodeId && outlineStep ? outlineStep : null,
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

  const rawActiveTarget = rawWeek.activeTargetMinutes
  const activeTargetMinutes =
    typeof rawActiveTarget === "number" && Number.isFinite(rawActiveTarget) && rawActiveTarget >= 0
      ? Math.trunc(rawActiveTarget)
      : undefined

  const weekSummary: StudyWeekSummary = {
    weekStart: readString(rawWeek.weekStart),
    weekEnd: readString(rawWeek.weekEnd),
    scheduledBlocks: readNonNegativeInt(rawWeek.scheduledBlocks, 0),
    doneBlocks: readNonNegativeInt(rawWeek.doneBlocks, 0),
    scheduledMinutes: readNonNegativeInt(rawWeek.scheduledMinutes, 0),
    doneMinutes: readNonNegativeInt(rawWeek.doneMinutes, 0),
    ...(activeTargetMinutes !== undefined ? { activeTargetMinutes } : {}),
  }

  const rawMaimemo = obj.maimemo && typeof obj.maimemo === "object" && !Array.isArray(obj.maimemo)
    ? (obj.maimemo as Record<string, unknown>)
    : null
  const maimemo = rawMaimemo ? normalizeMaimemoResponse(rawMaimemo) : null
  const maimemoCarryover = maimemo?.carryover ?? normalizeMaimemoCarryover(rawMaimemo?.carryover)

  const rawCutoff = obj.dayCutoffHour
  const dayCutoffHour = typeof rawCutoff === "number" && Number.isFinite(rawCutoff)
    ? Math.max(0, Math.min(23, Math.trunc(rawCutoff)))
    : 3
  const rawStudyDate = readString(obj.currentStudyDate)
  const currentStudyDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStudyDate) ? rawStudyDate : null

  const vocabPlan = normalizeVocabPlanOverview(obj.vocabPlan)

  return {
    plan,
    dayCutoffHour,
    currentStudyDate,
    daysUntilExam: readInt(obj.daysUntilExam, 0),
    subjects,
    activeSemester: normalizeStudySemester(obj.activeSemester),
    todayBlocks,
    todayCourses,
    weekSummary,
    streakDays: readNonNegativeInt(obj.streakDays, 0),
    carryover: normalizeStudyCarryoverQueue(obj.carryover),
    vocabPlan,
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
    const outlineNodeId = readNullableString(row.outlineNodeId)
    const outlineStep = outlineNodeId ? readOutlineStep(row.outlineStep) : null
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
      outlineNodeId: outlineNodeId && outlineStep ? outlineNodeId : null,
      outlineStep: outlineNodeId && outlineStep ? outlineStep : null,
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

// ===== Item 111: Study Outline CRUD & Conflict Helpers =====

export function isStudyOutlineChildrenConflictError(error: unknown): boolean {
  const status = error instanceof PersonaApiError
    ? error.status
    : error && typeof error === "object" && typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : undefined
  if (status !== 409) return false
  const payload = error instanceof PersonaApiError
    ? error.payload
    : error && typeof error === "object"
      ? (error as { payload?: unknown }).payload
      : undefined
  const code = (error instanceof PersonaApiError ? error.code : undefined) ?? extractPersonaErrorCode(payload) ?? ""
  const msg = error instanceof Error ? error.message : ""
  return /children|子章节|子级/i.test(`${code} ${msg}`) || status === 409
}

export function extractStudyOutlineDeleteErrorMessage(error: unknown): string {
  if (isStudyOutlineChildrenConflictError(error)) {
    return "该模块下仍有子章节，请先删除子章节后再删除父模块"
  }
  if (error instanceof PersonaApiError && error.status === 404) {
    return "该大纲节点已不存在，请刷新"
  }
  return "删除大纲节点失败，请稍后重试"
}

export async function fetchStudyOutline(
  subjectId: string,
  options: { fetcher?: <T>(path: string) => Promise<T> } = {},
): Promise<StudyOutlineResponse> {
  const fetcher = options.fetcher ?? (<T,>(path: string) => getPersonaJson<T>(path))
  const raw = await fetcher<unknown>(`/api/study/outline?subjectId=${encodeURIComponent(subjectId)}`)
  const normalized = normalizeStudyOutlineResponse(raw)
  if (!normalized) {
    throw new PersonaApiError("考研大纲数据格式异常")
  }
  return normalized
}

export async function createStudyOutlineNode(
  input: CreateStudyOutlineNodeInput,
  options: { mutator?: <T>(path: string, body: unknown) => Promise<T> } = {},
): Promise<StudyOutlineNode> {
  const mutator = options.mutator ?? (<T,>(path: string, body: unknown) => postPersonaJson<T>(path, body))
  const raw = await mutator<{ node?: unknown }>("/api/study/outline/nodes", input)
  const node = normalizeStudyOutlineNode(raw?.node)
  if (!node) {
    throw new PersonaApiError("新建大纲节点返回异常")
  }
  notifyStudyDataChanged()
  return node
}

export async function patchStudyOutlineNode(
  nodeId: string,
  input: PatchStudyOutlineNodeInput,
  options: { mutator?: <T>(path: string, body: unknown) => Promise<T> } = {},
): Promise<StudyOutlineNode> {
  const mutator = options.mutator ?? (<T,>(path: string, body: unknown) => patchPersonaJson<T>(path, body))
  const raw = await mutator<{ node?: unknown }>(
    `/api/study/outline/nodes/${encodeURIComponent(nodeId)}`,
    input,
  )
  const node = normalizeStudyOutlineNode(raw?.node)
  if (!node) {
    throw new PersonaApiError("更新大纲节点返回异常")
  }
  notifyStudyDataChanged()
  return node
}

export async function deleteStudyOutlineNode(
  nodeId: string,
  options: { deleter?: <T>(path: string) => Promise<T> } = {},
): Promise<{ id: string; deleted: boolean }> {
  const deleter = options.deleter ?? (<T,>(path: string) => deletePersonaJson<T>(path))
  const raw = await deleter<{ id?: unknown; deleted?: unknown }>(
    `/api/study/outline/nodes/${encodeURIComponent(nodeId)}`,
  )
  notifyStudyDataChanged()
  return {
    id: readString(raw?.id) || nodeId,
    deleted: raw?.deleted === true,
  }
}

// ===== Item 114: MaiMemo Deep Diagnosis Adapter & 409 Single Retry =====

function readMaimemoDiagnosisStatus(value: unknown, configured: boolean): MaimemoDiagnosisStatus {
  if (
    value === "ok"
    || value === "partial"
    || value === "unconfigured"
    || value === "error"
    || value === "rate_limited"
    || value === "unauthorized"
  ) {
    return value
  }
  return configured ? "error" : "unconfigured"
}

function readMaimemoBatchKind(value: unknown): MaimemoBatchKind {
  if (value === "screening" || value === "high_density" || value === "mixed") {
    return value
  }
  return "mixed"
}

function readMaimemoRiskLevel(value: unknown): MaimemoRiskLevel {
  if (value === "safe" || value === "watch" || value === "avalanche_risk") {
    return value
  }
  return "safe"
}

function readMaimemoRecommendationLevel(value: unknown): MaimemoRecommendationLevel {
  if (value === "info" || value === "watch" || value === "alert") {
    return value
  }
  return "info"
}

export function normalizeMaimemoDiagnosisSummary(raw: unknown): MaimemoDiagnosisSummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  if (!hasMetrics(row, ["finished", "total", "studyMinutes", "trueNewCount", "knownRate", "trueNewDensity",
    "newCount", "reviewCount", "unstartedCount", "inProgressCount"])) return null
  return {
    finished: readNonNegativeInt(row.finished, 0),
    total: readNonNegativeInt(row.total, 0),
    studyMinutes: readNonNegativeInt(row.studyMinutes, 0),
    newCount: readNonNegativeInt(row.newCount, 0),
    reviewCount: readNonNegativeInt(row.reviewCount, 0),
    unstartedCount: readNonNegativeInt(row.unstartedCount, 0),
    inProgressCount: readNonNegativeInt(row.inProgressCount, 0),
    trueNewCount: readNonNegativeInt(row.trueNewCount, 0),
    knownRate: readRatio(row.knownRate),
    trueNewDensity: readRatio(row.trueNewDensity),
  }
}

export function normalizeMaimemoDiagnosisBatch(raw: unknown): MaimemoDiagnosisBatch | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const addedAt = readString(row.addedAt)
  if (!addedAt || !hasMetrics(row, ["total", "finished", "wellFamiliar", "familiar", "vague", "forget",
    "unstarted", "knownRate", "trueNewDensity"])) return null
  return {
    addedAt,
    total: readNonNegativeInt(row.total, 0),
    finished: readNonNegativeInt(row.finished, 0),
    wellFamiliar: readNonNegativeInt(row.wellFamiliar, 0),
    familiar: readNonNegativeInt(row.familiar, 0),
    vague: readNonNegativeInt(row.vague, 0),
    forget: readNonNegativeInt(row.forget, 0),
    unstarted: readNonNegativeInt(row.unstarted, 0),
    knownRate: readRatio(row.knownRate),
    trueNewDensity: readRatio(row.trueNewDensity),
    kind: readMaimemoBatchKind(row.kind),
  }
}

export function normalizeMaimemoDiagnosisForecast(raw: unknown): MaimemoDiagnosisForecast | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  if (!hasMetrics(row, ["next7dTotal", "stickingCount"]) || !Array.isArray(row.next3Days)) return null
  const next3Days: MaimemoForecastDay[] = []
  for (const item of row.next3Days) {
    if (!item || typeof item !== "object") return null
    const d = item as Record<string, unknown>
    const date = readString(d.date)
    if (!date || !hasMetrics(d, ["due"])) return null
    next3Days.push({ date, due: readNonNegativeInt(d.due, 0) })
  }
  return {
    next3Days,
    next3dTotal: readNonNegativeInt(row.next3dTotal, next3Days.reduce((s, d) => s + d.due, 0)),
    next7dTotal: readNonNegativeInt(row.next7dTotal, 0),
    stickingCount: readNonNegativeInt(row.stickingCount, 0),
    riskLevel: readMaimemoRiskLevel(row.riskLevel),
  }
}

function hasMetrics(row: Record<string, unknown>, keys: string[]) {
  return keys.every(key => typeof row[key] === "number" && Number.isFinite(row[key]) && row[key] >= 0)
}

function readOptionalNonNegativeInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined
  return Math.trunc(value)
}

function normalizeLexiconTrackBreakdown(raw: unknown): LexiconTrackBreakdown | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const lexiconTotal = readOptionalNonNegativeInt(row.lexiconTotal)
  if (!lexiconTotal || !hasMetrics(row, ["todayTotal", "todayFinished", "todayKnown", "todayTrueNew", "cumulativeMastered"])) return null
  return {
    lexiconTotal,
    todayTotal: readNonNegativeInt(row.todayTotal, 0),
    todayFinished: readNonNegativeInt(row.todayFinished, 0),
    todayKnown: readNonNegativeInt(row.todayKnown, 0),
    todayTrueNew: readNonNegativeInt(row.todayTrueNew, 0),
    cumulativeMastered: readNonNegativeInt(row.cumulativeMastered, 0),
  }
}

function normalizeExtendedLexiconBreakdown(raw: unknown): ExtendedLexiconBreakdown | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  if (readOptionalNonNegativeInt(row.todayTotal) === undefined || readOptionalNonNegativeInt(row.todayFinished) === undefined) {
    return null
  }
  return {
    todayTotal: readNonNegativeInt(row.todayTotal, 0),
    todayFinished: readNonNegativeInt(row.todayFinished, 0),
  }
}

export function normalizeLexiconBreakdown(raw: unknown): LexiconBreakdown | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined
  const obj = raw as Record<string, unknown>
  const highschool3500 = normalizeLexiconTrackBreakdown(obj.highschool3500)
  const kaoyanCore = normalizeLexiconTrackBreakdown(obj.kaoyanCore)
  const extended = normalizeExtendedLexiconBreakdown(obj.extended)
  if (!highschool3500 || !kaoyanCore || !extended) return undefined
  return {
    highschool3500,
    kaoyanCore,
    extended,
  }
}

export function normalizeMaimemoDiagnosisResponse(raw: unknown): MaimemoDiagnosisResponse | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.configured !== "boolean" && typeof obj.status !== "string") {
    return null
  }
  const configured = obj.configured === true
  const status = readMaimemoDiagnosisStatus(obj.status, configured)
  const cached = obj.cached === true
  const stale = obj.stale === true
  const partial = obj.partial === true || status === "partial"
  const asOf = readNullableString(obj.asOf)
  const errorMessage = sanitizeMaimemoErrorMessage(readNullableString(obj.errorMessage))

  // Never fabricate 0-valued diagnosis metrics when unconfigured or missing sections.
  if (!configured || status === "unconfigured") {
    return {
      configured: false,
      status: "unconfigured",
      cached: false,
      stale: false,
      errorMessage: errorMessage ?? "尚未配置墨墨凭据",
      asOf: null,
      partial: false,
      summary: null,
      batches: [],
      forecast: null,
      cognateClusters: [],
      recommendations: [],
    }
  }

  const summary = normalizeMaimemoDiagnosisSummary(obj.summary)
  const batches = (Array.isArray(obj.batches) ? obj.batches : [])
    .map(normalizeMaimemoDiagnosisBatch)
    .filter((item): item is MaimemoDiagnosisBatch => item !== null)
  const forecast = normalizeMaimemoDiagnosisForecast(obj.forecast)

  const cognateClusters: string[][] = []
  if (Array.isArray(obj.cognateClusters)) {
    for (const group of obj.cognateClusters) {
      if (!Array.isArray(group)) continue
      const words = group
        .filter((w): w is string => typeof w === "string" && w.trim().length > 0)
        .map((w) => w.trim())
      if (words.length >= 2) {
        cognateClusters.push(words)
      }
    }
  }

  const recommendations: MaimemoDiagnosisRecommendation[] = []
  if (Array.isArray(obj.recommendations)) {
    for (const item of obj.recommendations) {
      if (!item || typeof item !== "object") continue
      const rec = item as Record<string, unknown>
      const title = readString(rec.title)
      const detail = readString(rec.detail)
      if (!title || !detail) continue
      recommendations.push({
        code: readString(rec.code) || title,
        level: readMaimemoRecommendationLevel(rec.level),
        title,
        detail,
      })
    }
  }

  const fallbackErr = status === "unauthorized"
    ? MAIMEMO_FALLBACK_MESSAGES.unauthorized
    : status === "rate_limited"
      ? MAIMEMO_FALLBACK_MESSAGES.rate_limited
      : status === "error"
        ? MAIMEMO_FALLBACK_MESSAGES.error
        : status === "partial"
          ? "墨墨数据不完整，仅供参考"
          : null

  const lexiconBreakdown = normalizeLexiconBreakdown(obj.lexiconBreakdown)
  const incomplete = status === "ok" && (!summary || !Array.isArray(obj.batches)
    || batches.length !== obj.batches.length || (obj.forecast != null && !forecast)
    || (obj.lexiconBreakdown != null && !lexiconBreakdown))

  return {
    configured,
    status,
    cached,
    stale,
    errorMessage: errorMessage ?? fallbackErr,
    asOf,
    partial: partial || incomplete,
    summary,
    batches,
    forecast,
    cognateClusters,
    recommendations,
    ...(lexiconBreakdown ? { lexiconBreakdown } : {}),
  }
}

export function isMaimemoConfigurationChangedError(error: unknown): boolean {
  const status = error instanceof PersonaApiError
    ? error.status
    : error && typeof error === "object" && typeof (error as { status?: unknown }).status === "number"
      ? (error as { status: number }).status
      : undefined
  if (status !== 409) return false
  const payload = error instanceof PersonaApiError
    ? error.payload
    : error && typeof error === "object"
      ? (error as { payload?: unknown }).payload
      : undefined
  const code = (error instanceof PersonaApiError ? error.code : undefined) ?? extractPersonaErrorCode(payload)
  if (code === "configuration_changed") return true
  if (error instanceof Error && error.message.trim() === "configuration_changed") return true
  return false
}

export async function fetchMaimemoDiagnosis(
  options: {
    refresh?: boolean
    fetcher?: <T>(path: string) => Promise<T>
    onConfigurationChanged?: () => void
  } = {},
): Promise<MaimemoDiagnosisResponse> {
  const fetcher = options.fetcher ?? (<T,>(path: string) => getPersonaJson<T>(path))
  const path = options.refresh
    ? "/api/study/maimemo/diagnosis?refresh=1"
    : "/api/study/maimemo/diagnosis"

  let lastError: unknown = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const raw = await fetcher<unknown>(path)
      const normalized = normalizeMaimemoDiagnosisResponse(raw)
      if (!normalized) {
        return {
          configured: true,
          status: "error",
          cached: false,
          stale: false,
          errorMessage: MAIMEMO_FALLBACK_MESSAGES.error,
          asOf: null,
          partial: false,
          summary: null,
          batches: [],
          forecast: null,
          cognateClusters: [],
          recommendations: [],
        }
      }
      return normalized
    } catch (error) {
      lastError = error
      if (attempt === 0 && isMaimemoConfigurationChangedError(error)) {
        options.onConfigurationChanged?.()
        continue
      }
      throw error
    }
  }
  throw lastError
}

// ===== Item 133: English 1 Smart Vocab Plan & Auto Settlement =====

export const VOCAB_PLAN_PHASE_OPTIONS: ReadonlyArray<{
  value: VocabPlanPhase
  label: string
  defaultExamTarget?: number
}> = [
  { value: "1A_screening_and_start", label: "1A 扫清+起步", defaultExamTarget: 35 },
  { value: "1B_maintain_and_boost", label: "1B 维护+提速", defaultExamTarget: 60 },
  { value: "custom", label: "自定义" },
]

export function formatVocabPlanPhaseLabel(phase: VocabPlanPhase | string | null | undefined): string {
  if (phase === "1B_maintain_and_boost") return "1B 维护+提速"
  if (phase === "custom") return "自定义"
  return "1A 扫清+起步"
}

export function formatVocabPlanModeBadge(
  mode: VocabPlanMode,
  options: { enabled?: boolean; dataStatus?: string } = {},
): { label: string; tone: "active" | "review" | "alert" | "done" | "muted" } {
  if (options.enabled === false || options.dataStatus === "disabled") {
    return { label: "已暂停", tone: "muted" }
  }
  switch (mode) {
    case "sunday_review_only":
      return { label: "周日纯复习", tone: "review" }
    case "avalanche_protect":
      return { label: "雪崩保复习", tone: "alert" }
    case "goal_completed":
      return { label: "今日已达标", tone: "done" }
    case "unconfigured":
      return { label: "待配置墨墨", tone: "muted" }
    default:
      return { label: "双轨推进", tone: "active" }
  }
}

export function formatVocabTrackStatusBadge(status: VocabTrackStatus): {
  label: string
  tone: "done" | "active" | "pending" | "alert"
} {
  switch (status) {
    case "auto_done":
      return { label: "已自动达标", tone: "done" }
    case "in_progress":
      return { label: "推进中", tone: "active" }
    case "paused_by_risk":
      return { label: "风险暂停", tone: "alert" }
    default:
      return { label: "待开始", tone: "pending" }
  }
}

function readVocabPlanPhase(value: unknown): VocabPlanPhase {
  if (value === "1A_screening_and_start" || value === "1B_maintain_and_boost" || value === "custom") {
    return value
  }
  return "1A_screening_and_start"
}

function readVocabPlanMode(value: unknown): VocabPlanMode {
  if (
    value === "normal_dual_track"
    || value === "sunday_review_only"
    || value === "avalanche_protect"
    || value === "goal_completed"
    || value === "unconfigured"
  ) {
    return value
  }
  return "unconfigured"
}

function readVocabTrackStatus(value: unknown): VocabTrackStatus {
  if (value === "auto_done" || value === "in_progress" || value === "pending" || value === "paused_by_risk") {
    return value
  }
  return "pending"
}

export function normalizeVocabAutoCompletion(
  raw: unknown,
  options: { degraded?: boolean; defaultCap?: number } = {},
): VocabAutoCompletion {
  const row = raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {}
  const finishedWords = readNonNegativeInt(row.finishedWords, 0)
  const totalPlannedWords = readNonNegativeInt(row.totalPlannedWords, 0)
  const rawMaimemoTotal = row.maimemoTotalWords
  const maimemoTotalWords =
    typeof rawMaimemoTotal === "number" && Number.isFinite(rawMaimemoTotal) && rawMaimemoTotal >= 0
      ? Math.trunc(rawMaimemoTotal)
      : rawMaimemoTotal === null
        ? null
        : undefined
  const remainingWords = typeof row.remainingWords === "number" && Number.isFinite(row.remainingWords) && row.remainingWords >= 0
    ? Math.trunc(row.remainingWords)
    : Math.max(0, totalPlannedWords - finishedWords)
  const trueNewCount = readNonNegativeInt(row.trueNewCount, 0)
  const trueNewCap = Math.max(20, readNonNegativeInt(row.trueNewCap, options.defaultCap ?? 90))
  const studyMinutes = readNonNegativeInt(row.studyMinutes, 0)
  const estimatedRemainingMinutes = readNonNegativeInt(row.estimatedRemainingMinutes, 0)
  const rawPercent = typeof row.percent === "number" && Number.isFinite(row.percent)
    ? Math.max(0, Math.min(100, row.percent))
    : 0
  const degraded = options.degraded === true
  const completed = !degraded && totalPlannedWords > 0 && row.completed === true
  const percent = completed ? rawPercent : Math.min(99, rawPercent)
  return {
    percent,
    completed,
    finishedWords,
    totalPlannedWords,
    ...(maimemoTotalWords !== undefined ? { maimemoTotalWords } : {}),
    remainingWords,
    trueNewCount,
    trueNewCap,
    studyMinutes,
    estimatedRemainingMinutes,
  }
}

export function normalizeVocabRiskBanner(raw: unknown): VocabRiskBanner | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const title = readString(row.title)
  if (!title) return null
  const level = row.level === "avalanche_risk" ? "avalanche_risk" : "watch"
  const reasons = Array.isArray(row.reasons)
    ? row.reasons.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((s) => s.trim())
    : []
  const action = readString(row.action)
  return { level, title, reasons, action }
}

export function normalizeVocabTrack(raw: unknown): VocabTrack | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const id = readString(row.id)
  const title = readString(row.title)
  if (!id || !title) return null
  const todayTotal = readOptionalNonNegativeInt(row.todayTotal)
  const completedWords = readOptionalNonNegativeInt(row.completedWords)
  const knownCount = readOptionalNonNegativeInt(row.knownCount)
  const trueNewCount = readOptionalNonNegativeInt(row.trueNewCount)
  const cumulativeMastered = readOptionalNonNegativeInt(row.cumulativeMastered)
  const lexiconTotal = readOptionalNonNegativeInt(row.lexiconTotal)
  return {
    id: id as VocabTrackId,
    title,
    recommendedWords: readNonNegativeInt(row.recommendedWords, 0),
    recommendedMinutes: readNonNegativeInt(row.recommendedMinutes, 0),
    status: readVocabTrackStatus(row.status),
    detail: readString(row.detail),
    ...(todayTotal !== undefined ? { todayTotal } : {}),
    ...(completedWords !== undefined ? { completedWords } : {}),
    ...(knownCount !== undefined ? { knownCount } : {}),
    ...(trueNewCount !== undefined ? { trueNewCount } : {}),
    ...(cumulativeMastered !== undefined ? { cumulativeMastered } : {}),
    ...(lexiconTotal !== undefined ? { lexiconTotal } : {}),
  }
}

export function normalizeVocabPlanConfig(raw: unknown): VocabPlanConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const phase = readVocabPlanPhase(row.phase)
  const defaultExamTarget = phase === "1B_maintain_and_boost" ? 60 : 35
  return {
    enabled: row.enabled !== false,
    phase,
    trueNewDailyCap: Math.max(20, Math.min(200, readNonNegativeInt(row.trueNewDailyCap, 90))),
    foundationTrackMinutes: Math.max(0, Math.min(240, readNonNegativeInt(row.foundationTrackMinutes, 50))),
    examTrackNewTarget: Math.max(0, Math.min(200, readNonNegativeInt(row.examTrackNewTarget, defaultExamTarget))),
    sundayReviewOnly: row.sundayReviewOnly !== false,
    sleepCutoff: /^\d{2}:\d{2}$/.test(readString(row.sleepCutoff)) ? readString(row.sleepCutoff) : "01:00",
    targetMilestoneDate: /^\d{4}-\d{2}-\d{2}$/.test(readString(row.targetMilestoneDate))
      ? readString(row.targetMilestoneDate)
      : "2027-03-01",
    targetTotalWords: Math.max(100, Math.min(50000, readNonNegativeInt(row.targetTotalWords, 4800))),
    updatedAt: readNullableString(row.updatedAt),
  }
}

function hasCompleteVocabSnapshot(tp: Record<string, unknown>) {
  const auto = tp.autoCompletion as Record<string, unknown> | undefined
  if (!tp.asOf || !Array.isArray(tp.tracks) || !tp.tracks.length || typeof auto?.completed !== "boolean"
    || !hasMetrics(auto, ["percent", "finishedWords", "totalPlannedWords", "trueNewCount", "trueNewCap",
      "studyMinutes", "estimatedRemainingMinutes"])) return false

  const tracks = tp.tracks
  if (!["foundation_3500", "exam_core"].every(id => tracks.some(track => track?.id === id))) return false
  return tracks.every(track => {
    if (!track?.title || !track.id || !hasMetrics(track, ["recommendedWords", "recommendedMinutes"])) return false
    if (track.id !== "foundation_3500" && track.id !== "exam_core") return true
    // Older servers omit the entire set. A subset cannot describe today's queue.
    const keys = ["todayTotal", "completedWords", "knownCount", "trueNewCount", "cumulativeMastered", "lexiconTotal"]
    return !keys.some(key => key in track) || (hasMetrics(track, keys) && track.lexiconTotal > 0
      && track.completedWords <= track.todayTotal && track.cumulativeMastered <= track.lexiconTotal)
  })
}

export function normalizeVocabPlanResponse(raw: unknown): VocabPlanResponse | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  const config = normalizeVocabPlanConfig(obj.config)
  if (!config || !obj.todayPlan || typeof obj.todayPlan !== "object" || Array.isArray(obj.todayPlan)) {
    return null
  }
  const tp = obj.todayPlan as Record<string, unknown>
  const dataStatus = readString(tp.dataStatus) || (config.enabled ? "unconfigured" : "disabled")
  const stale = tp.stale === true
  const partial = tp.partial === true || !tp.dataStatus || (
    config.enabled && dataStatus === "ok" && !hasCompleteVocabSnapshot(tp)
  )
  const degraded = tp.degraded === true || stale || partial || (config.enabled && dataStatus !== "ok" && dataStatus !== "unconfigured" && dataStatus !== "disabled")
  const autoCompletion = normalizeVocabAutoCompletion(tp.autoCompletion, { degraded, defaultCap: config.trueNewDailyCap })
  const rawMode = readVocabPlanMode(tp.mode)
  const mode: VocabPlanMode = !config.enabled
    ? "unconfigured"
    : rawMode === "goal_completed" && !autoCompletion.completed
      ? "normal_dual_track"
      : rawMode
  const tracks = (Array.isArray(tp.tracks) ? tp.tracks : [])
    .map(normalizeVocabTrack)
    .filter((item): item is VocabTrack => item !== null)
  const lexiconBreakdown = normalizeLexiconBreakdown(tp.lexiconBreakdown)
  const rawMilestone = tp.milestone && typeof tp.milestone === "object" && !Array.isArray(tp.milestone)
    ? (tp.milestone as Record<string, unknown>)
    : {}
  return {
    config,
    todayPlan: {
      currentStudyDate: readString(tp.currentStudyDate),
      dayOfWeek: Math.max(1, Math.min(7, readInt(tp.dayOfWeek, 1))),
      mode,
      headline: readString(tp.headline),
      dataStatus,
      degraded,
      cached: tp.cached === true,
      stale,
      partial,
      asOf: readNullableString(tp.asOf),
      autoCompletion,
      tracks,
      ...(lexiconBreakdown ? { lexiconBreakdown } : {}),
      riskBanner: normalizeVocabRiskBanner(tp.riskBanner),
      milestone: {
        targetDate: readString(rawMilestone.targetDate) || config.targetMilestoneDate,
        daysRemaining: readInt(rawMilestone.daysRemaining, 0),
        targetTotalWords: readNonNegativeInt(rawMilestone.targetTotalWords, config.targetTotalWords),
      },
    },
  }
}

export function normalizeVocabPlanOverview(raw: unknown): VocabPlanOverviewSummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  if (typeof row.enabled !== "boolean" && typeof row.mode !== "string") return null
  const enabled = row.enabled !== false
  const dataStatus = readString(row.dataStatus) || (enabled ? "unconfigured" : "disabled")
  const degraded = row.degraded === true || (enabled && dataStatus !== "ok" && dataStatus !== "unconfigured" && dataStatus !== "disabled")
  const rawMode = readVocabPlanMode(row.mode)
  const mode: VocabPlanMode = !enabled
    ? "unconfigured"
    : degraded && rawMode === "goal_completed"
      ? "normal_dual_track"
      : rawMode
  const lexiconBreakdown = normalizeLexiconBreakdown(row.lexiconBreakdown)
  return {
    enabled,
    phase: readVocabPlanPhase(row.phase),
    currentStudyDate: readString(row.currentStudyDate),
    mode,
    headline: readString(row.headline),
    dataStatus,
    degraded,
    autoCompletion: normalizeVocabAutoCompletion(row.autoCompletion, { degraded }),
    ...(lexiconBreakdown ? { lexiconBreakdown } : {}),
    riskBanner: normalizeVocabRiskBanner(row.riskBanner),
    checkedInToday: enabled && row.checkedInToday === true,
    checkedInDays: enabled ? readNonNegativeInt(row.checkedInDays, 0) : 0,
  }
}

export async function fetchStudyVocabPlan(
  options: {
    refresh?: boolean
    fetcher?: <T>(path: string) => Promise<T>
    onConfigurationChanged?: () => void
  } = {},
): Promise<VocabPlanResponse | null> {
  const fetcher = options.fetcher ?? (<T,>(path: string) => getPersonaJson<T>(path))
  const path = options.refresh ? "/api/study/vocab-plan?refresh=1" : "/api/study/vocab-plan"

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const raw = await fetcher<unknown>(path)
      const plan = normalizeVocabPlanResponse(raw)
      if (!plan) throw new PersonaApiError("背词计划数据不完整")
      return plan
    } catch (error) {
      if (error instanceof PersonaApiError && error.status === 404) {
        return null
      }
      if (attempt === 0 && isMaimemoConfigurationChangedError(error)) {
        options.onConfigurationChanged?.()
        continue
      }
      throw error
    }
  }
  return null
}

export async function updateStudyVocabPlan(
  input: UpdateVocabPlanInput,
  options: { mutator?: <T>(path: string, body: unknown) => Promise<T> } = {},
): Promise<VocabPlanResponse> {
  const body: Record<string, unknown> = {}
  if (typeof input.enabled === "boolean") body.enabled = input.enabled
  if (input.phase !== undefined) body.phase = input.phase
  if (input.trueNewDailyCap !== undefined) body.trueNewDailyCap = Math.trunc(input.trueNewDailyCap)
  if (input.foundationTrackMinutes !== undefined) body.foundationTrackMinutes = Math.trunc(input.foundationTrackMinutes)
  if (input.examTrackNewTarget !== undefined) body.examTrackNewTarget = Math.trunc(input.examTrackNewTarget)
  if (typeof input.sundayReviewOnly === "boolean") body.sundayReviewOnly = input.sundayReviewOnly
  if (typeof input.sleepCutoff === "string" && input.sleepCutoff.trim()) body.sleepCutoff = input.sleepCutoff.trim()
  if (typeof input.targetMilestoneDate === "string" && input.targetMilestoneDate.trim()) {
    body.targetMilestoneDate = input.targetMilestoneDate.trim()
  }
  if (input.targetTotalWords !== undefined) body.targetTotalWords = Math.trunc(input.targetTotalWords)

  if (Object.keys(body).length === 0) {
    throw new PersonaApiError("invalid_vocab_plan", 400)
  }

  const mutator = options.mutator ?? (<T,>(path: string, payload: unknown) => putPersonaJson<T>(path, payload))
  const raw = await mutator<unknown>("/api/study/vocab-plan", body)
  const normalized = normalizeVocabPlanResponse(raw)
  if (!normalized) {
    throw new PersonaApiError("更新词汇自动规划返回异常")
  }
  notifyStudyDataChanged()
  return normalized
}
