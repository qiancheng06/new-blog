import { deviceEventVisible } from "../../domain/event/visibility.js"
import { getEventById, getEventConversationId, isPersonalChat, isWebConversationId, type EventRow } from "../../domain/event/store.js"
import { getConversationJobBySourceEventId } from "../../domain/conversation-job/store.js"
import { isUserReadable, parseObject } from "../../domain/event/feed.js"
import { pinnedContext, type InjectedMemory } from "../../domain/memory/store.js"
import { config } from "../../infra/config/index.js"
import { analysisPrompt, COMPANION_PROMPT } from "./persona.js"

export interface PromptContext {
  conversationId?: string
  recentEvents?: EventRow[]
  memoryContextMaxChars?: number
  memoryEnabled?: boolean
}

function memorySection(memoryText: string) {
  return `<memory_context>\n${memoryText}\n</memory_context>`
}

export function buildPrompts(context: PromptContext = {}) {
  const budget = Math.min(200, context.memoryContextMaxChars ?? config.memoryContextMaxChars) - memorySection("").length - 2
  const { text: memoryText, injectedMemories } = isPersonalChat(context.conversationId) &&
    context.memoryEnabled !== false && budget > 0 ? pinnedContext(budget) : {
      text: "", injectedMemories: [] as InjectedMemory[],
    }
  const events = context.recentEvents ?? []
  const recentConversationText = buildHistoryContext(events, context.conversationId)
  // An assistant answer can paraphrase retrieved data. It is never user evidence.
  const historyText = buildHistoryContext(events.filter(e => e.type === "message"), context.conversationId)
  return {
    injectedMemories,
    companionSystemPrompt: buildCompanionSystemPrompt(memoryText, recentConversationText),
    analysisSystemPrompt: analysisPrompt(config.timeZone),
    historyText,
    memoryText,
  }
}

export function buildCompanionSystemPrompt(memoryText: string, recentConversationText = ""): string {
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

  return sections.join("\n\n")
}

export function buildHistoryContext(events: EventRow[], conversationId?: string): string {
  return events
    .filter(event => {
      if (event.type !== "message" && event.type !== "companion_reply") return false
      if (!isUserReadable(parseObject(event.metadata))) return false
      // Old queued analyses carry a snapshot of event IDs. Check the scope
      // of each input again, including the source of a system reply.
      if (!conversationId) return false
      const parent = parsePayload(event.payload).in_reply_to
      const input = event.type === "message" ? event : typeof parent === "string" && getEventById(parent)
      if (!input || input.type !== "message" || getEventConversationId(input) !== conversationId) return false
      if (event !== input && (event.source !== "system" ||
          getConversationJobBySourceEventId(input.id)?.reply_event_id !== event.id)) return false
      if (!isPersonalChat(conversationId)) return true
      const metadata = parseObject(input.metadata)
      const identity = metadata?.conversation_id
      return deviceEventVisible(event) && metadata?.chat_scope === conversationId &&
        (identity === conversationId || (typeof identity === "string" && identity.startsWith("mobile:") && isWebConversationId(identity)))
    })
    .slice(0, 10)
    .reverse()
    .map(formatHistoryEvent)
    .filter((line) => line.length > 0)
    .join("\n")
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
