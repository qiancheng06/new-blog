"use client"

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import Link from "next/link"
import { Archive, Bot, Check, CirclePause, CirclePlay, Copy, ExternalLink, History, ListTodo, Pencil, Pin, PinOff, Plus, Radio, RefreshCw, Users } from "lucide-react"
import { useWorkspaceShellControls } from "@/features/workspace/ApplicationFrame"
import { writeClipboardText } from "@/features/workspace/clipboardUtils"
import { useWorkspaceContextMenu } from "@/features/workspace/WorkspaceContextMenu"
import { Panel } from "@/shared/ui/Panel"
import { SkeletonRows, StateBlock } from "@/shared/ui/StateBlock"
import {
  buildProjectStatusReason,
  changeRuntimeProjectStatus,
  createRuntimeProject,
  formatProgressAuthorBadge,
  formatProjectOrcaBindingBadge,
  listAllRuntimeProjects,
  listAllRuntimeTodos,
  MAX_RUNTIME_REASON_LENGTH,
  projectStatusLabel,
  runtimeApiErrorMessage,
  updateRuntimeProject,
  type RuntimeProject,
  type RuntimeProjectStatus,
  type RuntimeTodo,
} from "@/features/workspace/runtimeWorkApi"
import { ProjectProgressSection } from "./ProjectProgressSection"

interface ProjectDraft {
  name: string
  summary: string
  topics: string
  reason: string
}

