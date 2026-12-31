"use client"

import { useState } from "react"
import Link from "next/link"
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Link2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react"
import { formatStudySample } from "./useStudyVocabSync"
import {
  formatMaimemoBatchKindLabel,
  formatMaimemoRatePercent,
  formatMaimemoRiskBadge,
  type LexiconBreakdown,
  type LexiconTrackBreakdown,
  type MaimemoDiagnosisResponse,
  type VocabTodayPlan,
  type VocabTrack,
} from "./studyApi"

export interface DiagnosisLexiconSegment {
  key: "highschool3500" | "kaoyanCore" | "extended"
  label: string
  todayText: string
  cumulativeText: string | null
}

/**
 * Show only the lexicon segments not already covered by the daily tracks.
 */
export function buildDiagnosisLexiconSegments(
  breakdown: LexiconBreakdown | undefined,
  tracks: VocabTrack[] = [],
): DiagnosisLexiconSegment[] | null {
  if (!breakdown) return null
  const { highschool3500, kaoyanCore, extended } = breakdown
  function cumulativeText({ cumulativeMastered, lexiconTotal }: LexiconTrackBreakdown) {
    return lexiconTotal > 0 ? `Today 累计已记录 ${cumulativeMastered}/${lexiconTotal}` : null
  }
  const segments: DiagnosisLexiconSegment[] = [
    {
      key: "highschool3500",
      label: "高中 3500",
      todayText: `今日 ${highschool3500.todayFinished}/${highschool3500.todayTotal} · 熟 ${highschool3500.todayKnown} / 生 ${highschool3500.todayTrueNew}`,
      cumulativeText: cumulativeText(highschool3500),
    },
    {
      key: "kaoyanCore",
      label: "纯考研核心",
      todayText: `今日 ${kaoyanCore.todayFinished}/${kaoyanCore.todayTotal} · 熟 ${kaoyanCore.todayKnown} / 生 ${kaoyanCore.todayTrueNew}`,
      cumulativeText: cumulativeText(kaoyanCore),
    },
    {
      key: "extended",
      label: "拓展词",
      todayText: `今日 ${extended.todayFinished}/${extended.todayTotal}`,
      cumulativeText: null,
    },
  ]
  return segments.filter(segment => {
    if (segment.key === "extended") return extended.todayTotal > 0
    const id = segment.key === "highschool3500" ? "foundation_3500" : "exam_core"
    return !tracks.some(track => track.id === id && track.todayTotal != null)
  })
}

export interface MaimemoDiagnosisPanelProps {
  diagnosis: MaimemoDiagnosisResponse | null
  lastSuccess?: string | null
  todayPlan?: VocabTodayPlan
  loading: boolean
  refreshing: boolean
  onRefresh: () => void
}

const FORECAST_SCALE_CEILING = 250

