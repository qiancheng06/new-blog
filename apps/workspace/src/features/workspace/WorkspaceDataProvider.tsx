"use client"

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { getWorkspaceProjects, getWorkspaceTodos, getWorkspaceKnowledge, type WorkspaceProject, type WorkspaceTodo, type KnowledgeCategory } from "@/shared/data/workspaceData"

interface WorkspaceSnapshot {
  projects: WorkspaceProject[]
  todos: WorkspaceTodo[]
  categories: KnowledgeCategory[]
  loading: boolean
  errors: Partial<Record<"projects" | "todos" | "knowledge", string>>
  refresh: () => Promise<void>
}

const WorkspaceDataContext = createContext<WorkspaceSnapshot | null>(null)

export function WorkspaceDataProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Omit<WorkspaceSnapshot, "refresh">>({ projects: [], todos: [], categories: [], loading: true, errors: {} })
  async function refresh() {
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
  }
  useEffect(() => { void refresh() }, [])
  return <WorkspaceDataContext.Provider value={{ ...snapshot, refresh }}>{children}</WorkspaceDataContext.Provider>
}

export function useWorkspaceSnapshot() {
  const context = useContext(WorkspaceDataContext)
  if (!context) throw new Error("Workspace data must be read within ApplicationFrame")
  return context
}
