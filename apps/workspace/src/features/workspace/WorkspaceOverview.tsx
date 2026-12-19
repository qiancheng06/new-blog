"use client"

import { useEffect, useMemo, useState, type FormEvent } from "react"
import Link from "next/link"
import { Check, ChevronLeft, ChevronRight, PanelRightClose, Plus } from "lucide-react"
import { getCalendarRange, type CalendarApiEvent } from "@/features/calendar/calendarApi"
import { DailySummaryPanel } from "@/features/daily-summary/DailySummaryPanel"
import {
  fetchOrcaSnapshot,
  shouldRenderHomeOrcaSection,
  type OrcaSnapshotResponse,
} from "@/features/orca/orcaSnapshotApi"
import { TodayOrcaFollowUpSection } from "@/features/orca/TodayOrcaFollowUpSection"
import { useWorkspaceShellControls } from "./ApplicationFrame"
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
import { TodayAgentCanvas } from "./TodayAgentCanvas"
import { TodayFollowUpCard } from "./TodayFollowUpCard"
import { useLocalNow } from "./useLocalNow"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

/** Plan B Today home workspace: Center Companion Agent C-position + collapsible right Today context rail. */
export function WorkspaceOverview() {
  const {
    runtimeProjects,
    runtimeTodos,
    runtimeLoading,
    runtimeErrors,
    refreshRuntime,
  } = useWorkspaceSnapshot()
  const { todayRailOpen, toggleTodayRail } = useWorkspaceShellControls()
  const now = useLocalNow(() => {
    void refreshRuntime()
  })

  const [newTitle, setNewTitle] = useState("")
  const [creating, setCreating] = useState(false)
  const [busyTodoId, setBusyTodoId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState("")
  const [feedbackError, setFeedbackError] = useState("")
  const [refreshTick, setRefreshTick] = useState(0)
  const [orcaSnapshot, setOrcaSnapshot] = useState<OrcaSnapshotResponse | null>(null)
  const [summaryCollapsed, setSummaryCollapsed] = useState(false)
  const [followUpCollapsed, setFollowUpCollapsed] = useState(false)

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
    ? "Persona API 未连接，暂无法读取待办。"
    : runtimeErrors.todos || runtimeErrors.projects || ""

  async function handleQuickAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = newTitle.trim()
    if (!trimmed || creating) return
    setCreating(true)
    setFeedback("")
    setFeedbackError("")
    try {
      await createRuntimeTodo({ title: trimmed })
      setNewTitle("")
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
      setFeedback(`已完成「${todo.title.slice(0, 18)}${todo.title.length > 18 ? "…" : ""}」`)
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
    <main id="overview" className={`today-dashboard today-planb-layout ${todayRailOpen ? "rail-open" : "rail-collapsed"}`}>
      <TodayAgentCanvas
        now={now}
        openCount={open.length}
        waitingCount={waiting.length}
        activeProjectCount={activeProjects.length}
        progress={progress}
        runtimeLoading={runtimeLoading}
        onRefreshAll={handleRefreshAll}
      />

      {todayRailOpen ? (
        <aside id="today-context-rail" className="today-context-rail" aria-label="今日上下文栏">
          <header className="today-rail-header">
            <div className="today-rail-header-title">
              <strong>今日上下文</strong>
              <Link href="/plan" className="today-rail-quicklink">计划</Link>
              <Link href="/calendar" className="today-rail-quicklink">日历</Link>
            </div>
            <button
              type="button"
              className="today-card-icon-btn"
              onClick={toggleTodayRail}
              title="收起今日上下文栏"
              aria-label="收起今日上下文栏"
            >
              <PanelRightClose size={13} aria-hidden="true" />
            </button>
          </header>

          <form className="today-rail-quick-add" onSubmit={(event) => void handleQuickAdd(event)}>
            <input
              type="text"
              maxLength={500}
              value={newTitle}
              placeholder="新建待办…"
              aria-label="新建今日待办"
              disabled={creating}
              onChange={(event) => setNewTitle(event.target.value)}
            />
            <button
              type="submit"
              className="today-rail-add-btn"
              disabled={creating || !newTitle.trim()}
              aria-label="添加待办"
              title="回车添加"
            >
              <Plus size={13} aria-hidden="true" />
            </button>
          </form>

          {runtimeErrorBanner ? (
            <p className="today-rail-banner error" role="status">{runtimeErrorBanner}</p>
          ) : null}
          {feedback ? <p className="today-rail-banner" role="status">{feedback}</p> : null}
          {feedbackError ? <p className="today-rail-banner error" role="alert">{feedbackError}</p> : null}

          <div className="today-rail-stack">
            <section className="today-rail-section today-rail-todos" aria-label="今日待办">
              <header className="today-rail-sec-head">
                <div className="today-card-title">
                  <h2>今日待办</h2>
                  <span className="today-count-pill">{open.length}</span>
                  <span className="today-card-sub">完成 {done}/{open.length + waiting.length + done}</span>
                </div>
                <Link href="/plan?tab=actions" className="text-button">
                  全部<ChevronRight size={12} aria-hidden="true" />
                </Link>
              </header>
              <div className="today-rail-scroll">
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
                        <Check size={9} aria-hidden="true" />
                      </button>
                      <Link href="/plan?tab=actions" title={todo.title}>{todo.title}</Link>
                      <time className={`today-due-pill ${todayKey && todo.due_date && todo.due_date < todayKey ? "overdue-time" : ""}`}>
                        {todo.due_date ? todo.due_date.slice(5) : "未排期"}
                      </time>
                    </li>
                  ))}
                </ul>
                {!runtimeLoading && open.length === 0 ? <p className="today-empty">暂无待办</p> : null}
              </div>
            </section>

            <OverviewCalendar now={now} refreshTick={refreshTick} />

            <section id="daily-note" className="today-rail-bottom" aria-label="总结与待跟进">
              <DailySummaryPanel
                compact
                refreshTick={refreshTick}
                collapsible
                collapsed={summaryCollapsed}
                onToggleCollapse={() => setSummaryCollapsed((current) => !current)}
              />
              <TodayFollowUpCard
                waitingTodos={waiting}
                runtimeLoading={runtimeLoading}
                refreshTick={refreshTick}
                collapsible
                collapsed={followUpCollapsed}
                onToggleCollapse={() => setFollowUpCollapsed((current) => !current)}
                extraSlot={showOrcaFollowUp && orcaSnapshot ? <TodayOrcaFollowUpSection data={orcaSnapshot} /> : undefined}
                extraCount={orcaOpenCount}
              />
            </section>
          </div>
        </aside>
      ) : null}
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
          setEvents(Array.isArray(data?.events) ? data.events : [])
          setUnavailable(false)
        }
      })
      .catch(() => {
        if (active) {
          setEvents([])
          setUnavailable(true)
        }
      })
    return () => {
      active = false
    }
  }, [year, month, Boolean(cursor), todayKey, refreshTick, eventRefreshTick])

  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const totalCells = offset + daysInMonth > 35 ? 42 : 35
  const cells = Array.from({ length: totalCells }, (_, index) => new Date(year, month, 1 - offset + index))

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
      .slice(0, 10)
  }, [events, now])

  function formatEventLabel(event: CalendarApiEvent): string {
    if (event.schedule.kind === "timed") {
      const start = new Date(event.schedule.startsAt)
      const isToday = todayKey && toLocalDateKey(start) === todayKey
      const hhmm = start.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })
      return isToday ? hhmm : `${toLocalDateKey(start).slice(5)} ${hhmm}`
    }
    return todayKey && isCalendarEventOnLocalDate(event, todayKey) ? "全天" : event.schedule.startDate.slice(5)
  }

  return (
    <section className="today-rail-section today-rail-calendar" aria-label="迷你日历与今日日程">
      <header className="today-rail-sec-head">
        <div className="today-card-title">
          <h2>日程</h2>
          {todayEvents.length > 0 ? <span className="today-count-pill">今日 {todayEvents.length}</span> : null}
        </div>
        <div className="today-cal-controls">
          <button type="button" aria-label="上个月" onClick={() => setCursor(new Date(year, month - 1, 1))}>
            <ChevronLeft size={12} aria-hidden="true" />
          </button>
          <span>{cursor ? `${year}.${String(month + 1).padStart(2, "0")}` : ""}</span>
          <button type="button" aria-label="下个月" onClick={() => setCursor(new Date(year, month + 1, 1))}>
            <ChevronRight size={12} aria-hidden="true" />
          </button>
          <Link href="/calendar" className="text-button">
            全部<ChevronRight size={12} aria-hidden="true" />
          </Link>
        </div>
      </header>

      <div className="today-mini-cal">
        <div className="calendar-week">
          {["一", "二", "三", "四", "五", "六", "日"].map((day) => <span key={day}>{day}</span>)}
        </div>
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

      <div className="today-upcoming-list today-rail-schedule-list">
        {upcomingList.length > 0 ? (
          upcomingList.map((event) => (
            <Link key={event.id} href="/calendar" className="today-schedule-block">
              <time>{formatEventLabel(event)}</time>
              <strong title={event.title}>{event.title}</strong>
            </Link>
          ))
        ) : (
          <p className="today-empty">{unavailable ? "API 未连接" : "近期无日程"}</p>
        )}
      </div>
    </section>
  )
}
