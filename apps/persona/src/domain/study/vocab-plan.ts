import { z } from "zod"
import { query, queryOne, run, withImmediateTransaction } from "../../infra/db/pool.js"
import { emptyLexiconBreakdown, LEXICON_STATS, type CumulativeMasteredCounts, type LexiconBreakdown } from "./lexicon.js"
import { getCumulativeMasteredCounts } from "./lexicon-store.js"
import { cachedDiagnosisSnapshot, getDiagnosis, settings, type Diagnosis, type WordBreakdown } from "./maimemo.js"
import { dateField, daysBetween, studyDay, StudyError, timeField } from "./time.js"

export const EFFECTIVE_STUDY_MS_THRESHOLD = 15 * 60 * 1000 // 15 minutes

export type VocabPlanPhase = "1A_screening_and_start" | "1B_maintain_and_boost" | "custom"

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

export const PHASE_DEFAULTS: Record<Exclude<VocabPlanPhase, "custom">, { examTrackNewTarget: number }> = {
  "1A_screening_and_start": { examTrackNewTarget: 35 },
  "1B_maintain_and_boost": { examTrackNewTarget: 60 },
}

export const DEFAULT_VOCAB_PLAN_CONFIG: VocabPlanConfig = {
  enabled: true,
  phase: "1A_screening_and_start",
  trueNewDailyCap: 90,
  foundationTrackMinutes: 50,
  examTrackNewTarget: 35,
  sundayReviewOnly: true,
  sleepCutoff: "01:00",
  targetMilestoneDate: "2027-03-01",
  targetTotalWords: 4800,
  updatedAt: null,
}

const vocabPlanPatchSchema = z.strictObject({
  enabled: z.boolean(),
  phase: z.enum(["1A_screening_and_start", "1B_maintain_and_boost", "custom"]),
  trueNewDailyCap: z.int().min(20).max(200),
  foundationTrackMinutes: z.int().min(0).max(240),
  examTrackNewTarget: z.int().min(0).max(200),
  sundayReviewOnly: z.boolean(),
  sleepCutoff: timeField,
  targetMilestoneDate: dateField,
  targetTotalWords: z.int().min(100).max(50000),
}).partial().refine(value => Object.keys(value).length > 0)

type VocabPlanRow = {
  enabled: number
  phase: VocabPlanPhase
  true_new_daily_cap: number
  foundation_track_minutes: number
  exam_track_new_target: number
  sunday_review_only: number
  sleep_cutoff: string
  target_milestone_date: string
  target_total_words: number
  updated_at: string
}

export function isEnglish1Subject(subject: { key: string; name: string }): boolean {
  return subject.key === "english1" || (["english", "english_1", "english_one"].includes(subject.key) && subject.name === "英语一")
}

export function readVocabPlanConfig(): VocabPlanConfig {
  const row = queryOne<VocabPlanRow>("SELECT * FROM study_vocab_plan WHERE id=1")
  if (!row) return { ...DEFAULT_VOCAB_PLAN_CONFIG }
  return {
    enabled: Boolean(row.enabled),
    phase: row.phase,
    trueNewDailyCap: row.true_new_daily_cap,
    foundationTrackMinutes: row.foundation_track_minutes,
    examTrackNewTarget: row.exam_track_new_target,
    sundayReviewOnly: Boolean(row.sunday_review_only),
    sleepCutoff: row.sleep_cutoff,
    targetMilestoneDate: row.target_milestone_date,
    targetTotalWords: row.target_total_words,
    updatedAt: row.updated_at,
  }
}

export function writeVocabPlanConfig(input: unknown): VocabPlanConfig {
  const patch = vocabPlanPatchSchema.parse(input)
  const current = readVocabPlanConfig()
  const nextPhase = patch.phase ?? current.phase
  // Switching to a preset phase applies that phase's default examTrackNewTarget unless explicitly provided.
  let nextExamTarget = patch.examTrackNewTarget ?? current.examTrackNewTarget
  if (
    patch.phase !== undefined &&
    patch.phase !== current.phase &&
    patch.examTrackNewTarget === undefined &&
    patch.phase !== "custom"
  ) {
    nextExamTarget = PHASE_DEFAULTS[patch.phase].examTrackNewTarget
  }
  const now = new Date().toISOString()
  const next: VocabPlanConfig = {
    enabled: patch.enabled ?? current.enabled,
    phase: nextPhase,
    trueNewDailyCap: patch.trueNewDailyCap ?? current.trueNewDailyCap,
    foundationTrackMinutes: patch.foundationTrackMinutes ?? current.foundationTrackMinutes,
    examTrackNewTarget: nextExamTarget,
    sundayReviewOnly: patch.sundayReviewOnly ?? current.sundayReviewOnly,
    sleepCutoff: patch.sleepCutoff ?? current.sleepCutoff,
    targetMilestoneDate: patch.targetMilestoneDate ?? current.targetMilestoneDate,
    targetTotalWords: patch.targetTotalWords ?? current.targetTotalWords,
    updatedAt: now,
  }
  run(
    `INSERT INTO study_vocab_plan(
       id, enabled, phase, true_new_daily_cap, foundation_track_minutes, exam_track_new_target,
       sunday_review_only, sleep_cutoff, target_milestone_date, target_total_words, updated_at
     ) VALUES (1,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET
       enabled=excluded.enabled,
       phase=excluded.phase,
       true_new_daily_cap=excluded.true_new_daily_cap,
       foundation_track_minutes=excluded.foundation_track_minutes,
       exam_track_new_target=excluded.exam_track_new_target,
       sunday_review_only=excluded.sunday_review_only,
       sleep_cutoff=excluded.sleep_cutoff,
       target_milestone_date=excluded.target_milestone_date,
       target_total_words=excluded.target_total_words,
       updated_at=excluded.updated_at`,
    [
      Number(next.enabled),
      next.phase,
      next.trueNewDailyCap,
      next.foundationTrackMinutes,
      next.examTrackNewTarget,
      Number(next.sundayReviewOnly),
      next.sleepCutoff,
      next.targetMilestoneDate,
      next.targetTotalWords,
      now,
    ],
  )
  return readVocabPlanConfig()
}

export type VocabPlanMode =
  | "normal_dual_track"
  | "sunday_review_only"
  | "avalanche_protect"
  | "goal_completed"
  | "unconfigured"

export type VocabTrackStatus = "auto_done" | "in_progress" | "pending" | "paused_by_risk"

