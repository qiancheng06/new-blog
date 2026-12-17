"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Check, ChevronRight, FolderKanban, RefreshCw } from "lucide-react"
import { listRuntimeProjects, listRuntimeTodos, type RuntimeProject, type RuntimeTodo } from "./runtimeWorkApi"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

export function WorkspaceCollectionPage({ mode }: { mode: "archive" | "tags" }) {
  const { todos, projects, loading, errors, refresh } = useWorkspaceSnapshot()
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [runtimeProjects, setRuntimeProjects] = useState<RuntimeProject[]>([])
  const [runtimeTodos, setRuntimeTodos] = useState<RuntimeTodo[]>([])
  const [runtimeLoading, setRuntimeLoading] = useState(mode === "archive")
  const [runtimeError, setRuntimeError] = useState("")
  const [runtimeRetry, setRuntimeRetry] = useState(0)
  const title = mode === "archive" ? "已完成" : "标签"
  const tags = Array.from(new Set(projects.flatMap(project => project.tags)))
  const visibleProjects = projects.filter(project => mode === "tags"
    ? !selectedTag || project.tags.includes(selectedTag)
    : project.status === "archived" || project.status === "done")

  useEffect(() => {
    if (mode !== "archive") return
    let active = true
    setRuntimeLoading(true)
    setRuntimeError("")
    void Promise.allSettled([listRuntimeProjects(), listRuntimeTodos()]).then(([projectResult, todoResult]) => {
      if (!active) return
      const failures: string[] = []
      if (projectResult.status === "fulfilled") setRuntimeProjects(projectResult.value)
      else { setRuntimeProjects([]); failures.push("运行项目读取失败") }
      if (todoResult.status === "fulfilled") setRuntimeTodos(todoResult.value)
      else { setRuntimeTodos([]); failures.push("运行待办读取失败") }
      setRuntimeError(failures.length ? `${failures.join("、")}。请检查 Persona API 后重试；同步资料仍可查看。` : "")
    }).finally(() => {
      if (active) setRuntimeLoading(false)
    })
    return () => { active = false }
  }, [mode, runtimeRetry])

  const archivedRuntimeProjects = runtimeProjects.filter(project => project.status === "archived" || project.status === "done")
  const archivedRuntimeTodos = runtimeTodos.filter(todo => todo.status === "done")

  return <main className="utility-page">
    <div className="page-heading compact-page-heading">
      <div>
        <p className="eyebrow">工作区 / {title}</p>
        <h1>{title}</h1>
        <p className="heading-subtitle">{mode === "archive" ? "运行记录与同步资料分栏只读展示，来源不会互相覆盖。" : "按 Markdown 项目资料中的标签浏览上下文。"}</p>
      </div>
      <button className="quiet-button" type="button" disabled={loading} onClick={() => void refresh()} aria-label="刷新同步资料"><RefreshCw size={14} />刷新</button>
    </div>

    {loading ? <p className="demo-state">正在读取同步资料…</p> : <>
      {mode === "tags" ? <>
        {errors.projects ? <p className="demo-state" role="status">{errors.projects}</p> : null}
        <div className="tag-cloud">
          <button type="button" className="tag-chip" aria-pressed={!selectedTag} onClick={() => setSelectedTag(null)}>全部</button>
          {tags.map(tag => <button key={tag} type="button" className="tag-chip" aria-pressed={selectedTag === tag} onClick={() => setSelectedTag(tag)}><span className="status-dot blue" />{tag}<small>{projects.filter(project => project.tags.includes(tag)).length}</small></button>)}
        </div>
        <div className="utility-list">
          {visibleProjects.map(project => <Link key={project.id} href="/projects" className="utility-row"><FolderKanban size={16} /><div><strong>{project.name}</strong><span>{project.tags.join(" · ") || "未添加标签"} · Markdown 同步资料</span></div><span>项目资料</span><ChevronRight size={15} /></Link>)}
        </div>
        {visibleProjects.length === 0 && !errors.projects ? <p className="demo-state">没有匹配的项目资料。</p> : null}
      </> : <div className="workspace-data-columns archive-data-columns">
        <section className="feature-panel archive-column">
          <header className="feature-heading"><div><p className="eyebrow">Persona API</p><h2>运行记录</h2><p>状态变更由运行数据服务管理；此页只读。</p></div></header>
          {runtimeLoading ? <p className="demo-state">正在读取运行记录…</p> : <>
            {runtimeError ? <p className="archive-runtime-error" role="status">{runtimeError}<button type="button" className="compact-button" onClick={() => setRuntimeRetry(value => value + 1)}>重试</button></p> : null}
            <div className="utility-list">
            {archivedRuntimeProjects.map(project => <Link key={project.id} href="/projects#runtime-projects" className="utility-row"><FolderKanban size={16} /><div><strong>{project.name}</strong><span>{project.status === "done" ? "已完成运行项目" : "已归档运行项目"}</span></div><span>运行项目</span><ChevronRight size={15} /></Link>)}
            {archivedRuntimeTodos.map(todo => <Link key={todo.id} href="/actions#runtime-todos" className="utility-row"><Check size={16} /><div><strong>{todo.title}</strong><span>已完成运行待办</span></div><time>{todo.due_date || "未排期"}</time><ChevronRight size={15} /></Link>)}
            {archivedRuntimeProjects.length + archivedRuntimeTodos.length === 0 && !runtimeError ? <p className="demo-state">没有已完成的运行项目或待办。</p> : null}
            </div>
          </>}
        </section>

        <section className="feature-panel archive-column">
          <header className="feature-heading"><div><p className="eyebrow">Obsidian · 只读索引</p><h2>同步资料</h2><p>原始 Markdown 仍由 Obsidian 管理。</p></div></header>
          {errors.projects || errors.todos ? <p className="demo-state" role="status">{[errors.projects, errors.todos].filter(Boolean).join(" ")}</p> : null}
          <div className="utility-list">
            {visibleProjects.map(project => <Link key={project.id} href="/projects#projects" className="utility-row"><FolderKanban size={16} /><div><strong>{project.name}</strong><span>{project.status} · Markdown 同步资料</span></div><span>项目资料</span><ChevronRight size={15} /></Link>)}
            {todos.filter(todo => todo.done).map((todo, index) => <Link href="/actions#todos" className="utility-row" key={`${todo.source}-${index}`}><Check size={16} /><div><strong>{todo.text}</strong><span>已完成的 Markdown 同步待办</span></div><time>{todo.date || "未排期"}</time><ChevronRight size={15} /></Link>)}
            {visibleProjects.length + todos.filter(todo => todo.done).length === 0 && !errors.projects && !errors.todos ? <p className="demo-state">没有已完成的同步资料。</p> : null}
          </div>
        </section>
      </div>}
    </>}
  </main>
}
