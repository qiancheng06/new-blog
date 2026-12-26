"use client"

import Link from "next/link"
import { ChevronDown, ChevronRight } from "lucide-react"
import { FormEvent, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { getPersonaJson, PersonaApiError, postPersonaJson } from "@/shared/api/personaApi"
import { toLocalDateKey } from "@/features/workspace/dateUtils"
import { useLocalNow } from "@/features/workspace/useLocalNow"

interface DailyNote {
  id: string
  date: string
  summary: string
  highlights: string[]
  topicDistribution: Record<string, number>
  sourceEventId: string | null
  archivePath: string | null
  archiveEventId: string | null
  archivedAt: string | null
  createdAt: string
  updatedAt: string
}

interface DailyNoteListResponse {
  items: DailyNote[]
}

interface DailySummaryGenerationResponse {
  note: DailyNote
  summaryEventId: string
  eventCount: number
}

interface DailySummaryArchiveResponse {
  note: DailyNote
  archiveEventId: string
  relativePath: string
  status: "created" | "updated" | "unchanged"
}

export function DailySummaryPanel({
  compact = false,
  refreshTick = 0,
  collapsible = false,
  collapsed = false,
  onToggleCollapse,
  headerPrefix,
  headerExtra,
}: {
  compact?: boolean
  refreshTick?: number
  collapsible?: boolean
  collapsed?: boolean
  onToggleCollapse?: () => void
  headerPrefix?: ReactNode
  headerExtra?: ReactNode
}) {
  const [date, setDate] = useState(() => toLocalDateKey(new Date()))
  const userEditedDateRef = useRef(false)
  useLocalNow((nextDateKey) => {
    if (!userEditedDateRef.current) setDate(nextDateKey)
  })
  const [notes, setNotes] = useState<DailyNote[]>([])
  const [selected, setSelected] = useState<DailyNote | null>(null)
  const [eventCount, setEventCount] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [archiveMessage, setArchiveMessage] = useState("")
  const [archiveError, setArchiveError] = useState(false)
  const [error, setError] = useState("")

  const topics = useMemo(
    () => (selected ? Object.entries(selected.topicDistribution).sort((left, right) => right[1] - left[1]) : []),
    [selected],
  )

  async function loadNotes(preferredId?: string) {
    setLoading(true)
    setError("")
    try {
      const response = await getPersonaJson<DailyNoteListResponse>("/api/daily-summaries?limit=14&offset=0")
      setNotes(response.items)
      setSelected((current) => {
        const targetId = preferredId ?? current?.id
        return response.items.find((note) => note.id === targetId) ?? response.items[0] ?? null
      })
    } catch {
      setError("API 未连接，暂无法读取每日总结。")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadNotes()
  }, [refreshTick])

  async function generate(event: FormEvent) {
    event.preventDefault()
    if (!date || generating) return

    setGenerating(true)
    setError("")
    try {
      const response = await postPersonaJson<DailySummaryGenerationResponse>("/api/daily-summaries", { date })
      setSelected(response.note)
      setEventCount(response.eventCount)
      await loadNotes(response.note.id)
    } catch {
      setError("每日总结生成失败。")
    } finally {
      setGenerating(false)
    }
  }

  async function archiveSelected() {
    if (!selected || archiving) return
    setArchiving(true)
    setArchiveMessage("")
    setArchiveError(false)
    try {
      const response = await postPersonaJson<DailySummaryArchiveResponse>(
        `/api/daily-summaries/${encodeURIComponent(selected.date)}/archive`,
        {},
      )
      setSelected(response.note)
      setNotes((current) => current.map((note) => (note.id === response.note.id ? response.note : note)))
      setArchiveMessage(`已归档到 ${response.relativePath}${response.status === "unchanged" ? "（无变化）" : ""}`)
    } catch (cause) {
      setArchiveError(true)
      setArchiveMessage(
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

  function selectNote(note: DailyNote) {
    setSelected(note)
    userEditedDateRef.current = true
    setDate(note.date)
    setEventCount(null)
  }

  if (compact) {
    return (
      <article className={`today-card daily-note-panel daily-note-compact${collapsed ? " is-collapsed" : ""}`} aria-label="每日总结">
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
                <h2>每日总结</h2>
              </button>
            ) : (
              <h2>每日总结</h2>
            )}
            {selected ? <span className="today-count-pill">{selected.date.slice(5)}</span> : null}
            {eventCount !== null ? <span className="today-card-sub">{eventCount} 事件</span> : null}
          </div>
          <div className="daily-note-head-actions">
            {headerExtra}
            <form className="daily-note-inline-gen" onSubmit={generate}>
              <button className="today-mini-action-btn" type="submit" disabled={!date || generating}>
                {generating ? "生成中" : "生成"}
              </button>
            </form>
            {selected && !collapsed ? (
              <button
                className="today-mini-action-btn subtle"
                type="button"
                disabled={archiving}
                onClick={() => void archiveSelected()}
              >
                {archiving ? "归档中" : selected.archivedAt ? "更新" : "归档"}
              </button>
            ) : null}
            <Link href="/ai/review" className="text-button">
              复盘<ChevronRight size={12} aria-hidden="true" />
            </Link>
          </div>
        </header>

        {!collapsed ? (
          <>
            {archiveMessage ? (
              <p className={`daily-note-alert ${archiveError ? "error-state" : ""}`} role={archiveError ? "alert" : "status"}>
                {archiveMessage}
              </p>
            ) : null}
            {error ? <p className="daily-note-alert error-state" role="alert">{error}</p> : null}

            <div className="today-card-scroll daily-note-compact-body" aria-live="polite">
              {loading && !selected ? <p className="empty-state">加载中…</p> : null}
              {!loading && !selected && !error ? <p className="empty-state">暂无总结</p> : null}
              {selected ? (
                <>
                  <p className="daily-note-summary">{selected.summary}</p>
                  {selected.highlights.length > 0 ? (
                    <ul className="daily-note-compact-highlights">
                      {selected.highlights.slice(0, 3).map((highlight, index) => (
                        <li key={`${selected.id}-${index}`}>{highlight}</li>
                      ))}
                    </ul>
                  ) : null}
                  {topics.length > 0 ? (
                    <div className="daily-note-topics">
                      {topics.slice(0, 4).map(([topic, count]) => <span key={topic}>{topic} {count}</span>)}
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          </>
        ) : null}
      </article>
    )
  }

  return (
    <div className="daily-note-panel">
      <header className="daily-note-heading">
        <div>
          <h2>每日总结</h2>
          {selected ? <p>{formatTimestamp(selected.updatedAt)}</p> : null}
        </div>
        <form className="daily-note-generate" onSubmit={generate}>
          <input
            className="input daily-note-date"
            type="date"
            value={date}
            aria-label="每日总结日期"
            onChange={(event) => {
              userEditedDateRef.current = true
              setDate(event.target.value)
            }}
          />
          <button className="compact-button active" type="submit" disabled={!date || generating}>
            {generating ? "生成中" : "生成"}
          </button>
        </form>
      </header>

      {selected ? (
        <div className="daily-note-archive-action">
          <button className="compact-button" type="button" disabled={archiving} onClick={() => void archiveSelected()}>
            {archiving ? "归档中…" : selected.archivedAt ? "更新 Obsidian 归档" : "归档到 Obsidian"}
          </button>
          {selected.archivedAt ? <span>已归档 {formatTimestamp(selected.archivedAt)}</span> : null}
          {archiveMessage ? <p className={archiveError ? "error-state" : ""} role={archiveError ? "alert" : "status"}>{archiveMessage}</p> : null}
        </div>
      ) : null}

      {error ? <p className="daily-note-alert error-state" role="alert">{error}</p> : null}

      <div className="daily-note-body">
        <div className="daily-note-content" aria-live="polite">
          {loading && !selected ? <p className="empty-state">加载中…</p> : null}
          {!loading && !selected && !error ? <p className="empty-state">暂无每日总结</p> : null}
          {selected ? (
            <>
              <div className="daily-note-title-row">
                <strong>{selected.date}</strong>
                {eventCount !== null ? <span>{eventCount} 条事件</span> : null}
              </div>
              <p className="daily-note-summary">{selected.summary}</p>

              {selected.highlights.length > 0 ? (
                <div className="daily-note-section">
                  <h3>重点</h3>
                  <ul>
                    {selected.highlights.map((highlight, index) => <li key={`${selected.id}-${index}`}>{highlight}</li>)}
                  </ul>
                </div>
              ) : null}

              {topics.length > 0 ? (
                <div className="daily-note-section">
                  <h3>主题</h3>
                  <div className="daily-note-topics">
                    {topics.map(([topic, count]) => <span key={topic}>{topic} {count}</span>)}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        <aside className="daily-note-archive" aria-label="最近每日总结">
          <div className="daily-note-archive-heading">
            <h3>最近记录</h3>
            <button className="icon-button wide" type="button" disabled={loading} onClick={() => void loadNotes()}>
              刷新
            </button>
          </div>
          <div className="daily-note-list">
            {notes.map((note) => (
              <button
                key={note.id}
                className={selected?.id === note.id ? "active" : ""}
                type="button"
                onClick={() => selectNote(note)}
              >
                <span>{note.date}</span>
                <small>{truncate(note.summary, 64)}</small>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}

function formatTimestamp(value: string): string {
  const parsed = new Date(value.endsWith("Z") ? value : `${value.replace(" ", "T")}Z`)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed)
}

function truncate(value: string, length: number): string {
  return value.length > length ? `${value.slice(0, length - 3)}...` : value
}
