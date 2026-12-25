"use client"

import { useState, type ReactNode } from "react"
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react"
import {
  formatMaimemoCarryoverHint,
  getMaimemoReferenceRhythm,
  resolveMaimemoDisplay,
  type MaimemoCarryoverSummary,
  type MaimemoProgressResponse,
} from "./studyApi"

export interface MaimemoProgressStripProps {
  data: MaimemoProgressResponse | null
  carryover?: MaimemoCarryoverSummary | null
  date?: string
  loading: boolean
  refreshing: boolean
  onRefresh: () => void
  variant: "rail" | "study"
  extraActions?: ReactNode
  children?: ReactNode
}

/**
 * Compact read-only MaiMemo vocabulary progress indicator following Plan B warm-sage styling.
 * Never renders "0/0" for unconfigured/error states, handles cold-start carryover-only payloads
 * safely, and keeps reference rhythm strictly read-only (zero DB writes, collapsed by default).
 */
export function MaimemoProgressStrip({
  data,
  carryover,
  date,
  loading,
  refreshing,
  onRefresh,
  variant,
  extraActions,
  children,
}: MaimemoProgressStripProps) {
  const [rhythmOpen, setRhythmOpen] = useState(false)
  const display = resolveMaimemoDisplay(data, { loading })
  const effectiveCarryover = data?.carryover ?? carryover ?? null
  const carryoverHint = formatMaimemoCarryoverHint(effectiveCarryover)
  const rhythm = getMaimemoReferenceRhythm(date)

  if (variant === "rail") {
    return (
      <div
        className={`today-maimemo-strip mode-${display.mode}`}
        data-maimemo-mode={display.mode}
        aria-label="墨墨背单词进度"
      >
        <div className="today-maimemo-top">
          <div className="today-maimemo-main">
            <span className="today-maimemo-headline tabular-nums" title={display.headline}>
              {display.headline}
            </span>
            {display.badge ? (
              <span className={`today-maimemo-badge mode-${display.mode}`}>{display.badge}</span>
            ) : null}
          </div>
          <div className="today-maimemo-controls">
            <button
              type="button"
              className={`today-maimemo-rhythm-btn${rhythmOpen ? " is-open" : ""}`}
              aria-expanded={rhythmOpen}
              title={rhythm.label}
              onClick={() => setRhythmOpen((current) => !current)}
            >
              <span>参考节奏</span>
              {rhythmOpen ? <ChevronDown size={9.5} aria-hidden="true" /> : <ChevronRight size={9.5} aria-hidden="true" />}
            </button>
            {display.showRetry ? (
              <button
                type="button"
                className="today-maimemo-retry-btn"
                disabled={refreshing}
                onClick={onRefresh}
              >
                {refreshing ? "重试中" : "重试"}
              </button>
            ) : (
              <button
                type="button"
                className="today-maimemo-refresh-btn"
                aria-label="刷新墨墨进度"
                title={display.fetchedTimeLabel ? `刷新墨墨进度（${display.fetchedTimeLabel}）` : "刷新墨墨进度"}
                disabled={refreshing}
                onClick={onRefresh}
              >
                <RefreshCw size={10.5} className={refreshing ? "spinning" : undefined} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {display.percent !== null ? (
          <div className="today-maimemo-bar-track" aria-hidden="true">
            <i style={{ width: `${display.percent}%` }} />
          </div>
        ) : null}

        {carryoverHint ? (
          <p
            className="today-maimemo-carryover tabular-nums"
            data-maimemo-carryover="true"
            title={carryoverHint.title}
          >
            {carryoverHint.primary}
            {carryoverHint.recentNote ? ` · ${carryoverHint.recentNote}` : ""}
          </p>
        ) : null}

        {display.mode === "stale" && (display.fetchedTimeLabel || display.detail) ? (
          <p className="today-maimemo-note tabular-nums" title={[display.fetchedTimeLabel, display.detail].filter(Boolean).join(" · ")}>
            {[display.fetchedTimeLabel, display.detail].filter(Boolean).join(" · ")}
          </p>
        ) : null}

        {rhythmOpen ? (
          <p
            className="today-maimemo-rhythm-text"
            data-maimemo-rhythm={rhythm.isSunday ? "sunday" : "weekday"}
          >
            {rhythm.text}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <section
      className={`study-maimemo-card mode-${display.mode}`}
      data-maimemo-mode={display.mode}
      aria-label="墨墨背单词实时进度"
    >
      <div className="study-maimemo-main-row">
        <div className="study-maimemo-left">
          <span className="study-maimemo-dot" aria-hidden="true" />
          <strong className="study-maimemo-headline tabular-nums">{display.headline}</strong>
          {display.badge ? (
            <span className={`study-maimemo-badge mode-${display.mode}`}>{display.badge}</span>
          ) : null}
          {carryoverHint ? (
            <span
              className="study-maimemo-carryover-pill tabular-nums"
              data-maimemo-carryover="true"
              title={carryoverHint.title}
            >
              {carryoverHint.primary}
              {carryoverHint.recentNote ? ` · ${carryoverHint.recentNote}` : ""}
            </span>
          ) : null}
          {display.mode === "stale" && display.fetchedTimeLabel ? (
            <span className="study-maimemo-meta tabular-nums">{display.fetchedTimeLabel}</span>
          ) : null}
          {display.mode === "stale" && display.detail ? (
            <span className="study-maimemo-meta" title={display.detail}>{display.detail}</span>
          ) : null}
        </div>

        <div className="study-maimemo-right">
          {display.percent !== null ? (
            <div className="study-maimemo-progress-wrap">
              <div className="study-maimemo-bar-track" aria-hidden="true">
                <i style={{ width: `${display.percent}%` }} />
              </div>
              {display.remainingWords !== null ? (
                <span className="study-maimemo-rem tabular-nums">剩 {display.remainingWords} 词</span>
              ) : null}
            </div>
          ) : null}

          <button
            type="button"
            className={`study-maimemo-rhythm-btn${rhythmOpen ? " is-open" : ""}`}
            aria-expanded={rhythmOpen}
            title={rhythm.label}
            onClick={() => setRhythmOpen((current) => !current)}
          >
            <span>参考节奏</span>
            {rhythmOpen ? <ChevronDown size={11} aria-hidden="true" /> : <ChevronRight size={11} aria-hidden="true" />}
          </button>

          {extraActions}

          <button
            type="button"
            className="study-maimemo-action-btn"
            aria-label={display.showRetry ? "重试获取墨墨进度" : "刷新墨墨进度"}
            disabled={refreshing}
            onClick={onRefresh}
          >
            <RefreshCw size={11} className={refreshing ? "spinning" : undefined} aria-hidden="true" />
            <span>{refreshing ? "同步中" : display.showRetry ? "重试" : "刷新"}</span>
          </button>
        </div>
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

      {children}
    </section>
  )
}
