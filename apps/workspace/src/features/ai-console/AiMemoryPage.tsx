"use client"

import { BrainCircuit, ClipboardCheck, Database, History, RefreshCw, Search, Tag } from "lucide-react"
import { useEffect, useMemo, useState, type KeyboardEvent } from "react"
import { getPersonaJson, PersonaApiError, postPersonaJson } from "@/shared/api/personaApi"
import { MEMORY_PROPOSALS_CHANGED_EVENT, notifyMemoryProposalsChanged } from "@/features/workspace/followUpApi"

const memoryTabs = [
  ["topics", "主题"],
  ["profile", "画像"],
  ["timeline", "时间线"],
  ["sources", "来源审阅"],
  ["proposals", "待审核"],
] as const

type MemoryTab = typeof memoryTabs[number][0]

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

interface MemorySourceCounts {
  profileWithSource: number
  profileMissingSource: number
  timelineWithSource: number
  timelineMissingSource: number
}

interface ProfileSourceItem {
  id: string
  key: string
  value: string
  state: string
  source_event_id: string | null
}

interface TimelineSourceItem {
  id: string
  date: string
  type: string
  summary: string
  source_event_id: string | null
}

interface EventSourceRecord {
  id: string
  type: string
  timestamp: string
  preview: string
  purpose: string | null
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
  const [reviewStatus, setReviewStatus] = useState("")
  const [sourceCounts, setSourceCounts] = useState<MemorySourceCounts | null>(null)
  const [sourceProfile, setSourceProfile] = useState<ProfileSourceItem[]>([])
  const [sourceTimeline, setSourceTimeline] = useState<TimelineSourceItem[]>([])
  const [sourcesLoading, setSourcesLoading] = useState(false)
  const [sourcesLoaded, setSourcesLoaded] = useState(false)
  const [sourcesError, setSourcesError] = useState("")
  const [sourceEvents, setSourceEvents] = useState<Record<string, EventSourceRecord | null>>({})
  const [expandedSourceEvents, setExpandedSourceEvents] = useState<Record<string, boolean>>({})
  const [sourceEventLoading, setSourceEventLoading] = useState<string | null>(null)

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
    await Promise.all([
      loadMemory(),
      loadProposals(),
      ...(sourcesLoaded || tab === "sources" ? [loadSources()] : []),
    ])
  }

  useEffect(() => { void refreshAll() }, [])

  useEffect(() => {
    const onProposalsChanged = () => {
      void loadProposals()
    }
    window.addEventListener(MEMORY_PROPOSALS_CHANGED_EVENT, onProposalsChanged)
    return () => window.removeEventListener(MEMORY_PROPOSALS_CHANGED_EVENT, onProposalsChanged)
  }, [])

  async function reviewProposal(proposal: MemoryProposal, decision: "accept" | "reject") {
    setReviewStatus("")
    const reason = (proposalReasons[proposal.id] ?? "").trim()
    if (!reason) {
      setProposalErrors((current) => ({ ...current, [proposal.id]: "请填写审核原因。" }))
      return
    }

    setReviewingProposalId(proposal.id)
    setProposalErrors((current) => ({ ...current, [proposal.id]: "" }))
    try {
      await postPersonaJson(`/api/memory/proposals/${encodeURIComponent(proposal.id)}/review`, { decision, reason })
      setReviewStatus(decision === "accept" ? "已接受提案并写入画像。" : "已拒绝提案。")
      notifyMemoryProposalsChanged()
    } catch (reviewError) {
      if (!(reviewError instanceof PersonaApiError) || (reviewError.status !== 409 && reviewError.status !== 404)) {
        setProposalErrors((current) => ({ ...current, [proposal.id]: "审核失败，请检查服务后重试。" }))
        setReviewingProposalId(null)
        return
      }
      setReviewStatus("这条提案已被审核或已移除。")
    }

    setProposalReasons((current) => {
      const next = { ...current }
      delete next[proposal.id]
      return next
    })
    try {
      await refreshAll()
    } finally {
      setReviewingProposalId(null)
    }
  }

  async function loadSources() {
    setSourcesLoading(true)
    setSourcesError("")
    try {
      const [counts, profile, timeline] = await Promise.all([
        getPersonaJson<MemorySourceCounts>("/api/memory/sources"),
        getPersonaJson<{ items: ProfileSourceItem[] }>("/api/memory/profile?limit=100&offset=0&state=all"),
        getPersonaJson<{ items: TimelineSourceItem[] }>("/api/memory/timeline?limit=100&offset=0"),
      ])
      setSourceCounts(counts)
      setSourceProfile(profile.items)
      setSourceTimeline(timeline.items)
      setSourcesLoaded(true)
    } catch {
      setSourcesError("来源审阅数据暂不可用，请确认 Persona API 在线后重试。")
    } finally {
      setSourcesLoading(false)
    }
  }

  useEffect(() => {
    if (tab === "sources" && !sourcesLoaded && !sourcesLoading && !sourcesError && !reviewingProposalId) void loadSources()
  }, [tab, sourcesLoaded, sourcesLoading, sourcesError, reviewingProposalId])

  async function inspectSource(id: string) {
    if (sourceEventLoading) return
    if (sourceEvents[id]) {
      setExpandedSourceEvents(current => ({ ...current, [id]: !current[id] }))
      return
    }
    setSourceEventLoading(id)
    setExpandedSourceEvents(current => ({ ...current, [id]: true }))
    try {
      const response = await getPersonaJson<{ event: EventSourceRecord }>(`/api/events/${encodeURIComponent(id)}`)
      setSourceEvents(current => ({ ...current, [id]: response.event }))
    } catch {
      setSourceEvents(current => ({ ...current, [id]: null }))
    } finally {
      setSourceEventLoading(null)
    }
  }

  const normalizedQuery = query.trim().toLowerCase()
  const visibleTopics = useMemo(() => memory.topics.filter((item) => `${item.name} ${item.summary}`.toLowerCase().includes(normalizedQuery)), [memory.topics, normalizedQuery])
  const visibleProfile = useMemo(() => memory.profile.filter((item) => `${item.key} ${item.value}`.toLowerCase().includes(normalizedQuery)), [memory.profile, normalizedQuery])
  const visibleTimeline = useMemo(() => memory.timelineEvents.filter((item) => `${item.type} ${item.summary} ${item.date}`.toLowerCase().includes(normalizedQuery)), [memory.timelineEvents, normalizedQuery])
  const visibleProposals = useMemo(() => proposals.filter((item) => `${item.proposal_key} ${item.proposed_value} ${item.source_text ?? ""}`.toLowerCase().includes(normalizedQuery)), [proposals, normalizedQuery])

  return (
    <div className="ai-page ai-memory-page">
      <header className="ai-page-header ai-page-header-compact">
        <div className="compact-heading-inline">
          <h1>记忆</h1>
          <span className="ai-inline-metrics" aria-label="记忆统计">
            主题 {memory.stats.topics} · 画像 {memory.stats.profile} · 时间线 {memory.stats.timelineEvents}
          </span>
        </div>
        <button className="ai-secondary-button" type="button" disabled={loading || sourcesLoading || proposalsLoading || proposalsLoadingMore || reviewingProposalId !== null} onClick={() => void refreshAll()}><RefreshCw size={13} />刷新</button>
      </header>

      <section className="ai-memory-browser">
        <header>
          <div className="ai-memory-tabs" role="tablist" aria-label="记忆类型">
            {memoryTabs.map(([key, label]) => (
              <button key={key} id={`memory-tab-${key}`} data-memory-tab={key} type="button" role="tab"
                aria-controls="memory-panel" aria-selected={tab === key} tabIndex={tab === key ? 0 : -1}
                className={tab === key ? "active" : ""} onKeyDown={(event) => handleTabKeyDown(event, setTab)}
                onClick={() => setTab(key)}>
                {label}
                {key === "proposals" && !proposalsLoading && !proposalsError ? (
                  <span className="ai-memory-tab-count">{proposals.length}{proposalsHasMore ? "+" : ""}</span>
                ) : null}
              </button>
            ))}
          </div>
          <label className="ai-memory-search">
            <Search size={15} />
            <input value={query} placeholder="筛选记忆或提案" aria-label="筛选记忆或提案" onChange={(event) => setQuery(event.target.value)} />
          </label>
        </header>

        <div id="memory-panel" className="ai-memory-list" role="tabpanel" aria-labelledby={`memory-tab-${tab}`} tabIndex={0}>
          {tab === "proposals" ? <>
            {reviewStatus ? <p className="ai-memory-review-status" role="status">{reviewStatus}</p> : null}
            {proposalsLoading ? <div className="ai-memory-state">正在读取待审核提案</div> : null}
            {!proposalsLoading && proposalsError ? <div className="ai-memory-state error" role="alert">{proposalsError}</div> : null}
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
                    disabled={reviewingProposalId !== null || proposalsLoadingMore || sourcesLoading}
                    onChange={(event) => {
                      setProposalReasons((current) => ({ ...current, [item.id]: event.target.value }))
                      setProposalErrors((current) => ({ ...current, [item.id]: "" }))
                    }}
                  />
                  {proposalErrors[item.id] ? <p id={`proposal-error-${item.id}`} className="ai-memory-proposal-error" role="alert">{proposalErrors[item.id]}</p> : null}
                  <div className="ai-memory-proposal-actions">
                    <button className="ai-primary-button" type="button" disabled={reviewingProposalId !== null || proposalsLoadingMore || sourcesLoading} onClick={() => void reviewProposal(item, "accept")}>
                      {reviewingProposalId === item.id ? "提交中…" : "接受提案"}
                    </button>
                    <button className="ai-danger-button" type="button" disabled={reviewingProposalId !== null || proposalsLoadingMore || sourcesLoading} onClick={() => void reviewProposal(item, "reject")}>拒绝提案</button>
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
          {tab !== "sources" && loading ? <div className="ai-memory-state">正在读取记忆</div> : null}
          {tab !== "sources" && !loading && error ? <div className="ai-memory-state error">{error}</div> : null}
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
          {tab === "sources" ? <>
            {sourcesLoading ? <div className="ai-memory-state">正在读取记忆来源</div> : null}
            {!sourcesLoading && sourcesError ? <div className="ai-memory-state error" role="alert">{sourcesError}<button type="button" className="source-retry" onClick={() => void loadSources()}>重试</button></div> : null}
            {!sourcesLoading && !sourcesError && sourceCounts ? <div className="memory-source-review">
              <div className="memory-source-counts" aria-label="来源覆盖统计">
                <div><strong>{sourceCounts.profileWithSource}</strong><span>画像已关联来源</span><small>{sourceCounts.profileMissingSource} 条缺少来源</small></div>
                <div><strong>{sourceCounts.timelineWithSource}</strong><span>时间线已关联来源</span><small>{sourceCounts.timelineMissingSource} 条缺少来源</small></div>
              </div>
              <p className="memory-source-caption">最近 100 条记录的来源追溯。</p>
              <h3>画像来源</h3>
              {sourceProfile.filter(item => `${item.key} ${item.value}`.toLowerCase().includes(normalizedQuery)).map(item => <SourceRow key={`profile-${item.id}`} title={item.key} description={formatMemoryValue(item.value)} sourceId={item.source_event_id} event={item.source_event_id && expandedSourceEvents[item.source_event_id] ? sourceEvents[item.source_event_id] : undefined} loading={sourceEventLoading === item.source_event_id} onInspect={inspectSource} />)}
              {sourceProfile.length === 0 ? <p className="ai-memory-state">没有画像记录。</p> : null}
              <h3>时间线来源</h3>
              {sourceTimeline.filter(item => `${item.type} ${item.summary} ${item.date}`.toLowerCase().includes(normalizedQuery)).map(item => <SourceRow key={`timeline-${item.id}`} title={`${timelineLabel(item.type)} · ${item.date}`} description={item.summary} sourceId={item.source_event_id} event={item.source_event_id && expandedSourceEvents[item.source_event_id] ? sourceEvents[item.source_event_id] : undefined} loading={sourceEventLoading === item.source_event_id} onInspect={inspectSource} />)}
              {sourceTimeline.length === 0 ? <p className="ai-memory-state">没有时间线记录。</p> : null}
              {sourceProfile.length + sourceTimeline.length > 0 && sourceProfile.filter(item => `${item.key} ${item.value}`.toLowerCase().includes(normalizedQuery)).length + sourceTimeline.filter(item => `${item.type} ${item.summary} ${item.date}`.toLowerCase().includes(normalizedQuery)).length === 0 ? <p className="ai-memory-state">没有匹配的来源记录。</p> : null}
            </div> : null}
          </> : null}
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
  return tab === "topics" ? topics : tab === "profile" ? profile : tab === "timeline" ? timeline : -1
}

function SourceRow({ title, description, sourceId, event, loading, onInspect }: { title: string; description: string; sourceId: string | null; event: EventSourceRecord | null | undefined; loading: boolean; onInspect: (id: string) => void }) {
  return <article className="ai-memory-row memory-source-row">
    <span className="ai-memory-row-icon profile"><Database size={15} /></span>
    <div><div className="ai-memory-row-title"><strong>{title}</strong></div><p>{description}</p>
      {event ? <div className="memory-event-preview"><span>{event.type} · {formatDate(event.timestamp)}</span><p>{event.preview || "此事件没有可展示的安全摘要。"}</p></div> : null}
      {sourceId && event === null ? <p className="memory-source-error" role="status">来源事件暂不可读取，请再次尝试。</p> : null}
    </div>
    <div className="ai-memory-row-meta">{sourceId ? <button className="source-review-button" type="button" disabled={loading} onClick={() => onInspect(sourceId)}>{loading ? "读取中…" : event ? "收起来源" : "查看来源"}</button> : <span className="source-missing">缺少来源</span>}</div>
  </article>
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
