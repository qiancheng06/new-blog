"use client"

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import { Check, Circle, CirclePause, CircleX, Plus, RefreshCw, RotateCcw } from "lucide-react"
import { Panel } from "@/shared/ui/Panel"
import { SkeletonRows, StateBlock } from "@/shared/ui/StateBlock"
import {
  assignRuntimeTodoProject,
  buildTodoProjectReason,
  buildTodoStatusReason,
  changeRuntimeTodoStatus,
  createRuntimeTodo,
  listAllRuntimeProjects,
  listAllRuntimeTodos,
  MAX_RUNTIME_REASON_LENGTH,
  runtimeApiErrorMessage,
  todoStatusLabel,
  type RuntimeProject,
  type RuntimeTodo,
  type RuntimeTodoStatus,
} from "@/features/workspace/runtimeWorkApi"

type TodoFilter = "open" | "waiting" | "done" | "cancelled"
const filterLabels: Record<TodoFilter, string> = { open: "待处理", waiting: "等待中", done: "已完成", cancelled: "已取消" }

export function RuntimeTodosPanel({
  initialFilter = "open",
  searchQuery = "",
}: {
  initialFilter?: TodoFilter
  searchQuery?: string
}) {
  const [todos, setTodos] = useState<RuntimeTodo[]>([])
  const [todosTotal, setTodosTotal] = useState(0)
  const [todosTruncated, setTodosTruncated] = useState(false)
  const [projects, setProjects] = useState<RuntimeProject[]>([])
  const [filter, setFilter] = useState<TodoFilter>(initialFilter)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [createOpen, setCreateOpen] = useState(false)
  const [draft, setDraft] = useState({ title: "", dueDate: "", projectId: "" })
  const [waitingEditorId, setWaitingEditorId] = useState<string | null>(null)
  const [waitingReason, setWaitingReason] = useState("")

  useEffect(() => {
    setFilter(initialFilter)
  }, [initialFilter])

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const [nextTodos, nextProjects] = await Promise.all([listAllRuntimeTodos(), listAllRuntimeProjects()])
      setTodos(nextTodos.items)
      setTodosTotal(nextTodos.total)
      setTodosTruncated(nextTodos.truncated)
      setProjects(nextProjects.items)
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "Persona API 暂不可用。请启动本地服务后重试。"))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const projectNames = useMemo(() => new Map(projects.map(project => [project.id, project.name])), [projects])
  const normalizedQuery = searchQuery.trim().toLowerCase()
  const visibleTodos = useMemo(() => todos.filter((todo) => {
    if (todo.status !== filter) return false
    if (!normalizedQuery) return true
    const projectName = todo.project_id ? (projectNames.get(todo.project_id) ?? "") : ""
    return `${todo.title} ${todo.state_reason} ${projectName}`.toLowerCase().includes(normalizedQuery)
  }), [todos, filter, normalizedQuery, projectNames])
  const counts = useMemo(() => ({
    open: todos.filter(todo => todo.status === "open").length,
    waiting: todos.filter(todo => todo.status === "waiting").length,
    done: todos.filter(todo => todo.status === "done").length,
    cancelled: todos.filter(todo => todo.status === "cancelled").length,
  }), [todos])
  const assignableProjects = projects.filter(project => project.status === "active" || project.status === "paused")

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusyId("create")
    setError("")
    setNotice("")
    try {
      await createRuntimeTodo({
        title: draft.title,
        ...(draft.dueDate ? { dueDate: draft.dueDate } : {}),
        ...(draft.projectId ? { projectId: draft.projectId } : {}),
      })
      setDraft({ title: "", dueDate: "", projectId: "" })
      setCreateOpen(false)
      setFilter("open")
      setNotice("行动已创建并记录到 Persona SQLite 运行数据。")
      await load()
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "行动创建失败，请检查服务连接后重试。"))
    } finally {
      setBusyId(null)
    }
  }

  async function handleStatus(todo: RuntimeTodo, status: RuntimeTodoStatus, reason?: string) {
    setBusyId(todo.id)
    setError("")
    setNotice("")
    try {
      await changeRuntimeTodoStatus({
        id: todo.id,
        status,
        reason: buildTodoStatusReason(todo.title, status, reason),
      })
      if (waitingEditorId === todo.id) {
        setWaitingEditorId(null)
        setWaitingReason("")
      }
      setNotice(`行动已${status === "open" ? "重新打开" : todoStatusLabel(status)}。`)
      await load()
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "行动状态更新失败，请刷新后重试。"))
    } finally {
      setBusyId(null)
    }
  }

  async function handleAssign(todo: RuntimeTodo, projectId: string) {
    const normalized = projectId || null
    if (normalized === todo.project_id) return
    const projectName = normalized ? projectNames.get(normalized) ?? "所选项目" : "未关联项目"
    setBusyId(todo.id)
    setError("")
    setNotice("")
    try {
      await assignRuntimeTodoProject({
        id: todo.id,
        projectId: normalized,
        reason: buildTodoProjectReason(todo.title, projectName),
      })
      setNotice("项目关联已更新并记录审计事件。")
      await load()
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "项目关联更新失败，请刷新后重试。"))
    } finally {
      setBusyId(null)
    }
  }

  return <Panel
    id="runtime-todos"
    eyebrow="Persona API · SQLite"
    title="运行行动"
    description="可新建、完成、取消或重新打开，也可标记等待并记录原因。所有状态变更持久化到 SQLite 并写入审计事件。"
    stats={<><span>共 {todosTotal} 项{todosTruncated ? "+" : ""}</span><span>{counts.open} 项待处理</span><span>{counts.waiting} 项等待中</span><span>{counts.done} 项已完成</span><span>{counts.cancelled} 项已取消</span></>}
    actions={<div className="runtime-panel-actions"><button className="compact-button" type="button" onClick={() => void load()} disabled={loading || busyId !== null}><RefreshCw size={14} />刷新</button><button className="compact-button active" type="button" onClick={() => setCreateOpen(open => !open)} aria-expanded={createOpen}><Plus size={14} />新建行动</button></div>}
  >
    <div className="runtime-filter-row" role="group" aria-label="筛选运行行动">{(Object.keys(filterLabels) as TodoFilter[]).map(status => <button key={status} type="button" className={`compact-button ${filter === status ? "active" : ""}`} aria-pressed={filter === status} onClick={() => setFilter(status)}>{filterLabels[status]}<span>{counts[status]}</span></button>)}</div>
    {createOpen && <form className="runtime-create-form" onSubmit={event => void handleCreate(event)}>
      <label><span>行动内容</span><input required maxLength={500} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
      <div className="runtime-form-grid"><label><span>截止日期</span><input type="date" value={draft.dueDate} onChange={event => setDraft({ ...draft, dueDate: event.target.value })} /></label><label><span>关联运行项目</span><select value={draft.projectId} onChange={event => setDraft({ ...draft, projectId: event.target.value })}><option value="">暂不关联</option>{assignableProjects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label></div>
      <div className="runtime-form-footer"><span>新建记录会成为可审计的 SQLite 运行数据，不会写入 Obsidian 文件。</span><button className="compact-button active" type="submit" disabled={busyId !== null}>{busyId === "create" ? "创建中…" : "创建行动"}</button></div>
    </form>}
    {error && <StateBlock title="运行行动暂不可用" message={error} tone="error" />}
    {notice && <p className="runtime-notice" role="status">{notice}</p>}
    {todosTruncated && <p className="runtime-notice" role="status">当前仅加载前 {todos.length} 条记录（总计 {todosTotal} 条），请使用状态或关键字筛选。</p>}
    {loading && todos.length === 0 ? <SkeletonRows rows={3} /> : null}
    {!loading && !error && visibleTodos.length === 0 ? <StateBlock title={`暂无${filterLabels[filter]}行动`} message={normalizedQuery ? `没有匹配「${searchQuery}」的${filterLabels[filter]}行动。` : filter === "open" ? "可以点击右上角「新建行动」添加待办。" : "此状态下还没有运行行动。"} /> : null}
    {!error && visibleTodos.length > 0 && <div className="runtime-record-list">{visibleTodos.map(todo => <article className="runtime-todo-card" key={todo.id}>
      <div className="runtime-todo-main"><span className={`runtime-todo-mark ${todo.status}`} aria-hidden="true">{todo.status === "done" ? <Check size={12} /> : todo.status === "waiting" ? <CirclePause size={13} /> : todo.status === "cancelled" ? <CircleX size={13} /> : <Circle size={14} />}</span><div><h3>{todo.title}</h3><p className="runtime-card-meta">{todo.due_date ? `截止 ${formatDueDate(todo.due_date)}` : "未设置截止日期"}{todo.project_id ? ` · ${projectNames.get(todo.project_id) ?? "项目已归档"}` : " · 未关联项目"}</p></div></div>
      <div className="runtime-todo-controls"><label><span className="sr-only">为“{todo.title}”关联项目</span><select aria-label={`为${todo.title}关联项目`} value={todo.project_id ?? ""} disabled={busyId !== null} onChange={event => void handleAssign(todo, event.target.value)}><option value="">未关联项目</option>{projects.map(project => <option key={project.id} value={project.id} disabled={project.status === "done" || project.status === "archived"}>{project.name}{project.status === "archived" || project.status === "done" ? "（已结束）" : ""}</option>)}</select></label>
        {todo.status === "open" ? <><button type="button" className="runtime-text-button" disabled={busyId !== null} onClick={() => { setWaitingEditorId(todo.id); setWaitingReason("") }}><CirclePause size={13} />等待中</button><button type="button" className="runtime-text-button primary" disabled={busyId !== null} onClick={() => void handleStatus(todo, "done")}><Check size={13} />完成</button><button type="button" className="runtime-text-button" disabled={busyId !== null} onClick={() => void handleStatus(todo, "cancelled")}><CircleX size={13} />取消</button></> : todo.status === "waiting" ? <><button type="button" className="runtime-text-button primary" disabled={busyId !== null} onClick={() => void handleStatus(todo, "open")}><RotateCcw size={13} />恢复处理</button><button type="button" className="runtime-text-button" disabled={busyId !== null} onClick={() => void handleStatus(todo, "done")}><Check size={13} />完成</button><button type="button" className="runtime-text-button" disabled={busyId !== null} onClick={() => void handleStatus(todo, "cancelled")}><CircleX size={13} />取消</button></> : <button type="button" className="runtime-text-button" disabled={busyId !== null} onClick={() => void handleStatus(todo, "open")}><RotateCcw size={13} />重新打开</button>}
      </div>
      {todo.status === "waiting" && todo.state_reason ? <p className="runtime-waiting-reason"><strong>等待说明</strong>{todo.state_reason}</p> : null}
      {waitingEditorId === todo.id && todo.status === "open" ? <form className="runtime-waiting-form" onSubmit={event => { event.preventDefault(); if (waitingReason.trim()) void handleStatus(todo, "waiting", waitingReason.trim()) }}><label><span>等待对象或条件（必填 · {waitingReason.length}/{MAX_RUNTIME_REASON_LENGTH}）</span><input required maxLength={MAX_RUNTIME_REASON_LENGTH} value={waitingReason} onChange={event => setWaitingReason(event.target.value)} placeholder="例如：等待法务确认合同条款" /></label><button className="compact-button active" type="submit" disabled={busyId !== null || !waitingReason.trim()}>{busyId === todo.id ? "保存中…" : "标记等待"}</button><button className="compact-button" type="button" disabled={busyId !== null} onClick={() => { setWaitingEditorId(null); setWaitingReason("") }}>取消</button></form> : null}
    </article>)}</div>}
  </Panel>
}

function formatDueDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number)
  const date = new Date(year, month - 1, day)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("zh-CN", { month: "short", day: "numeric" })
}
