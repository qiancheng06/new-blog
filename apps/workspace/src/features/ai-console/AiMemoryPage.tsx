"use client"

import { BrainCircuit, ClipboardCheck, Database, History, RefreshCw, Search, Tag } from "lucide-react"
import { useEffect, useMemo, useState, type KeyboardEvent } from "react"
import { getPersonaJson, postPersonaJson } from "@/shared/api/personaApi"

type MemoryTab = "topics" | "profile" | "timeline" | "proposals"

interface MemoryProposal {
  id: string
  proposal_type: string
  proposal_key: string
  proposed_value: string
  confidence: number
  source_event_id: string
  source_text: string | null
  created_at: string
}

interface MemoryOverview {
  stats: { topics: number; profile: number; timelineEvents: number }
  topics: Array<{ id: string; name: string; summary: string; message_count: number; state: string; last_active_at: string }>
  profile: Array<{ id: string; key: string; value: string; state: string; updated_at: string }>
  timelineEvents: Array<{ id: string; date: string; type: string; summary: string; created_at: string }>
}

const emptyMemory: MemoryOverview = {
  stats: { topics: 0, profile: 0, timelineEvents: 0 },
  topics: [],
  profile: [],
  timelineEvents: [],
}

export function AiMemoryPage() {
  const [memory, setMemory] = useState<MemoryOverview>(emptyMemory)
  const [tab, setTab] = useState<MemoryTab>("topics")
  const [query, setQuery] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [proposals, setProposals] = useState<MemoryProposal[]>([])
  const [proposalsLoading, setProposalsLoading] = useState(true)
  const [proposalsLoadingMore, setProposalsLoadingMore] = useState(false)
  const [proposalsHasMore, setProposalsHasMore] = useState(false)
  const [proposalsError, setProposalsError] = useState("")
  const [proposalsMoreError, setProposalsMoreError] = useState("")
  const [proposalReasons, setProposalReasons] = useState<Record<string, string>>({})
  const [proposalErrors, setProposalErrors] = useState<Record<string, string>>({})
  const [reviewingProposalId, setReviewingProposalId] = useState<string | null>(null)

  async function loadMemory() {
    setLoading(true)
    setError("")
    try {
      const data = await getPersonaJson<MemoryOverview>("/api/memory?topicLimit=30&profileLimit=30&timelineLimit=30")
      setMemory(data)
    } catch {
      setError("无法读取记忆，请确认 Persona API 正在运行。")
    } finally {
      setLoading(false)
    }
  }

  async function loadProposals(append = false) {
    const limit = 50
    const offset = append ? proposals.length : 0
    if (append) {
      setProposalsLoadingMore(true)
      setProposalsMoreError("")
    } else {
      setProposalsLoading(true)
      setProposalsError("")
    }
    try {
      const data = await getPersonaJson<{ items?: MemoryProposal[] }>(`/api/memory/proposals?status=pending&limit=${limit + 1}&offset=${offset}`)
      const fetchedItems = data.items ?? []
      const items = fetchedItems.slice(0, limit)
      setProposals((current) => append ? [...current, ...items] : items)
      setProposalsHasMore(fetchedItems.length > limit)
    } catch {
      if (append) setProposalsMoreError("加载更多失败，请重试。")
      else setProposalsError("无法读取待审核提案，请确认 Persona API 正在运行。")
    } finally {
      if (append) setProposalsLoadingMore(false)
      else setProposalsLoading(false)
    }
  }

  async function refreshAll() {
    await Promise.all([loadMemory(), loadProposals()])
  }

  useEffect(() => { void refreshAll() }, [])

  async function reviewProposal(proposal: MemoryProposal, decision: "accept" | "reject") {
    const reason = (proposalReasons[proposal.id] ?? "").trim()
    if (!reason) {
      setProposalErrors((current) => ({ ...current, [proposal.id]: "请填写审核原因。" }))
      return
    }

    setReviewingProposalId(proposal.id)
    setProposalErrors((current) => ({ ...current, [proposal.id]: "" }))
    try {
      await postPersonaJson(`/api/memory/proposals/${encodeURIComponent(proposal.id)}/review`, { decision, reason })
      setProposalReasons((current) => {
        const next = { ...current }
        delete next[proposal.id]
        return next
      })
      await Promise.all([loadProposals(), loadMemory()])
    } catch (reviewError) {
      setProposalErrors((current) => ({
        ...current,
        [proposal.id]: reviewError instanceof Error ? reviewError.message : "审核失败，请稍后重试。",
      }))
    } finally {
      setReviewingProposalId(null)
    }
  }

  const normalizedQuery = query.trim().toLowerCase()
  const visibleTopics = useMemo(() => memory.topics.filter((item) => `${item.name} ${item.summary}`.toLowerCase().includes(normalizedQuery)), [memory.topics, normalizedQuery])
  const visibleProfile = useMemo(() => memory.profile.filter((item) => `${item.key} ${item.value}`.toLowerCase().includes(normalizedQuery)), [memory.profile, normalizedQuery])
  const visibleTimeline = useMemo(() => memory.timelineEvents.filter((item) => `${item.type} ${item.summary} ${item.date}`.toLowerCase().includes(normalizedQuery)), [memory.timelineEvents, normalizedQuery])
  const visibleProposals = useMemo(() => proposals.filter((item) => `${item.proposal_key} ${item.proposed_value} ${item.source_text ?? ""}`.toLowerCase().includes(normalizedQuery)), [proposals, normalizedQuery])

  return (
    <div className="ai-page ai-memory-page">
      <header className="ai-page-header">
        <div>
          <span className="ai-page-kicker"><Database size={14} />记忆</span>
          <h1>AI 记忆检查</h1>
        </div>
        <button className="ai-secondary-button" type="button" disabled={loading || proposalsLoading || proposalsLoadingMore || reviewingProposalId !== null} onClick={() => void refreshAll()}><RefreshCw size={15} />刷新</button>
      </header>

      <section className="ai-memory-metrics" aria-label="记忆统计">
        <div><span><Tag size={16} /></span><strong>{memory.stats.topics}</strong><small>主题</small></div>
        <div><span><BrainCircuit size={16} /></span><strong>{memory.stats.profile}</strong><small>画像</small></div>
        <div><span><History size={16} /></span><strong>{memory.stats.timelineEvents}</strong><small>时间线事件</small></div>
      </section>

      <section className="ai-memory-browser">
        <header>
          <div className="ai-memory-tabs" role="tablist" aria-label="记忆类型">
            <button id="memory-tab-topics" data-memory-tab="topics" type="button" role="tab" aria-controls="memory-panel" aria-selected={tab === "topics"} tabIndex={tab === "topics" ? 0 : -1} className={tab === "topics" ? "active" : ""} onKeyDown={(event) => handleTabKeyDown(event, setTab)} onClick={() => setTab("topics")}>主题</button>
            <button id="memory-tab-profile" data-memory-tab="profile" type="button" role="tab" aria-controls="memory-panel" aria-selected={tab === "profile"} tabIndex={tab === "profile" ? 0 : -1} className={tab === "profile" ? "active" : ""} onKeyDown={(event) => handleTabKeyDown(event, setTab)} onClick={() => setTab("profile")}>画像</button>
            <button id="memory-tab-timeline" data-memory-tab="timeline" type="button" role="tab" aria-controls="memory-panel" aria-selected={tab === "timeline"} tabIndex={tab === "timeline" ? 0 : -1} className={tab === "timeline" ? "active" : ""} onKeyDown={(event) => handleTabKeyDown(event, setTab)} onClick={() => setTab("timeline")}>时间线</button>
            <button id="memory-tab-proposals" data-memory-tab="proposals" type="button" role="tab" aria-controls="memory-panel" aria-selected={tab === "proposals"} tabIndex={tab === "proposals" ? 0 : -1} className={tab === "proposals" ? "active" : ""} onKeyDown={(event) => handleTabKeyDown(event, setTab)} onClick={() => setTab("proposals")}>待审核 <span className="ai-memory-tab-count">{proposalsHasMore ? `${proposals.length}+` : proposals.length}</span></button>
          </div>
          <label className="ai-memory-search">
            <Search size={15} />
            <input value={query} placeholder="筛选记忆或提案" aria-label="筛选记忆或提案" onChange={(event) => setQuery(event.target.value)} />
          </label>
        </header>

        <div id="memory-panel" className="ai-memory-list" role="tabpanel" aria-labelledby={`memory-tab-${tab}`} tabIndex={0}>
          {tab === "proposals" ? <>
            {proposalsLoading ? <div className="ai-memory-state">正在读取待审核提案</div> : null}
            {!proposalsLoading && proposalsError ? <div className="ai-memory-state error">{proposalsError}</div> : null}
            {!proposalsLoading && !proposalsError && visibleProposals.map((item) => (
              <article key={item.id} className="ai-memory-proposal">
                <header className="ai-memory-proposal-header">
                  <span className="ai-memory-row-icon proposal"><ClipboardCheck size={15} /></span>
                  <div className="ai-memory-proposal-title">
                    <div className="ai-memory-row-title"><strong>{item.proposal_key}</strong><span className="ai-memory-badge pending">待审核</span></div>
                    <span className="ai-memory-proposal-meta">画像提案 · 置信度 {Math.round(item.confidence * 100)}% · {formatDate(item.created_at)}</span>
                  </div>
                </header>
                <div className="ai-memory-proposal-value"><strong>拟写入内容</strong><pre>{formatMemoryValue(item.proposed_value)}</pre></div>
                <div className="ai-memory-proposal-source">
                  <strong>来源原文</strong>
                  {item.source_text?.trim() ? <pre>{item.source_text}</pre> : <p>来源原文不可用</p>}
                </div>
                <div className="ai-memory-proposal-review">
                  <label htmlFor={`proposal-reason-${item.id}`}>审核原因 <span>接受和拒绝都必填</span></label>
                  <textarea
                    id={`proposal-reason-${item.id}`}
                    rows={2}
                    required
                    aria-required="true"
                    aria-invalid={Boolean(proposalErrors[item.id])}
                    aria-describedby={proposalErrors[item.id] ? `proposal-error-${item.id}` : undefined}
                    value={proposalReasons[item.id] ?? ""}
                    placeholder="说明接受或拒绝的依据"
                    disabled={reviewingProposalId !== null || proposalsLoadingMore}
                    onChange={(event) => {
                      setProposalReasons((current) => ({ ...current, [item.id]: event.target.value }))
                      setProposalErrors((current) => ({ ...current, [item.id]: "" }))
                    }}
                  />
                  {proposalErrors[item.id] ? <p id={`proposal-error-${item.id}`} className="ai-memory-proposal-error" role="alert">{proposalErrors[item.id]}</p> : null}
                  <div className="ai-memory-proposal-actions">
                    <button className="ai-primary-button" type="button" disabled={reviewingProposalId !== null || proposalsLoadingMore} onClick={() => void reviewProposal(item, "accept")}>
                      {reviewingProposalId === item.id ? "提交中…" : "接受提案"}
                    </button>
                    <button className="ai-danger-button" type="button" disabled={reviewingProposalId !== null || proposalsLoadingMore} onClick={() => void reviewProposal(item, "reject")}>拒绝提案</button>
                  </div>
                </div>
              </article>
            ))}
            {!proposalsLoading && !proposalsError && visibleProposals.length === 0 ? <div className="ai-memory-state">{proposals.length === 0 ? "当前没有待审核提案" : "没有匹配的提案"}</div> : null}
            {!proposalsLoading && !proposalsError && proposalsHasMore ? (
              <div className="ai-memory-load-more">
                {proposalsMoreError ? <p className="ai-memory-proposal-error" role="alert">{proposalsMoreError}</p> : null}
                <button className="ai-secondary-button" type="button" disabled={proposalsLoadingMore || reviewingProposalId !== null} onClick={() => void loadProposals(true)}>
                  {proposalsLoadingMore ? "正在加载…" : "加载更多待审核提案"}
                </button>
              </div>
            ) : null}
          </> : <>
          {loading ? <div className="ai-memory-state">正在读取记忆</div> : null}
          {!loading && error ? <div className="ai-memory-state error">{error}</div> : null}
          {!loading && !error && tab === "topics" ? visibleTopics.map((item) => (
            <article key={item.id} className="ai-memory-row">
              <span className="ai-memory-row-icon topic"><Tag size={15} /></span>
              <div><div className="ai-memory-row-title"><strong>{item.name}</strong><span className={`ai-memory-badge ${item.state}`}>{stateLabel(item.state)}</span></div><p>{item.summary || "暂无摘要"}</p></div>
              <div className="ai-memory-row-meta"><strong>{item.message_count}</strong><span>消息</span><time>{formatDate(item.last_active_at)}</time></div>
            </article>
          )) : null}
          {!loading && !error && tab === "profile" ? visibleProfile.map((item) => (
            <article key={item.id} className="ai-memory-row">
              <span className="ai-memory-row-icon profile"><BrainCircuit size={15} /></span>
              <div><div className="ai-memory-row-title"><strong>{item.key}</strong><span className={`ai-memory-badge ${item.state}`}>{stateLabel(item.state)}</span></div><p>{formatMemoryValue(item.value)}</p></div>
              <div className="ai-memory-row-meta"><time>{formatDate(item.updated_at)}</time></div>
            </article>
          )) : null}
          {!loading && !error && tab === "timeline" ? visibleTimeline.map((item) => (
            <article key={item.id} className="ai-memory-row">
              <span className="ai-memory-row-icon timeline"><History size={15} /></span>
              <div><div className="ai-memory-row-title"><strong>{timelineLabel(item.type)}</strong></div><p>{item.summary}</p></div>
              <div className="ai-memory-row-meta"><time>{item.date}</time></div>
            </article>
          )) : null}
          {!loading && !error && currentCount(tab, visibleTopics.length, visibleProfile.length, visibleTimeline.length) === 0 ? <div className="ai-memory-state">没有匹配的记忆</div> : null}
          </>}
        </div>
      </section>
    </div>
  )
}

