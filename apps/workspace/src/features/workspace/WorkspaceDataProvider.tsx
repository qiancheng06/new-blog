"use client"

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { getWorkspaceProjects, getWorkspaceTodos, getWorkspaceKnowledge, type WorkspaceProject, type WorkspaceTodo, type KnowledgeCategory } from "@/shared/data/workspaceData"
import { listRuntimeProjects, listRuntimeTodos, type RuntimeProject, type RuntimeTodo } from "./runtimeWorkApi"

interface WorkspaceSnapshot {
  projects: WorkspaceProject[]
  todos: WorkspaceTodo[]
  categories: KnowledgeCategory[]
  loading: boolean
  errors: Partial<Record<"projects" | "todos" | "knowledge", string>>
  refresh: () => Promise<void>
  runtimeProjects: RuntimeProject[]
  runtimeTodos: RuntimeTodo[]
  runtimeLoading: boolean
  runtimeErrors: Partial<Record<"projects" | "todos", string>>
  refreshRuntime: () => Promise<void>
}

const WorkspaceDataContext = createContext<WorkspaceSnapshot | null>(null)

export function WorkspaceDataProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Pick<WorkspaceSnapshot, "projects" | "todos" | "categories" | "loading" | "errors">>({
    projects: [],
    todos: [],
    categories: [],
    loading: true,
    errors: {},
  })
  const [runtimeState, setRuntimeState] = useState<Pick<WorkspaceSnapshot, "runtimeProjects" | "runtimeTodos" | "runtimeLoading" | "runtimeErrors">>({
    runtimeProjects: [],
    runtimeTodos: [],
    runtimeLoading: true,
    runtimeErrors: {},
  })

  const refresh = useCallback(async () => {
    setSnapshot(current => ({ ...current, loading: true }))
    const [projects, todos, knowledge] = await Promise.allSettled([getWorkspaceProjects(), getWorkspaceTodos(), getWorkspaceKnowledge()])
    setSnapshot({
      projects: projects.status === "fulfilled" ? projects.value : [],
      todos: todos.status === "fulfilled" ? todos.value : [],
      categories: knowledge.status === "fulfilled" ? knowledge.value : [],
      loading: false,
      errors: {
        ...(projects.status === "rejected" ? { projects: "项目暂时无法读取。" } : {}),
        ...(todos.status === "rejected" ? { todos: "待办暂时无法读取。" } : {}),
        ...(knowledge.status === "rejected" ? { knowledge: "知识索引暂时无法读取。" } : {}),
      },
    })
  }, [])

  const refreshRuntime = useCallback(async () => {
    setRuntimeState(current => ({ ...current, runtimeLoading: true }))
    const [projects, todos] = await Promise.allSettled([listRuntimeProjects(), listRuntimeTodos()])
    setRuntimeState(current => ({
      runtimeProjects: projects.status === "fulfilled" ? projects.value : current.runtimeProjects,
      runtimeTodos: todos.status === "fulfilled" ? todos.value : current.runtimeTodos,
      runtimeLoading: false,
      runtimeErrors: {
        ...(projects.status === "rejected" ? { projects: "运行项目暂时无法读取，请确认 Persona API 在线。" } : {}),
        ...(todos.status === "rejected" ? { todos: "运行待办暂时无法读取，请确认 Persona API 在线。" } : {}),
      },
    }))
  }, [])

  useEffect(() => {
    void refresh()
    void refreshRuntime()
  }, [refresh, refreshRuntime])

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
