"use client"

import { useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  PauseCircle,
  Play,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react"
import { formatStudySample } from "./useStudyVocabSync"
import {
  resolveStudyVocabPercent,
  formatMaimemoCarryoverHint,
  formatVocabPercent,
  formatVocabPlanModeBadge,
  formatVocabPlanPhaseLabel,
  formatVocabTrackStatusBadge,
  getMaimemoReferenceRhythm,
  resolveMaimemoDisplay,
  updateStudyVocabPlan,
  VOCAB_PLAN_PHASE_OPTIONS,
  type MaimemoCarryoverSummary,
  type MaimemoProgressResponse,
  type UpdateVocabPlanInput,
  type VocabPlanPhase,
  type VocabPlanResponse,
  type VocabRiskBanner,
  type VocabTrack,
} from "./studyApi"

export interface VocabTrackCumulativeBadge {
  label: string
  percentLabel: string
  percent: number
}

/**
 * Formats the compact cumulative record footer badge for dual-track cards
 * (`foundation_3500` and `exam_core`) strictly from backend-provided `lexiconTotal`.
 * Returns null on legacy servers missing `cumulativeMastered` / `lexiconTotal`.
 */
export function formatVocabTrackCumulativeBadge(
  track: Pick<VocabTrack, "id" | "cumulativeMastered" | "lexiconTotal">,
): VocabTrackCumulativeBadge | null {
  if (track.id !== "foundation_3500" && track.id !== "exam_core") {
    return null
  }
  if (
    typeof track.cumulativeMastered !== "number"
    || !Number.isFinite(track.cumulativeMastered)
    || track.cumulativeMastered < 0
    || typeof track.lexiconTotal !== "number"
    || !Number.isFinite(track.lexiconTotal)
    || track.lexiconTotal <= 0
  ) {
    return null
  }
  const recorded = track.cumulativeMastered
  const total = track.lexiconTotal
  if (!Number.isInteger(recorded) || !Number.isInteger(total) || recorded > total) return null
  const rawPercent = recorded / total * 100
  return {
    label: `Today 累计已记录 ${recorded} / ${total}`,
    percentLabel: formatVocabPercent(rawPercent),
    percent: rawPercent,
  }
}

export interface SmartVocabSingleAlert {
  tone: "watch" | "alert"
  text: string
}

/**
 * Collapses riskBanner + degraded/stale/partial notices into AT MOST ONE single-line
 * lightweight alert so the plan card never stacks multiple yellow/red banners.
 */
export function buildSmartVocabSingleAlert(input: {
  riskBanner: VocabRiskBanner | null
  degraded: boolean
  stale: boolean
  partial: boolean
  asOfLabel: string | null
}): SmartVocabSingleAlert | null {
  const { riskBanner, degraded, stale, partial, asOfLabel } = input
  const isDegraded = degraded || stale || partial
  const degradedReason = stale ? "缓存滞后" : partial ? "部分不完整" : "降级"

  if (riskBanner && isDegraded) {
    const parts = [
      riskBanner.title,
      riskBanner.action ? `建议：${riskBanner.action}` : "",
      `墨墨数据${degradedReason}${asOfLabel ? `（${asOfLabel}）` : ""}，暂不自动判定达标`,
    ].filter(Boolean)
    return {
      tone: riskBanner.level === "avalanche_risk" ? "alert" : "watch",
      text: parts.join(" · "),
    }
  }

  if (riskBanner) {
    const parts = [
      riskBanner.title,
      riskBanner.reasons[0] || "",
      riskBanner.action ? `建议：${riskBanner.action}` : "",
    ].filter(Boolean)
    return {
      tone: riskBanner.level === "avalanche_risk" ? "alert" : "watch",
      text: parts.join(" · "),
    }
  }

  if (isDegraded) {
    return {
      tone: "watch",
      text: `墨墨数据${degradedReason}${asOfLabel ? `（采样 ${asOfLabel}）` : ""} · 进度仅供参考，暂不自动判定达标`,
    }
  }

  return null
}

export interface SmartVocabPlanCardProps {
  plan: VocabPlanResponse | null
  maimemo?: MaimemoProgressResponse | null
  maimemoCarryover?: MaimemoCarryoverSummary | null
  warning?: string | null
  studyDate?: string
  onOpenDiagnosis: () => void
  loading: boolean
  refreshing: boolean
  onRefresh: () => void
  onUpdated: (next: VocabPlanResponse) => void | Promise<void>
}

interface VocabPlanFormDraft {
  enabled: boolean
  phase: VocabPlanPhase
  trueNewDailyCap: string
  foundationTrackMinutes: string
  examTrackNewTarget: string
  sundayReviewOnly: boolean
  sleepCutoff: string
  targetMilestoneDate: string
  targetTotalWords: string
}

function buildDraftFromConfig(plan: VocabPlanResponse): VocabPlanFormDraft {
  const c = plan.config
  return {
    enabled: c.enabled,
    phase: c.phase,
    trueNewDailyCap: String(c.trueNewDailyCap),
    foundationTrackMinutes: String(c.foundationTrackMinutes),
    examTrackNewTarget: String(c.examTrackNewTarget),
    sundayReviewOnly: c.sundayReviewOnly,
    sleepCutoff: c.sleepCutoff,
    targetMilestoneDate: c.targetMilestoneDate,
    targetTotalWords: String(c.targetTotalWords),
  }
}

/**
 * Combines the smart vocabulary plan, live MaiMemo progress,
 * single collapsed reference rhythm, single deduplicated alert line, and quick Diagnosis trigger.
 */
export function SmartVocabPlanCard({
  plan,
  maimemo = null,
  maimemoCarryover = null,
  warning,
  studyDate,
  onOpenDiagnosis,
  loading,
  refreshing,
  onRefresh,
  onUpdated,
}: SmartVocabPlanCardProps) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [rhythmOpen, setRhythmOpen] = useState(false)
  const [draft, setDraft] = useState<VocabPlanFormDraft | null>(() => (plan ? buildDraftFromConfig(plan) : null))
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  useEffect(() => {
    if (!plan) return
    setDraft(buildDraftFromConfig(plan))
  }, [
    plan?.config.enabled,
    plan?.config.phase,
    plan?.config.trueNewDailyCap,
    plan?.config.foundationTrackMinutes,
    plan?.config.examTrackNewTarget,
    plan?.config.sundayReviewOnly,
    plan?.config.sleepCutoff,
    plan?.config.targetMilestoneDate,
    plan?.config.targetTotalWords,
    plan?.config.updatedAt,
  ])

  const effectiveCarryover = maimemo?.carryover ?? maimemoCarryover ?? null
  const carryoverHint = formatMaimemoCarryoverHint(effectiveCarryover)
  const rhythm = getMaimemoReferenceRhythm(studyDate || plan?.todayPlan.currentStudyDate)

  const diagnosisButton = (
    <button
      type="button"
      className="study-maimemo-rhythm-btn"
      data-vocab-open-diagnosis="true"
      onClick={onOpenDiagnosis}
    >
      <Activity size={10.5} aria-hidden="true" />
      <span>深度诊断</span>
    </button>
  )

  if (warning) {
    return (
      <section className="study-vocab-plan-card study-focus-hero-card is-degraded" data-smart-vocab-plan="stale">
        <div className="study-diagnosis-state-row">
          <span role="status">墨墨背词 · {warning}</span>
          <button type="button" className="study-maimemo-action-btn" data-vocab-plan-refresh="true"
            disabled={refreshing} onClick={onRefresh}>
            <RefreshCw size={11} aria-hidden="true" />
            {refreshing ? "同步中" : "重试"}
          </button>
        </div>
      </section>
    )
  }

  if (loading && !plan && !maimemo) {
    return (
      <section
        className="study-vocab-plan-card study-focus-hero-card is-loading"
        data-smart-vocab-plan="loading"
        aria-label="今日背词任务"
      >
        <p className="study-vocab-plan-placeholder">正在加载今日背词任务…</p>
      </section>
    )
  }

  // Graceful 3-in-1 fallback on legacy backends returning 404 for /api/study/vocab-plan
  if (!plan) {
    const display = resolveMaimemoDisplay(maimemo, { loading })
    return (
      <section
        className={`study-vocab-plan-card study-focus-hero-card is-fallback mode-${display.mode}`}
        data-smart-vocab-plan="fallback"
        data-maimemo-mode={display.mode}
        aria-label="今日背词任务"
      >
        <header className="study-vocab-head">
          <div className="study-vocab-head-left">
            <Sparkles size={13} aria-hidden="true" />
            <strong>今日背词任务</strong>
            {display.badge ? (
              <span className="study-vocab-phase-chip">{display.badge}</span>
            ) : null}
          </div>
          <div className="study-vocab-head-actions">
            {diagnosisButton}
            <button
              type="button"
              className={`study-maimemo-rhythm-btn${rhythmOpen ? " is-open" : ""}`}
              aria-expanded={rhythmOpen}
              data-vocab-rhythm-toggle="true"
              onClick={() => setRhythmOpen((curr) => !curr)}
            >
              <span>参考节奏</span>
              {rhythmOpen ? <ChevronDown size={10.5} aria-hidden="true" /> : <ChevronRight size={10.5} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="study-maimemo-action-btn"
              data-vocab-plan-refresh="true"
              disabled={refreshing}
              onClick={onRefresh}
            >
              <RefreshCw size={11} className={refreshing ? "spinning" : undefined} aria-hidden="true" />
              <span>{refreshing ? "同步中" : "刷新"}</span>
            </button>
          </div>
        </header>

        <div className="study-vocab-completion">
          <div className="study-vocab-completion-top tabular-nums">
            <div className="study-vocab-completion-label">
              <strong>{display.headline}</strong>
              {display.fetchedTimeLabel ? <span className="study-vocab-asof">{display.fetchedTimeLabel}</span> : null}
            </div>
            {carryoverHint ? (
              <span className="study-vocab-carryover-inline" title={carryoverHint.title}>
                {carryoverHint.primary}
              </span>
            ) : null}
          </div>
          {display.percent !== null ? (
            <div className="study-vocab-progress-track" aria-hidden="true">
              <i style={{ width: `${Math.max(0, Math.min(100, display.percent))}%` }} />
            </div>
          ) : null}
        </div>

        {rhythmOpen ? (
          <div
            className="study-maimemo-rhythm-panel"
            data-maimemo-rhythm={rhythm.isSunday ? "sunday" : "weekday"}
          >
            <span className="study-maimemo-rhythm-label">{rhythm.label}</span>
            <p className="study-maimemo-rhythm-text">{rhythm.text}</p>
          </div>
        ) : null}
      </section>
    )
  }

  const { config, todayPlan } = plan
  const modeBadge = formatVocabPlanModeBadge(todayPlan.mode, {
    enabled: config.enabled,
    dataStatus: todayPlan.dataStatus,
  })
  const isDataDegraded = todayPlan.degraded || todayPlan.stale || todayPlan.partial
  const asOfLabel = todayPlan.asOf ? formatStudySample(todayPlan.asOf) : null
  const singleAlert = buildSmartVocabSingleAlert({
    riskBanner: todayPlan.riskBanner,
    degraded: todayPlan.degraded,
    stale: todayPlan.stale,
    partial: todayPlan.partial,
    asOfLabel,
  })

  async function handleQuickEnable() {
    if (saving) return
    setSaving(true)
    setNotice(null)
    try {
      const updated = await updateStudyVocabPlan({ enabled: true })
      await onUpdated(updated)
      setNotice({ tone: "ok", text: "已开启英语一自动规划与自动结算。" })
    } catch {
      setNotice({ tone: "error", text: "开启自动规划失败，请确认服务在线后重试。" })
    } finally {
      setSaving(false)
    }
  }

  function handlePhaseSelect(nextPhase: VocabPlanPhase) {
    setDraft((prev) => {
      if (!prev) return prev
      const preset = VOCAB_PLAN_PHASE_OPTIONS.find((opt) => opt.value === nextPhase)
      const nextExamTarget =
        nextPhase !== prev.phase && preset?.defaultExamTarget !== undefined
          ? String(preset.defaultExamTarget)
          : prev.examTrackNewTarget
      return {
        ...prev,
        phase: nextPhase,
        examTrackNewTarget: nextExamTarget,
      }
    })
  }

  async function handleSaveSettings(event: FormEvent) {
    event.preventDefault()
    if (!draft || saving) return
    setNotice(null)

    const trueNewDailyCap = Number(draft.trueNewDailyCap)
    if (!Number.isInteger(trueNewDailyCap) || trueNewDailyCap < 20 || trueNewDailyCap > 200) {
      setNotice({ tone: "error", text: "每日真生词上限须为 20–200 的整数。" })
      return
    }
    const foundationTrackMinutes = Number(draft.foundationTrackMinutes)
    if (!Number.isInteger(foundationTrackMinutes) || foundationTrackMinutes < 0 || foundationTrackMinutes > 240) {
      setNotice({ tone: "error", text: "高中快筛分钟须为 0–240 的整数。" })
      return
    }
    const examTrackNewTarget = Number(draft.examTrackNewTarget)
    if (!Number.isInteger(examTrackNewTarget) || examTrackNewTarget < 0 || examTrackNewTarget > 200) {
      setNotice({ tone: "error", text: "考研新增词目标须为 0–200 的整数。" })
      return
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.sleepCutoff.trim())) {
      setNotice({ tone: "error", text: "入睡截止时间格式须为 HH:mm（如 01:00）。" })
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.targetMilestoneDate.trim())) {
      setNotice({ tone: "error", text: "目标里程碑日期格式须为 YYYY-MM-DD。" })
      return
    }
    const targetTotalWords = Number(draft.targetTotalWords)
    if (!Number.isInteger(targetTotalWords) || targetTotalWords < 100 || targetTotalWords > 50_000) {
      setNotice({ tone: "error", text: "目标词量须为 100–50000 的整数。" })
      return
    }

    const patch: UpdateVocabPlanInput = {
      enabled: draft.enabled,
      phase: draft.phase,
      trueNewDailyCap,
      foundationTrackMinutes,
      examTrackNewTarget,
      sundayReviewOnly: draft.sundayReviewOnly,
      sleepCutoff: draft.sleepCutoff.trim(),
      targetMilestoneDate: draft.targetMilestoneDate.trim(),
      targetTotalWords,
    }

    setSaving(true)
    try {
      const updated = await updateStudyVocabPlan(patch)
      await onUpdated(updated)
      setNotice({ tone: "ok", text: "背词规划参数已保存并重新计算今日任务。" })
    } catch {
      setNotice({ tone: "error", text: "保存规划参数失败，请检查数值范围或服务状态。" })
    } finally {
      setSaving(false)
    }
  }

  // Priority check: paused state (`config.enabled === false`) — never show fake progress
  if (!config.enabled) {
    return (
      <section
        className="study-vocab-plan-card study-focus-hero-card is-paused"
        data-smart-vocab-plan="paused"
        data-vocab-plan-enabled="false"
        aria-label="英语一智能背词规划（已暂停）"
      >
        <div className="study-vocab-paused-row">
          <div className="study-vocab-paused-left">
            <PauseCircle size={14} aria-hidden="true" />
            <div>
              <strong>背词自动规划已暂停</strong>
              <p>
                {todayPlan.headline || "已停用自动规划与自动结算（不影响墨墨授权状态，已有打卡历史均已保留）。"}
              </p>
            </div>
          </div>
          <div className="study-vocab-paused-actions">
            {diagnosisButton}
            <button
              type="button"
              className="study-btn-primary"
              data-vocab-plan-enable-btn="true"
              disabled={saving}
              onClick={() => void handleQuickEnable()}
            >
              <Play size={11} aria-hidden="true" />
              <span>{saving ? "开启中…" : "开启自动规划"}</span>
            </button>
          </div>
        </div>
        {notice ? (
          <p
            className={`study-vocab-notice${notice.tone === "error" ? " is-error" : ""}`}
            role={notice.tone === "error" ? "alert" : "status"}
          >
            {notice.text}
          </p>
        ) : null}
      </section>
    )
  }

  const auto = todayPlan.autoCompletion
  const isUnconfiguredAuth = todayPlan.mode === "unconfigured"
  const percent = resolveStudyVocabPercent(plan, null)
  const showMaimemoTotalNote = auto.maimemoTotalWords != null && auto.maimemoTotalWords !== auto.totalPlannedWords

  return (
    <section
      className={`study-vocab-plan-card study-focus-hero-card mode-${todayPlan.mode}${isDataDegraded ? " is-degraded" : ""}`}
      data-smart-vocab-plan="active"
      data-vocab-plan-enabled="true"
      data-vocab-plan-mode={todayPlan.mode}
      data-vocab-plan-degraded={isDataDegraded ? "true" : "false"}
      aria-label="今日背词任务"
    >
      {/* Top header with unified lightweight action bar */}
      <header className="study-vocab-head">
        <div className="study-vocab-head-left">
          <Sparkles size={13} aria-hidden="true" />
          <strong>今日背词任务</strong>
          <span className="study-vocab-phase-chip">{formatVocabPlanPhaseLabel(config.phase)}</span>
          <span className={`study-vocab-mode-pill tone-${modeBadge.tone}`} data-vocab-mode-badge={todayPlan.mode}>
            {todayPlan.mode === "goal_completed" ? <CheckCircle2 size={10.5} aria-hidden="true" /> : null}
            <span>{modeBadge.label}</span>
          </span>
          {todayPlan.milestone.targetDate ? (
            <span className="study-vocab-milestone tabular-nums" title={`阶段目标 ${todayPlan.milestone.targetTotalWords} 词`}>
              <CalendarClock size={10.5} aria-hidden="true" />
              目标 {todayPlan.milestone.targetDate} · 剩 {Math.max(0, todayPlan.milestone.daysRemaining)} 天
            </span>
          ) : null}
        </div>

        <div className="study-vocab-head-actions">
          {diagnosisButton}
          <button
            type="button"
            className={`study-maimemo-rhythm-btn${rhythmOpen ? " is-open" : ""}`}
            aria-expanded={rhythmOpen}
            data-vocab-rhythm-toggle="true"
            title={rhythm.label}
            onClick={() => setRhythmOpen((curr) => !curr)}
          >
            <span>参考节奏</span>
            {rhythmOpen ? <ChevronDown size={10.5} aria-hidden="true" /> : <ChevronRight size={10.5} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className={`study-maimemo-rhythm-btn${drawerOpen ? " is-open" : ""}`}
            aria-expanded={drawerOpen}
            data-vocab-plan-settings-toggle="true"
            onClick={() => {
              setDrawerOpen((curr) => !curr)
              setNotice(null)
            }}
          >
            <SlidersHorizontal size={10.5} aria-hidden="true" />
            <span>规划参数</span>
          </button>
          <button
            type="button"
            className="study-maimemo-action-btn"
            data-vocab-plan-refresh="true"
            disabled={refreshing}
            onClick={onRefresh}
          >
            <RefreshCw size={11} className={refreshing ? "spinning" : undefined} aria-hidden="true" />
            <span>{refreshing ? "同步中" : "刷新"}</span>
          </button>
        </div>
      </header>

      {/* Headline instruction */}
      {todayPlan.headline && todayPlan.mode !== "goal_completed" ? (
        <p className="study-vocab-headline" data-vocab-headline="true">
          {todayPlan.headline}
        </p>
      ) : null}

      {/* AT MOST ONE single-line lightweight alert (prevents stacked yellow banner spam) */}
      {singleAlert ? (
        <div
          className={`study-vocab-single-alert tone-${singleAlert.tone}`}
          data-vocab-single-alert="true"
          data-vocab-alert-tone={singleAlert.tone}
          role={singleAlert.tone === "alert" ? "alert" : "status"}
        >
          {singleAlert.tone === "alert" ? (
            <ShieldAlert size={12} aria-hidden="true" />
          ) : (
            <AlertTriangle size={12} aria-hidden="true" />
          )}
          <span className="study-vocab-single-alert-text">{singleAlert.text}</span>
        </div>
      ) : null}

      {/* Auto-settlement progress bar & unified MaiMemo metrics (ZERO manual checkboxes) */}
      {isUnconfiguredAuth ? (
        <div className="study-vocab-unconfigured-bar" data-vocab-unconfigured-cta="true">
          <span>完成墨墨 OIDC 自动续期或 API Key 授权后，将自动拉取今日词量并按双轨计划自动结算。</span>
          <Link href="/system" className="study-diagnosis-link-btn">
            前往系统配置 →
          </Link>
        </div>
      ) : (
        <div className="study-vocab-completion" data-vocab-auto-completion="true">
          <div className="study-vocab-completion-top tabular-nums">
            <div className="study-vocab-completion-label">
              <span className="study-vocab-auto-tag" title="综合词量、真生词配额与学习时长，由墨墨计划自动结算">
                {auto.completed && !isDataDegraded ? <Check size={10} aria-hidden="true" /> : <Clock3 size={10} aria-hidden="true" />}
                <span>{auto.completed && !isDataDegraded ? "今日已自动达标" : "今日综合进度"}</span>
              </span>
              {percent !== null ? <strong>{formatVocabPercent(percent)}</strong> : null}
              {asOfLabel ? (
                <span className="study-vocab-asof">学习日 {todayPlan.currentStudyDate} · 上海采样 {asOfLabel}</span>
              ) : null}
              {carryoverHint ? (
                <span className="study-vocab-carryover-inline" data-maimemo-carryover="true" title={carryoverHint.title}>
                  {carryoverHint.primary}
                </span>
              ) : null}
            </div>
            <div className="study-vocab-kpis">
              <span>
                {auto.totalPlannedWords > 0
                  ? <>计划完成 <strong>{auto.finishedWords}/{auto.totalPlannedWords}</strong></>
                  : <>今日无目标 · 已完成 <strong>{auto.finishedWords}</strong> 词</>}
                {showMaimemoTotalNote ? <small className="study-vocab-maimemo-raw">（墨墨总量 {auto.maimemoTotalWords}）</small> : null}
              </span>
              <span>
                真生词 <strong>{auto.trueNewCount}/{auto.trueNewCap}</strong>
              </span>
              <span>
                已学 <strong>{auto.studyMinutes}</strong> 分
              </span>
              <span>
                预计余 <strong>{auto.estimatedRemainingMinutes}</strong> 分
              </span>
            </div>
          </div>
          {percent !== null ? (
            <div className="study-vocab-progress-track" aria-hidden="true">
              <i className={auto.completed ? "is-done" : undefined} style={{ width: `${percent}%` }} />
            </div>
          ) : null}
        </div>
      )}

      {/* Collapsible read-only reference rhythm (collapsed by default) */}
      {rhythmOpen ? (
        <div
          className="study-maimemo-rhythm-panel"
          data-maimemo-rhythm={rhythm.isSunday ? "sunday" : "weekday"}
        >
          <span className="study-maimemo-rhythm-label">{rhythm.label}</span>
          <p className="study-maimemo-rhythm-text">{rhythm.text}</p>
        </div>
      ) : null}

      {/* 4 Auto-tracked vocabulary tracks (ZERO manual checkboxes) */}
      {!isUnconfiguredAuth && todayPlan.tracks.length > 0 ? (
        <div className="study-vocab-tracks-grid" data-vocab-tracks="true" aria-label="今日四轨自动任务">
          {todayPlan.tracks.map((track) => {
            const dual = track.id === "foundation_3500" || track.id === "exam_core"
            const badge = formatVocabTrackStatusBadge(track.status)
            const cumulativeBadge = formatVocabTrackCumulativeBadge(track)
            return (
              <article
                key={track.id}
                className={`study-vocab-track-card status-${track.status}`}
                data-vocab-track-id={track.id}
                data-vocab-track-status={track.status}
              >
                <div className="study-vocab-track-top">
                  <strong>{track.title}</strong>
                  <span className={`study-vocab-track-badge tone-${badge.tone}`}>
                    {badge.label}
                  </span>
                </div>
                <div className="study-vocab-track-metrics tabular-nums">
                  <span>建议 {track.recommendedWords} 词</span>
                  <span>·</span>
                  <span>约 {track.recommendedMinutes} 分钟</span>
                </div>
                {dual ? (
                  <div className="study-vocab-track-queue tabular-nums">
                    {track.todayTotal != null && track.completedWords != null ? (
                      track.todayTotal > 0
                        ? <span>今日队列完成 <strong>{track.completedWords}/{track.todayTotal}</strong> 词</span>
                        : <span>今日队列暂无该类词</span>
                    ) : <span>今日队列待同步</span>}
                    {track.trueNewCount != null && (track.trueNewCount > 0 || track.knownCount) ? (
                      <span>
                        {track.trueNewCount > 0 ? `首答遇到 ${track.trueNewCount} 个生词${track.completedWords === 0 ? "，尚未完成" : ""}` : null}
                        {track.knownCount ? `${track.trueNewCount ? " · " : "首答"}熟词 ${track.knownCount}` : ""}
                      </span>
                    ) : null}
                  </div>
                ) : track.detail ? <p className="study-vocab-track-detail">{track.detail}</p> : null}
                {cumulativeBadge ? (
                  <div
                    className="study-vocab-track-cumulative tabular-nums"
                    data-vocab-track-cumulative={track.id}
                  >
                    <span className="study-vocab-track-cumulative-label">{cumulativeBadge.label}</span>
                    <span className="study-vocab-track-cumulative-pct">{cumulativeBadge.percentLabel}</span>
                  </div>
                ) : null}
              </article>
            )
          })}
        </div>
      ) : null}

      {!isUnconfiguredAuth && todayPlan.tracks.some(track => formatVocabTrackCumulativeBadge(track)) && (
        <p className="study-vocab-track-note">首答分类与完成数可重叠。Today 按词头去重，累计记录熟悉或已完成的词，可能未覆盖全部墨墨历史。</p>
      )}

      {/* Expandable settings drawer (collapsed by default) */}
      {drawerOpen && draft ? (
        <form
          className="study-vocab-settings-drawer"
          data-vocab-plan-settings-drawer="true"
          onSubmit={(event) => void handleSaveSettings(event)}
        >
          <div className="study-vocab-drawer-head">
            <strong>规划参数微调</strong>
            <div className="study-vocab-drawer-switch">
              <button
                type="button"
                role="switch"
                aria-checked={draft.enabled}
                aria-label="启用或暂停英语一自动规划"
                className={`system-inline-switch${draft.enabled ? " on" : ""}`}
                disabled={saving}
                onClick={() => setDraft((prev) => (prev ? { ...prev, enabled: !prev.enabled } : prev))}
              >
                <span />
              </button>
              <span>{draft.enabled ? "自动规划已启用" : "保存后将暂停自动规划"}</span>
            </div>
          </div>

          <div className="study-vocab-phase-selector" role="group" aria-label="备考背词阶段">
            <span className="study-vocab-field-label">当前阶段</span>
            <div className="study-vocab-phase-pills">
              {VOCAB_PLAN_PHASE_OPTIONS.map((opt) => {
                const active = draft.phase === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`study-stage-pill${active ? " active" : ""}`}
                    aria-pressed={active}
                    data-vocab-phase-option={opt.value}
                    disabled={saving}
                    onClick={() => handlePhaseSelect(opt.value)}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="study-vocab-drawer-grid">
            <label className="study-vocab-field">
              <span>每日真生词上限（20–200）</span>
              <input
                type="number"
                min={20}
                max={200}
                value={draft.trueNewDailyCap}
                aria-label="每日真生词上限"
                disabled={saving}
                onChange={(event) => setDraft((prev) => (prev ? { ...prev, trueNewDailyCap: event.target.value } : prev))}
              />
            </label>
            <label className="study-vocab-field">
              <span>高中快筛分钟（0–240）</span>
              <input
                type="number"
                min={0}
                max={240}
                value={draft.foundationTrackMinutes}
                aria-label="高中快筛分钟"
                disabled={saving}
                onChange={(event) => setDraft((prev) => (prev ? { ...prev, foundationTrackMinutes: event.target.value } : prev))}
              />
            </label>
            <label className="study-vocab-field">
              <span>考研新增词目标（0–200）</span>
              <input
                type="number"
                min={0}
                max={200}
                value={draft.examTrackNewTarget}
                aria-label="考研新增词目标"
                disabled={saving}
                onChange={(event) => setDraft((prev) => (prev ? { ...prev, examTrackNewTarget: event.target.value } : prev))}
              />
            </label>
            <label className="study-vocab-field">
              <span>入睡截止（HH:mm）</span>
              <input
                type="time"
                value={draft.sleepCutoff}
                aria-label="入睡截止时间"
                disabled={saving}
                onChange={(event) => setDraft((prev) => (prev ? { ...prev, sleepCutoff: event.target.value } : prev))}
              />
            </label>
            <label className="study-vocab-field">
              <span>阶段目标日期</span>
              <input
                type="date"
                value={draft.targetMilestoneDate}
                aria-label="阶段目标日期"
                disabled={saving}
                onChange={(event) => setDraft((prev) => (prev ? { ...prev, targetMilestoneDate: event.target.value } : prev))}
              />
            </label>
            <label className="study-vocab-field">
              <span>阶段目标词量（100–50000）</span>
              <input
                type="number"
                min={100}
                max={50000}
                step={100}
                value={draft.targetTotalWords}
                aria-label="阶段目标词量"
                disabled={saving}
                onChange={(event) => setDraft((prev) => (prev ? { ...prev, targetTotalWords: event.target.value } : prev))}
              />
            </label>
          </div>

          <div className="study-vocab-drawer-foot">
            <label className="study-vocab-sunday-toggle">
              <input
                type="checkbox"
                checked={draft.sundayReviewOnly}
                disabled={saving}
                onChange={(event) => setDraft((prev) => (prev ? { ...prev, sundayReviewOnly: event.target.checked } : prev))}
              />
              <span>周日纯复习不加新词（按 03:00 切日）</span>
            </label>

            <div className="study-vocab-drawer-actions">
              <button
                type="button"
                className="study-btn-quiet"
                disabled={saving}
                onClick={() => {
                  setDraft(buildDraftFromConfig(plan))
                  setDrawerOpen(false)
                  setNotice(null)
                }}
              >
                收起
              </button>
              <button type="submit" className="study-btn-primary" disabled={saving}>
                <Check size={11.5} aria-hidden="true" />
                <span>{saving ? "保存中…" : "保存并重算"}</span>
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {notice ? (
        <p
          className={`study-vocab-notice${notice.tone === "error" ? " is-error" : ""}`}
          role={notice.tone === "error" ? "alert" : "status"}
        >
          {notice.text}
        </p>
      ) : null}
    </section>
  )
}
