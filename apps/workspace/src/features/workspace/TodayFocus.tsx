"use client"

import { ChevronRight, CircleAlert, Layers3 } from "lucide-react"
import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { toLocalDateKey } from "./dateUtils"
import {
  getRuntimeWorkingState,
  type RuntimeWorkingState,
} from "./runtimeWorkApi"
import { useLocalNow } from "./useLocalNow"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

/**
 * 紧凑专注上下文条：展示当前聚焦项目、主题标签及今日/逾期提醒，避免与首页待办和项目列表重复。
 */
export function TodayFocus() {
  const { runtimeProjects, runtimeTodos, refreshRuntime } = useWorkspaceSnapshot()
  const now = useLocalNow(() => {
    void refreshRuntime()
  })
  const [workingState, setWorkingState] = useState<RuntimeWorkingState | null>(null)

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

  const { overdueCount, dueTodayCount } = useMemo(() => {
    const open = runtimeTodos.filter((todo) => todo.status === "open")
    return {
      overdueCount: todayKey ? open.filter((todo) => todo.due_date && todo.due_date < todayKey).length : 0,
      dueTodayCount: todayKey ? open.filter((todo) => todo.due_date === todayKey).length : 0,
    }
  }, [runtimeTodos, todayKey])

  const currentProject = useMemo(
    () => runtimeProjects.find((project) => project.id === workingState?.current_project_id) ?? null,
    [runtimeProjects, workingState],
  )

  const topics = workingState?.active_topics.slice(0, 2) ?? []
  const question = workingState?.current_questions[0] ?? ""
  const hasFocusContent = Boolean(currentProject || topics.length > 0 || question || overdueCount > 0 || dueTodayCount > 0)

  if (!hasFocusContent) return null

  return (
    <Link href="/focus" className="today-focus-pill" id="today-focus" aria-label="调整专注上下文">
      <Layers3 size={11} className="today-focus-icon" aria-hidden="true" />
      {currentProject ? (
        <span className="today-focus-project" title={currentProject.name}>
          {currentProject.name}
        </span>
      ) : null}
      {topics.slice(0, 1).map((topic) => (
        <span key={topic} className="today-focus-chip">#{topic}</span>
      ))}
      {!topics.length && question ? (
        <span className="today-focus-question" title={question}>{question}</span>
      ) : null}
      {overdueCount > 0 ? (
        <span className="today-focus-alert">
          <CircleAlert size={10} aria-hidden="true" />逾期 {overdueCount}
        </span>
      ) : null}
      {dueTodayCount > 0 ? (
        <span className="today-focus-due">今日 {dueTodayCount}</span>
      ) : null}
      <ChevronRight size={11} className="today-focus-chevron" aria-hidden="true" />
    </Link>
  )
}