export interface VocabTrack {
  id: "foundation_3500" | "exam_core" | "anti_forgetting_review" | "cognate_wrapup"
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
  remainingWords: number
  maimemoTotalWords: number
  maimemoFinishedWords: number
  trueNewCount: number
  trueNewCap: number
  studyMinutes: number
  estimatedRemainingMinutes: number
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
  lexiconBreakdown: LexiconBreakdown
  riskBanner: VocabRiskBanner | null
  milestone: {
    targetDate: string
    daysRemaining: number
    targetTotalWords: number
  }
}

export interface VocabPlanOverview {
  enabled: boolean
  phase: VocabPlanPhase
  currentStudyDate: string
  mode: VocabPlanMode
  headline: string
  dataStatus: string
  degraded: boolean
  autoCompletion: VocabAutoCompletion
  tracks: VocabTrack[]
  lexiconBreakdown: LexiconBreakdown
  riskBanner: VocabRiskBanner | null
  checkedInToday: boolean
  checkedInDays: number
}

export interface VocabAutoProgress {
  percent: number
  checkedInDays: number
  todayCheckedIn: boolean
  todayCompleted: boolean
  todayStudyMinutes: number
  totalStudyMinutes: number
  targetDays: number
  targetTotalWords: number
}

type PlanDataInput = {
  currentStudyDate: string
  configured: boolean
  dataStatus: string
  cached: boolean
  stale: boolean
  partial: boolean
  asOf: string | null
  finishedWords: number
  totalPlannedWords: number
  studyMinutes: number
  diagnosis?: Diagnosis
  wordBreakdown?: WordBreakdown
  cumulativeMastered?: CumulativeMasteredCounts
}

function isoDayOfWeek(date: string): number {
  const utcDay = new Date(date + "T00:00:00Z").getUTCDay()
  return utcDay === 0 ? 7 : utcDay
}

