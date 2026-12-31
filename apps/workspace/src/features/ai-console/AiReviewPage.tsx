"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react"
import { PersonaApiError } from "@/shared/api/personaApi"
import {
  CAPTURES_CHANGED_EVENT,
  captureSourceLabel,
  captureTypeLabel,
  formatCaptureTimestamp,
} from "@/features/captures/capturesApi"
import {
  formatMemoryValueForEdit,
  getMemoryOverview,
  MEMORY_OVERVIEW_CHANGED_EVENT,
  parseMemoryValueInput,
  QUICK_PROPOSAL_REASONS,
  reviewMemoryProposal,
  type MemoryOverviewCounts,
} from "@/features/memory/memoryApi"
import { MemoryOverviewStrip } from "@/features/memory/MemoryOverviewStrip"
import {
  archiveDailySummaryForDate,
  fetchDailyReview,
  formatDailyReviewStudyCarryoverLine,
  formatProposalDisplayValue,
  generateDailySummaryForDate,
  reviewDailyMemoryProposal,
  type DailyReviewData,
} from "@/features/review/dailyReviewApi"
import {
  formatStudyMinutes,
  STUDY_DATA_CHANGED_EVENT,
  studyStageLabel,
} from "@/features/study/studyApi"
import { shiftLocalDateKey, toLocalDateKey } from "@/features/workspace/dateUtils"
import { MEMORY_PROPOSALS_CHANGED_EVENT, type PendingMemoryProposal } from "@/features/workspace/followUpApi"
import { useLocalNow } from "@/features/workspace/useLocalNow"
import { LifeReview, LifeVideos, useLifeDay } from "@/features/life/LifeTodos"
import { LocalReview } from "@/features/life/LocalReview"
import { KnowledgeEntry } from "@/features/knowledge-library/KnowledgeLibrary"
import { RUNTIME_WORK_CHANGED_EVENT } from "@/features/workspace/runtimeWorkApi"

