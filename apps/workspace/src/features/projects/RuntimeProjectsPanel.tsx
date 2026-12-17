"use client"

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import { Archive, Check, CirclePause, CirclePlay, Pencil, Plus, RefreshCw } from "lucide-react"
import { Panel } from "@/shared/ui/Panel"
import { SkeletonRows, StateBlock } from "@/shared/ui/StateBlock"
import {
  buildProjectStatusReason,
  changeRuntimeProjectStatus,
  createRuntimeProject,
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

interface ProjectDraft {
  name: string
  summary: string
  topics: string
  reason: string
}

export function RuntimeProjectsPanel({ searchQuery = "" }: { searchQuery?: string }) {
  const [projects, setProjects] = useState<RuntimeProject[]>([])
  const [projectsTotal, setProjectsTotal] = useState(0)
  const [projectsTruncated, setProjectsTruncated] = useState(false)
  const [todos, setTodos] = useState<RuntimeTodo[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [createOpen, setCreateOpen] = useState(false)
  const [createDraft, setCreateDraft] = useState({ name: "", summary: "", topics: "" })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState<ProjectDraft | null>(null)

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
      `${project.name} ${project.summary} ${project.topics.join(" ")}`.toLowerCase().includes(normalizedQuery),
    )
  }, [projects, normalizedQuery])

  const stats = useMemo(() => ({
    active: projects.filter(project => project.status === "active").length,
    paused: projects.filter(project => project.status === "paused").length,
    openTodos: todos.filter(todo => todo.status === "open").length,
  }), [projects, todos])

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
      setNotice("项目已创建并记录到 Persona SQLite 运行数据。")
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
      setNotice("项目资料已更新并记录审计事件。")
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

  return <Panel
    id="runtime-projects"
    eyebrow="Persona API · SQLite"
    title="运行项目"
    description="可创建、维护与归档；所有变更持久化到 SQLite 并写入审计事件。"
    stats={<><span>共 {projectsTotal} 个项目{projectsTruncated ? "+" : ""}</span><span>{stats.active} 个进行中</span><span>{stats.paused} 个暂停</span><span>{stats.openTodos} 项待办</span></>}
    actions={<div className="runtime-panel-actions"><button className="compact-button" type="button" onClick={() => void load()} disabled={loading || busyId !== null}><RefreshCw size={14} />刷新</button><button className="compact-button active" type="button" onClick={() => setCreateOpen(open => !open)} aria-expanded={createOpen}><Plus size={14} />新建项目</button></div>}
  >
    {createOpen && <form className="runtime-create-form" onSubmit={event => void handleCreate(event)}>
      <label><span>项目名称</span><input required maxLength={100} value={createDraft.name} onChange={event => setCreateDraft({ ...createDraft, name: event.target.value })} /></label>
      <label><span>简要说明</span><textarea rows={2} maxLength={1000} value={createDraft.summary} onChange={event => setCreateDraft({ ...createDraft, summary: event.target.value })} /></label>
      <label><span>主题（逗号分隔）</span><input maxLength={500} value={createDraft.topics} onChange={event => setCreateDraft({ ...createDraft, topics: event.target.value })} /></label>
      <div className="runtime-form-footer"><span>新增后可在「行动」标签将待办关联到此项目。</span><button className="compact-button active" type="submit" disabled={busyId !== null}>{busyId === "create" ? "创建中…" : "创建项目"}</button></div>
    </form>}
    {error && <StateBlock title="运行项目暂不可用" message={error} tone="error" />}
    {notice && <p className="runtime-notice" role="status">{notice}</p>}
    {loading && projects.length === 0 ? <SkeletonRows rows={3} /> : null}
    {!loading && !error && visibleProjects.length === 0 ? <StateBlock title={normalizedQuery ? "没有匹配的运行项目" : "还没有运行项目"} message={normalizedQuery ? `没有匹配「${searchQuery}」的运行项目。` : "新建项目后，可在「行动」中创建并关联运行待办。"} /> : null}
    {!error && visibleProjects.length > 0 && <div className="runtime-record-list">{visibleProjects.map(project => {
      const projectTodos = todos.filter(todo => todo.project_id === project.id)
      const openCount = projectTodos.filter(todo => todo.status === "open" || todo.status === "waiting").length
      const actions = availableTransitions(project.status)
      return <article className="runtime-project-card" key={project.id}>
        {editingId === project.id && editDraft ? <form className="runtime-edit-form" onSubmit={event => void handleEdit(event, project)}>
          <div className="runtime-card-heading"><strong>编辑运行项目</strong><button className="runtime-text-button" type="button" onClick={() => { setEditingId(null); setEditDraft(null) }}>取消</button></div>
          <label><span>项目名称</span><input required maxLength={100} value={editDraft.name} onChange={event => setEditDraft({ ...editDraft, name: event.target.value })} /></label>
          <label><span>简要说明</span><textarea rows={2} maxLength={1000} value={editDraft.summary} onChange={event => setEditDraft({ ...editDraft, summary: event.target.value })} /></label>
          <label><span>主题（逗号分隔）</span><input maxLength={500} value={editDraft.topics} onChange={event => setEditDraft({ ...editDraft, topics: event.target.value })} /></label>
          <label><span>变更原因（必填）</span><input required maxLength={MAX_RUNTIME_REASON_LENGTH} value={editDraft.reason} onChange={event => setEditDraft({ ...editDraft, reason: event.target.value })} /></label>
          <button className="compact-button active" type="submit" disabled={busyId !== null}>{busyId === project.id ? "保存中…" : "保存变更"}</button>
        </form> : <>
          <div className="runtime-card-heading"><span className={`runtime-status ${project.status}`}><span aria-hidden="true" />{projectStatusLabel(project.status)}</span><span className="runtime-card-meta">更新于 {formatDate(project.updated_at)}</span></div>
          <h3>{project.name}</h3>
          {project.summary && <p className="runtime-summary">{project.summary}</p>}
          <div className="runtime-topic-list">{project.topics.map(topic => <span key={topic}>{topic}</span>)}</div>
          <p className="runtime-card-meta">{projectTodos.length} 项关联行动 · {openCount} 项未完成</p>
          <div className="runtime-card-actions">
            <button type="button" className="runtime-text-button" onClick={() => beginEdit(project)} disabled={busyId !== null}><Pencil size={13} />编辑</button>
            {actions.map(action => {
              const blocked = (action.status === "done" || action.status === "archived") && openCount > 0
              return <button key={action.status} type="button" className={`runtime-text-button ${action.status === "done" ? "primary" : ""}`} title={blocked ? `先完成 ${openCount} 项关联行动` : undefined} disabled={busyId !== null || blocked} onClick={() => void handleStatus(project, action.status)}>
                {action.status === "paused" ? <CirclePause size={13} /> : action.status === "active" ? <CirclePlay size={13} /> : action.status === "done" ? <Check size={13} /> : <Archive size={13} />}{action.label}
              </button>
            })}
          </div>
        </>}
      </article>
    })}</div>}
  </Panel>
}

function availableTransitions(status: RuntimeProjectStatus): { status: RuntimeProjectStatus; label: string }[] {
  if (status === "active") return [{ status: "paused", label: "暂停" }, { status: "done", label: "完成" }, { status: "archived", label: "归档" }]
  if (status === "paused") return [{ status: "active", label: "恢复" }, { status: "done", label: "完成" }, { status: "archived", label: "归档" }]
  return [{ status: "active", label: "重新打开" }]
}

function splitTopics(value: string): string[] {
  return value.split(/[，,\n]/).map(topic => topic.trim()).filter(Boolean)
}

function formatDate(value: string): string {
  const date = new Date(`${value.replace(" ", "T")}Z`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("zh-CN", { month: "short", day: "numeric" })
}
