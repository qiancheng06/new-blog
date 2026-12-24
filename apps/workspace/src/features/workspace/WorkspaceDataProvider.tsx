"use client"

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { usePathname } from "next/navigation"
import { getWorkspaceProjects, getWorkspaceTodos, getWorkspaceKnowledge, type WorkspaceProject, type WorkspaceTodo, type KnowledgeCategory } from "@/shared/data/workspaceData"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
import {
  listAllRuntimeProjects,
  listAllRuntimeTodos,
  RUNTIME_WORK_CHANGED_EVENT,
  type RuntimeProject,
  type RuntimeTodo,
} from "./runtimeWorkApi"
import { listPendingMemoryProposals, MEMORY_PROPOSALS_CHANGED_EVENT } from "./followUpApi"

interface WorkspaceSnapshot {
  /** Legacy/frozen static Obsidian index snapshots (kept for frozen /knowledge, /inbox, /tags routes). */
  projects: WorkspaceProject[]
  todos: WorkspaceTodo[]
  categories: KnowledgeCategory[]
  loading: boolean
  errors: Partial<Record<"projects" | "todos" | "knowledge", string>>
  refresh: () => Promise<void>
  /** Canonical Persona SQLite runtime data (used by Home, Sidebar, Plan, TodayFocus). */
  runtimeProjects: RuntimeProject[]
  runtimeProjectsTotal: number
  runtimeProjectsTruncated: boolean
  runtimeTodos: RuntimeTodo[]
  runtimeTodosTotal: number
  runtimeTodosTruncated: boolean
  pendingProposalsCount: number
  runtimeLoading: boolean
  runtimeErrors: Partial<Record<"projects" | "todos", string>>
  refreshRuntime: () => Promise<void>
}

const WorkspaceDataContext = createContext<WorkspaceSnapshot | null>(null)

export function WorkspaceDataProvider({ children }: { children: ReactNode }) {
  const pathname = normalizeWorkspacePathname(usePathname())
  const needsStaticKnowledgeIndex = pathname === "/knowledge" || pathname === "/inbox" || pathname === "/tags"
  const [snapshot, setSnapshot] = useState<Pick<WorkspaceSnapshot, "projects" | "todos" | "categories" | "loading" | "errors">>({
    projects: [],
    todos: [],
    categories: [],
    loading: false,
    errors: {},
  })
  const [runtimeState, setRuntimeState] = useState<Pick<
    WorkspaceSnapshot,
    | "runtimeProjects"
    | "runtimeProjectsTotal"
    | "runtimeProjectsTruncated"
    | "runtimeTodos"
    | "runtimeTodosTotal"
    | "runtimeTodosTruncated"
    | "pendingProposalsCount"
    | "runtimeLoading"
    | "runtimeErrors"
  >>({
    runtimeProjects: [],
    runtimeProjectsTotal: 0,
    runtimeProjectsTruncated: false,
    runtimeTodos: [],
    runtimeTodosTotal: 0,
    runtimeTodosTruncated: false,
    pendingProposalsCount: 0,
    runtimeLoading: true,
    runtimeErrors: {},
  })

  const refresh = useCallback(async () => {
    setSnapshot(current => ({ ...current, loading: true }))
    const [projects, todos, knowledge] = await Promise.allSettled([
      getWorkspaceProjects(),
      getWorkspaceTodos(),
      getWorkspaceKnowledge(),
    ])
    setSnapshot({
      projects: projects.status === "fulfilled" ? projects.value : [],
      todos: todos.status === "fulfilled" ? todos.value : [],
      categories: knowledge.status === "fulfilled" ? knowledge.value : [],
      loading: false,
      errors: {
        ...(projects.status === "rejected" ? { projects: "同步项目资料暂不可用。" } : {}),
        ...(todos.status === "rejected" ? { todos: "同步待办资料暂不可用。" } : {}),
        ...(knowledge.status === "rejected" ? { knowledge: "知识索引暂不可用。" } : {}),
      },
    })
  }, [])

  const refreshKnowledge = useCallback(async () => {
    try {
      const knowledge = await getWorkspaceKnowledge()
      setSnapshot(current => ({ ...current, categories: knowledge, loading: false }))
    } catch {
      setSnapshot(current => ({ ...current, loading: false }))
    }
  }, [])

  const refreshRuntime = useCallback(async () => {
    setRuntimeState(current => ({ ...current, runtimeLoading: true }))
    const [projects, todos, proposals] = await Promise.allSettled([
      listAllRuntimeProjects(),
      listAllRuntimeTodos(),
      listPendingMemoryProposals(50),
    ])
    setRuntimeState(current => ({
      runtimeProjects: projects.status === "fulfilled" ? projects.value.items : current.runtimeProjects,
      runtimeProjectsTotal: projects.status === "fulfilled" ? projects.value.total : current.runtimeProjectsTotal,
      runtimeProjectsTruncated: projects.status === "fulfilled" ? projects.value.truncated : current.runtimeProjectsTruncated,
      runtimeTodos: todos.status === "fulfilled" ? todos.value.items : current.runtimeTodos,
      runtimeTodosTotal: todos.status === "fulfilled" ? todos.value.total : current.runtimeTodosTotal,
      runtimeTodosTruncated: todos.status === "fulfilled" ? todos.value.truncated : current.runtimeTodosTruncated,
      pendingProposalsCount: proposals.status === "fulfilled" ? proposals.value.length : current.pendingProposalsCount,
      runtimeLoading: false,
      runtimeErrors: {
        ...(projects.status === "rejected" ? { projects: "运行项目暂时无法读取，请确认 Persona API 在线。" } : {}),
        ...(todos.status === "rejected" ? { todos: "运行待办暂时无法读取，请确认 Persona API 在线。" } : {}),
      },
    }))
  }, [])

  useEffect(() => {
    void refreshRuntime()
  }, [refreshRuntime])

  useEffect(() => {
    if (needsStaticKnowledgeIndex) {
      void refreshKnowledge()
    }
  }, [needsStaticKnowledgeIndex, refreshKnowledge])

  useEffect(() => {
    const handleRuntimeChanged = () => {
      void refreshRuntime()
    }
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void refreshRuntime()
    }
    window.addEventListener(RUNTIME_WORK_CHANGED_EVENT, handleRuntimeChanged)
    window.addEventListener(MEMORY_PROPOSALS_CHANGED_EVENT, handleRuntimeChanged)
    window.addEventListener("focus", handleRuntimeChanged)
    document.addEventListener("visibilitychange", handleVisibility)
    return () => {
      window.removeEventListener(RUNTIME_WORK_CHANGED_EVENT, handleRuntimeChanged)
      window.removeEventListener(MEMORY_PROPOSALS_CHANGED_EVENT, handleRuntimeChanged)
      window.removeEventListener("focus", handleRuntimeChanged)
      document.removeEventListener("visibilitychange", handleVisibility)
    }
  }, [refreshRuntime])

  return (
    <WorkspaceDataContext.Provider value={{ ...snapshot, ...runtimeState, refresh, refreshRuntime }}>
      {children}
    </WorkspaceDataContext.Provider>
  )
}

export function useWorkspaceSnapshot() {
  const context = useContext(WorkspaceDataContext)
  if (!context) throw new Error("Workspace data must be read within ApplicationFrame")
  return context
}