export function computeVocabTodayPlan(config: VocabPlanConfig, input: PlanDataInput): VocabTodayPlan {
  const dayOfWeek = isoDayOfWeek(input.currentStudyDate)
  const milestone = {
    targetDate: config.targetMilestoneDate,
    daysRemaining: daysBetween(input.currentStudyDate, config.targetMilestoneDate),
    targetTotalWords: config.targetTotalWords,
  }

  const maimemoFinishedWords = Math.max(0, Math.round(input.finishedWords))
  const maimemoTotalWords = Math.max(0, Math.round(input.totalPlannedWords))
  const finishedWords = maimemoFinishedWords
  const trueNewCount = input.diagnosis?.summary.trueNewCount ?? 0
  const trueNewCap = config.trueNewDailyCap
  const studyMinutes = Math.max(0, Math.round(input.studyMinutes))
  const degraded = input.dataStatus !== "ok" || input.partial || input.stale

  const hasDiagnosis = Boolean(input.diagnosis || input.wordBreakdown)
  const hasLexiconData = Boolean(input.diagnosis?.lexiconBreakdown)
  const reviewTotal = input.wordBreakdown?.reviewTotal ?? input.diagnosis?.summary.reviewCount ?? 0
  const newTotal = input.wordBreakdown?.newTotal ?? input.diagnosis?.summary.newCount ?? 0
  const reviewFinished = input.wordBreakdown?.reviewFinished ?? 0
  const reviewUnfinished = input.wordBreakdown?.reviewUnfinished
    ?? (input.diagnosis ? Math.max(0, input.diagnosis.summary.reviewCount - Math.min(finishedWords, input.diagnosis.summary.reviewCount)) : 0)
  const riskLevel = input.diagnosis?.forecast.riskLevel ?? "safe"
  const stickingCount = input.diagnosis?.forecast.stickingCount ?? 0
  const cognateClusters = input.diagnosis?.cognateClusters ?? []

  if (!config.enabled) {
    return {
      currentStudyDate: input.currentStudyDate,
      dayOfWeek,
      mode: "unconfigured",
      headline: "英语一词汇自动规划已主动停用（不影响墨墨授权状态），启用后将按墨墨实时数据自动安排今日双轨任务。",
      dataStatus: "disabled",
      degraded: false,
      cached: false,
      stale: false,
      partial: false,
      asOf: null,
      autoCompletion: {
        percent: 0,
        completed: false,
        finishedWords: 0,
        totalPlannedWords: 0,
        remainingWords: 0,
        maimemoTotalWords: 0,
        maimemoFinishedWords: 0,
        trueNewCount: 0,
        trueNewCap,
        studyMinutes: 0,
        estimatedRemainingMinutes: 0,
      },
      tracks: [],
      lexiconBreakdown: emptyLexiconBreakdown(),
      riskBanner: null,
      milestone,
    }
  }

  if (!input.configured || input.dataStatus === "unconfigured") {
    const emptyBreakdown = emptyLexiconBreakdown()
    return {
      currentStudyDate: input.currentStudyDate,
      dayOfWeek,
      mode: "unconfigured",
      headline: "尚未配置墨墨凭据，请先导入 OIDC refresh_token 或配置 API Key 以开启英语一自动规划。",
      dataStatus: "unconfigured",
      degraded: false,
      cached: false,
      stale: false,
      partial: false,
      asOf: null,
      autoCompletion: {
        percent: 0,
        completed: false,
        finishedWords: 0,
        totalPlannedWords: 0,
        remainingWords: 0,
        maimemoTotalWords: 0,
        maimemoFinishedWords: 0,
        trueNewCount: 0,
        trueNewCap,
        studyMinutes: 0,
        estimatedRemainingMinutes: 0,
      },
      tracks: [
        {
          id: "foundation_3500",
          title: config.phase === "1B_maintain_and_boost" ? "高中 3500 巩固维护" : "高中 3500 快筛",
          recommendedWords: config.foundationTrackMinutes === 0 ? 0 : Math.max(0, trueNewCap - config.examTrackNewTarget),
          recommendedMinutes: config.foundationTrackMinutes,
          status: "pending",
          detail: "配置墨墨后自动同步快筛进度",
          todayTotal: 0,
          completedWords: 0,
          knownCount: 0,
          trueNewCount: 0,
          cumulativeMastered: 0,
          lexiconTotal: LEXICON_STATS.highschoolTotal,
        },
        {
          id: "exam_core",
          title: "考研核心词",
          recommendedWords: config.examTrackNewTarget,
          recommendedMinutes: Math.round(config.examTrackNewTarget * 1.5),
          status: "pending",
          detail: "配置墨墨后按真生词配额自动推进",
          todayTotal: 0,
          completedWords: 0,
          knownCount: 0,
          trueNewCount: 0,
          cumulativeMastered: 0,
          lexiconTotal: LEXICON_STATS.kaoyanCoreTotal,
        },
        {
          id: "anti_forgetting_review",
          title: "抗遗忘复习",
          recommendedWords: 0,
          recommendedMinutes: 20,
          status: "pending",
          detail: "配置墨墨后自动拉取到期复习量",
        },
        {
          id: "cognate_wrapup",
          title: "同根词与薄弱词收尾",
          recommendedWords: 0,
          recommendedMinutes: 10,
          status: "pending",
          detail: `每晚 ${config.sleepCutoff} 前预留 10 分钟回忆薄弱词`,
        },
      ],
      lexiconBreakdown: emptyBreakdown,
      riskBanner: null,
      milestone,
    }
  }

  const rawBreakdown = input.diagnosis?.lexiconBreakdown
  const cumulative = input.cumulativeMastered ?? {
    highschool3500: rawBreakdown?.highschool3500.cumulativeMastered ?? 0,
    kaoyanCore: rawBreakdown?.kaoyanCore.cumulativeMastered ?? 0,
  }
  const lexiconBreakdown: LexiconBreakdown = rawBreakdown
    ? {
      highschool3500: {
        lexiconTotal: LEXICON_STATS.highschoolTotal,
        todayTotal: rawBreakdown.highschool3500.todayTotal,
        todayFinished: rawBreakdown.highschool3500.todayFinished,
        todayKnown: rawBreakdown.highschool3500.todayKnown,
        todayTrueNew: rawBreakdown.highschool3500.todayTrueNew,
        cumulativeMastered: cumulative.highschool3500,
      },
      kaoyanCore: {
        lexiconTotal: LEXICON_STATS.kaoyanCoreTotal,
        todayTotal: rawBreakdown.kaoyanCore.todayTotal,
        todayFinished: rawBreakdown.kaoyanCore.todayFinished,
        todayKnown: rawBreakdown.kaoyanCore.todayKnown,
        todayTrueNew: rawBreakdown.kaoyanCore.todayTrueNew,
        cumulativeMastered: cumulative.kaoyanCore,
      },
      extended: {
        todayTotal: rawBreakdown.extended.todayTotal,
        todayFinished: rawBreakdown.extended.todayFinished,
      },
    }
    : emptyLexiconBreakdown(cumulative)

  // Derive pauseNew from underlying risk/schedule BEFORE mode so goal_completed never reverses track targets.
  const isAvalanche = riskLevel === "avalanche_risk"
  const isSundayReviewOnly = config.sundayReviewOnly && dayOfWeek === 7
  const pauseNew = isAvalanche || isSundayReviewOnly
  const hasUpstreamTarget = maimemoTotalWords > 0 || (newTotal + reviewTotal) > 0

  const foundationTitle = config.phase === "1B_maintain_and_boost" ? "高中 3500 巩固维护" : "高中 3500 快筛"
  const foundationWords = pauseNew || !hasUpstreamTarget || config.foundationTrackMinutes === 0
    ? 0
    : Math.max(0, trueNewCap - config.examTrackNewTarget)
  const foundationMinutes = pauseNew || !hasUpstreamTarget ? 0 : config.foundationTrackMinutes

  const examWords = pauseNew || !hasUpstreamTarget ? 0 : config.examTrackNewTarget
  const examMinutes = pauseNew || !hasUpstreamTarget ? 0 : Math.round(config.examTrackNewTarget * 1.5)

  // Anti-forgetting review words come from diagnosis when available; on legacy snapshots without diagnosis,
  // avoid blowing up to the app's loose upper bound (e.g. 400).
  const reviewRecommendedWords = hasDiagnosis
    ? reviewTotal
    : pauseNew
      ? Math.min(maimemoTotalWords, Math.max(trueNewCap, finishedWords))
      : 0
  const reviewRecommendedMinutes = !hasUpstreamTarget
    ? 0
    : reviewUnfinished > 0
      ? Math.max(10, Math.round(reviewUnfinished * 0.6))
      : reviewRecommendedWords > 0
        ? Math.max(10, Math.round(reviewRecommendedWords * 0.6))
        : 20

  // Cognate wrapup reviews a subset of today's vague/forget/unfinished words (overlapping word count),
  // while its bedtime 10-minute review slot counts toward the executable daily time budget.
  const cognateWords = cognateClusters.reduce((sum, group) => sum + group.length, 0) || Math.min(20, stickingCount)
  const cognateMinutes = hasUpstreamTarget ? 10 : 0

  // Executable daily word target: non-overlapping tracks capped by upstream total when upstream target is lower.
  const nonOverlappingTrackWords = foundationWords + examWords + reviewRecommendedWords
  const totalPlannedWords = !hasUpstreamTarget
    ? 0
    : maimemoTotalWords > 0
      ? Math.min(maimemoTotalWords, nonOverlappingTrackWords)
      : nonOverlappingTrackWords
  const totalTrackMinutes = foundationMinutes + examMinutes + reviewRecommendedMinutes + cognateMinutes

  const rawRemainingWords = Math.max(0, totalPlannedWords - finishedWords)

  // Compute autoCompletion strictly: degraded / stale / partial / zero-target NEVER falsely report completed!
  const wordRatio = totalPlannedWords > 0 ? Math.min(1, finishedWords / totalPlannedWords) : 0
  const quotaRatio = trueNewCap > 0 && totalPlannedWords > 0 ? Math.min(1, trueNewCount / trueNewCap) : 0
  const timeRatio = totalTrackMinutes > 0 && totalPlannedWords > 0 ? Math.min(1, studyMinutes / totalTrackMinutes) : 0
  const rawPercent = Math.round(100 * Math.max(wordRatio, quotaRatio, timeRatio))
  const allWordsFinished = !degraded && totalPlannedWords > 0 && finishedWords >= totalPlannedWords && rawRemainingWords === 0
  const quotaCompleted = !degraded && totalPlannedWords > 0 && !isAvalanche &&
    reviewUnfinished === 0 && trueNewCap > 0 && trueNewCount >= trueNewCap
  const completed = allWordsFinished || quotaCompleted
  const remainingWords = completed ? 0 : rawRemainingWords
  const percent = totalPlannedWords <= 0
    ? 0
    : completed
      ? 100
      : Math.min(99, rawPercent)

  // Remaining minutes combine observed/fallback word pace with the executable 4-track daily time budget:
  // - Completed or 0 remaining words -> 0
  // - Otherwise bounded to [1, min(paceMinutes, max(1, totalTrackMinutes - studyMinutes))] using Math.round.
  let estimatedRemainingMinutes = 0
  if (!completed && remainingWords > 0) {
    let paceMinutes: number
    if (finishedWords >= 5 && studyMinutes >= 3) {
      const minutesPerWord = Math.min(2.5, Math.max(0.25, studyMinutes / finishedWords))
      paceMinutes = Math.max(1, Math.round(remainingWords * minutesPerWord))
    } else {
      const density = input.diagnosis?.summary.trueNewDensity ?? 0
      const effectiveTrueNew = density > 0 ? Math.max(1, Math.round(remainingWords * density)) : remainingWords
      paceMinutes = Math.max(1, Math.round(effectiveTrueNew * 1.5))
    }
    const trackBudgetRemaining = totalTrackMinutes > 0
      ? Math.max(1, totalTrackMinutes - studyMinutes)
      : paceMinutes
    estimatedRemainingMinutes = Math.max(1, Math.min(paceMinutes, trackBudgetRemaining))
  }

  const autoCompletion: VocabAutoCompletion = {
    percent,
    completed,
    finishedWords,
    totalPlannedWords,
    remainingWords,
    maimemoTotalWords,
    maimemoFinishedWords,
    trueNewCount,
    trueNewCap,
    studyMinutes,
    estimatedRemainingMinutes,
  }

  // Mode determination priority (strictly 5 agreed enum values):
  // 1. unconfigured (config.enabled===false or Maimemo unconfigured)
  // 2. goal_completed -> 3. avalanche_protect -> 4. sunday_review_only -> 5. normal_dual_track
  let mode: VocabPlanMode
  if (completed) {
    mode = "goal_completed"
  } else if (isAvalanche) {
    mode = "avalanche_protect"
  } else if (isSundayReviewOnly) {
    mode = "sunday_review_only"
  } else {
    mode = "normal_dual_track"
  }

  // Risk banner for watch, avalanche_risk, or degraded live data.
  let riskBanner: VocabRiskBanner | null = null
  if (isAvalanche) {
    const reasons: string[] = []
    if (reviewUnfinished >= 250) reasons.push(`今日未完成复习词达 ${reviewUnfinished} 词（≥250）`)
    const max3d = input.diagnosis ? Math.max(0, ...input.diagnosis.forecast.next3Days.map(d => d.due)) : 0
    if (max3d >= 250) reasons.push(`未来 3 天单日最高到期复习 ${max3d} 词（≥250）`)
    if (stickingCount > 0) reasons.push(`当前顽固词 ${stickingCount} 词`)
    if (!reasons.length) reasons.push("复习负荷达到雪崩阈值")
    riskBanner = {
      level: "avalanche_risk",
      title: "复习雪崩保护：已自动停新保复习",
      reasons,
      action: `今日暂停两轨新词，集中清理积压复习词；待未来 3 天单日到期量回落至 250 词以下再恢复新词，${config.sleepCutoff} 前停手。`,
    }
  } else if (riskLevel === "watch" || degraded) {
    const reasons: string[] = []
    if (degraded) {
      const detail = input.partial ? "数据不完整" : input.stale ? "快照已过期" : `状态为 ${input.dataStatus}`
      reasons.push(`墨墨实时数据降级（${detail}），暂不判定自动达标`)
    }
    if (trueNewCount > trueNewCap || trueNewCount > 100) {
      reasons.push(`今日真生词 ${trueNewCount} 词，已接近或超出控量上限 ${trueNewCap}`)
    }
    if (input.diagnosis && input.diagnosis.forecast.next7dTotal >= 150) {
      reasons.push(`未来 7 天累计待复习 ${input.diagnosis.forecast.next7dTotal} 词`)
    }
    if (input.diagnosis?.recommendations.some(r => r.code === "screen" && r.level === "watch")) {
      reasons.push("快筛后新批次出现高密度生词陡升")
    }
    if (!reasons.length) reasons.push("复习与真生词负荷处于警戒区间")
    riskBanner = {
      level: "watch",
      title: degraded ? "墨墨数据降级：以刷新结果为准" : "负荷警戒：严守真生词上限",
      reasons,
      action: degraded
        ? `请稍后刷新墨墨进度或检查授权状态，期间按上限 ${trueNewCap} 真生词稳妥推进。`
        : `严格控制两轨合计真生词不超过 ${trueNewCap} 词，达限即停新并在 ${config.sleepCutoff} 前结束。`,
    }
  }

  const hs = lexiconBreakdown.highschool3500
  const hsAttempted = hs.todayKnown + hs.todayTrueNew
  const hsKnownRate = hsAttempted > 0 ? hs.todayKnown / hsAttempted : 0
  const hsHasActivity = hs.todayFinished > 0 || hsAttempted > 0
  const foundationStatus: VocabTrackStatus = pauseNew
    ? "paused_by_risk"
    : !degraded && hs.todayFinished > 0 && (
      (foundationWords > 0 && hs.todayFinished >= foundationWords) ||
      (hs.todayTotal > 0 && hs.todayFinished >= hs.todayTotal && (completed || hsKnownRate >= 0.65))
    )
      ? "auto_done"
      : hsHasActivity
        ? "in_progress"
        : "pending"

  const ky = lexiconBreakdown.kaoyanCore
  const kyAttempted = ky.todayKnown + ky.todayTrueNew
  const kyHasActivity = ky.todayFinished > 0 || kyAttempted > 0
  const examStatus: VocabTrackStatus = pauseNew
    ? "paused_by_risk"
    : !degraded && ky.todayFinished > 0 && (
      (examWords > 0 && ky.todayFinished >= examWords) ||
      (ky.todayTotal > 0 && ky.todayFinished >= ky.todayTotal && (completed || (trueNewCap > 0 && trueNewCount >= trueNewCap)))
    )
      ? "auto_done"
      : kyHasActivity
        ? "in_progress"
        : "pending"

  const reviewStatus: VocabTrackStatus = !degraded && totalPlannedWords > 0 && (completed || (reviewTotal > 0 && reviewUnfinished === 0))
    ? "auto_done"
    : reviewFinished > 0 || (reviewTotal > 0 && studyMinutes > 0) || (pauseNew && finishedWords > 0)
      ? "in_progress"
      : "pending"

  const cognateStatus: VocabTrackStatus = !degraded && completed && cognateClusters.length === 0
    ? "auto_done"
    : !degraded && (completed || (finishedWords > 0 && remainingWords <= 10))
      ? "in_progress"
      : "pending"

  const foundationDetail = isAvalanche
    ? "雪崩保护期暂停基础轨新词，先清复习积压"
    : isSundayReviewOnly
      ? "周日仅做抗遗忘复习，不新增快筛词"
      : !hasLexiconData
        ? `限时 ${config.foundationTrackMinutes} 分钟，待刷新墨墨明细以统计高中 3500 分轨进度（累计掌握 ${hs.cumulativeMastered}/${hs.lexiconTotal}）`
        : hs.todayTotal === 0
          ? `今日暂未命中高中 3500 词（限时 ${config.foundationTrackMinutes} 分钟，累计掌握 ${hs.cumulativeMastered}/${hs.lexiconTotal}）`
          : hsHasActivity
            ? `今日高中 3500 已完成 ${hs.todayFinished}/${hs.todayTotal} 词（熟词 ${hs.todayKnown}、真生词 ${hs.todayTrueNew}），累计掌握 ${hs.cumulativeMastered}/${hs.lexiconTotal}`
            : `今日队列含 ${hs.todayTotal} 个高中 3500 词待开始（限时 ${config.foundationTrackMinutes} 分钟，累计掌握 ${hs.cumulativeMastered}/${hs.lexiconTotal}）`

  const examDetail = isAvalanche
    ? "复习雪崩保护中，暂停考研核心词新增"
    : isSundayReviewOnly
      ? "周日停新巩固，专注已学核心词复习"
      : !hasLexiconData
        ? `目标 ${config.examTrackNewTarget} 新词，待刷新墨墨明细以统计纯考研词进度（累计掌握 ${ky.cumulativeMastered}/${ky.lexiconTotal}）`
        : ky.todayTotal === 0
          ? `今日暂未命中纯考研词（目标 ${config.examTrackNewTarget} 新词，累计掌握 ${ky.cumulativeMastered}/${ky.lexiconTotal}）`
          : kyHasActivity
            ? `今日纯考研词已完成 ${ky.todayFinished}/${ky.todayTotal} 词（熟词 ${ky.todayKnown}、真生词 ${ky.todayTrueNew}），累计掌握 ${ky.cumulativeMastered}/${ky.lexiconTotal}`
            : `今日队列含 ${ky.todayTotal} 个纯考研词待开始（目标 ${config.examTrackNewTarget} 新词，累计掌握 ${ky.cumulativeMastered}/${ky.lexiconTotal}）`

  const tracks: VocabTrack[] = [
    {
      id: "foundation_3500",
      title: foundationTitle,
      recommendedWords: foundationWords,
      recommendedMinutes: foundationMinutes,
      status: foundationStatus,
      detail: foundationDetail,
      todayTotal: hs.todayTotal,
      completedWords: hs.todayFinished,
      knownCount: hs.todayKnown,
      trueNewCount: hs.todayTrueNew,
      cumulativeMastered: hs.cumulativeMastered,
      lexiconTotal: hs.lexiconTotal,
    },
    {
      id: "exam_core",
      title: "考研核心词",
      recommendedWords: examWords,
      recommendedMinutes: examMinutes,
      status: examStatus,
      detail: examDetail,
      todayTotal: ky.todayTotal,
      completedWords: ky.todayFinished,
      knownCount: ky.todayKnown,
      trueNewCount: ky.todayTrueNew,
      cumulativeMastered: ky.cumulativeMastered,
      lexiconTotal: ky.lexiconTotal,
    },
    {
      id: "anti_forgetting_review",
      title: "抗遗忘复习",
      recommendedWords: reviewRecommendedWords,
      recommendedMinutes: reviewRecommendedMinutes,
      status: reviewStatus,
      detail: reviewUnfinished > 0
        ? `当前剩余 ${reviewUnfinished} 个待复习词，优先清空防遗忘`
        : reviewRecommendedWords > 0
          ? "今日待复习词已全部清完"
          : "按墨墨遗忘曲线优先完成到期复习",
    },
    {
      id: "cognate_wrapup",
      title: "同根词与薄弱词收尾",
      recommendedWords: cognateWords,
      recommendedMinutes: cognateMinutes,
      status: cognateStatus,
      detail: cognateClusters.length > 0
        ? `睡前 ${config.sleepCutoff} 前集中串联 ${cognateClusters.length} 组同根词（${cognateClusters.slice(0, 2).map(g => g.join("/")).join("；")}）`
        : `${config.sleepCutoff} 前预留 10 分钟快速回忆模糊与忘记词`,
    },
  ]

  let headline: string
  if (mode === "goal_completed") {
    headline = `今日墨墨目标已自动达标（已完成 ${finishedWords}/${totalPlannedWords} 词，真生词 ${trueNewCount}/${trueNewCap}），可做 10 分钟同根词收尾后休息。`
  } else if (mode === "avalanche_protect") {
    headline = `触发复习雪崩保护：今日暂停两轨新词，集中清理 ${reviewUnfinished > 0 ? reviewUnfinished : remainingWords} 个待复习词，${config.sleepCutoff} 前收尾。`
  } else if (mode === "sunday_review_only") {
    headline = `周日抗遗忘巩固日：今日不加新词，专注清空墨墨待复习与薄弱词（剩余 ${remainingWords} 词），${config.sleepCutoff} 前结束。`
  } else if (degraded) {
    headline = `墨墨数据暂处于降级状态，请刷新确认；按真生词上限 ${trueNewCap} 词稳妥推进，${config.sleepCutoff} 前停手。`
  } else if (config.phase === "1B_maintain_and_boost") {
    headline = `1B 强化双轨：高中 3500 维护 ${config.foundationTrackMinutes} 分钟 + 考研核心词 ${config.examTrackNewTarget} 新词（真生词上限 ${trueNewCap}），${config.sleepCutoff} 前收尾。`
  } else if (config.phase === "custom") {
    headline = `自定义双轨：基础轨 ${config.foundationTrackMinutes} 分钟 + 考研核心词 ${config.examTrackNewTarget} 新词（真生词上限 ${trueNewCap}），${config.sleepCutoff} 前结束。`
  } else {
    headline = `1A 双轨启动：先做 ${config.foundationTrackMinutes} 分钟高中 3500 快筛，再学考研核心词 ${config.examTrackNewTarget} 新词（真生词上限 ${trueNewCap}），${config.sleepCutoff} 前停手。`
  }

  return {
    currentStudyDate: input.currentStudyDate,
    dayOfWeek,
    mode,
    headline,
    dataStatus: input.dataStatus,
    degraded,
    cached: input.cached,
    stale: input.stale,
    partial: input.partial,
    asOf: input.asOf,
    autoCompletion,
    tracks,
    lexiconBreakdown,
    riskBanner,
    milestone,
  }
}

