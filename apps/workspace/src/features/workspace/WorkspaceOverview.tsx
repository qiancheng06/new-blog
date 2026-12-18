"use client"

import { useEffect, useMemo, useState, type FormEvent } from "react"
import Link from "next/link"
import { CalendarDays, Check, ChevronLeft, ChevronRight, FolderKanban, Plus, RefreshCw } from "lucide-react"
import { getCalendarRange, type CalendarApiEvent } from "@/features/calendar/calendarApi"
import { DailySummaryPanel } from "@/features/daily-summary/DailySummaryPanel"
import {
  fetchOrcaSnapshot,
  shouldRenderHomeOrcaSection,
  type OrcaSnapshotResponse,
} from "@/features/orca/orcaSnapshotApi"
import { TodayOrcaFollowUpSection } from "@/features/orca/TodayOrcaFollowUpSection"
import {
  compareCalendarApiEvents,
  getCalendarEventLocalDateKeys,
  isCalendarEventOnLocalDate,
  isCalendarEventUpcoming,
  toLocalDateKey,
} from "./dateUtils"
import {
  buildTodoStatusReason,
  changeRuntimeTodoStatus,
  createRuntimeTodo,
  RUNTIME_WORK_CHANGED_EVENT,
  runtimeApiErrorMessage,
  type RuntimeTodo,
} from "./runtimeWorkApi"
import { TodayCapturesCard } from "./TodayCapturesCard"
import { TodayFocus } from "./TodayFocus"
import { TodayFollowUpCard } from "./TodayFollowUpCard"
import { useLocalNow } from "./useLocalNow"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