export function AiReviewPage() {
  const [todayKey, setTodayKey] = useState(() => toLocalDateKey(new Date()))
  const [selectedDate, setSelectedDate] = useState(() => toLocalDateKey(new Date()))
  const userPinnedDateRef = useRef(false)
  const studyDay = useLifeDay()
  const lifeDate = studyDay && (selectedDate === todayKey ? studyDay : selectedDate)

  useLocalNow((nextDateKey) => {
    setTodayKey(nextDateKey)
    if (!userPinnedDateRef.current) {
      setSelectedDate(nextDateKey)
    }
  })

  const [review, setReview] = useState<DailyReviewData | null>(null)
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState(false)

  const [generating, setGenerating] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [summaryNotice, setSummaryNotice] = useState("")
  const [summaryNoticeError, setSummaryNoticeError] = useState(false)
  const [eventCount, setEventCount] = useState<number | null>(null)

  const [proposalReasons, setProposalReasons] = useState<Record<string, string>>({})
  const [proposalEdits, setProposalEdits] = useState<Record<string, { open: boolean; key: string; valueText: string }>>({})
  const [proposalErrors, setProposalErrors] = useState<Record<string, string>>({})
  const [reviewingProposalId, setReviewingProposalId] = useState<string | null>(null)
  const [proposalBanner, setProposalBanner] = useState("")

  const [overviewCounts, setOverviewCounts] = useState<MemoryOverviewCounts | null>(null)
  const [overviewDegraded, setOverviewDegraded] = useState(false)
  const [overviewLoading, setOverviewLoading] = useState(true)

  const requestSeqRef = useRef(0)

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true)
    try {
      const next = await getMemoryOverview()
      setOverviewCounts(next.counts)
      setOverviewDegraded(next.degraded)
    } catch {
      setOverviewCounts(null)
    } finally {
      setOverviewLoading(false)
    }
  }, [])

  const loadReview = useCallback(async (targetDate: string) => {
    const seq = ++requestSeqRef.current
    setLoading(true)
    try {
      const next = await fetchDailyReview(targetDate, { limit: 50, lifeDate })
      if (seq !== requestSeqRef.current) return
      setReview(next)
      setUnavailable(false)
    } catch {
      if (seq !== requestSeqRef.current) return
      setReview(null)
      setUnavailable(true)
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false)
      }
    }
  }, [lifeDate])

  useEffect(() => {
    setSummaryNotice("")
    setSummaryNoticeError(false)
    setEventCount(null)
    setProposalBanner("")
    void loadReview(selectedDate)
    void loadOverview()
  }, [selectedDate, loadReview, loadOverview])

  useEffect(() => {
    const onExternalRefresh = () => {
      void loadReview(selectedDate)
      void loadOverview()
    }
    window.addEventListener(CAPTURES_CHANGED_EVENT, onExternalRefresh)
    window.addEventListener(MEMORY_PROPOSALS_CHANGED_EVENT, onExternalRefresh)
    window.addEventListener(MEMORY_OVERVIEW_CHANGED_EVENT, onExternalRefresh)
    window.addEventListener(STUDY_DATA_CHANGED_EVENT, onExternalRefresh)
    window.addEventListener(RUNTIME_WORK_CHANGED_EVENT, onExternalRefresh)
    return () => {
      window.removeEventListener(CAPTURES_CHANGED_EVENT, onExternalRefresh)
      window.removeEventListener(MEMORY_PROPOSALS_CHANGED_EVENT, onExternalRefresh)
      window.removeEventListener(MEMORY_OVERVIEW_CHANGED_EVENT, onExternalRefresh)
      window.removeEventListener(STUDY_DATA_CHANGED_EVENT, onExternalRefresh)
      window.removeEventListener(RUNTIME_WORK_CHANGED_EVENT, onExternalRefresh)
    }
  }, [selectedDate, loadReview, loadOverview])

  function selectDate(nextDate: string, pinned: boolean) {
    if (!nextDate) return
    userPinnedDateRef.current = pinned
    setSelectedDate(nextDate)
  }

  function stepDate(delta: number) {
    const nextDate = shiftLocalDateKey(selectedDate, delta)
    selectDate(nextDate, nextDate !== todayKey)
  }

  function jumpToToday() {
    selectDate(todayKey, false)
  }

  async function handleGenerateSummary() {
    if (!selectedDate || generating) return
    setGenerating(true)
    setSummaryNotice("")
    setSummaryNoticeError(false)
    try {
      const result = await generateDailySummaryForDate(selectedDate)
      setEventCount(result.eventCount)
      setReview((current) => (current ? { ...current, dailySummary: result.note } : current))
      setSummaryNotice(`已生成 ${selectedDate} 总结`)
      await loadReview(selectedDate)
    } catch {
      setSummaryNoticeError(true)
      setSummaryNotice("每日总结生成失败，请确认 Persona API 在线。")
    } finally {
      setGenerating(false)
    }
  }

  async function handleArchiveSummary() {
    const summary = review?.dailySummary
    if (!summary || archiving) return
    setArchiving(true)
    setSummaryNotice("")
    setSummaryNoticeError(false)
    try {
      const result = await archiveDailySummaryForDate(summary.date)
      setReview((current) => (current ? { ...current, dailySummary: result.note } : current))
      setSummaryNotice(
        `已归档到 ${result.relativePath || summary.date}${result.status === "unchanged" ? "（无变化）" : ""}`,
      )
    } catch (cause) {
      setSummaryNoticeError(true)
      setSummaryNotice(
        cause instanceof PersonaApiError && cause.status === 409
          ? "目标文件存在非受管内容，未覆盖。"
          : cause instanceof PersonaApiError && cause.status === 503
            ? "Obsidian vault 当前不可用。"
            : cause instanceof PersonaApiError && cause.status === 404
              ? "该总结已不存在，请刷新。"
              : "归档失败，请确认 API 在线。",
      )
    } finally {
      setArchiving(false)
    }
  }

  async function handleReviewProposal(proposal: PendingMemoryProposal, decision: "accept" | "reject") {
    if (reviewingProposalId) return
    setProposalBanner("")
    const reason = (proposalReasons[proposal.id] ?? "").trim()
    const editDraft = proposalEdits[proposal.id]
    const origValueEdit = formatMemoryValueForEdit(proposal.proposed_value)
    const editedKey = editDraft?.open ? editDraft.key.trim() : proposal.proposal_key
    const hasKeyChange = Boolean(editDraft?.open && editedKey && editedKey !== proposal.proposal_key)
    const hasValueChange = Boolean(editDraft?.open && editDraft.valueText.trim() !== origValueEdit.trim())

    let revisedValue: unknown
    if (decision === "accept" && editDraft?.open) {
      if (!editedKey) {
        setProposalErrors((current) => ({ ...current, [proposal.id]: "画像键名不能为空。" }))
        return
      }
      if (hasValueChange) {
        const parsed = parseMemoryValueInput(editDraft.valueText)
        if (parsed === "" || (Array.isArray(parsed) && parsed.length === 0)) {
          setProposalErrors((current) => ({ ...current, [proposal.id]: "拟写入值不能为空。" }))
          return
        }
        revisedValue = parsed
      }
    }

    setReviewingProposalId(proposal.id)
    setProposalErrors((current) => ({ ...current, [proposal.id]: "" }))
    try {
      if (decision === "accept" && (hasKeyChange || hasValueChange)) {
        await reviewMemoryProposal(proposal.id, {
          decision: "accept",
          ...(reason ? { reason } : {}),
          ...(hasKeyChange ? { key: editedKey } : {}),
          ...(hasValueChange ? { proposedValue: revisedValue } : {}),
        })
      } else {
        await reviewDailyMemoryProposal(proposal.id, decision, reason || undefined)
      }
      setProposalBanner(decision === "accept" ? "已接受提案并写入画像。" : "已拒绝提案。")
    } catch (cause) {
      if (!(cause instanceof PersonaApiError) || (cause.status !== 409 && cause.status !== 404)) {
        setProposalErrors((current) => ({ ...current, [proposal.id]: "审核失败，请确认服务在线后重试。" }))
        setReviewingProposalId(null)
        return
      }
      setProposalBanner("该提案已被审核或移除。")
    }

    setProposalReasons((current) => {
      const next = { ...current }
      delete next[proposal.id]
      return next
    })
    setProposalEdits((current) => {
      const next = { ...current }
      delete next[proposal.id]
      return next
    })
    setReview((current) => {
      if (!current) return current
      const remaining = current.pendingProposals.items.filter((item) => item.id !== proposal.id)
      return {
        ...current,
        pendingProposals: {
          ...current.pendingProposals,
          items: remaining,
          total: Math.max(remaining.length, current.pendingProposals.total - 1),
        },
      }
    })
    try {
      await Promise.all([loadReview(selectedDate), loadOverview()])
    } finally {
      setReviewingProposalId(null)
    }
  }

  const captures = review?.captures.items ?? []
  const capturesTotal = review?.captures.total ?? 0
  const summary = review?.dailySummary ?? null
  const proposals = review?.pendingProposals.items ?? []
  const proposalsTotal = review?.pendingProposals.total ?? 0
  const studySummary = review?.studySummary ?? null
  const studyCarryoverLine = formatDailyReviewStudyCarryoverLine(studySummary?.carryover)
  const showStudySummary = Boolean(
    studySummary
      && (studySummary.scheduledBlocks > 0
        || studySummary.doneBlocks > 0
        || studySummary.doneMinutes > 0
        || studySummary.bySubject.length > 0
        || Boolean(studyCarryoverLine)),
  )

  const sourceBreakdown = useMemo(() => {
    let telegram = 0
    let web = 0
    for (const item of captures) {
      if (item.source === "telegram") telegram += 1
      else web += 1
    }
    return { telegram, web }
  }, [captures])

  const summaryTopics = useMemo(
    () => (summary ? Object.entries(summary.topicDistribution).sort((a, b) => b[1] - a[1]) : []),
    [summary],
  )

  const isToday = selectedDate === todayKey

  return (
    <div
      className={`ai-page ai-review-page review-workspace${showStudySummary ? " has-study-summary" : ""}`}
      data-review-degraded={review?.degraded ? "true" : "false"}
    >
      <header className="review-control-bar">
        <div className="review-title-group">
          <h1>晚间复盘</h1>
          <span className="review-stat-summary" aria-label="当日复盘统计">
            {unavailable
              ? "API 未连接"
              : `随手记 ${capturesTotal} · 总结 ${summary ? "已生成" : "未生成"} · 待审提案 ${proposalsTotal}`}
          </span>
          {review?.degraded ? (
            <span className="review-degraded-pill" title="后端 /api/reviews/daily 尚未启用，已自动聚合现有接口">
              兼容聚合
            </span>
          ) : null}
        </div>

        <div className="review-date-controls" role="group" aria-label="复盘日期切换">
          <button
            type="button"
            className="review-icon-btn"
            aria-label="前一天"
            title="前一天"
            onClick={() => stepDate(-1)}
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <input
            type="date"
            className="review-date-input"
            value={selectedDate}
            aria-label="选择复盘日期"
            onChange={(event) => selectDate(event.target.value, event.target.value !== todayKey)}
          />
          <button
            type="button"
            className="review-icon-btn"
            aria-label="后一天"
            title="后一天"
            onClick={() => stepDate(1)}
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`compact-button${isToday ? " active" : ""}`}
            disabled={isToday}
            onClick={jumpToToday}
          >
            今天
          </button>
          <button
            type="button"
            className="review-icon-btn"
            aria-label="刷新当日复盘"
            title="刷新"
            disabled={loading}
            onClick={() => {
              void loadReview(selectedDate)
              void loadOverview()
            }}
          >
            <RefreshCw size={13} aria-hidden="true" />
          </button>
        </div>
      </header>

      <MemoryOverviewStrip
        counts={overviewCounts}
        loading={overviewLoading}
        degraded={overviewDegraded}
      />

      {showStudySummary && studySummary ? (
        <section className="review-study-strip" aria-label="当日考研复盘摘要">
          <div className="review-study-main tabular-nums">
            <Link href="/study" className="review-study-title">28 考研</Link>
            <span className="review-study-pill">
              {studyStageLabel(studySummary.stage)}
            </span>
            <span className="review-study-meta">
              {studySummary.daysUntilExam >= 0
                ? `距初试 ${studySummary.daysUntilExam} 天`
                : `已过初试 ${Math.abs(studySummary.daysUntilExam)} 天`}
            </span>
            <span className="review-study-metric">
              完成 <strong>{studySummary.doneBlocks}/{studySummary.scheduledBlocks}</strong> 块
            </span>
            <span className="review-study-metric">
              投入 <strong>{studySummary.doneMinutes}/{studySummary.targetMinutes}</strong> 分钟
            </span>
          </div>
          {studySummary.bySubject.length > 0 ? (
            <div className="review-study-subjects tabular-nums">
              {studySummary.bySubject.map((sub) => (
                <span key={sub.subjectId} className="review-study-subject-chip">
                  <strong>{sub.name}</strong>
                  <span>{sub.doneBlocks}/{sub.scheduledBlocks}块</span>
                  <small>{formatStudyMinutes(sub.doneMinutes)}</small>
                </span>
              ))}
            </div>
          ) : null}
          {studyCarryoverLine ? (
            <div className="review-study-carryover tabular-nums" data-review-study-carryover="true">
              {studyCarryoverLine}
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="review-columns">
        {/* Column 1: Captures */}
        <section className="today-card review-column" aria-label="当日随手记">
          <header className="today-card-head">
            <div className="today-card-title">
              <h2>当日随手记</h2>
              <span className="today-count-pill">{capturesTotal}</span>
            </div>
            {captures.length > 0 ? (
              <span className="today-card-sub">
                Telegram {sourceBreakdown.telegram} · Web {sourceBreakdown.web}
              </span>
            ) : null}
          </header>

          <div className="review-card-scroll">
            {loading && !review ? (
              <p className="today-empty">加载中…</p>
            ) : unavailable ? (
              <p className="today-empty">API 未连接</p>
            ) : captures.length > 0 ? (
              <ul className="review-capture-list">
                {captures.map((item) => (
                  <li key={item.id} className="review-capture-item">
                    <div className="review-capture-meta">
                      <span className={`today-capture-source ${item.source}`}>
                        {captureSourceLabel(item.source, true)}
                      </span>
                      <span className="today-capture-type">{captureTypeLabel(item.type)}</span>
                      <time>{formatCaptureTimestamp(item.timestamp || item.createdAt, selectedDate)}</time>
                    </div>
                    <p>{item.text}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="today-empty">暂无随手记</p>
            )}
          </div>
        </section>

        {/* Column 2: Daily Summary */}
        <section className="today-card review-column" aria-label="每日总结">
          <header className="today-card-head">
            <div className="today-card-title">
              <h2>每日总结</h2>
              <span className="today-count-pill">
                {summary ? (summary.archivedAt ? "已归档" : "已生成") : "未生成"}
              </span>
              {eventCount !== null ? <span className="today-card-sub">{eventCount} 事件</span> : null}
            </div>
            <div className="review-summary-actions">
              <button
                type="button"
                className="compact-button active"
                disabled={generating || unavailable}
                onClick={() => void handleGenerateSummary()}
              >
                <Sparkles size={12} aria-hidden="true" />
                {generating ? "生成中" : summary ? "重新生成" : "生成"}
              </button>
              {summary ? (
                <button
                  type="button"
                  className="compact-button"
                  disabled={archiving}
                  onClick={() => void handleArchiveSummary()}
                >
                  <Archive size={12} aria-hidden="true" />
                  {archiving ? "归档中" : summary.archivedAt ? "更新归档" : "归档"}
                </button>
              ) : null}
            </div>
          </header>

          {summaryNotice ? (
            <p
              className={`review-inline-alert${summaryNoticeError ? " error" : ""}`}
              role={summaryNoticeError ? "alert" : "status"}
            >
              {summaryNotice}
            </p>
          ) : null}

          <div className="review-card-scroll review-summary-scroll" aria-live="polite">
            {lifeDate && <KnowledgeEntry date={lifeDate} />}
            {lifeDate && <LocalReview studyDate={lifeDate} />}
            {!unavailable && studyDay && lifeDate && <LifeReview review={review?.life} date={lifeDate} today={studyDay} />}
            {lifeDate && <LifeVideos reviewDate={lifeDate} />}
            {loading && !review ? (
              <p className="today-empty">加载中…</p>
            ) : unavailable ? (
              <p className="today-empty">API 未连接</p>
            ) : summary ? (
              <div className="review-summary-content">
                <div className="review-summary-meta">
                  <span>{summary.date}</span>
                  {summary.updatedAt ? <span>更新于 {formatReviewTimestamp(summary.updatedAt)}</span> : null}
                  {summary.archivedAt ? <span>归档于 {formatReviewTimestamp(summary.archivedAt)}</span> : null}
                </div>
                <p className="review-summary-text">{summary.summary}</p>
                {summary.highlights.length > 0 ? (
                  <div className="review-summary-block">
                    <h3>重点</h3>
                    <ul>
                      {summary.highlights.map((highlight, idx) => (
                        <li key={`${summary.id}-hl-${idx}`}>{highlight}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {summaryTopics.length > 0 ? (
                  <div className="review-summary-block">
                    <h3>主题分布</h3>
                    <div className="daily-note-topics">
                      {summaryTopics.map(([topic, count]) => (
                        <span key={topic}>{topic} {count}</span>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="today-empty">暂无总结</p>
            )}
          </div>
        </section>

        {/* Column 3: Pending Memory Proposals */}
        <section className="today-card review-column" aria-label="当日待审记忆提案">
          <header className="today-card-head">
            <div className="today-card-title">
              <h2>待审记忆提案</h2>
              <span className="today-count-pill">{proposalsTotal}</span>
            </div>
            <Link href="/ai/memory" className="text-button">
              记忆库<ChevronRight size={12} aria-hidden="true" />
            </Link>
          </header>

          {proposalBanner ? (
            <p className="review-inline-alert" role="status">{proposalBanner}</p>
          ) : null}

          <div className="review-card-scroll">
            {loading && !review ? (
              <p className="today-empty">加载中…</p>
            ) : unavailable ? (
              <p className="today-empty">API 未连接</p>
            ) : proposals.length > 0 ? (
              <ul className="review-proposal-list">
                {proposals.map((proposal) => {
                  const isBusy = reviewingProposalId !== null
                  const isCurrent = reviewingProposalId === proposal.id
                  const errorMsg = proposalErrors[proposal.id] ?? ""
                  return (
                    <li key={proposal.id} className="review-proposal-card" data-proposal-id={proposal.id}>
                      <div className="review-proposal-head">
                        <strong title={proposal.proposal_key}>{proposal.proposal_key}</strong>
                        <span className="review-proposal-conf">
                          {Math.round(proposal.confidence * 100)}%
                        </span>
                        <button
                          type="button"
                          className="memory-v2-quick-pill"
                          disabled={isBusy}
                          onClick={() => setProposalEdits((current) => {
                            const existing = current[proposal.id]
                            if (existing?.open) {
                              return { ...current, [proposal.id]: { ...existing, open: false } }
                            }
                            return {
                              ...current,
                              [proposal.id]: {
                                open: true,
                                key: existing?.key ?? proposal.proposal_key,
                                valueText: existing?.valueText ?? formatMemoryValueForEdit(proposal.proposed_value),
                              },
                            }
                          })}
                        >
                          <Pencil size={10} aria-hidden="true" />
                          <span>{proposalEdits[proposal.id]?.open ? "收起修改" : "审前修改"}</span>
                        </button>
                        {proposal.created_at ? (
                          <time>{formatCaptureTimestamp(proposal.created_at, selectedDate)}</time>
                        ) : null}
                      </div>
                      {proposalEdits[proposal.id]?.open ? (
                        <div className="memory-v2-proposal-edit-grid review-proposal-edit-grid">
                          <label>
                            <span>键名</span>
                            <input
                              value={proposalEdits[proposal.id]?.key ?? proposal.proposal_key}
                              aria-label={`修改提案 ${proposal.id} 键名`}
                              disabled={isBusy}
                              onChange={(event) => setProposalEdits((current) => ({
                                ...current,
                                [proposal.id]: {
                                  open: true,
                                  key: event.target.value,
                                  valueText: current[proposal.id]?.valueText ?? formatMemoryValueForEdit(proposal.proposed_value),
                                },
                              }))}
                            />
                          </label>
                          <label>
                            <span>拟写入值</span>
                            <input
                              value={proposalEdits[proposal.id]?.valueText ?? formatMemoryValueForEdit(proposal.proposed_value)}
                              aria-label={`修改提案 ${proposal.id} 拟写入值`}
                              disabled={isBusy}
                              onChange={(event) => setProposalEdits((current) => ({
                                ...current,
                                [proposal.id]: {
                                  open: true,
                                  key: current[proposal.id]?.key ?? proposal.proposal_key,
                                  valueText: event.target.value,
                                },
                              }))}
                            />
                          </label>
                        </div>
                      ) : (
                        <p className="review-proposal-value" title={proposal.proposed_value}>
                          {formatProposalDisplayValue(proposal.proposed_value)}
                        </p>
                      )}
                      {proposal.source_text?.trim() ? (
                        <p className="review-proposal-source" title={proposal.source_text}>
                          来源：{proposal.source_text.trim()}
                        </p>
                      ) : null}
                      <div className="review-proposal-form">
                        <div className="memory-v2-quick-pills review-quick-pills" role="group" aria-label="快捷原因">
                          {QUICK_PROPOSAL_REASONS.map((preset) => {
                            const active = (proposalReasons[proposal.id] ?? "") === preset
                            return (
                              <button
                                key={preset}
                                type="button"
                                className={`memory-v2-quick-pill${active ? " active" : ""}`}
                                disabled={isBusy}
                                onClick={() => {
                                  setProposalReasons((current) => ({
                                    ...current,
                                    [proposal.id]: active ? "" : preset,
                                  }))
                                  if (errorMsg) setProposalErrors((current) => ({ ...current, [proposal.id]: "" }))
                                }}
                              >
                                {preset}
                              </button>
                            )
                          })}
                        </div>
                        <input
                          type="text"
                          value={proposalReasons[proposal.id] ?? ""}
                          placeholder="审核原因（可选）"
                          aria-label={`提案 ${proposal.proposal_key} 审核原因`}
                          aria-invalid={Boolean(errorMsg)}
                          disabled={isBusy}
                          onChange={(event) => {
                            setProposalReasons((current) => ({ ...current, [proposal.id]: event.target.value }))
                            if (errorMsg) setProposalErrors((current) => ({ ...current, [proposal.id]: "" }))
                          }}
                        />
                        <div className="review-proposal-actions">
                          <button
                            type="button"
                            className="chat-action-btn confirm"
                            disabled={isBusy}
                            onClick={() => void handleReviewProposal(proposal, "accept")}
                          >
                            <Check size={11} aria-hidden="true" />
                            {isCurrent ? "提交中" : "接受"}
                          </button>
                          <button
                            type="button"
                            className="review-reject-btn"
                            disabled={isBusy}
                            onClick={() => void handleReviewProposal(proposal, "reject")}
                          >
                            <X size={11} aria-hidden="true" />
                            拒绝
                          </button>
                        </div>
                      </div>
                      {errorMsg ? (
                        <p className="review-proposal-error" role="alert">{errorMsg}</p>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="today-empty">暂无待审提案</p>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

function formatReviewTimestamp(value: string): string {
  const normalized = value.includes("T") || value.endsWith("Z")
    ? value
    : `${value.replace(" ", "T")}Z`
  const parsed = new Date(normalized)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed)
}