export function recordVocabDailyCheckin(
  account: string,
  date: string,
  entry: {
    completed: boolean
    finishedWords: number
    totalPlannedWords: number
    trueNewCount: number
    studyTimeMs: number
    updatedAt: string
  },
) {
  run(
    `INSERT INTO study_vocab_daily_checkins(
       account, date, completed, finished_words, total_planned_words, true_new_count, study_time_ms, updated_at
     ) VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(account, date) DO UPDATE SET
       completed = MAX(study_vocab_daily_checkins.completed, excluded.completed),
       finished_words = CASE WHEN excluded.updated_at >= study_vocab_daily_checkins.updated_at THEN excluded.finished_words ELSE study_vocab_daily_checkins.finished_words END,
       total_planned_words = CASE WHEN excluded.updated_at >= study_vocab_daily_checkins.updated_at THEN excluded.total_planned_words ELSE study_vocab_daily_checkins.total_planned_words END,
       true_new_count = MAX(study_vocab_daily_checkins.true_new_count, excluded.true_new_count),
       study_time_ms = MAX(study_vocab_daily_checkins.study_time_ms, excluded.study_time_ms),
       updated_at = CASE WHEN excluded.updated_at >= study_vocab_daily_checkins.updated_at THEN excluded.updated_at ELSE study_vocab_daily_checkins.updated_at END`,
    [
      account,
      date,
      entry.completed ? 1 : 0,
      Math.max(0, Math.round(entry.finishedWords)),
      Math.max(0, Math.round(entry.totalPlannedWords)),
      Math.max(0, Math.round(entry.trueNewCount)),
      Math.max(0, Math.round(entry.studyTimeMs)),
      entry.updatedAt,
    ],
  )
}

