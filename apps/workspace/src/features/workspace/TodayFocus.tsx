"use client"

import { ArrowRight, Check, CircleAlert, Clock3, FolderKanban, Layers3 } from "lucide-react"
import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { SkeletonRows, StateBlock } from "@/shared/ui/StateBlock"
import { toLocalDateKey } from "./dateUtils"
import {
  buildTodoStatusReason,
  changeRuntimeTodoStatus,
  getRuntimeWorkingState,
  runtimeApiErrorMessage,
  type RuntimeTodo,
  type RuntimeWorkingState,
} from "./runtimeWorkApi"
import { useLocalNow } from "./useLocalNow"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

/**
 * 今日焦点：工作台首屏专注与行动摘要区。
 * 直接读取 Persona SQLite 运行数据（项目 / 待办 / 工作状态），支持跨午夜自动刷新与页内勾选完成。
 */
export function TodayFocus() {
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
  const [workingState, setWorkingState] = useState<RuntimeWorkingState | null>(null)
  const [busyTodoId, setBusyTodoId] = useState<string | null>(null)
  const [actionError, setActionError] = useState("")

  useEffect(() => {
    let active = true
    void getRuntimeWorkingState()
      .then((state) => {
        if (active) setWorkingState(state)
      })
      .catch(() => {
        if (active) setWorkingState(null)
      })
    return () => {
      active = false
    }
  }, [runtimeProjects.length])

  const todayKey = now ? toLocalDateKey(now) : ""

  const summary = useMemo(() => {
    const open = runtimeTodos
      .filter((todo) => todo.status === "open")
      .sort((a, b) => (a.due_date || "9999-99-99").localeCompare(b.due_date || "9999-99-99"))
    const overdue = open.filter((todo) => todayKey && todo.due_date && todo.due_date < todayKey)
    const dueToday = open.filter((todo) => todayKey && todo.due_date === todayKey)
    const upcoming = open.filter((todo) => !todo.due_date || !todayKey || todo.due_date > todayKey)
    const waiting = runtimeTodos.filter((todo) => todo.status === "waiting")
    const activeProjects = runtimeProjects.filter((project) => project.status === "active")
    return {
      activeProjects,
      overdue,
      dueToday,
      waiting,
      focus: [...overdue, ...dueToday, ...upcoming].slice(0, 5),
    }
  }, [todayKey, runtimeProjects, runtimeTodos])

  const currentProject = useMemo(
    () => runtimeProjects.find((project) => project.id === workingState?.current_project_id) ?? null,
    [runtimeProjects, workingState],
  )

  const dateLabel = now
    ? now.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" })
    : "今天"

  const loadError = runtimeErrors.todos || runtimeErrors.projects || ""

  async function completeTodo(todo: RuntimeTodo) {
    setBusyTodoId(todo.id)
    setActionError("")
    try {
      await changeRuntimeTodoStatus({
        id: todo.id,
        status: "done",
        reason: buildTodoStatusReason(todo.title, "done"),
      })
    } catch (cause) {
      setActionError(runtimeApiErrorMessage(cause, "更新待办状态失败，请稍后重试。"))
    } finally {
      setBusyTodoId(null)
    }
  }

  return (
    <section className="overview-panel focus-panel" id="today-focus" aria-label="今日焦点">
      <header className="focus-head">
        <div>
          <h2>今日焦点</h2>
          <p>
            {dateLabel}
            {!runtimeLoading && !loadError
              ? ` · ${summary.overdue.length} 项逾期 · ${summary.dueToday.length} 项今日到期 · ${summary.waiting.length} 项等待中 · ${summary.activeProjects.length} 个活跃项目`
              : ""}
          </p>
        </div>
        <Link href="/focus" className="quiet-button">
          <Layers3 size={14} />
          {currentProject ? `专注：${currentProject.name}` : "设置专注上下文"}
        </Link>
      </header>

      {workingState && (workingState.active_topics.length > 0 || workingState.current_questions.length > 0) ? (
        <div className="focus-context-strip">
          {workingState.active_topics.map((topic) => (
            <span key={topic} className="focus-topic-pill">#{topic}</span>
          ))}
          {workingState.current_questions[0] ? (
            <span className="focus-question-preview">当前问题：{workingState.current_questions[0]}</span>
          ) : null}
        </div>
      ) : null}

      {runtimeLoading && runtimeTodos.length === 0 && runtimeProjects.length === 0 ? <SkeletonRows rows={2} /> : null}
      {!runtimeLoading && loadError ? <StateBlock title="运行焦点暂不可用" message={loadError} tone="error" /> : null}
      {actionError ? <p className="demo-state" role="alert">{actionError}</p> : null}

      {!loadError ? (
        <div className="overview-grid">
          <article className="overview-card">
            <div className="overview-card-title">
              <Clock3 size={18} />
              <strong>优先推进</strong>
              <span>{summary.focus.length}</span>
              <Link className="card-more" href="/plan?tab=actions">全部 →</Link>
            </div>
            {summary.focus.map((todo) => {
              const isOverdue = Boolean(todo.due_date && todayKey && todo.due_date < todayKey)
              const isDueToday = Boolean(todo.due_date && todayKey && todo.due_date === todayKey)
              return (
                <div key={todo.id} className="overview-row todo-summary-row">
                  <button
                    type="button"
                    className="today-check-button"
                    aria-label={`完成待办：${todo.title}`}
                    disabled={busyTodoId === todo.id}
                    onClick={() => void completeTodo(todo)}
                  >
                    <Check size={12} />
                  </button>
                  <Link href="/plan?tab=actions" className="today-focus-link">
                    <span>
                      <b>{todo.title}</b>
                      <small>
                        {isOverdue ? (
                          <><CircleAlert size={12} className="focus-overdue-icon" /> 逾期 · {todo.due_date}</>
                        ) : isDueToday ? (
                          `今天到期 · ${todo.due_date}`
                        ) : (
                          todo.due_date || "未排期"
                        )}
                      </small>
                    </span>
                  </Link>
                </div>
              )
            })}
            {!runtimeLoading && summary.focus.length === 0 ? (
              <p className="overview-empty">当前没有待处理的运行待办。</p>
            ) : null}
          </article>

          <article className="overview-card">
            <div className="overview-card-title">
              <FolderKanban size={18} />
              <strong>活跃项目</strong>
              <span>{summary.activeProjects.length}</span>
              <Link className="card-more" href="/plan?tab=projects">全部 →</Link>
            </div>
            {summary.activeProjects.slice(0, 4).map((project) => {
              const related = runtimeTodos.filter((todo) => todo.project_id === project.id)
              const openCount = related.filter((todo) => todo.status === "open" || todo.status === "waiting").length
              return (
                <Link key={project.id} href="/plan?tab=projects" className="overview-row">
                  <span>
                    <b>{project.name}</b>
                    <small>{related.length ? `${openCount} 项未完成 / 共 ${related.length} 项行动` : project.summary || "进行中运行项目"}</small>
                  </span>
                  <ArrowRight size={15} />
                </Link>
              )
            })}
            {!runtimeLoading && summary.activeProjects.length === 0 ? (
              <p className="overview-empty">暂无进行中的运行项目。</p>
            ) : null}
          </article>
        </div>
      ) : null}
    </section>
  )
}
