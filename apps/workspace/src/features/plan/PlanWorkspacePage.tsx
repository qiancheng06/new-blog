"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Archive, BellRing, CheckSquare, FolderKanban, Layers3 } from "lucide-react"
import { RuntimeProjectsPanel } from "@/features/projects/RuntimeProjectsPanel"
import { RuntimeTodosPanel } from "@/features/todos/RuntimeTodosPanel"
import { useWorkspaceSnapshot } from "@/features/workspace/WorkspaceDataProvider"
import { StateBlock } from "@/shared/ui/StateBlock"

export type PlanTab = "projects" | "actions" | "waiting" | "done"

const PLAN_TABS: Array<{ id: PlanTab; label: string; icon: typeof FolderKanban }> = [
  { id: "projects", label: "项目", icon: FolderKanban },
  { id: "actions", label: "行动", icon: CheckSquare },
  { id: "waiting", label: "等待中", icon: BellRing },
  { id: "done", label: "已完成", icon: Archive },
]

function parsePlanTab(value: string | null | undefined, fallback: PlanTab): PlanTab {
  if (value === "projects" || value === "actions" || value === "waiting" || value === "done") return value
  return fallback
}

function PlanWorkspaceContent({ initialTab = "actions" }: { initialTab?: PlanTab }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const queryTab = searchParams.get("tab")
  const searchQuery = searchParams.get("q") ?? ""
  const [tab, setTab] = useState<PlanTab>(() => parsePlanTab(queryTab, initialTab))
  const { runtimeProjects, runtimeTodos, runtimeLoading } = useWorkspaceSnapshot()

  useEffect(() => {
    setTab(parsePlanTab(queryTab, initialTab))
  }, [queryTab, initialTab])

  const counts = useMemo(() => ({
    projects: runtimeProjects.filter(project => project.status === "active" || project.status === "paused").length,
    actions: runtimeTodos.filter(todo => todo.status === "open").length,
    waiting: runtimeTodos.filter(todo => todo.status === "waiting").length,
    done: runtimeTodos.filter(todo => todo.status === "done").length
      + runtimeProjects.filter(project => project.status === "done" || project.status === "archived").length,
  }), [runtimeProjects, runtimeTodos])

  const archivedProjects = useMemo(
    () => runtimeProjects.filter(project => project.status === "done" || project.status === "archived"),
    [runtimeProjects],
  )

  function selectTab(next: PlanTab) {
    setTab(next)
    if (pathname === "/plan") {
      router.replace(`/plan?tab=${next}`, { scroll: false })
    }
  }

  return (
    <main className="utility-page workspace-data-page plan-workspace-page">
      <div className="page-heading compact-page-heading">
        <div className="compact-heading-inline">
          <h1>计划</h1>
          <div className="plan-tab-bar" role="tablist" aria-label="计划视图切换">
            {PLAN_TABS.map(({ id, label, icon: Icon }) => {
              const active = tab === id
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`plan-tab-${id}`}
                  aria-selected={active}
                  aria-controls={`plan-panel-${id}`}
                  className={`plan-tab-button ${active ? "active" : ""}`}
                  onClick={() => selectTab(id)}
                >
                  <Icon size={13} />
                  <span>{label}</span>
                  {!runtimeLoading ? <small>{counts[id]}</small> : null}
                </button>
              )
            })}
          </div>
        </div>
        <div className="heading-actions">
          <Link href="/focus" className="quiet-button"><Layers3 size={13} />专注上下文</Link>
        </div>
      </div>

      <section
        id={`plan-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`plan-tab-${tab}`}
        className="plan-tab-panel"
      >
        {tab === "projects" ? <RuntimeProjectsPanel searchQuery={searchQuery} /> : null}
        {tab === "actions" ? <RuntimeTodosPanel key="actions" initialFilter="open" searchQuery={searchQuery} /> : null}
        {tab === "waiting" ? (
          <RuntimeTodosPanel key="waiting" initialFilter="waiting" searchQuery={searchQuery} />
        ) : null}
        {tab === "done" ? (
          <div className="plan-stack">
            <RuntimeTodosPanel key="done" initialFilter="done" searchQuery={searchQuery} />
            <section className="feature-panel plan-archived-projects">
              <header className="feature-heading">
                <div className="compact-section-title">
                  <h2>已结束项目</h2>
                  <span className="today-count-pill">{archivedProjects.length}</span>
                </div>
              </header>
              {archivedProjects.length === 0 ? (
                <div className="plan-archived-empty">
                  <StateBlock title="暂无已结束项目" message="" compact />
                </div>
              ) : (
                <div className="runtime-record-list runtime-projects-grid">
                  {archivedProjects.map(project => (
                    <article key={project.id} className="runtime-project-card">
                      <div className="runtime-card-heading">
                        <span className={`runtime-status ${project.status}`}>
                          <span aria-hidden="true" />
                          {project.status === "done" ? "已完成" : "已归档"}
                        </span>
                      </div>
                      <h3>{project.name}</h3>
                      {project.summary ? <p className="runtime-summary">{project.summary}</p> : null}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : null}
      </section>
    </main>
  )
}

export function PlanWorkspacePage({ initialTab = "actions" }: { initialTab?: PlanTab }) {
  return (
    <Suspense fallback={<main className="utility-page"><p className="demo-state">正在加载计划视图…</p></main>}>
      <PlanWorkspaceContent initialTab={initialTab} />
    </Suspense>
  )
}