export function RuntimeProjectsPanel({
  searchQuery = "",
  defaultCreateOpen = false,
  selectedProjectId = "",
}: {
  searchQuery?: string
  defaultCreateOpen?: boolean
  selectedProjectId?: string
}) {
  const { pinnedProjectIds, togglePinnedProject } = useWorkspaceShellControls()
  const { openContextMenu } = useWorkspaceContextMenu()
  const [projects, setProjects] = useState<RuntimeProject[]>([])
  const [projectsTotal, setProjectsTotal] = useState(0)
  const [projectsTruncated, setProjectsTruncated] = useState(false)
  const [todos, setTodos] = useState<RuntimeTodo[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [createOpen, setCreateOpen] = useState(defaultCreateOpen)
  const [createDraft, setCreateDraft] = useState({ name: "", summary: "", topics: "" })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState<ProjectDraft | null>(null)
  const [activeProgressProjectId, setActiveProgressProjectId] = useState<string>(selectedProjectId)
  const [openOrcaConfigOnSelect, setOpenOrcaConfigOnSelect] = useState(false)

  useEffect(() => {
    if (defaultCreateOpen) setCreateOpen(true)
  }, [defaultCreateOpen])

  useEffect(() => {
    if (selectedProjectId) {
      setActiveProgressProjectId(selectedProjectId)
    }
  }, [selectedProjectId])

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const [nextProjects, nextTodos] = await Promise.all([listAllRuntimeProjects(), listAllRuntimeTodos()])
      setProjects(nextProjects.items)
      setProjectsTotal(nextProjects.total)
      setProjectsTruncated(nextProjects.truncated)
      setTodos(nextTodos.items)
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "Persona API 暂不可用。请启动本地服务后重试。"))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const visibleProjects = useMemo(() => {
    if (!normalizedQuery) return projects
    return projects.filter((project) =>
      `${project.name} ${project.summary} ${project.stage ?? ""} ${project.latestProgress?.summary ?? ""} ${project.orcaBinding?.targetName ?? ""} ${project.topics.join(" ")}`
        .toLowerCase()
        .includes(normalizedQuery),
    )
  }, [projects, normalizedQuery])

  const stats = useMemo(() => ({
    active: projects.filter((project) => project.status === "active").length,
    paused: projects.filter((project) => project.status === "paused").length,
    openTodos: todos.filter((todo) => todo.status === "open").length,
  }), [projects, todos])

  const activeProgressProject = useMemo(
    () => projects.find((project) => project.id === activeProgressProjectId) ?? null,
    [projects, activeProgressProjectId],
  )

  function handleProjectUpdated(updated: RuntimeProject) {
    setProjects((current) => current.map((item) => (item.id === updated.id ? updated : item)))
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusyId("create")
    setError("")
    setNotice("")
    try {
      await createRuntimeProject({
        name: createDraft.name,
        summary: createDraft.summary,
        topics: splitTopics(createDraft.topics),
      })
      setCreateDraft({ name: "", summary: "", topics: "" })
      setCreateOpen(false)
      setNotice("已创建项目")
      await load()
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "项目创建失败，请检查服务连接后重试。"))
    } finally {
      setBusyId(null)
    }
  }

  function beginEdit(project: RuntimeProject) {
    setEditingId(project.id)
    setEditDraft({
      name: project.name,
      summary: project.summary,
      topics: project.topics.join("，"),
      reason: "",
    })
  }

  async function handleEdit(event: FormEvent<HTMLFormElement>, project: RuntimeProject) {
    event.preventDefault()
    if (!editDraft) return
    setBusyId(project.id)
    setError("")
    setNotice("")
    try {
      await updateRuntimeProject({
        id: project.id,
        name: editDraft.name,
        summary: editDraft.summary,
        topics: splitTopics(editDraft.topics),
        reason: editDraft.reason,
      })
      setEditingId(null)
      setEditDraft(null)
      setNotice("已更新项目")
      await load()
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "项目更新失败，请检查服务连接后重试。"))
    } finally {
      setBusyId(null)
    }
  }

  async function handleStatus(project: RuntimeProject, status: RuntimeProjectStatus) {
    setBusyId(project.id)
    setError("")
    setNotice("")
    try {
      await changeRuntimeProjectStatus({
        id: project.id,
        status,
        reason: buildProjectStatusReason(project.name, status),
      })
      setNotice(`项目已${projectStatusLabel(status)}。`)
      await load()
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "项目状态更新失败，请检查待办状态后重试。"))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="runtime-projects-stack">
      {activeProgressProject ? (
        <ProjectProgressSection
          project={activeProgressProject}
          onProjectUpdated={handleProjectUpdated}
          defaultOrcaConfigOpen={openOrcaConfigOnSelect}
          onClose={() => { setActiveProgressProjectId(""); setOpenOrcaConfigOnSelect(false) }}
        />
      ) : null}

      <Panel
        id="runtime-projects"
        title="项目"
        stats={<><span>共 {projectsTotal}{projectsTruncated ? "+" : ""}</span><span>进行中 {stats.active}</span><span>暂停 {stats.paused}</span><span>待办 {stats.openTodos}</span></>}
        actions={(
          <div className="runtime-panel-actions">
            <button className="compact-button" type="button" onClick={() => void load()} disabled={loading || busyId !== null}>
              <RefreshCw size={13} />刷新
            </button>
            <button className="compact-button active" type="button" onClick={() => setCreateOpen((open) => !open)} aria-expanded={createOpen}>
              <Plus size={13} />新建项目
            </button>
          </div>
        )}
      >
        {createOpen ? (
          <form className="runtime-create-form" onSubmit={(event) => void handleCreate(event)}>
            <label><span>项目名称</span><input required maxLength={100} value={createDraft.name} onChange={(event) => setCreateDraft({ ...createDraft, name: event.target.value })} /></label>
            <label><span>简要说明</span><textarea rows={2} maxLength={1000} value={createDraft.summary} onChange={(event) => setCreateDraft({ ...createDraft, summary: event.target.value })} /></label>
            <label><span>主题（逗号分隔）</span><input maxLength={500} value={createDraft.topics} onChange={(event) => setCreateDraft({ ...createDraft, topics: event.target.value })} /></label>
            <div className="runtime-form-footer"><span /><button className="compact-button active" type="submit" disabled={busyId !== null}>{busyId === "create" ? "创建中…" : "创建项目"}</button></div>
          </form>
        ) : null}
        {error ? <StateBlock title="项目暂不可用" message={error} tone="error" /> : null}
        {notice ? <p className="runtime-notice" role="status">{notice}</p> : null}
        {loading && projects.length === 0 ? <SkeletonRows rows={3} /> : null}
        {!loading && !error && visibleProjects.length === 0 ? <StateBlock title={normalizedQuery ? "无匹配项目" : "暂无项目"} message={normalizedQuery ? `未找到「${searchQuery}」` : ""} /> : null}
        {!error && visibleProjects.length > 0 ? (
          <div className="runtime-record-list runtime-projects-grid">
            {visibleProjects.map((project) => {
              const projectTodos = todos.filter((todo) => todo.project_id === project.id)
              const openCount = projectTodos.filter((todo) => todo.status === "open" || todo.status === "waiting").length
              const actions = availableTransitions(project.status)
              const percent = typeof project.progressPercent === "number" ? project.progressPercent : null
              const botEnabled = project.allowBotAutoProgress !== false
              const orcaBadge = formatProjectOrcaBindingBadge(project.orcaBinding)
              const selectedForProgress = activeProgressProjectId === project.id
              const isPinned = pinnedProjectIds.includes(project.id)

              return (
                <article
                  className={`runtime-project-card${selectedForProgress ? " is-selected" : ""}`}
                  key={project.id}
                  data-project-card-id={project.id}
                  onContextMenu={(event) => {
                    if (editingId === project.id) return
                    openContextMenu(
                      event,
                      [
                        {
                          id: "runtime-project-open",
                          label: "打开详情",
                          icon: <ExternalLink size={12.5} />,
                          onSelect: () => {
                            setOpenOrcaConfigOnSelect(false)
                            setActiveProgressProjectId(project.id)
                          },
                        },
                        {
                          id: "runtime-project-pin",
                          label: isPinned ? "取消置顶" : "置顶项目",
                          icon: isPinned ? <PinOff size={12.5} /> : <Pin size={12.5} />,
                          onSelect: () => togglePinnedProject(project.id),
                        },
                        {
                          id: "runtime-project-copy",
                          label: "复制名称",
                          icon: <Copy size={12.5} />,
                          onSelect: () => writeClipboardText(project.name),
                        },
                        { type: "separator", id: "runtime-project-sep-1" },
                        {
                          id: "runtime-project-active",
                          label: "设为进行中",
                          icon: <CirclePlay size={12.5} />,
                          disabled: busyId !== null || project.status === "active",
                          onSelect: () => void handleStatus(project, "active"),
                        },
                        {
                          id: "runtime-project-paused",
                          label: "暂停项目",
                          icon: <CirclePause size={12.5} />,
                          disabled: busyId !== null || project.status === "paused",
                          onSelect: () => void handleStatus(project, "paused"),
                        },
                        {
                          id: "runtime-project-done",
                          label: openCount > 0 ? `标记完成（尚有 ${openCount} 项待办）` : "标记完成",
                          icon: <Check size={12.5} />,
                          disabled: busyId !== null || project.status === "done" || openCount > 0,
                          onSelect: () => void handleStatus(project, "done"),
                        },
                      ],
                      { label: `项目操作：${project.name}` },
                    )
                  }}
                >
                  {editingId === project.id && editDraft ? (
                    <form className="runtime-edit-form" onSubmit={(event) => void handleEdit(event, project)}>
                      <div className="runtime-card-heading">
                        <strong>编辑运行项目</strong>
                        <button className="runtime-text-button" type="button" onClick={() => { setEditingId(null); setEditDraft(null) }}>取消</button>
                      </div>
                      <label><span>项目名称</span><input required maxLength={100} value={editDraft.name} onChange={(event) => setEditDraft({ ...editDraft, name: event.target.value })} /></label>
                      <label><span>简要说明</span><textarea rows={2} maxLength={1000} value={editDraft.summary} onChange={(event) => setEditDraft({ ...editDraft, summary: event.target.value })} /></label>
                      <label><span>主题（逗号分隔）</span><input maxLength={500} value={editDraft.topics} onChange={(event) => setEditDraft({ ...editDraft, topics: event.target.value })} /></label>
                      <label><span>变更原因（必填）</span><input required maxLength={MAX_RUNTIME_REASON_LENGTH} value={editDraft.reason} onChange={(event) => setEditDraft({ ...editDraft, reason: event.target.value })} /></label>
                      <button className="compact-button active" type="submit" disabled={busyId !== null}>{busyId === project.id ? "保存中…" : "保存变更"}</button>
                    </form>
                  ) : (
                    <>
                      <div className="runtime-card-heading">
                        <div className="runtime-project-badges">
                          <span className={`runtime-status ${project.status}`}>
                            <span aria-hidden="true" />
                            {projectStatusLabel(project.status)}
                          </span>
                          {project.stage ? <span className="project-stage-pill">{project.stage}</span> : null}
                          <span className={`project-bot-chip${botEnabled ? " is-on" : ""}`} title={botEnabled ? "已开启 Bot 自动补全进展" : "已关闭 Bot 自动补全进展"}>
                            <Bot size={10} aria-hidden="true" />
                            <span>{botEnabled ? "Bot 自动" : "Bot 已关"}</span>
                          </span>
                          {orcaBadge ? (
                            <span className="project-orca-binding-pill" data-project-card-orca-badge={project.id}>
                              {project.orcaBinding?.targetType === "group"
                                ? <Users size={10} aria-hidden="true" />
                                : <Bot size={10} aria-hidden="true" />}
                              <span>{orcaBadge}</span>
                            </span>
                          ) : null}
                        </div>
                        <span className="runtime-card-meta">更新于 {formatDate(project.updated_at)}</span>
                      </div>

                      <h3>{project.name}</h3>
                      {project.summary ? <p className="runtime-summary">{project.summary}</p> : null}

                      {percent !== null ? (
                        <div className="runtime-project-progress-row">
                          <div className="project-progress-bar-track">
                            <div className="project-progress-bar-fill" style={{ width: `${percent}%` }} />
                          </div>
                          <span className="project-percent-pill tabular-nums">{percent}%</span>
                        </div>
                      ) : null}

                      {project.latestProgress ? (
                        <div className="runtime-project-latest" data-project-latest-progress="true">
                          <span className={`project-author-badge ${project.latestProgress.authorType}`}>
                            {formatProgressAuthorBadge(project.latestProgress)}
                          </span>
                          <span className="runtime-project-latest-text">{project.latestProgress.summary}</span>
                        </div>
                      ) : null}

                      {project.topics.length > 0 ? (
                        <div className="runtime-topic-list">{project.topics.map((topic) => <span key={topic}>{topic}</span>)}</div>
                      ) : null}
                      <p className="runtime-card-meta">{projectTodos.length} 项关联行动 · {openCount} 项未完成</p>

                      <div className="runtime-card-actions">
                        <button
                          type="button"
                          className={`runtime-text-button${selectedForProgress ? " primary" : ""}`}
                          data-open-project-progress={project.id}
                          onClick={() => {
                            setOpenOrcaConfigOnSelect(false)
                            setActiveProgressProjectId(selectedForProgress ? "" : project.id)
                          }}
                        >
                          <History size={13} />进展
                        </button>
                        <button
                          type="button"
                          className={`runtime-text-button${selectedForProgress && openOrcaConfigOnSelect ? " primary" : ""}`}
                          data-open-project-orca={project.id}
                          onClick={() => {
                            setOpenOrcaConfigOnSelect(!project.orcaBinding)
                            setActiveProgressProjectId(project.id)
                          }}
                        >
                          <Radio size={13} />Orca
                        </button>
                        <Link href={`/plan?project=${encodeURIComponent(project.id)}`} className="runtime-text-button">
                          <ListTodo size={13} />待办
                        </Link>
                        <button type="button" className="runtime-text-button" onClick={() => beginEdit(project)} disabled={busyId !== null}><Pencil size={13} />编辑</button>
                        {actions.map((action) => {
                          const blocked = (action.status === "done" || action.status === "archived") && openCount > 0
                          return (
                            <button
                              key={action.status}
                              type="button"
                              className={`runtime-text-button ${action.status === "done" ? "primary" : ""}`}
                              title={blocked ? `先完成 ${openCount} 项关联行动` : undefined}
                              disabled={busyId !== null || blocked}
                              onClick={() => void handleStatus(project, action.status)}
                            >
                              {action.status === "paused" ? <CirclePause size={13} /> : action.status === "active" ? <CirclePlay size={13} /> : action.status === "done" ? <Check size={13} /> : <Archive size={13} />}
                              {action.label}
                            </button>
                          )
                        })}
                      </div>
                    </>
                  )}
                </article>
              )
            })}
          </div>
        ) : null}
      </Panel>
    </div>
  )
}

function availableTransitions(status: RuntimeProjectStatus): { status: RuntimeProjectStatus; label: string }[] {
  if (status === "active") return [{ status: "paused", label: "暂停" }, { status: "done", label: "完成" }, { status: "archived", label: "归档" }]
  if (status === "paused") return [{ status: "active", label: "恢复" }, { status: "done", label: "完成" }, { status: "archived", label: "归档" }]
  return [{ status: "active", label: "重新打开" }]
}

function splitTopics(value: string): string[] {
  return value.split(/[，,\n]/).map((topic) => topic.trim()).filter(Boolean)
}

function formatDate(value: string): string {
  const date = new Date(`${value.replace(" ", "T")}Z`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("zh-CN", { month: "short", day: "numeric" })
}
