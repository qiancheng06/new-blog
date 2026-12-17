"use client"

import { BrainCircuit, Database, History, RefreshCw, Search, Tag } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { getPersonaJson } from "@/shared/api/personaApi"

type MemoryTab = "topics" | "profile" | "timeline" | "sources"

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

  useEffect(() => { void loadMemory() }, [])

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
    if (tab === "sources" && !sourcesLoaded && !sourcesLoading) void loadSources()
  }, [tab, sourcesLoaded, sourcesLoading])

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

  return (
    <div className="ai-page ai-memory-page">
      <header className="ai-page-header">
        <div>
          <span className="ai-page-kicker"><Database size={14} />记忆</span>
          <h1>AI 记忆检查</h1>
        </div>
        <button className="ai-secondary-button" type="button" disabled={loading} onClick={() => void loadMemory()}><RefreshCw size={15} />刷新</button>
      </header>

      <section className="ai-memory-metrics" aria-label="记忆统计">
        <div><span><Tag size={16} /></span><strong>{memory.stats.topics}</strong><small>主题</small></div>
        <div><span><BrainCircuit size={16} /></span><strong>{memory.stats.profile}</strong><small>画像</small></div>
        <div><span><History size={16} /></span><strong>{memory.stats.timelineEvents}</strong><small>时间线事件</small></div>
      </section>

      <section className="ai-memory-browser">
        <header>
          <div className="ai-memory-tabs" role="group" aria-label="记忆类型">
            <button type="button" aria-pressed={tab === "topics"} className={tab === "topics" ? "active" : ""} onClick={() => setTab("topics")}>主题</button>
            <button type="button" aria-pressed={tab === "profile"} className={tab === "profile" ? "active" : ""} onClick={() => setTab("profile")}>画像</button>
            <button type="button" aria-pressed={tab === "timeline"} className={tab === "timeline" ? "active" : ""} onClick={() => setTab("timeline")}>时间线</button>
            <button type="button" aria-pressed={tab === "sources"} className={tab === "sources" ? "active" : ""} onClick={() => setTab("sources")}>来源审阅</button>
          </div>
          <label className="ai-memory-search">
            <Search size={15} />
            <input value={query} placeholder="筛选记忆" aria-label="筛选记忆" onChange={(event) => setQuery(event.target.value)} />
          </label>
        </header>

        <div className="ai-memory-list" role="tabpanel">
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
          {tab === "sources" ? <>
            {sourcesLoading ? <div className="ai-memory-state">正在读取记忆来源</div> : null}
            {!sourcesLoading && sourcesError ? <div className="ai-memory-state error" role="alert">{sourcesError}<button type="button" className="source-retry" onClick={() => void loadSources()}>重试</button></div> : null}
            {!sourcesLoading && !sourcesError && sourceCounts ? <div className="memory-source-review">
              <div className="memory-source-counts" aria-label="来源覆盖统计">
                <div><strong>{sourceCounts.profileWithSource}</strong><span>画像已关联来源</span><small>{sourceCounts.profileMissingSource} 条缺少来源</small></div>
                <div><strong>{sourceCounts.timelineWithSource}</strong><span>时间线已关联来源</span><small>{sourceCounts.timelineMissingSource} 条缺少来源</small></div>
              </div>
              <p className="memory-source-caption">显示最近最多 100 条画像与时间线记录；来源详情来自隐私安全的 Event Feed。</p>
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
        </div>
      </section>
    </div>
  )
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