export type QualifiedVocabDay = {
  date: string
  completed: boolean
  studyMinutes: number
  finishedWords: number
}

export function listQualifiedVocabDays(maxDate?: string): Map<string, QualifiedVocabDay> {
  const result = new Map<string, QualifiedVocabDay>()
  const current = settings()
  const config = readVocabPlanConfig()
  if (!current.configured || !config.enabled) return result

  const snapshotSql = maxDate
    ? `SELECT date, finished, total, remaining, study_time_ms FROM maimemo_daily_snapshots
       WHERE account=? AND date<=? AND ((total>0 AND finished>=total AND remaining=0) OR study_time_ms>=?)`
    : `SELECT date, finished, total, remaining, study_time_ms FROM maimemo_daily_snapshots
       WHERE account=? AND ((total>0 AND finished>=total AND remaining=0) OR study_time_ms>=?)`
  const snapshotParams = maxDate
    ? [current.account, maxDate, EFFECTIVE_STUDY_MS_THRESHOLD]
    : [current.account, EFFECTIVE_STUDY_MS_THRESHOLD]
  const snapshots = query<{ date: string; finished: number; total: number; remaining: number; study_time_ms: number }>(
    snapshotSql,
    snapshotParams,
  )
  for (const row of snapshots) {
    const completed = row.total > 0 && row.finished >= row.total && row.remaining === 0
    result.set(row.date, {
      date: row.date,
      completed,
      studyMinutes: Math.round(row.study_time_ms / 60000),
      finishedWords: row.finished,
    })
  }

  const checkinSql = maxDate
    ? `SELECT date, completed, finished_words, study_time_ms FROM study_vocab_daily_checkins
       WHERE account=? AND date<=? AND (completed=1 OR study_time_ms>=?)`
    : `SELECT date, completed, finished_words, study_time_ms FROM study_vocab_daily_checkins
       WHERE account=? AND (completed=1 OR study_time_ms>=?)`
  const checkinParams = maxDate
    ? [current.account, maxDate, EFFECTIVE_STUDY_MS_THRESHOLD]
    : [current.account, EFFECTIVE_STUDY_MS_THRESHOLD]
  const checkins = query<{ date: string; completed: number; finished_words: number; study_time_ms: number }>(
    checkinSql,
    checkinParams,
  )
  for (const row of checkins) {
    const existing = result.get(row.date)
    const minutes = Math.round(row.study_time_ms / 60000)
    if (existing) {
      existing.completed = existing.completed || row.completed === 1
      existing.studyMinutes = Math.max(existing.studyMinutes, minutes)
      existing.finishedWords = Math.max(existing.finishedWords, row.finished_words)
    } else {
      result.set(row.date, {
        date: row.date,
        completed: row.completed === 1,
        studyMinutes: minutes,
        finishedWords: row.finished_words,
      })
    }
  }
  return result
}

