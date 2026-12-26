"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Archive, BellRing, Bot, CheckSquare, FolderKanban, Layers3, Users, X } from "lucide-react"
import { ProjectProgressSection } from "@/features/projects/ProjectProgressSection"
import { RuntimeProjectsPanel } from "@/features/projects/RuntimeProjectsPanel"
import { RuntimeTodosPanel } from "@/features/todos/RuntimeTodosPanel"
import { formatProjectOrcaBindingBadge } from "@/features/workspace/runtimeWorkApi"
import { useWorkspaceSnapshot } from "@/features/workspace/WorkspaceDataProvider"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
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
  const pathname = normalizeWorkspacePathname(usePathname())
  const searchParams = useSearchParams()
  const queryTab = searchParams.get("tab")
  const searchQuery = searchParams.get("q") ?? ""
  const projectId = (searchParams.get("project") ?? "").trim()
  const openCreateProject = searchParams.get("new") === "1"
  const [tab, setTab] = useState<PlanTab>(() => parsePlanTab(queryTab, projectId ? "actions" : initialTab))
  const { runtimeProjects, runtimeTodos, runtimeLoading } = useWorkspaceSnapshot()

  useEffect(() => {
    setTab(parsePlanTab(queryTab, projectId ? "actions" : initialTab))
  }, [queryTab, initialTab, projectId])

  const selectedProject = useMemo(
    () => (projectId ? runtimeProjects.find(project => project.id === projectId) ?? null : null),
    [runtimeProjects, projectId],
  )

  const scopedTodos = useMemo(
    () => (projectId ? runtimeTodos.filter(todo => todo.project_id === projectId) : runtimeTodos),
    [runtimeTodos, projectId],
  )

  const counts = useMemo(() => ({
    projects: runtimeProjects.filter(project => project.status === "active" || project.status === "paused").length,
    actions: scopedTodos.filter(todo => todo.status === "open").length,
    waiting: scopedTodos.filter(todo => todo.status === "waiting").length,
    done: scopedTodos.filter(todo => todo.status === "done").length
      + (projectId ? 0 : runtimeProjects.filter(project => project.status === "done" || project.status === "archived").length),
  }), [runtimeProjects, scopedTodos, projectId])

  const archivedProjects = useMemo(
    () => runtimeProjects.filter(project => project.status === "done" || project.status === "archived"),
    [runtimeProjects],
  )

  function selectTab(next: PlanTab) {
    setTab(next)
    if (pathname === "/plan") {
      const params = new URLSearchParams()
      params.set("tab", next)
      if (projectId && next !== "projects") params.set("project", projectId)
      if (searchQuery) params.set("q", searchQuery)
      router.replace(`/plan?${params.toString()}`, { scroll: false })
    }
  }

  function clearProjectFilter() {
    if (pathname === "/plan") {
      const params = new URLSearchParams()
      params.set("tab", tab)
      if (searchQuery) params.set("q", searchQuery)
      router.replace(`/plan?${params.toString()}`, { scroll: false })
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
          {projectId ? (
            <div className="plan-project-filter-bar" role="status" aria-label="当前项目筛选">
              <span className="plan-project-filter-chip">
                <FolderKanban size={12} aria-hidden="true" />
                <span>{selectedProject ? selectedProject.name : "已选项目"}</span>
              </span>
              <button
                type="button"
                className="plan-project-filter-clear"
                onClick={clearProjectFilter}
              >
                <X size={11} aria-hidden="true" />
                <span>全部项目</span>
              </button>
            </div>
          ) : null}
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
        {tab === "projects" ? (
          <RuntimeProjectsPanel
            searchQuery={searchQuery}
            defaultCreateOpen={openCreateProject}
            selectedProjectId={projectId}
          />
        ) : null}
        {tab === "actions" ? (
          <div className="plan-stack">
            {selectedProject ? (
              <ProjectProgressSection project={selectedProject} />
            ) : null}
            <RuntimeTodosPanel
              key={`actions-${projectId}`}
              initialFilter="open"
              searchQuery={searchQuery}
              projectId={projectId}
            />
          </div>
        ) : null}
        {tab === "waiting" ? (
          <RuntimeTodosPanel
            key={`waiting-${projectId}`}
            initialFilter="waiting"
            searchQuery={searchQuery}
            projectId={projectId}
          />
        ) : null}
        {tab === "done" ? (
          <div className="plan-stack">
            <RuntimeTodosPanel
              key={`done-${projectId}`}
              initialFilter="done"
              searchQuery={searchQuery}
              projectId={projectId}
            />
            {!projectId ? (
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
                    {archivedProjects.map(project => {
                      const orcaBadge = formatProjectOrcaBindingBadge(project.orcaBinding)
                      return (
                        <article key={project.id} className="runtime-project-card">
                          <div className="runtime-card-heading">
                            <div className="runtime-project-badges">
                              <span className={`runtime-status ${project.status}`}>
                                <span aria-hidden="true" />
                                {project.status === "done" ? "已完成" : "已归档"}
                              </span>
                              {orcaBadge ? (
                                <span className="project-orca-binding-pill">
                                  {project.orcaBinding?.targetType === "group"
                                    ? <Users size={10} aria-hidden="true" />
                                    : <Bot size={10} aria-hidden="true" />}
                                  <span>{orcaBadge}</span>
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <h3>{project.name}</h3>
                          {project.summary ? <p className="runtime-summary">{project.summary}</p> : null}
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>
            ) : null}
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
