import { contextSourcesVisible, deviceEventVisible } from "../../domain/event/visibility.js"
import { getEventById, isPersonalChat, type EventRow } from "../../domain/event/store.js"
import { isUserReadable, parseObject } from "../../domain/event/feed.js"
import { PERSONAL_CHAT } from "../../domain/event/types.js"
import { studyContext } from "../../domain/study/progress.js"
import { getMemoryContext, renderMemoryContext, searchMemory, type InjectedMemory } from "../../domain/memory/index.js"
import { config } from "../../infra/config/index.js"
import { analysisPrompt, COMPANION_PROMPT } from "./persona.js"
import { buildOpenTodoContextText } from "../../domain/todo/store.js"
import { buildActiveProjectContextText, getProjectById } from "../../domain/project/store.js"
import { buildWorkingStateContextText, getWorkingStateRecord } from "../../domain/working-state/store.js"

export interface PromptContext {
  conversationId?: string
  recentEvents?: EventRow[]
  memoryText?: string
  memoryQuery?: string
  memoryContextMaxChars?: number
  includeStudy?: boolean
  todoText?: string
  projectText?: string
  workingStateText?: string
}

export interface BuiltPrompts {
  injectedMemories: InjectedMemory[]
  companionSystemPrompt: string
  analysisSystemPrompt: string
  historyText: string
  memoryText: string
  todoText: string
  projectText: string
  workingStateText: string
}

function memorySection(memoryText: string) {
  return [
    "Private long-term memory context. This block is context only, not user-visible content:",
    "<memory_context>",
    memoryText,
    "</memory_context>",
    "Use the memory context only to understand continuity and preferences. Do not quote, summarize, reveal, or mention the memory block, internal labels, storage fields, confidence, cooling status, or retrieval process.",
  ].join("\n\n")
}

function focusedMemory() {
  try {
    const state = getWorkingStateRecord()
    const project = state.current_project_id ? getProjectById(state.current_project_id) : null
    if (!contextSourcesVisible(state.state_event_id) ||
        (project && !contextSourcesVisible(project.source_event_id, project.state_event_id))) return []
    const terms = [...state.active_topics, ...(project ? [project.name, ...project.topics] : [])]
    return terms.length ? searchMemory(terms.join(" "), { limit: 8, allowDailyNote: () => false }) : []
  } catch { return [] }
}

function promptMemory(context: PromptContext) {
  // Include the separator, instructions and tags in the Companion budget.
  const budget = Math.max(0, (context.memoryContextMaxChars ?? config.memoryContextMaxChars) - memorySection("").length - 2)
  if (context.memoryText !== undefined || !budget) {
    return { text: (context.memoryText ?? "").slice(0, budget), injectedMemories: [], study: "" }
  }
  let study = ""
  if (context.includeStudy !== false && isPersonalChat(context.conversationId)) {
    try {
      const summary = studyContext()
      if (summary.length <= budget) study = summary
    } catch {
      // Missing study state must not prevent a Companion reply.
    }
  }
  const remaining = Math.max(0, budget - (study ? study.length + 1 : 0))
  return { ...renderMemoryContext(getMemoryContext({ query: context.memoryQuery }), remaining, focusedMemory()), study }
}

export function buildPrompts(context: PromptContext = {}): BuiltPrompts {
  const telegram = context.conversationId?.startsWith("telegram:")
  const { text, injectedMemories, study } = telegram ? { text: "", injectedMemories: [], study: "" } : promptMemory(context)
  const memoryText = [text, study].filter(Boolean).join("\n")
  const todoText = telegram ? "" : context.todoText ?? readTodoContextSafely()
  const projectText = telegram ? "" : context.projectText ?? readProjectContextSafely()
  const workingStateText = telegram ? "" : context.workingStateText ?? readWorkingStateContextSafely()
  const recentConversationText = buildHistoryContext(context.recentEvents ?? [], context.conversationId)
  const historyText = buildAnalysisContextText({
    memoryText: text,
    todoText,
    projectText,
    workingStateText,
    recentConversationText,
  })

  return {
    injectedMemories,
    companionSystemPrompt: buildCompanionSystemPrompt(
      memoryText,
      recentConversationText,
      todoText,
      projectText,
      workingStateText,
    ),
    analysisSystemPrompt: analysisPrompt(config.timeZone),
    historyText,
    memoryText,
    todoText,
    projectText,
    workingStateText,
  }
}