export function MaimemoDiagnosisPanel({
  diagnosis,
  lastSuccess,
  todayPlan,
  loading,
  refreshing,
  onRefresh,
}: MaimemoDiagnosisPanelProps) {
  const [expandedClusterIdx, setExpandedClusterIdx] = useState<number | null>(0)

  const asOfTimeLabel = diagnosis?.asOf ? formatStudySample(diagnosis.asOf) : null
  const riskBadge = diagnosis?.forecast ? formatMaimemoRiskBadge(diagnosis.forecast.riskLevel) : null

  if (loading && !diagnosis) {
    return (
      <div className="study-diagnosis-panel is-loading" data-maimemo-diagnosis-status="loading" aria-label="墨墨深度诊断">
        <p className="study-diagnosis-placeholder">正在拉取墨墨深度诊断…</p>
      </div>
    )
  }

  if (!diagnosis) {
    return (
      <div className="study-diagnosis-panel is-error" data-maimemo-diagnosis-status="error">
        <div className="study-diagnosis-state-row">
          <span role="status">
            深度诊断已过期或不完整{lastSuccess ? ` · 上次成功 ${formatStudySample(lastSuccess)}` : ""}
          </span>
          <button type="button" className="study-maimemo-action-btn" disabled={refreshing} onClick={onRefresh}>重试</button>
        </div>
      </div>
    )
  }

  if (!diagnosis.configured || diagnosis.status === "unconfigured") {
    return (
      <div
        className="study-diagnosis-panel is-unconfigured"
        data-maimemo-diagnosis-status="unconfigured"
        aria-label="墨墨深度诊断"
      >
        <div className="study-diagnosis-state-row">
          <span className="study-diagnosis-state-text">
            {diagnosis?.errorMessage || "尚未配置墨墨 API Key，无法生成词量与复习压力诊断"}
          </span>
          {todayPlan?.mode !== "unconfigured" ? (
            <Link href="/system" className="study-diagnosis-link-btn">
              前往系统配置 →
            </Link>
          ) : null}
        </div>
      </div>
    )
  }

  const isHardFailureWithoutSnapshot =
    (diagnosis.status === "error" || diagnosis.status === "unauthorized" || diagnosis.status === "rate_limited")
    && !diagnosis.summary

  if (isHardFailureWithoutSnapshot) {
    const statusLabel = diagnosis.status === "unauthorized"
      ? "授权失效"
      : diagnosis.status === "rate_limited"
        ? "请求限流"
        : "诊断异常"
    return (
      <div
        className={`study-diagnosis-panel is-error status-${diagnosis.status}`}
        data-maimemo-diagnosis-status={diagnosis.status}
        aria-label="墨墨深度诊断"
      >
        <div className="study-diagnosis-state-row">
          <div className="study-diagnosis-state-left">
            <span className="study-diagnosis-badge tone-alert">{statusLabel}</span>
            <span className="study-diagnosis-state-text">
              {diagnosis.errorMessage || "墨墨诊断暂时不可用，请稍后重试"}
            </span>
          </div>
          <button
            type="button"
            className="study-maimemo-action-btn"
            disabled={refreshing}
            onClick={onRefresh}
          >
            <RefreshCw size={11} className={refreshing ? "spinning" : undefined} aria-hidden="true" />
            <span>{refreshing ? "重试中" : "重新刷新"}</span>
          </button>
        </div>
      </div>
    )
  }

  const summary = diagnosis.summary
  const forecast = diagnosis.forecast
  const lexiconSegments = buildDiagnosisLexiconSegments(diagnosis.lexiconBreakdown, todayPlan?.tracks)
  const maxForecastDue = forecast
    ? Math.max(FORECAST_SCALE_CEILING, ...forecast.next3Days.map((day) => day.due))
    : FORECAST_SCALE_CEILING

  return (
    <div
      className={`study-diagnosis-panel status-${diagnosis.status}${diagnosis.stale ? " is-stale" : ""}${diagnosis.partial ? " is-partial" : ""}`}
      data-maimemo-diagnosis-status={diagnosis.status}
      data-maimemo-diagnosis-stale={diagnosis.stale ? "true" : "false"}
      data-maimemo-diagnosis-partial={diagnosis.partial ? "true" : "false"}
      aria-label="墨墨深度诊断面板"
    >
      {/* Top status bar */}
      <div className="study-diagnosis-head">
        <div className="study-diagnosis-head-left">
          <Activity size={12} aria-hidden="true" />
          <strong>墨墨深度诊断</strong>
          {riskBadge ? (
            <span className={`study-diagnosis-badge tone-${riskBadge.tone}`}>
              {riskBadge.tone === "alert"
                ? <ShieldAlert size={10} aria-hidden="true" />
                : riskBadge.tone === "watch"
                  ? <AlertTriangle size={10} aria-hidden="true" />
                  : <ShieldCheck size={10} aria-hidden="true" />}
              {riskBadge.label}
            </span>
          ) : null}
          {asOfTimeLabel && !todayPlan?.asOf ? (
            <span className="study-diagnosis-meta tabular-nums">采样 {asOfTimeLabel}</span>
          ) : null}
          {diagnosis.cached ? <span className="study-diagnosis-chip">缓存</span> : null}
        </div>
        <button
          type="button"
          className="study-maimemo-action-btn"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCw size={11} className={refreshing ? "spinning" : undefined} aria-hidden="true" />
          <span>{refreshing ? "诊断中" : "刷新诊断"}</span>
        </button>
      </div>

      {/* Stale / Partial notice bars */}
      {diagnosis.stale ? (
        <div className="study-diagnosis-notice tone-warn" role="status">
          <AlertTriangle size={11.5} aria-hidden="true" />
          <span>
            缓存快照{asOfTimeLabel ? `（${asOfTimeLabel}）` : ""}
            {diagnosis.errorMessage ? ` · ${diagnosis.errorMessage}` : " · 上游暂不可用，请勿按当前安全状态解读"}
          </span>
        </div>
      ) : null}
      {diagnosis.partial ? (
        <div className="study-diagnosis-notice tone-warn" role="status">
          <AlertTriangle size={11.5} aria-hidden="true" />
          <span>{diagnosis.errorMessage || "墨墨数据不完整，仅供参考"}</span>
        </div>
      ) : null}

      {/* Single-line compact lexicon breakdown strip (omitted when backend does not return lexiconBreakdown) */}
      {lexiconSegments?.length ? (
        <div
          className="study-diag-lexicon-strip tabular-nums"
          data-diagnosis-lexicon-strip="true"
          role="region"
          aria-label="词表精准分轨"
        >
          <span className="study-diag-lexicon-title">词表精准分轨</span>
          <div className="study-diag-lexicon-segments">
            {lexiconSegments.map((seg, idx) => (
              <div
                key={seg.key}
                className={`study-diag-lexicon-seg${seg.key === "extended" ? " is-extended" : ""}`}
                data-lexicon-segment={seg.key}
              >
                {idx > 0 ? <span className="study-diag-lexicon-sep" aria-hidden="true" /> : null}
                <strong className="study-diag-lexicon-label">{seg.label}</strong>
                <span className="study-diag-lexicon-today">{seg.todayText}</span>
                {seg.cumulativeText ? (
                  <span className="study-diag-lexicon-cum">{seg.cumulativeText}</span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 4 High-density diagnosis blocks */}
      <div className="study-diagnosis-grid">
        {/* ① 真生词 vs 总词量概览 */}
        <article className="study-diag-card" data-diagnosis-block="summary">
          <header className="study-diag-card-head">
            <h3>真生词 vs 总词量</h3>
            {summary && !todayPlan ? (
              <span className="study-diag-sub tabular-nums">
                {summary.finished}/{summary.total} 词 · {summary.studyMinutes} 分钟
              </span>
            ) : null}
          </header>

          {summary ? (
            <>
              <div className="study-diag-kpi-row tabular-nums">
                <div className="study-diag-kpi is-emphasis">
                  <span className="study-diag-kpi-label">真生词</span>
                  <strong>{summary.trueNewCount}</strong>
                  <small>模糊+忘记</small>
                </div>
                <div className="study-diag-kpi">
                  <span className="study-diag-kpi-label">熟词率</span>
                  <strong>{formatMaimemoRatePercent(summary.knownRate)}</strong>
                  <small>太简单+认识</small>
                </div>
                <div className="study-diag-kpi">
                  <span className="study-diag-kpi-label">真生词密度</span>
                  <strong>{formatMaimemoRatePercent(summary.trueNewDensity)}</strong>
                  <small>已答占比</small>
                </div>
              </div>

              <div className="study-diag-split-bar" aria-hidden="true">
                <i
                  className="seg-known"
                  style={{ width: `${Math.round(summary.knownRate * 100)}%` }}
                />
                <i
                  className="seg-new"
                  style={{ width: `${Math.round(summary.trueNewDensity * 100)}%` }}
                />
              </div>

              <div className="study-diag-breakdown tabular-nums">
                <span>新词 {summary.newCount}</span>
                <span>复习 {summary.reviewCount}</span>
                <span>进行中 {summary.inProgressCount}</span>
                <span>未开始 {summary.unstartedCount}</span>
              </div>
            </>
          ) : (
            <p className="study-diag-empty">暂无词量汇总</p>
          )}
        </article>

        {/* ② 批次密度对比 */}
        <article className="study-diag-card" data-diagnosis-block="batches">
          <header className="study-diag-card-head">
            <h3>批次密度对比</h3>
            <span className="study-diag-sub tabular-nums">{diagnosis.batches.length} 批</span>
          </header>

          {diagnosis.batches.length > 0 ? (
            <ul className="study-diag-batch-list">
              {diagnosis.batches.map((batch, idx) => (
                <li key={`${batch.addedAt}-${idx}`} className="study-diag-batch-row tabular-nums">
                  <div className="study-diag-batch-top">
                    <span className="study-diag-batch-time">{formatStudySample(batch.addedAt).slice(-5)}</span>
                    <span className={`study-diag-kind-pill kind-${batch.kind}`}>
                      {formatMaimemoBatchKindLabel(batch.kind)}
                    </span>
                    <span className="study-diag-batch-count">
                      {batch.finished}/{batch.total} 词
                    </span>
                  </div>
                  <div className="study-diag-batch-metrics">
                    <span>熟词 {formatMaimemoRatePercent(batch.knownRate)}</span>
                    <span>生词密度 {formatMaimemoRatePercent(batch.trueNewDensity)}</span>
                    <span className="study-diag-batch-detail">
                      易{batch.wellFamiliar}/熟{batch.familiar}/糊{batch.vague}/忘{batch.forget}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="study-diag-empty">今日暂无分批记录</p>
          )}
        </article>

        {/* ③ 未来 3 天复习负载条与风险预警 */}
        <article className="study-diag-card" data-diagnosis-block="forecast">
          <header className="study-diag-card-head">
            <h3>未来 3 天复习负载</h3>
          </header>

          {forecast ? (
            <>
              <div className="study-diag-forecast-bars">
                {forecast.next3Days.map((day, idx) => {
                  const pct = Math.min(100, Math.round((day.due / maxForecastDue) * 100))
                  const barTone = day.due >= 250 ? "tone-alert" : day.due >= 150 ? "tone-watch" : "tone-safe"
                  return (
                    <div key={day.date} className="study-diag-forecast-row tabular-nums">
                      <span className="study-diag-day-label">
                        D+{idx + 1} · {day.date.slice(5)}
                      </span>
                      <div className="study-diag-bar-track" aria-hidden="true">
                        <i className={barTone} style={{ width: `${pct}%` }} />
                      </div>
                      <strong className={`study-diag-day-due ${barTone}`}>{day.due} 词</strong>
                    </div>
                  )
                })}
              </div>

              <div className="study-diag-forecast-foot tabular-nums">
                <span>近 3 天合计 <strong>{forecast.next3dTotal}</strong> 词</span>
                <span>未来 7 天 <strong>{forecast.next7dTotal}</strong> 词</span>
                <span>顽固词 <strong>{forecast.stickingCount}</strong></span>
              </div>
            </>
          ) : (
            <p className="study-diag-empty">暂无复习预测</p>
          )}
        </article>

        {/* ④ 同根词串记芯片 + 可执行控速建议 */}
        <article className="study-diag-card" data-diagnosis-block="clusters-recommendations">
          <header className="study-diag-card-head">
            <h3>同根词串记与控速建议</h3>
            {diagnosis.cognateClusters.length > 0 ? (
              <span className="study-diag-sub tabular-nums">
                {diagnosis.cognateClusters.length} 组词族
              </span>
            ) : null}
          </header>

          {diagnosis.cognateClusters.length > 0 ? (
            <div className="study-diag-clusters-wrap">
              <div className="study-diag-cluster-chips" role="group" aria-label="同根词串记词族">
                {diagnosis.cognateClusters.map((cluster, idx) => {
                  const isOpen = expandedClusterIdx === idx
                  return (
                    <button
                      key={cluster.join("-")}
                      type="button"
                      className={`study-diag-cluster-chip${isOpen ? " is-open" : ""}`}
                      aria-expanded={isOpen}
                      onClick={() => setExpandedClusterIdx((curr) => (curr === idx ? null : idx))}
                    >
                      <Link2 size={10} aria-hidden="true" />
                      <span>{cluster.join(" · ")}</span>
                      {isOpen ? <ChevronDown size={10} aria-hidden="true" /> : <ChevronRight size={10} aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>

              {expandedClusterIdx !== null && diagnosis.cognateClusters[expandedClusterIdx] ? (
                <div className="study-diag-cluster-detail" data-expanded-cluster="true">
                  <div className="study-diag-cluster-words">
                    {diagnosis.cognateClusters[expandedClusterIdx]!.map((word) => (
                      <span key={word} className="study-diag-word-tag">
                        {word}
                      </span>
                    ))}
                  </div>
                  <span className="study-diag-cluster-hint">
                    同词根归组（{diagnosis.cognateClusters[expandedClusterIdx]!.length} 词）· 同组对比核心考义
                  </span>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="study-diag-empty">当前薄弱词暂无可串记同根词族</p>
          )}

          {diagnosis.recommendations.length > 0 ? (
            <ul className="study-diag-rec-list">
              {diagnosis.recommendations.map((rec) => (
                <li key={rec.code} className={`study-diag-rec-item level-${rec.level}`}>
                  <span className="study-diag-rec-dot" aria-hidden="true" />
                  <div className="study-diag-rec-body">
                    <strong>
                      <Sparkles size={10} aria-hidden="true" />
                      {rec.title}
                    </strong>
                    <p>{rec.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </article>
      </div>
    </div>
  )
}