export function getEnglish1VocabAutoStats(referenceDate = studyDay()): VocabAutoProgress & { enabled: boolean; configured: boolean } {
  const config = readVocabPlanConfig()
  const current = settings()
  const qualified = listQualifiedVocabDays(referenceDate)
  const targetDays = Math.max(1, Math.ceil(config.targetTotalWords / Math.max(1, config.examTrackNewTarget || 35)))
  const checkedInDays = qualified.size
  const percent = checkedInDays === 0 ? 0 : Math.min(100, Math.max(1, Math.round(100 * checkedInDays / targetDays)))
  const todayEntry = qualified.get(referenceDate)
  let totalStudyMinutes = 0
  for (const day of qualified.values()) totalStudyMinutes += day.studyMinutes
  return {
    enabled: config.enabled,
    configured: current.configured,
    percent,
    checkedInDays,
    todayCheckedIn: Boolean(todayEntry),
    todayCompleted: Boolean(todayEntry?.completed),
    todayStudyMinutes: todayEntry?.studyMinutes ?? 0,
    totalStudyMinutes,
    targetDays,
    targetTotalWords: config.targetTotalWords,
  }
}

type PersistedPlanSnapshotRow = {
  data_status: string
  partial: number
  as_of: string | null
  maimemo_finished: number
  maimemo_total: number
  study_time_ms: number
  diagnosis_json: string | null
  word_breakdown_json: string | null
  updated_at: string
}

type PersistedPlanSnapshot = {
  dataStatus: string
  partial: boolean
  asOf: string | null
  finished: number
  total: number
  studyTimeMs: number
  diagnosis?: Diagnosis
  wordBreakdown?: WordBreakdown
  updatedAt: string
}

