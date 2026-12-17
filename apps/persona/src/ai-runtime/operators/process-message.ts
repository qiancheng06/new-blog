import { callAnalysis, callCompanion } from "../../infra/llm/deepseek.js"
import {
  getEventsForConversation,
  getRecentEvents,
  type EventRow,
} from "../../domain/event/store.js"
import { reserveOrderedMemoryCommit } from "../../application/ordered-memory-commit.js"
import { scheduleAnalysisForEvent } from "../../application/analysis-jobs.js"
import { buildCompanionSystemPrompt, buildPrompts } from "../prompts/prompt-builder.js"
import { config } from "../../infra/config/index.js"
import { getHermesConversationSession } from "../../domain/conversation-job/hermes-session-store.js"
import { claimLegacyWorkspaceHistoryForConversation } from "../../domain/conversation-job/history.js"

export interface ProcessMessageDependencies {
  callCompanion?: typeof callCompanion
  callAnalysis?: typeof callAnalysis
}

export interface ProcessMessageOptions extends ProcessMessageDependencies {
  endpoint?: string
  apiKey?: string
  model?: string
  temperature?: number
  topP?: number
  maxTokens?: number
  historyLimit?: number
  hermesAttemptNumber?: number
  memoryEnabled?: boolean
  backgroundAnalysis?: boolean
  instructions?: string
}

export async function processMessage(
  eventRow: EventRow,
  options: ProcessMessageOptions = {},
): Promise<{
  companionReply: string
  historyEventIds: string[]
  hermesSession?: { conversationId: string; sessionId: string }
}> {
  const payload = JSON.parse(eventRow.payload) as Record<string, unknown>
  const userText = (payload.text as string) || ""
  const conversationId = readConversationId(eventRow, payload)
  const historyLimit = options.historyLimit ?? 10
  const usesHermesSession = !options.callCompanion
    && config.llmProvider === "hermes"
    && !options.endpoint
    && Boolean(conversationId)
  const ownsLegacyWorkspaceHistory = historyLimit > 0
    && eventRow.source === "web"
    && conversationId !== undefined
    && claimLegacyWorkspaceHistoryForConversation(conversationId)
  const storedHermesSession = usesHermesSession && conversationId
    ? getHermesConversationSession(conversationId)
    : null
  const scopedEvents = conversationId
    ? getEventsForConversation(
        conversationId,
        Math.max(historyLimit * 2 + 1, 2),
        eventRow.id,
        ownsLegacyWorkspaceHistory,
      )
    : []
  const previousInputEventId = scopedEvents.find((event) => event.type === "message")?.id
  const hermesSession = storedHermesSession?.last_event_id === previousInputEventId
    ? storedHermesSession
    : null
  const hermesSessionId = usesHermesSession && conversationId
    ? hermesSession?.hermes_session_id
      ?? (storedHermesSession
        ? `persona-${conversationId}-resume-${eventRow.id}`
        : `persona-${conversationId}`)
    : undefined
  const recentEvents = historyLimit > 0
    ? (conversationId
        ? scopedEvents
        : getRecentEvents(historyLimit * 2 + 1)
      ).filter((event) => event.id !== eventRow.id)
    : []
  const prompts = buildPrompts({
    recentEvents,
    memoryQuery: userText,
    ...(options.memoryEnabled === false ? { memoryText: "" } : {}),
  })
  const baseCompanionSystemPrompt = hermesSession
    ? buildCompanionSystemPrompt(
        prompts.memoryText,
        "",
        prompts.todoText,
        prompts.projectText,
        prompts.workingStateText,
      )
    : prompts.companionSystemPrompt
  const companionSystemPrompt = appendUserInstructions(baseCompanionSystemPrompt, options.instructions)
  const memoryCommit = options.callAnalysis ? reserveOrderedMemoryCommit() : null

  try {
    const companionReply = options.callCompanion
      ? await options.callCompanion(companionSystemPrompt, userText)
      : await callCompanion(companionSystemPrompt, userText, {
          endpoint: options.endpoint,
          apiKey: options.apiKey,
          model: options.model,
          temperature: options.temperature,
          topP: options.topP,
          maxTokens: options.maxTokens,
          ...(hermesSessionId ? { sessionId: hermesSessionId } : {}),
          ...(usesHermesSession
            ? { idempotencyKey: `persona-event-${eventRow.id}-attempt-${options.hermesAttemptNumber ?? 1}` }
            : {}),
        })
    console.log(`  -> companion: ${companionReply.slice(0, 60)}...`)

    // Explicit Analysis dependencies belong to governed/recovery flows. Normal
    // chat requests enqueue durable background work after the reply is persisted.
    if (options.callAnalysis && memoryCommit && options.backgroundAnalysis !== false) {
      scheduleAnalysisForEvent({
        sourceEventId: eventRow.id,
        reservation: memoryCommit,
        analyze: () => options.callAnalysis!(prompts.analysisSystemPrompt, userText, prompts.historyText),
      })
    } else {
      memoryCommit?.cancel()
    }

    return {
      companionReply,
      historyEventIds: recentEvents.map((event) => event.id),
      ...(usesHermesSession && conversationId && hermesSessionId
        ? { hermesSession: { conversationId, sessionId: hermesSessionId } }
        : {}),
    }
  } catch (err) {
    memoryCommit?.cancel()
    throw err
  }
}

function readConversationId(eventRow: EventRow, payload: Record<string, unknown>): string | undefined {
  try {
    const metadata = JSON.parse(eventRow.metadata) as Record<string, unknown>
    const value = metadata.conversation_id
    if (typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value)) return value
  } catch {
    // Legacy Events may not have valid JSON metadata; continue with source-derived scope.
  }

  if (eventRow.source === "telegram" && typeof payload.chat_id === "number" && Number.isSafeInteger(payload.chat_id)) {
    return `telegram:${payload.chat_id}`
  }
  return undefined
}

function appendUserInstructions(systemPrompt: string, instructions?: string): string {
  const trimmed = instructions?.trim()
  if (!trimmed) return systemPrompt

  return [
    systemPrompt,
    "User-configured response preferences:",
    "<response_preferences>",
    trimmed,
    "</response_preferences>",
  ].join("\n\n")
}