/** Compact single-screen Today dashboard backed purely by Persona SQLite runtime data. */
export function WorkspaceOverview() {
  const {
    runtimeProjects,
    runtimeTodos,
    runtimeLoading,
    runtimeErrors,
    refreshRuntime,
  } = useWorkspaceSnapshot()
  const now = useLocalNow(() => {
    void refreshRuntime()
  })

  const [newTitle, setNewTitle] = useState("")
  const [newDueDate, setNewDueDate] = useState("")
  const [creating, setCreating] = useState(false)
  const [busyTodoId, setBusyTodoId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState("")
  const [feedbackError, setFeedbackError] = useState("")
  const [refreshTick, setRefreshTick] = useState(0)
  const [orcaSnapshot, setOrcaSnapshot] = useState<OrcaSnapshotResponse | null>(null)

  useEffect(() => {
    let active = true
    void fetchOrcaSnapshot().then((next) => {
      if (active) setOrcaSnapshot(next)
    })
    return () => {
      active = false
    }
  }, [refreshTick])

  const showOrcaFollowUp = shouldRenderHomeOrcaSection(orcaSnapshot)
  const orcaOpenCount = showOrcaFollowUp && orcaSnapshot?.snapshot
    ? orcaSnapshot.snapshot.items.length
    : 0

  const todayKey = now ? toLocalDateKey(now) : ""

  const { open, waiting, done, progress, activeProjects } = useMemo(() => {
    const openItems = runtimeTodos
      .filter((todo) => todo.status === "open")
      .sort((a, b) => (a.due_date || "9999-99-99").localeCompare(b.due_date || "9999-99-99"))
    const waitingItems = runtimeTodos.filter((todo) => todo.status === "waiting")
    const doneItems = runtimeTodos.filter((todo) => todo.status === "done")
    const activeTotal = openItems.length + waitingItems.length + doneItems.length
    return {
      open: openItems,
      waiting: waitingItems,
      done: doneItems.length,
      progress: activeTotal ? Math.round((doneItems.length / activeTotal) * 100) : 0,
      activeProjects: runtimeProjects.filter((project) => project.status === "active"),
    }
  }, [runtimeTodos, runtimeProjects])

  const runtimeErrorBanner = runtimeErrors.projects && runtimeErrors.todos
    ? "Persona API 未连接，暂无法读取项目与待办。"
    : runtimeErrors.todos || runtimeErrors.projects || ""

  async function handleQuickAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = newTitle.trim()
    if (!trimmed || creating) return
    setCreating(true)
    setFeedback("")
    setFeedbackError("")
    try {
      await createRuntimeTodo({
        title: trimmed,
        ...(newDueDate ? { dueDate: newDueDate } : {}),
      })
      setNewTitle("")
      setNewDueDate("")
      setFeedback("已添加待办")
    } catch (cause) {
      setFeedbackError(runtimeApiErrorMessage(cause, "创建失败，请确认 Persona API 在线。"))
    } finally {
      setCreating(false)
    }
  }

  async function handleCompleteTodo(todo: RuntimeTodo) {
    if (busyTodoId) return
    setBusyTodoId(todo.id)
    setFeedback("")
    setFeedbackError("")
    try {
      await changeRuntimeTodoStatus({
        id: todo.id,
        status: "done",
        reason: buildTodoStatusReason(todo.title, "done"),
      })
      setFeedback(`已完成「${todo.title.slice(0, 20)}${todo.title.length > 20 ? "…" : ""}」`)
    } catch (cause) {
      setFeedbackError(runtimeApiErrorMessage(cause, "更新失败，请刷新重试。"))
    } finally {
      setBusyTodoId(null)
    }
  }

  function handleRefreshAll() {
    void refreshRuntime()
    setRefreshTick((current) => current + 1)
  }

  return (
    <main id="overview" className="today-dashboard">
      <div className="today-top-zone">
        <header className="today-header">
          <div className="today-header-left">
            <h1>今日</h1>
            <span className="today-date">
              {now?.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "short" }) ?? "今天"}
            </span>
            <span className="today-stat-line">
              {runtimeLoading && runtimeTodos.length === 0
                ? "同步中…"
                : `待办 ${open.length} · 等待 ${waiting.length} · 项目 ${activeProjects.length} · 完成 ${progress}%`}
            </span>
          </div>
          <div className="today-header-actions">
            <Link href="/plan" className="quiet-button">计划</Link>
            <Link href="/calendar" className="quiet-button"><CalendarDays size={13} />日历</Link>
            <button
              type="button"
              className="quiet-button"
              onClick={handleRefreshAll}
              disabled={runtimeLoading}
              aria-label="刷新数据"
            >
              <RefreshCw size={13} />刷新
            </button>
          </div>
        </header>

        <div className="today-controls-row">
          <form className="today-quick-add" onSubmit={(event) => void handleQuickAdd(event)}>
            <input
              type="text"
              maxLength={500}
              value={newTitle}
              placeholder="快速新建待办…"
              aria-label="新建今日待办"
              disabled={creating}
              onChange={(event) => setNewTitle(event.target.value)}
            />
            <input
              type="date"
              value={newDueDate}
              aria-label="待办截止日期"
              disabled={creating}
              onChange={(event) => setNewDueDate(event.target.value)}
            />
            <button
              type="submit"
              className="compact-button active"
              disabled={creating || !newTitle.trim()}
              aria-label="添加待办"
            >
              <Plus size={14} />
            </button>
          </form>
          <TodayFocus />
        </div>

        {runtimeErrorBanner ? (
          <p className="today-inline-banner error" role="status">{runtimeErrorBanner}</p>
        ) : null}
        {feedback ? <p className="today-inline-banner" role="status">{feedback}</p> : null}
        {feedbackError ? <p className="today-inline-banner error" role="alert">{feedbackError}</p> : null}
      </div>

      <section className="today-core-grid" aria-label="工作主区">
        <article className="today-card today-todos-card">
          <header className="today-card-head">
            <div className="today-card-title">
              <h2>今日待办</h2>
              <span className="today-count-pill">{open.length}</span>
              <span className="today-card-sub">完成 {done}/{open.length + waiting.length + done}</span>
            </div>
            <Link href="/plan?tab=actions" className="text-button">全部<ChevronRight size={13} /></Link>
          </header>
          <div className="today-card-scroll">
            <ul className="today-todo-list">
              {open.slice(0, 30).map((todo) => (
                <li key={todo.id}>
                  <button
                    type="button"
                    className="check today-inline-check"
                    aria-label={`勾选完成：${todo.title}`}
                    disabled={busyTodoId === todo.id}
                    onClick={() => void handleCompleteTodo(todo)}
                  >
                    <Check size={10} />
                  </button>
                  <Link href="/plan?tab=actions" title={todo.title}>{todo.title}</Link>
                  <time className={todayKey && todo.due_date && todo.due_date < todayKey ? "overdue-time" : ""}>
                    {todo.due_date ? todo.due_date.slice(5) : "未排期"}
                  </time>
                </li>
              ))}
            </ul>
            {!runtimeLoading && open.length === 0 ? <p className="today-empty">暂无待办</p> : null}
          </div>
        </article>

        <OverviewCalendar now={now} refreshTick={refreshTick} />

        <article className="today-card today-projects-card">
          <header className="today-card-head">
            <div className="today-card-title">
              <h2>活跃项目</h2>
              <span className="today-count-pill">{activeProjects.length}</span>
            </div>
            <Link href="/plan?tab=projects" className="text-button">全部<ChevronRight size={13} /></Link>
          </header>
          <div className="today-card-scroll">
            <div className="today-project-list">
              {activeProjects.slice(0, 20).map((project) => {
                const projectTodos = runtimeTodos.filter((todo) => todo.project_id === project.id && todo.status !== "cancelled")
                const doneCount = projectTodos.filter((todo) => todo.status === "done").length
                const percent = projectTodos.length ? Math.round((doneCount / projectTodos.length) * 100) : 0
                return (
                  <Link key={project.id} href="/plan?tab=projects" className="today-project-row">
                    <span className="today-project-name">
                      <FolderKanban size={13} aria-hidden="true" />
                      <span title={project.name}>{project.name}</span>
                    </span>
                    <span className="today-project-meta">
                      <span className="mini-progress"><i style={{ width: `${percent}%` }} /></span>
                      <b>{projectTodos.length ? `${doneCount}/${projectTodos.length}` : "进行中"}</b>
                    </span>
                  </Link>
                )
              })}
            </div>
            {!runtimeLoading && activeProjects.length === 0 ? <p className="today-empty">暂无活跃项目</p> : null}
          </div>
        </article>
      </section>

      <section id="daily-note" className="today-bottom-grid" aria-label="生活收口区">
        <TodayCapturesCard todayKey={todayKey} refreshTick={refreshTick} />
        <DailySummaryPanel compact refreshTick={refreshTick} />
        <TodayFollowUpCard
          waitingTodos={waiting}
          runtimeLoading={runtimeLoading}
          refreshTick={refreshTick}
          extraSlot={showOrcaFollowUp && orcaSnapshot ? <TodayOrcaFollowUpSection data={orcaSnapshot} /> : undefined}
          extraCount={orcaOpenCount}
        />
      </section>
    </main>
  )
}