function readPersistedPlanSnapshot(account: string, date: string): PersistedPlanSnapshot | null {
  const row = queryOne<PersistedPlanSnapshotRow>(
    `SELECT data_status, partial, as_of, maimemo_finished, maimemo_total, study_time_ms,
            diagnosis_json, word_breakdown_json, updated_at
     FROM study_vocab_plan_snapshots WHERE account=? AND date=?`,
    [account, date],
  )
  if (!row) return null
  let diagnosis: Diagnosis | undefined
  let wordBreakdown: WordBreakdown | undefined
  try {
    if (row.diagnosis_json) diagnosis = JSON.parse(row.diagnosis_json) as Diagnosis
  } catch { /* ignore corrupted optional snapshot json */ }
  try {
    if (row.word_breakdown_json) wordBreakdown = JSON.parse(row.word_breakdown_json) as WordBreakdown
  } catch { /* ignore corrupted optional snapshot json */ }
  return {
    dataStatus: row.data_status,
    partial: Boolean(row.partial),
    asOf: row.as_of,
    finished: row.maimemo_finished,
    total: row.maimemo_total,
    studyTimeMs: row.study_time_ms,
    diagnosis,
    wordBreakdown,
    updatedAt: row.updated_at,
  }
}

function buildLocalVocabPlanInput(account: string, currentStudyDate: string): PlanDataInput {
  const cached = cachedDiagnosisSnapshot()
  const persisted = readPersistedPlanSnapshot(account, currentStudyDate)
  const snapshot = queryOne<{ finished: number; total: number; study_time_ms: number; updated_at: string }>(
    "SELECT finished, total, study_time_ms, updated_at FROM maimemo_daily_snapshots WHERE account=? AND date=?",
    [account, currentStudyDate],
  )
  const checkin = queryOne<{ completed: number; finished_words: number; total_planned_words: number; true_new_count: number; study_time_ms: number; updated_at: string }>(
    "SELECT completed, finished_words, total_planned_words, true_new_count, study_time_ms, updated_at FROM study_vocab_daily_checkins WHERE account=? AND date=?",
    [account, currentStudyDate],
  )

  // Prefer the newest diagnosis source between in-memory cache and persisted account+day snapshot.
  const cachedAsOf = cached?.snapshot.asOf ?? ""
  const persistedAsOf = persisted?.asOf ?? ""
  const useCached = Boolean(cached && (!persisted || cachedAsOf >= persistedAsOf))
  const baseDiagnosis = useCached ? cached?.snapshot : persisted?.diagnosis
  const baseBreakdown = useCached ? (cached?.details ?? persisted?.wordBreakdown) : (persisted?.wordBreakdown ?? cached?.details)
  const baseAsOf = useCached ? cached!.snapshot.asOf : (persisted?.asOf ?? null)
  const baseStatus = useCached
    ? (cached!.snapshot.partial ? "partial" : "ok")
    : (persisted?.dataStatus ?? null)
  const basePartial = useCached ? Boolean(cached!.snapshot.partial) : Boolean(persisted?.partial)

  const hasLocalData = Boolean(baseDiagnosis || persisted || snapshot || checkin)
  const snapshotNewer = Boolean(snapshot && (!baseAsOf || snapshot.updated_at > baseAsOf))

  const finishedWords = snapshotNewer
    ? snapshot!.finished
    : baseDiagnosis?.summary.finished ?? persisted?.finished ?? snapshot?.finished ?? checkin?.finished_words ?? 0
  const totalPlannedWords = snapshotNewer
    ? snapshot!.total
    : baseDiagnosis?.summary.total ?? persisted?.total ?? snapshot?.total ?? checkin?.total_planned_words ?? 0
  const studyMinutes = snapshotNewer
    ? Math.round(snapshot!.study_time_ms / 60000)
    : baseDiagnosis?.summary.studyMinutes
      ?? (persisted ? Math.round(persisted.studyTimeMs / 60000) : snapshot ? Math.round(snapshot.study_time_ms / 60000) : checkin ? Math.round(checkin.study_time_ms / 60000) : 0)

  const dataStatus = baseStatus ?? (hasLocalData ? "ok" : "stale")
  const stale = !hasLocalData
  const asOf = snapshotNewer ? snapshot!.updated_at : (baseAsOf ?? snapshot?.updated_at ?? checkin?.updated_at ?? null)

  return {
    currentStudyDate,
    configured: true,
    dataStatus,
    cached: true,
    stale,
    partial: basePartial,
    asOf,
    finishedWords,
    totalPlannedWords,
    studyMinutes,
    diagnosis: baseDiagnosis,
    wordBreakdown: baseBreakdown,
    cumulativeMastered: getCumulativeMasteredCounts(account),
  }
}

