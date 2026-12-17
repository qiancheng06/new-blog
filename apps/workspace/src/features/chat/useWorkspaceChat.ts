"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { getPersonaJson, PersonaApiError, postPersonaJson } from "@/shared/api/personaApi"
import { buildAiRequest, getAiSettingsError, type AiSettingsConfig } from "./aiSettings"
import { createChatRequest, createWorkspaceUuid, getWorkspaceConversationId, type WorkspaceChatRequest } from "./conversationId"

const CHAT_REQUEST_TIMEOUT_MS = 130_000
const CHAT_UPDATED = "persona:workspace-chat-updated"

interface ChatMessage {
  id: string
  role: "user" | "assistant"
  text: string
  time: string
  error?: boolean
}

interface ConversationHistoryResponse {
  items?: Array<{
    id: string
    userText: string | null
    assistantText: string | null
    timestamp: string
    replyTimestamp: string | null
  }>
}

class EmptyChatReplyError extends Error {}

export function useWorkspaceChat(settings: AiSettingsConfig, setOnline?: (online: boolean) => void) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(true)
  const historyRequest = useRef<AbortController | null>(null)
  const activeRequest = useRef<AbortController | null>(null)
  const retry = useRef<WorkspaceChatRequest | null>(null)
  const activeConversation = useRef<string | null>(null)

  const currentConversation = useCallback(() => {
    const id = getWorkspaceConversationId()
    if (activeConversation.current && activeConversation.current !== id) {
      historyRequest.current?.abort()
      activeRequest.current?.abort()
      activeRequest.current = null
      retry.current = null
      setMessages([])
      setInput("")
      setLoading(false)
    }
    activeConversation.current = id
    return id
  }, [])

  useEffect(() => {
    async function loadHistory() {
      const id = currentConversation()
      if (activeRequest.current || retry.current) return
      historyRequest.current?.abort()
      const controller = new AbortController()
      historyRequest.current = controller
      try {
        const conversationId = encodeURIComponent(`workspace:${id}`)
        const data = await getPersonaJson<ConversationHistoryResponse>(
          `/api/conversations?source=web&conversationId=${conversationId}&limit=50`,
          { signal: controller.signal },
        )
        if (!controller.signal.aborted) setMessages(conversationsToMessages(data.items ?? []))
      } catch {
        // Keep the current chat usable if history is temporarily unavailable.
      } finally {
        if (!controller.signal.aborted) setHistoryLoading(false)
      }
    }
    function onStorageChange() {
      if (activeConversation.current !== getWorkspaceConversationId()) void loadHistory()
    }
    void loadHistory()
    window.addEventListener("storage", onStorageChange)
    window.addEventListener("focus", onStorageChange)
    window.addEventListener(CHAT_UPDATED, loadHistory)
    return () => {
      window.removeEventListener("storage", onStorageChange)
      window.removeEventListener("focus", onStorageChange)
      window.removeEventListener(CHAT_UPDATED, loadHistory)
      historyRequest.current?.abort()
      activeRequest.current?.abort()
      activeRequest.current = null
    }
  }, [currentConversation])

  function clearMessages() {
    historyRequest.current?.abort()
    setHistoryLoading(false)
    setMessages([])
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    const text = input.trim()
    if (!text || activeRequest.current) return
    const conversationId = currentConversation()
    historyRequest.current?.abort()
    setHistoryLoading(false)
    const settingsError = getAiSettingsError(settings)
    if (settingsError) {
      setMessages((current) => [...current, {
        id: createWorkspaceUuid(), role: "assistant", text: `AI 参数未完成：${settingsError}`, time: formatTime(), error: true,
      }])
      return
    }

    const request = createChatRequest(text, window.location.pathname, conversationId, retry.current)
    const userId = `${request.requestId}-user`
    const replyId = `${request.requestId}-assistant`
    const controller = new AbortController()
    activeRequest.current = controller
    // Give the server's 120s Hermes request time to return its own error.
    const timeoutMs = settings.connectionMode === "custom" ? 30_000 : CHAT_REQUEST_TIMEOUT_MS
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)
    setInput("")
    setLoading(true)
    setMessages((current) => [
      ...current.filter((item) => item.id !== userId && item.id !== replyId),
      { id: userId, role: "user", text, time: formatTime() },
    ])

    try {
      const data = await postPersonaJson<{ reply?: unknown }>("/api/chat", {
        ...request,
        ai: buildAiRequest(settings),
      }, { headers: { "Idempotency-Key": request.requestId }, signal: controller.signal })
      if (activeRequest.current !== controller) return
      const reply = data?.reply
      if (typeof reply !== "string" || !reply.trim()) throw new EmptyChatReplyError()
      retry.current = null
      setOnline?.(true)
      setMessages((current) => [...current, { id: replyId, role: "assistant", text: reply, time: formatTime() }])
      window.dispatchEvent(new Event(CHAT_UPDATED))
    } catch (error) {
      if (activeRequest.current !== controller) return
      retry.current = request
      setOnline?.(error instanceof PersonaApiError || error instanceof EmptyChatReplyError || error instanceof SyntaxError)
      setInput((current) => current.trim() ? current : text)
      setMessages((current) => [...current, {
        id: replyId, role: "assistant", text: describeChatError(error, controller.signal.aborted, timeoutMs), time: formatTime(), error: true,
      }])
    } finally {
      window.clearTimeout(timeoutId)
      if (activeRequest.current === controller) {
        activeRequest.current = null
        setLoading(false)
      }
    }
  }

  return { messages, input, setInput, loading, historyLoading, clearMessages, send }
}

function describeChatError(error: unknown, timedOut: boolean, timeoutMs: number): string {
  const recovery = "重新发送原消息可以重试。"
  if (timedOut) return `请求超过 ${timeoutMs / 1000} 秒仍未完成。服务可能繁忙，请稍后再试。${recovery}`
  if (error instanceof EmptyChatReplyError) return `服务已响应，但没有返回有效回复。请稍后再试。${recovery}`
  if (error instanceof PersonaApiError && error.status) {
    if (error.status === 429) return `服务暂时繁忙（HTTP ${error.status}），请稍后再试。${recovery}`
    if (error.status >= 500) return `Persona 服务暂时不可用（HTTP ${error.status}）。请检查服务状态。${recovery}`
    if (error.status === 401 || error.status === 403) return `服务未授权本次请求（HTTP ${error.status}）。请检查 AI/服务设置。${recovery}`
    return `服务未接受本次请求（HTTP ${error.status}）。请检查设置或消息内容。${recovery}`
  }
  if (error instanceof SyntaxError) return `服务返回了无法读取的响应。请检查 Persona 服务。${recovery}`
  return `无法连接到 Persona 服务。请确认服务在线。${recovery}`
}

function conversationsToMessages(conversations: NonNullable<ConversationHistoryResponse["items"]>): ChatMessage[] {
  return conversations
    .slice(0, 50)
    .reverse()
    .flatMap((conversation) => [
      ...(conversation.userText ? [{
        id: `${conversation.id}-user`,
        role: "user" as const,
        text: conversation.userText,
        time: formatTime(conversation.timestamp),
      }] : []),
      ...(conversation.assistantText ? [{
        id: `${conversation.id}-assistant`,
        role: "assistant" as const,
        text: conversation.assistantText,
        time: formatTime(conversation.replyTimestamp ?? conversation.timestamp),
      }] : []),
    ])
    .slice(-50)
}

function formatTime(value = new Date().toISOString()): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "刚刚" : date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
}