function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, setTab: (tab: MemoryTab) => void) {
  if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return
  const buttons = Array.from(
    event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
  )
  const currentIndex = buttons.indexOf(event.currentTarget)
  if (currentIndex < 0 || buttons.length === 0) return
  const nextIndex = event.key === "Home"
    ? 0
    : event.key === "End"
      ? buttons.length - 1
      : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length
  const nextButton = buttons[nextIndex]
  const nextTab = nextButton.dataset.memoryTab as MemoryTab | undefined
  if (!nextTab) return
  event.preventDefault()
  setTab(nextTab)
  nextButton.focus()
}

function currentCount(tab: MemoryTab, topics: number, profile: number, timeline: number): number {
  return tab === "topics" ? topics : tab === "profile" ? profile : timeline
}

function stateLabel(value: string): string {
  if (value === "archived") return "已归档"
  if (value === "suppressed") return "已抑制"
  return "活跃"
}

function timelineLabel(value: string): string {
  if (value === "milestone") return "里程碑"
  if (value === "shift") return "转变"
  return "洞察"
}

function formatMemoryValue(value: string): string {
  try {
    const parsed = JSON.parse(value) as unknown
    return typeof parsed === "string" ? parsed : JSON.stringify(parsed)
  } catch {
    return value
  }
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" })
}
