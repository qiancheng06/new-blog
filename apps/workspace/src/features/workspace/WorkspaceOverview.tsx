"use client"

import { useEffect, useMemo, useState, type FormEvent } from "react"
import Link from "next/link"
import { CalendarDays, Check, ChevronLeft, ChevronRight, FolderKanban, Plus, RefreshCw, Sparkles } from "lucide-react"
import { getCalendarRange, type CalendarApiEvent } from "@/features/calendar/calendarApi"
import { DailySummaryPanel } from "@/features/daily-summary/DailySummaryPanel"
import {
  compareCalendarApiEvents,
  getCalendarEventLocalDateKeys,
  isCalendarEventOnLocalDate,
  isCalendarEventUpcoming,
  toLocalDateKey,
} from "./dateUtils"
import { HomeQuickActions } from "./HomeQuickActions"
import {
  buildTodoStatusReason,
  changeRuntimeTodoStatus,
  createRuntimeTodo,
  runtimeApiErrorMessage,
  type RuntimeTodo,
} from "./runtimeWorkApi"
import { TodayFocus } from "./TodayFocus"
import { useLocalNow } from "./useLocalNow"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

/** Today home page backed purely by Persona SQLite runtime data (todos, projects, calendar, daily summary). */
export function WorkspaceOverview() {
  const {
    runtimeProjects,
    runtimeProjectsTotal,
    runtimeTodos,
    runtimeTodosTotal,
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

  const todayKey = now ? toLocalDateKey(now) : ""

  const { open, waiting, done, progress, priority, activeProjects } = useMemo(() => {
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
      priority: openItems[0],
      activeProjects: runtimeProjects.filter((project) => project.status === "active"),
    }
  }, [runtimeTodos, runtimeProjects])

  const runtimeErrorMessages = Object.values(runtimeErrors).filter(Boolean)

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
      setFeedback("已添加到运行待办。")
    } catch (cause) {
      setFeedbackError(runtimeApiErrorMessage(cause, "创建待办失败，请确认 Persona API 在线。"))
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
      setFeedback(`已完成「${todo.title.slice(0, 24)}${todo.title.length > 24 ? "…" : ""}」。`)
    } catch (cause) {
      setFeedbackError(runtimeApiErrorMessage(cause, "完成待办失败，请刷新后重试。"))
    } finally {
      setBusyTodoId(null)
    }
  }

  return (
    <main id="overview">
      <div className="page-heading">
        <div className="title-line">
          <h1>今日</h1>
          <span className="heading-date">
            {now?.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" }) ?? "个人工作区"}
          </span>
        </div>
        <div className="heading-actions">
          <Link href="/calendar" className="quiet-button"><CalendarDays size={15} />日历</Link>
          <button type="button" className="quiet-button" onClick={() => void refreshRuntime()} disabled={runtimeLoading}>
            <RefreshCw size={14} />刷新
          </button>
        </div>
      </div>

      <section className="context-banner">
        <div className="context-kicker"><Sparkles size={15} />PERSONA SQLITE 运行态</div>
        <div className="context-main">
          <div>
            <h2>今日工作台</h2>
            <p>
              {runtimeLoading && runtimeTodos.length === 0
                ? "正在读取 Persona SQLite 运行数据…"
                : `${open.length} 项待处理 · ${waiting.length} 项等待中 · ${activeProjects.length} 个活跃项目（共 ${runtimeTodosTotal} 条待办 / ${runtimeProjectsTotal} 个项目）`}
            </p>
          </div>
          <Link href="/plan" className="outline-button">打开计划<ChevronRight size={15} /></Link>
        </div>
      </section>

      {runtimeErrorMessages.length > 0 ? (
        <p className="demo-state" role="status">{runtimeErrorMessages.join(" ")}</p>
      ) : null}

      <TodayFocus />

      <div className="section-heading">
        <div>
          <p className="eyebrow">此刻</p>
          <h2>需要你关注的事情</h2>
        </div>
        <Link href="/plan?tab=actions" className="text-button">查看全部<ChevronRight size={15} /></Link>
      </div>

      <div className="attention-grid">
        <article className="feature-card priority-card">
          <div className="card-topline">
            <span className="status-label"><span className="status-dot blue" />首要事项</span>
            <span className="source-count">{priority?.due_date || "未排期"}</span>
          </div>
          <h3>{runtimeLoading && !priority ? "正在读取运行待办" : priority?.title || "暂无待处理事项"}</h3>
          <p>
            {priority
              ? (todayKey && priority.due_date && priority.due_date < todayKey
                  ? "这件事已经逾期，可以从这里继续推进。"
                  : todayKey && priority.due_date === todayKey
                    ? "这件事计划今天完成，先把注意力留给它。"
                    : "先把注意力留给这件事。")
              : "可以在下方直接新建今日待办，或前往「计划」整理项目。"}
          </p>
          <div className="card-meta"><span><FolderKanban size={14} />Persona SQLite 运行待办</span></div>
          {priority ? (
            <div className="today-card-actions">
              <button
                type="button"
                className="primary-button"
                disabled={busyTodoId === priority.id}
                onClick={() => void handleCompleteTodo(priority)}
              >
                <Check size={15} />标记完成
              </button>
              <Link href="/plan?tab=actions" className="quiet-button">进入计划<ChevronRight size={15} /></Link>
            </div>
          ) : (
            <Link href="/plan?tab=actions" className="primary-button">打开计划<ChevronRight size={16} /></Link>
          )}
        </article>

        <article className="feature-card session-card">
          <div className="card-topline">
            <span className="status-label"><span className="status-dot green" />行动进度</span>
            <span className="session-state">{open.length ? "持续推进" : "已清空"}</span>
          </div>
          <h3>一步一步，完成计划</h3>
          <p>已完成 {done} 项，待处理 {open.length} 项，等待中 {waiting.length} 项。</p>
          <div className="session-time">{progress}%</div>
          <div className="progress-track" role="progressbar" aria-label="运行待办完成比例" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${progress}%` }} />
          </div>
          <div className="card-bottom">
            <span>Persona SQLite 实时统计</span>
            <Link href="/plan?tab=actions" className="quiet-button">继续<ChevronRight size={15} /></Link>
          </div>
        </article>
      </div>

      <div className="module-grid">
        <article className="module-card">
          <div className="module-title">
            <div><p className="eyebrow">今日待办</p><h3>快速推进</h3></div>
            <Link href="/plan?tab=actions" className="text-button">全部 ({open.length})<ChevronRight size={14} /></Link>
          </div>

          <form className="today-quick-add" onSubmit={(event) => void handleQuickAdd(event)}>
            <input
              type="text"
              maxLength={500}
              value={newTitle}
              placeholder="新建一条待办…"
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
            <button type="submit" className="compact-button active" disabled={creating || !newTitle.trim()} aria-label="添加待办">
              <Plus size={14} />
            </button>
          </form>

          {feedback ? <p className="today-inline-feedback" role="status">{feedback}</p> : null}
          {feedbackError ? <p className="today-inline-feedback error" role="alert">{feedbackError}</p> : null}

          <ul className="task-list">
            {open.slice(0, 5).map((todo) => (
              <li key={todo.id}>
                <button
                  type="button"
                  className="check today-inline-check"
                  aria-label={`勾选完成：${todo.title}`}
                  disabled={busyTodoId === todo.id}
                  onClick={() => void handleCompleteTodo(todo)}
                >
                  <Check size={11} />
                </button>
                <Link href="/plan?tab=actions" title={todo.title}>{todo.title}</Link>
                <time className={todayKey && todo.due_date && todo.due_date < todayKey ? "overdue-time" : ""}>
                  {todo.due_date || "未排期"}
                </time>
              </li>
            ))}
          </ul>
          {!runtimeLoading && open.length === 0 ? <p className="heading-subtitle">暂无待处理事项。</p> : null}
          <Link href="/plan?tab=actions" className="module-link">查看全部行动<ChevronRight size={15} /></Link>
        </article>

        <article className="module-card">
          <div className="module-title">
            <div><p className="eyebrow">项目</p><h3>活跃运行项目</h3></div>
            <Link href="/plan?tab=projects" className="text-button">查看全部<ChevronRight size={14} /></Link>
          </div>
          <div className="project-list">
            {activeProjects.slice(0, 5).map((project) => {
              const projectTodos = runtimeTodos.filter((todo) => todo.project_id === project.id && todo.status !== "cancelled")
              const doneCount = projectTodos.filter((todo) => todo.status === "done").length
              const percent = projectTodos.length ? Math.round((doneCount / projectTodos.length) * 100) : 0
              return (
                <Link key={project.id} href="/plan?tab=projects" className="project-row">
                  <span className="project-icon"><FolderKanban size={14} /></span>
                  <span>{project.name}</span>
                  <span className="mini-progress"><i style={{ width: `${percent}%` }} /></span>
                  <b>{projectTodos.length ? `${percent}%` : "进行中"}</b>
                </Link>
              )
            })}
          </div>
          {!runtimeLoading && activeProjects.length === 0 ? <p className="heading-subtitle">暂无活跃运行项目。</p> : null}
          <Link href="/plan?tab=projects" className="module-link">管理运行项目<ChevronRight size={15} /></Link>
        </article>

        <OverviewCalendar now={now} />
      </div>

      <section id="daily-note" className="demo-extras">
        <DailySummaryPanel />
        <HomeQuickActions />
      </section>
    </main>
  )
}

function OverviewCalendar({ now }: { now: Date | null }) {
  const todayKey = now ? toLocalDateKey(now) : ""
  const [cursor, setCursor] = useState<Date | null>(null)
  const [events, setEvents] = useState<CalendarApiEvent[]>([])
  const [unavailable, setUnavailable] = useState(false)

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
  }, [year, month, Boolean(cursor), todayKey])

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

  const upcoming = useMemo(() => {
    if (!now) return undefined
    return events
      .filter((event) => isCalendarEventUpcoming(event, now))
      .sort(compareCalendarApiEvents)[0]
  }, [events, now])

  const upcomingTimeLabel = upcoming
    ? upcoming.schedule.kind === "timed"
      ? new Date(upcoming.schedule.startsAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
      : todayKey && isCalendarEventOnLocalDate(upcoming, todayKey)
        ? "今日全天"
        : upcoming.schedule.startDate.slice(5)
    : "日程"

  return (
    <article className="module-card calendar-card">
      <div className="module-title">
        <div>
          <p className="eyebrow">日历{todayEvents.length ? ` · 今日 ${todayEvents.length} 项` : ""}</p>
          <h3>今日与即将开始</h3>
        </div>
        <Link href="/calendar" className="text-button">全部<ChevronRight size={14} /></Link>
      </div>
      <div className="calendar-header">
        <button type="button" aria-label="上个月" onClick={() => setCursor(new Date(year, month - 1, 1))}><ChevronLeft size={16} /></button>
        <strong>{cursor ? `${year} 年 ${month + 1} 月` : "日历"}</strong>
        <button type="button" aria-label="下个月" onClick={() => setCursor(new Date(year, month + 1, 1))}><ChevronRight size={16} /></button>
      </div>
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
      <div className="event-row">
        <span className="event-dot" />
        <span>{upcomingTimeLabel}</span>
        <strong>{upcoming?.title || (unavailable ? "连接 Persona API 后查看日程" : "暂无即将开始的安排")}</strong>
      </div>
      <Link href="/calendar" className="module-link">打开日历<ChevronRight size={15} /></Link>
    </article>
  )
}
