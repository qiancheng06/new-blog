"use client"

import { useCallback, useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import { ChevronDown, ChevronRight } from "lucide-react"
import { listPendingMemoryProposals, MEMORY_PROPOSALS_CHANGED_EVENT, type PendingMemoryProposal } from "./followUpApi"
import { RUNTIME_WORK_CHANGED_EVENT, type RuntimeTodo } from "./runtimeWorkApi"

interface TodayFollowUpCardProps {
  waitingTodos: RuntimeTodo[]
  runtimeLoading: boolean
  refreshTick: number
  /** Reserved Sprint 2 slot for read-only Orca follow-up summary without changing card geometry. */
  extraSlot?: ReactNode
  /** Optional item count contributed by `extraSlot` to keep the card badge accurate. */
  extraCount?: number
  collapsible?: boolean
  collapsed?: boolean
  onToggleCollapse?: () => void
  headerPrefix?: ReactNode
  headerExtra?: ReactNode
}

export function TodayFollowUpCard({
  waitingTodos,
  runtimeLoading,
  refreshTick,
  extraSlot,
  extraCount = 0,
  collapsible = false,
  collapsed = false,
  onToggleCollapse,
  headerPrefix,
  headerExtra,
}: TodayFollowUpCardProps) {
  const [proposals, setProposals] = useState<PendingMemoryProposal[]>([])
  const [proposalsLoading, setProposalsLoading] = useState(true)
  const [proposalsUnavailable, setProposalsUnavailable] = useState(false)

  const loadProposals = useCallback(async () => {
    setProposalsLoading(true)
    try {
      const next = await listPendingMemoryProposals(20)
      setProposals(next)
      setProposalsUnavailable(false)
    } catch {
      setProposals([])
      setProposalsUnavailable(true)
    } finally {
      setProposalsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadProposals()
  }, [loadProposals, refreshTick])

  useEffect(() => {
    const onChanged = () => {
      void loadProposals()
    }
    window.addEventListener(MEMORY_PROPOSALS_CHANGED_EVENT, onChanged)
    window.addEventListener(RUNTIME_WORK_CHANGED_EVENT, onChanged)
    return () => {
      window.removeEventListener(MEMORY_PROPOSALS_CHANGED_EVENT, onChanged)
      window.removeEventListener(RUNTIME_WORK_CHANGED_EVENT, onChanged)
    }
  }, [loadProposals])

  const totalCount = waitingTodos.length + proposals.length + (extraSlot ? Math.max(0, extraCount) : 0)
  const isCompactEmpty =
    !runtimeLoading
    && !proposalsLoading
    && !proposalsUnavailable
    && waitingTodos.length === 0
    && proposals.length === 0
    && !extraSlot

  return (
    <article
      className={`today-card today-followup-card${collapsed ? " is-collapsed" : ""}${isCompactEmpty ? " is-empty" : ""}`}
      data-followup-empty={isCompactEmpty ? "true" : "false"}
      aria-label="待跟进"
    >
      <header className="today-card-head">
        <div className="today-card-title">
          {headerPrefix}
          {collapsible ? (
            <button
              type="button"
              className="today-collapse-trigger"
              aria-expanded={!collapsed}
              onClick={onToggleCollapse}
            >
              {collapsed ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
              <h2>待跟进</h2>
            </button>
          ) : (
            <h2>待跟进</h2>
          )}
          <span className="today-count-pill">{totalCount}</span>
        </div>
        <div className="daily-note-head-actions">
          {headerExtra}
          <Link href="/plan?tab=waiting" className="text-button">
            等待队列<ChevronRight size={12} aria-hidden="true" />
          </Link>
        </div>
      </header>

      {!collapsed ? (
        isCompactEmpty ? (
          <div className="today-followup-compact-empty">
            <p className="today-empty-inline">暂无等待中任务与待审提案</p>
            <Link href="/ai/memory" className="text-button">
              记忆审核<ChevronRight size={11} aria-hidden="true" />
            </Link>
          </div>
        ) : (
        <div className={`today-card-scroll today-followup-body${extraSlot ? " has-extension" : ""}`}>
          <section className="today-followup-section" aria-label="等待中任务">
            <div className="today-followup-subhead">
              <div className="today-followup-subtitle">
                <span>等待中任务</span>
                <span className="today-count-pill">{waitingTodos.length}</span>
              </div>
              <Link href="/plan?tab=waiting" className="text-button">查看<ChevronRight size={12} /></Link>
            </div>
            {waitingTodos.length > 0 ? (
              <ul className="today-followup-list">
                {waitingTodos.slice(0, 12).map((todo) => (
                  <li key={todo.id}>
                    <Link href="/plan?tab=waiting" className="today-followup-row" title={todo.title}>
                      <strong>{todo.title}</strong>
                      <small>{todo.state_reason?.trim() || "等待外部反馈"}</small>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="today-empty-inline">
                {runtimeLoading ? "同步中…" : "暂无等待中任务"}
              </p>
            )}
          </section>

          <section className="today-followup-section" aria-label="待审记忆提案">
            <div className="today-followup-subhead">
              <div className="today-followup-subtitle">
                <span>待审记忆提案</span>
                <span className="today-count-pill">
                  {proposalsUnavailable ? "离线" : proposals.length}
                </span>
              </div>
              <Link href="/ai/memory" className="text-button">审核<ChevronRight size={12} /></Link>
            </div>
            {proposals.length > 0 ? (
              <ul className="today-followup-list">
                {proposals.slice(0, 10).map((proposal) => (
                  <li key={proposal.id}>
                    <Link
                      href="/ai/memory"
                      className="today-followup-row"
                      title={`${proposal.proposal_key}：${proposal.proposed_value}`}
                    >
                      <strong>{proposal.proposal_key}</strong>
                      <small>{proposal.proposed_value}</small>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="today-empty-inline">
                {proposalsLoading
                  ? "加载中…"
                  : proposalsUnavailable
                    ? "API 未连接"
                    : "暂无待审提案"}
              </p>
            )}
          </section>

          {extraSlot ? (
            <div className="today-followup-section today-followup-extension" data-followup-slot="extension">
              {extraSlot}
            </div>
          ) : null}
        </div>
        )
      ) : null}
    </article>
  )
}
