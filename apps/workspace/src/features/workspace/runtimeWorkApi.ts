import { getPersonaJson, PersonaApiError, postPersonaJson } from "@/shared/api/personaApi"

export type RuntimeProjectStatus = "active" | "paused" | "done" | "archived"
export type RuntimeTodoStatus = "open" | "waiting" | "done" | "cancelled"

export interface RuntimeProject {
  id: string
  name: string
  status: RuntimeProjectStatus
  topics: string[]
  summary: string
  created_at: string
  updated_at: string
  completed_at: string | null
  archived_at: string | null
}

export interface RuntimeTodo {
  id: string
  project_id: string | null
  title: string
  due_date: string | null
  status: RuntimeTodoStatus
  created_at: string
  updated_at: string
  completed_at: string | null
  cancelled_at: string | null
  state_event_id: string | null
  state_reason: string
}

export interface RuntimeWorkingState {
  id: "primary"
  current_project_id: string | null
  active_topics: string[]
  current_questions: string[]
  mode: "S1"
  state_event_id: string | null
  state_reason: string
  updated_at: string
}

export function runtimeApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PersonaApiError) {
    if (error.status === 400) return "提交内容不符合要求，请检查填写项。"
    if (error.status === 404) return "关联项目或记录已不存在，请刷新后重试。"
    if (error.status === 409) return "状态已变化或当前条件不允许此操作，请刷新后重试。"
    if (error.status && error.status >= 500) return "服务暂时无法完成操作，请稍后重试。"
  }
  return fallback
}

export async function listRuntimeProjects(): Promise<RuntimeProject[]> {
  const page = await getPersonaJson<{ items: RuntimeProject[] }>("/api/projects?limit=100&offset=0")
  return page.items
}

export async function listRuntimeTodos(): Promise<RuntimeTodo[]> {
  const page = await getPersonaJson<{ items: RuntimeTodo[] }>("/api/todos?limit=100&offset=0")
  return page.items
}

export async function createRuntimeProject(input: {
  name: string
  summary: string
  topics: string[]
}): Promise<RuntimeProject> {
  const result = await postPersonaJson<{ project: RuntimeProject }>("/api/projects", input)
  return result.project
}

export async function updateRuntimeProject(input: {
  id: string
  name: string
  summary: string
  topics: string[]
  reason: string
}): Promise<RuntimeProject> {
  const result = await postPersonaJson<{ project: RuntimeProject }>(
    `/api/projects/${encodeURIComponent(input.id)}/details`,
    { name: input.name, summary: input.summary, topics: input.topics, reason: input.reason },
  )
  return result.project
}

export async function changeRuntimeProjectStatus(input: {
  id: string
  status: RuntimeProjectStatus
  reason: string
}): Promise<RuntimeProject> {
  const result = await postPersonaJson<{ project: RuntimeProject }>(
    `/api/projects/${encodeURIComponent(input.id)}/state`,
    { status: input.status, reason: input.reason },
  )
  return result.project
}

export async function createRuntimeTodo(input: {
  title: string
  dueDate?: string
  projectId?: string
}): Promise<RuntimeTodo> {
  const result = await postPersonaJson<{ todo: RuntimeTodo }>("/api/todos", input)
  return result.todo
}

export async function changeRuntimeTodoStatus(input: {
  id: string
  status: RuntimeTodoStatus
  reason: string
}): Promise<RuntimeTodo> {
  const result = await postPersonaJson<{ todo: RuntimeTodo }>(
    `/api/todos/${encodeURIComponent(input.id)}/state`,
    { status: input.status, reason: input.reason },
  )
  return result.todo
}

export async function assignRuntimeTodoProject(input: {
  id: string
  projectId: string | null
  reason: string
}): Promise<RuntimeTodo> {
  const result = await postPersonaJson<{ todo: RuntimeTodo }>(
    `/api/todos/${encodeURIComponent(input.id)}/project`,
    { projectId: input.projectId, reason: input.reason },
  )
  return result.todo
}

export async function getRuntimeWorkingState(): Promise<RuntimeWorkingState> {
  const result = await getPersonaJson<{ workingState: RuntimeWorkingState }>("/api/working-state")
  return result.workingState
}

export async function updateRuntimeWorkingState(input: {
  currentProjectId: string | null
  activeTopics: string[]
  currentQuestions: string[]
  reason: string
}): Promise<RuntimeWorkingState> {
  const result = await postPersonaJson<{ workingState: RuntimeWorkingState; eventId: string }>(
    "/api/working-state",
    { ...input, mode: "S1" },
  )
  return result.workingState
}