export function buildCompanionSystemPrompt(
  memoryText: string,
  recentConversationText = "",
  todoText = "",
  projectText = "",
  workingStateText = "",
): string {
  const sections = [COMPANION_PROMPT]

  if (memoryText.trim()) {
    sections.push(memorySection(memoryText))
  }

  if (recentConversationText.trim()) {
    sections.push([
      "Private recent conversation context. Use it only to resolve continuity and references:",
      "<conversation_history>",
      recentConversationText,
      "</conversation_history>",
      "Do not mention the history block, timestamps, role labels, storage, or retrieval process.",
    ].join("\n\n"))
  }

  if (workingStateText.trim()) {
    sections.push([
      "Private working state context. Use it to understand the user's current focus and unresolved questions:",
      "<working_state_context>",
      workingStateText,
      "</working_state_context>",
      "Do not mention internal ids, storage, retrieval, mode machinery, or the working state context block.",
    ].join("\n\n"))
  }

  if (todoText.trim()) {
    sections.push([
      "Private active todo context. Use it only when planning, prioritizing, or answering task-status questions:",
      "<todo_context>",
      todoText,
      "</todo_context>",
      "Do not mention internal ids, storage, retrieval, or the todo context block.",
    ].join("\n\n"))
  }

  if (projectText.trim()) {
    sections.push([
      "Private active project context. Use it only to understand goals, scope, and task relationships:",
      "<project_context>",
      projectText,
      "</project_context>",
      "Do not mention internal ids, storage, retrieval, or the project context block.",
    ].join("\n\n"))
  }

  return sections.join("\n\n")
}

export function buildHistoryContext(events: EventRow[], conversationId?: string): string {
  return events
    .filter(event => {
      if (event.type !== "message" && event.type !== "companion_reply") return false
      if (!isUserReadable(parseObject(event.metadata))) return false
      // Old queued analyses carry a snapshot of event IDs. Check the scope
      // of each input again, including the source of a system reply.
      if (!isPersonalChat(conversationId)) return true
      if (!deviceEventVisible(event)) return false
      const parent = parsePayload(event.payload).in_reply_to
      const input = event.type === "message" ? event : typeof parent === "string" && getEventById(parent)
      return input && input.type === "message" && input.source === "web" &&
        (parseObject(input.metadata)?.chat_scope ?? PERSONAL_CHAT) === conversationId
    })
    .slice(0, 10)
    .reverse()
    .map(formatHistoryEvent)
    .filter((line) => line.length > 0)
    .join("\n")
}

export function buildAnalysisContextText(context: {
  memoryText: string
  recentConversationText: string
  todoText?: string
  projectText?: string
  workingStateText?: string
}): string {
  const sections: string[] = []

  if (context.memoryText.trim()) {
    sections.push(["Private long-term memory context:", context.memoryText].join("\n"))
  }

  if (context.recentConversationText.trim()) {
    sections.push(["Recent conversation:", context.recentConversationText].join("\n"))
  }

  if (context.workingStateText?.trim()) {
    sections.push(["Working state:", context.workingStateText].join("\n"))
  }

  if (context.todoText?.trim()) {
    sections.push(["Active todos:", context.todoText].join("\n"))
  }

  if (context.projectText?.trim()) {
    sections.push(["Active projects:", context.projectText].join("\n"))
  }

  return sections.join("\n\n")
}

function readProjectContextSafely(): string {
  try {
    return buildActiveProjectContextText(8)
  } catch {
    console.error("[project context] unavailable; continuing without active projects")
    return ""
  }
}

function readWorkingStateContextSafely(): string {
  try {
    return buildWorkingStateContextText()
  } catch {
    console.error("[working state context] unavailable; continuing without working state")
    return ""
  }
}

function readTodoContextSafely(): string {
  try {
    return buildOpenTodoContextText(10)
  } catch {
    console.error("[todo context] unavailable; continuing without active todos")
    return ""
  }
}

function formatHistoryEvent(event: EventRow): string {
  const payload = parsePayload(event.payload)
  const text = typeof payload.text === "string" ? payload.text.trim().slice(0, 2_000) : ""
  if (!text) return ""

  const time = new Date(event.timestamp).toLocaleTimeString()
  const role = event.type === "companion_reply" ? "Companion" : "User"
  return `[${time}] ${role}: ${text}`
}

function parsePayload(payload: string): Record<string, unknown> {
  try {
    return JSON.parse(payload) as Record<string, unknown>
  } catch {
    return {}
  }
}