// Live endpoint: GET /study/vocab-plan (?refresh=1)
export async function getVocabPlan(refresh = false): Promise<{ config: VocabPlanConfig; todayPlan: VocabTodayPlan }> {
  const config = readVocabPlanConfig()
  const currentStudyDate = studyDay()
  const initialSettings = settings()

  if (!config.enabled) {
    return {
      config,
      todayPlan: computeVocabTodayPlan(config, {
        currentStudyDate,
        configured: initialSettings.configured,
        dataStatus: "disabled",
        cached: false,
        stale: false,
        partial: false,
        asOf: null,
        finishedWords: 0,
        totalPlannedWords: 0,
        studyMinutes: 0,
      }),
    }
  }

  if (!initialSettings.configured) {
    return {
      config,
      todayPlan: computeVocabTodayPlan(config, {
        currentStudyDate,
        configured: false,
        dataStatus: "unconfigured",
        cached: false,
        stale: false,
        partial: false,
        asOf: null,
        finishedWords: 0,
        totalPlannedWords: 0,
        studyMinutes: 0,
      }),
    }
  }

  // Reuse single-flight cached diagnosis so we never trigger duplicate get_study_progress fetches.
  const diagResult = await getDiagnosis(refresh) as {
    configured: boolean
    status: string
    cached: boolean
    stale: boolean
    asOf?: string
    partial?: boolean
    summary?: Diagnosis["summary"]
    batches?: Diagnosis["batches"]
    forecast?: Diagnosis["forecast"]
    cognateClusters?: Diagnosis["cognateClusters"]
    recommendations?: Diagnosis["recommendations"]
    lexiconBreakdown?: Diagnosis["lexiconBreakdown"]
  }
  const latestSettings = settings()
  if (latestSettings.identity !== initialSettings.identity || studyDay() !== currentStudyDate) {
    throw new StudyError("configuration_changed", 409)
  }

  const cachedState = cachedDiagnosisSnapshot()
  const persisted = readPersistedPlanSnapshot(latestSettings.account, currentStudyDate)
  const cumulativeMastered = getCumulativeMasteredCounts(latestSettings.account)
  const liveDiagnosis: Diagnosis | undefined = diagResult.summary && diagResult.forecast && diagResult.batches && diagResult.asOf
    ? {
      asOf: diagResult.asOf,
      partial: Boolean(diagResult.partial),
      summary: diagResult.summary,
      batches: diagResult.batches,
      forecast: diagResult.forecast,
      cognateClusters: diagResult.cognateClusters ?? [],
      recommendations: diagResult.recommendations ?? [],
      lexiconBreakdown: diagResult.lexiconBreakdown ?? emptyLexiconBreakdown(cumulativeMastered),
    }
    : undefined
  const diagnosis = liveDiagnosis ?? persisted?.diagnosis
  const wordBreakdown = (cachedState && liveDiagnosis && cachedState.snapshot.asOf === liveDiagnosis.asOf
    ? cachedState.details
    : undefined) ?? persisted?.wordBreakdown ?? cachedState?.details

  // Fall back to today's saved snapshot counts if live diagnosis failed without in-memory snapshot.
  const todaySnapshot = queryOne<{ finished: number; total: number; study_time_ms: number; updated_at: string }>(
    "SELECT finished, total, study_time_ms, updated_at FROM maimemo_daily_snapshots WHERE account=? AND date=?",
    [latestSettings.account, currentStudyDate],
  )
  const finishedWords = liveDiagnosis?.summary.finished ?? todaySnapshot?.finished ?? persisted?.finished ?? 0
  const maimemoTotalWords = liveDiagnosis?.summary.total ?? todaySnapshot?.total ?? persisted?.total ?? 0
  const studyMinutes = liveDiagnosis?.summary.studyMinutes
    ?? (todaySnapshot ? Math.round(todaySnapshot.study_time_ms / 60000) : persisted ? Math.round(persisted.studyTimeMs / 60000) : 0)
  const studyTimeMs = liveDiagnosis
    ? (todaySnapshot && todaySnapshot.updated_at === diagResult.asOf ? todaySnapshot.study_time_ms : studyMinutes * 60_000)
    : (todaySnapshot?.study_time_ms ?? persisted?.studyTimeMs ?? studyMinutes * 60_000)

  const todayPlan = computeVocabTodayPlan(config, {
    currentStudyDate,
    configured: true,
    dataStatus: diagResult.status,
    cached: Boolean(diagResult.cached),
    stale: Boolean(diagResult.stale),
    partial: Boolean(diagResult.partial),
    asOf: diagResult.asOf ?? todaySnapshot?.updated_at ?? persisted?.asOf ?? null,
    finishedWords,
    totalPlannedWords: maimemoTotalWords,
    studyMinutes,
    diagnosis,
    wordBreakdown,
    cumulativeMastered,
  })

  if (!todayPlan.degraded && todayPlan.autoCompletion.totalPlannedWords > 0 && (todayPlan.autoCompletion.completed || studyTimeMs >= EFFECTIVE_STUDY_MS_THRESHOLD)) {
    withImmediateTransaction(() => {
      if (settings().identity !== initialSettings.identity) return
      recordVocabDailyCheckin(latestSettings.account, currentStudyDate, {
        completed: todayPlan.autoCompletion.completed,
        finishedWords: todayPlan.autoCompletion.finishedWords,
        totalPlannedWords: todayPlan.autoCompletion.totalPlannedWords,
        trueNewCount: todayPlan.autoCompletion.trueNewCount,
        studyTimeMs,
        updatedAt: diagResult.asOf ?? new Date().toISOString(),
      })
    })
  }

  return { config, todayPlan }
}

// Read-only overview projection: NEVER starts upstream network requests.
export function getVocabPlanOverview(referenceDate = studyDay()): VocabPlanOverview {
  const config = readVocabPlanConfig()
  const currentStudyDate = studyDay()
  const current = settings()
  const qualified = listQualifiedVocabDays(referenceDate)

  if (!config.enabled) {
    const plan = computeVocabTodayPlan(config, {
      currentStudyDate,
      configured: current.configured,
      dataStatus: "disabled",
      cached: false,
      stale: false,
      partial: false,
      asOf: null,
      finishedWords: 0,
      totalPlannedWords: 0,
      studyMinutes: 0,
    })
    return {
      enabled: false,
      phase: config.phase,
      currentStudyDate,
      mode: plan.mode,
      headline: plan.headline,
      dataStatus: plan.dataStatus,
      degraded: plan.degraded,
      autoCompletion: plan.autoCompletion,
      tracks: plan.tracks,
      lexiconBreakdown: plan.lexiconBreakdown,
      riskBanner: plan.riskBanner,
      checkedInToday: false,
      checkedInDays: 0,
    }
  }

  if (!current.configured) {
    const plan = computeVocabTodayPlan(config, {
      currentStudyDate,
      configured: false,
      dataStatus: "unconfigured",
      cached: false,
      stale: false,
      partial: false,
      asOf: null,
      finishedWords: 0,
      totalPlannedWords: 0,
      studyMinutes: 0,
    })
    return {
      enabled: true,
      phase: config.phase,
      currentStudyDate,
      mode: plan.mode,
      headline: plan.headline,
      dataStatus: plan.dataStatus,
      degraded: plan.degraded,
      autoCompletion: plan.autoCompletion,
      tracks: plan.tracks,
      lexiconBreakdown: plan.lexiconBreakdown,
      riskBanner: plan.riskBanner,
      checkedInToday: false,
      checkedInDays: 0,
    }
  }

  const plan = computeVocabTodayPlan(config, buildLocalVocabPlanInput(current.account, currentStudyDate))

  return {
    enabled: true,
    phase: config.phase,
    currentStudyDate,
    mode: plan.mode,
    headline: plan.headline,
    dataStatus: plan.dataStatus,
    degraded: plan.degraded,
    autoCompletion: plan.autoCompletion,
    tracks: plan.tracks,
    lexiconBreakdown: plan.lexiconBreakdown,
    riskBanner: plan.riskBanner,
    checkedInToday: qualified.has(referenceDate),
    checkedInDays: qualified.size,
  }
}