function OverviewCalendar({ now, refreshTick }: { now: Date | null; refreshTick: number }) {
  const todayKey = now ? toLocalDateKey(now) : ""
  const [cursor, setCursor] = useState<Date | null>(null)
  const [events, setEvents] = useState<CalendarApiEvent[]>([])
  const [unavailable, setUnavailable] = useState(false)
  const [eventRefreshTick, setEventRefreshTick] = useState(0)

  useEffect(() => {
    const onRuntimeChanged = () => setEventRefreshTick((current) => current + 1)
    window.addEventListener(RUNTIME_WORK_CHANGED_EVENT, onRuntimeChanged)
    return () => window.removeEventListener(RUNTIME_WORK_CHANGED_EVENT, onRuntimeChanged)
  }, [])

  useEffect(() => {
    if (!now) return
    setCursor((current) => current ?? new Date(now.getFullYear(), now.getMonth(), 1))
  }, [now])

  const year = cursor?.getFullYear() ?? 2000
  const month = cursor?.getMonth() ?? 0

  useEffect(() => {
    if (!cursor) return
    let active = true
    const monthStart = toLocalDateKey(new Date(year, month, 1))
    const monthEnd = toLocalDateKey(new Date(year, month + 1, 0))
    void getCalendarRange(monthStart, monthEnd)
      .then((data) => {
        if (active) {
          setEvents(data.events)
          setUnavailable(false)
        }
      })
      .catch(() => {
        if (active) {
          setEvents([])
          setUnavailable(true)
        }
      })
    return () => { active = false }
  }, [year, month, Boolean(cursor), todayKey, refreshTick, eventRefreshTick])

  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  const cells = Array.from({ length: 42 }, (_, index) => new Date(year, month, 1 - offset + index))

  const eventDateSet = useMemo(() => {
    const keys = new Set<string>()
    for (const event of events) {
      for (const key of getCalendarEventLocalDateKeys(event)) {
        keys.add(key)
      }
    }
    return keys
  }, [events])

  const todayEvents = useMemo(
    () => (todayKey ? events.filter((event) => !event.completed && isCalendarEventOnLocalDate(event, todayKey)).sort(compareCalendarApiEvents) : []),
    [events, todayKey],
  )

  const upcomingList = useMemo(() => {
    if (!now) return []
    return events
      .filter((event) => isCalendarEventUpcoming(event, now))
      .sort(compareCalendarApiEvents)
      .slice(0, 12)
  }, [events, now])

  function formatEventLabel(event: CalendarApiEvent): string {
    if (event.schedule.kind === "timed") {
      const start = new Date(event.schedule.startsAt)
      const isToday = todayKey && toLocalDateKey(start) === todayKey
      const hhmm = start.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
      return isToday ? hhmm : `${toLocalDateKey(start).slice(5)} ${hhmm}`
    }
    return todayKey && isCalendarEventOnLocalDate(event, todayKey) ? "全天" : event.schedule.startDate.slice(5)
  }

  return (
    <article className="today-card today-calendar-card">
      <header className="today-card-head">
        <div className="today-card-title">
          <h2>日程</h2>
          {todayEvents.length > 0 ? <span className="today-count-pill">今日 {todayEvents.length}</span> : null}
        </div>
        <div className="today-cal-controls">
          <button type="button" aria-label="上个月" onClick={() => setCursor(new Date(year, month - 1, 1))}><ChevronLeft size={13} /></button>
          <span>{cursor ? `${year}.${String(month + 1).padStart(2, "0")}` : ""}</span>
          <button type="button" aria-label="下个月" onClick={() => setCursor(new Date(year, month + 1, 1))}><ChevronRight size={13} /></button>
          <Link href="/calendar" className="text-button">全部<ChevronRight size={13} /></Link>
        </div>
      </header>

      <div className="today-mini-cal">
        <div className="calendar-week">{["一", "二", "三", "四", "五", "六", "日"].map((day) => <span key={day}>{day}</span>)}</div>
        <div className="calendar-days">
          {cursor && cells.map((date) => {
            const key = toLocalDateKey(date)
            const isToday = Boolean(todayKey && key === todayKey)
            const hasEvent = eventDateSet.has(key)
            return (
              <span
                key={key}
                className={`${isToday ? "today" : date.getMonth() !== month ? "muted-day" : ""}${hasEvent ? " has-event" : ""}`}
              >
                {date.getDate()}
              </span>
            )
          })}
        </div>
      </div>

      <div className="today-upcoming-list">
        {upcomingList.length > 0 ? (
          upcomingList.map((event) => (
            <Link key={event.id} href="/calendar" className="today-upcoming-row">
              <span className="event-dot" />
              <time>{formatEventLabel(event)}</time>
              <strong title={event.title}>{event.title}</strong>
            </Link>
          ))
        ) : (
          <p className="today-empty">{unavailable ? "API 未连接" : "近期无日程"}</p>
        )}
      </div>
    </article>
  )
}
