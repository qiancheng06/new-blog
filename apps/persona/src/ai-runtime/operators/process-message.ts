import { recallCompanion, type MockRecall } from "../recall.js"
import { uniqueReferences } from "../../domain/memory/store.js"
import { createHash } from "node:crypto"
import { callAnalysis, callCompanion } from "../../infra/llm/deepseek.js"
import type { EventRow } from "../../domain/event/store.js"
import { reserveOrderedMemoryCommit } from "../../application/ordered-memory-commit.js"
import { scheduleAnalysisForEvent } from "../../application/analysis-jobs.js"
import { hasActionCue, proposeChatActions } from "../../application/chat-actions.js"
import { containsSecret, isReviewableText } from "../../application/visible-content.js"
import { buildCompanionSystemPrompt, buildPrompts } from "../prompts/prompt-builder.js"
import { config } from "../../infra/config/index.js"
import { getHermesConversationSession } from "../../domain/conversation-job/hermes-session-store.js"
import { getConversationContext } from "../../domain/conversation-job/history.js"

export const CONVERSATION_FALLBACK_REPLY = "嗯，我在的。"

export interface ProcessMessageDependencies {
  mockRecall?: MockRecall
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
  deferAnalysis = false,
): Promise<{
  companionReply: string
  actions: Awaited<ReturnType<typeof proposeChatActions>>
  finishAnalysis?: (skip: boolean) => void
  injectedMemories: ReturnType<typeof buildPrompts>["injectedMemories"]
  historyEventIds: string[]
  hermesSession?: { conversationId: string; sessionId: string }
}> {
  const payload = JSON.parse(eventRow.payload) as Record<string, unknown>
  const userText = (payload.text as string) || ""
  const { conversationId, previousInputEventId, recentEvents } = getConversationContext(eventRow, options.historyLimit)
  const usesHermesSession = !options.callCompanion
    && config.llmProvider === "hermes"
    && !options.endpoint
    && Boolean(conversationId)
  const storedHermesSession = usesHermesSession && conversationId
    ? getHermesConversationSession(conversationId)
    : null
  const hermesSession = options.historyLimit !== 0 && storedHermesSession?.hermes_session_id.startsWith("persona-v2-")
    && storedHermesSession.last_event_id === previousInputEventId
    ? storedHermesSession
    : null
  // The first input of a transcript provides a stable retry key. A later
  // rebuild starts with a distinct ID and never sends raw chat or device IDs.
  const hermesSessionId = usesHermesSession && conversationId
    ? hermesSession?.hermes_session_id
      ?? `persona-v2-${createHash("sha256").update(`${conversationId}:${eventRow.id}`).digest("hex").slice(0, 32)}`
    : undefined
  const prompts = buildPrompts({
    conversationId,
    memoryEnabled: options.memoryEnabled !== false && !options.endpoint,
    recentEvents,
  })
  const baseCompanionSystemPrompt = hermesSession
    ? buildCompanionSystemPrompt(prompts.memoryText)
    : prompts.companionSystemPrompt
  const companionSystemPrompt = appendUserInstructions(baseCompanionSystemPrompt, options.instructions)
  const memoryCommit = options.callAnalysis ? reserveOrderedMemoryCommit() : null

  const extraction = new AbortController()
  try {
    const suggestions = proposeChatActions(eventRow, options, extraction.signal)
    const reply = options.callCompanion
      ? await options.callCompanion(companionSystemPrompt, userText)
      : await recallCompanion(companionSystemPrompt, userText, {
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
        }, conversationId, options.memoryEnabled !== false, prompts.injectedMemories, options.mockRecall)

    const actions = await suggestions
    const structured = /^\s*(?:```(?:json)?\s*)?(?:\{|\[\s*\{)|"(?:actions|memory_patch|critic|research)"\s*:/i.test(reply)
    const companionReply = eventRow.source === "web" && (structured || containsSecret(reply) ||
      (options.apiKey && reply.includes(options.apiKey)) ||
      (hasActionCue(userText) && !isReviewableText(reply)))
      ? CONVERSATION_FALLBACK_REPLY : reply

    // A standalone caller never saves cards. The job owner can defer this
    // decision until the reply and any valid cards have actually been stored.
    const finishAnalysis = (skip: boolean) => {
      if (!skip && options.callAnalysis && memoryCommit && options.backgroundAnalysis !== false) {
        scheduleAnalysisForEvent({
          sourceEventId: eventRow.id,
          reservation: memoryCommit,
          analyze: () => options.callAnalysis!(prompts.analysisSystemPrompt, userText, prompts.historyText),
        })
      } else memoryCommit?.cancel()
    }
    if (!deferAnalysis) finishAnalysis(false)

    return {
      companionReply,
      actions,
      ...(deferAnalysis ? { finishAnalysis } : {}),
      injectedMemories: uniqueReferences(prompts.injectedMemories),
      historyEventIds: recentEvents.map((event) => event.id),
      ...(usesHermesSession && conversationId && hermesSessionId
        ? { hermesSession: { conversationId, sessionId: hermesSessionId } }
        : {}),
    }
  } catch (err) {
    memoryCommit?.cancel()
    throw err
  } finally {
    extraction.abort()
  }
}

function appendUserInstructions(systemPrompt: string, instructions?: string): string {
  const trimmed = instructions?.trim().slice(0, 1000).replace(/[\uD800-\uDBFF]$/, "")
  if (!trimmed) return systemPrompt

  return [
    systemPrompt,
    "User-configured response preferences:",
    "<response_preferences>",
    trimmed,
    "</response_preferences>",
  ].join("\n\n")
}
