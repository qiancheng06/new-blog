"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { PersonaApiError, postPersonaJson } from "@/shared/api/personaApi"
import { buildAiRequest, defaultAiSettings, getAiSettingsError, type AiSettingsConfig } from "./aiSettings"
import { normalizeChatActions, type ChatActionStatus } from "./chatActionsApi"
import {
  DEFAULT_CHAT_SYNC_LIMIT,
  fetchAllChatSyncDeltas,
  fetchChatSyncInitial,
  formatChatTime,
  mergeSyncedTurns,
  patchTurnActionStatus,
  turnsToChatMessages,
  type ChatMessage,
  type SyncedChatTurn,
} from "./chatSyncApi"
import {
  createChatRequest,
  createChatRequestId,
  PERSONAL_CONVERSATION_ID,
  type WorkspaceChatRequest,
} from "./conversationId"

const CHAT_REQUEST_TIMEOUT_MS = 130_000
const CHAT_SYNC_POLL_INTERVAL_MS = 15_000
const CHAT_SYNC_CHANNEL_NAME = "persona-personal-chat-sync"
const CHAT_SYNC_STORAGE_PING_KEY = "persona.chat.sync.ping"

export type ChatSyncStatus = "syncing" | "synced" | "offline"

export interface WorkspaceChatContextValue {
  messages: ChatMessage[]
  turns: SyncedChatTurn[]
  input: string
  setInput: (value: string | ((current: string) => string)) => void
  loading: boolean
  historyLoading: boolean
  loadingOlder: boolean
  hasMoreBefore: boolean
  syncStatus: ChatSyncStatus
  online: boolean
  syncError: string
  loadOlder: () => Promise<boolean>
  syncNow: () => Promise<void>
  clearMessages: () => void
  send: (event: FormEvent, settingsOverride?: AiSettingsConfig) => Promise<void>
  markActionStatus: (actionId: string, status: ChatActionStatus) => void
}

const WorkspaceChatContext = createContext<WorkspaceChatContextValue | null>(null)

class EmptyChatReplyError extends Error {}

interface PostChatResponse {
  reply?: unknown
  eventId?: unknown
  sourceEventId?: unknown
  replyEventId?: unknown
  jobId?: unknown
  conversationJobId?: unknown
  syncSeq?: unknown
  actions?: unknown
}

export function WorkspaceChatProvider({
  aiSettings = defaultAiSettings,
  children,
}: {
  aiSettings?: AiSettingsConfig
  children: ReactNode
}) {
  const [turns, setTurns] = useState<SyncedChatTurn[]>([])
  const [localAlerts, setLocalAlerts] = useState<ChatMessage[]>([])
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [hasMoreBefore, setHasMoreBefore] = useState(false)
  const [syncStatus, setSyncStatus] = useState<ChatSyncStatus>("syncing")
  const [online, setOnline] = useState(false)
  const [syncError, setSyncError] = useState("")

  const settingsRef = useRef<AiSettingsConfig>(aiSettings)
  settingsRef.current = aiSettings

  const initializedRef = useRef(false)
  const latestSyncSeqRef = useRef(0)
  const nextBeforeCursorRef = useRef<string | null>(null)
  const initialControllerRef = useRef<AbortController | null>(null)
  const olderInFlightRef = useRef(false)
  const deltaInFlightRef = useRef(false)
  const pendingResyncRef = useRef(false)
  const activeSendControllerRef = useRef<AbortController | null>(null)
  const retryRequestRef = useRef<WorkspaceChatRequest | null>(null)
  const channelRef = useRef<BroadcastChannel | null>(null)
  const tabIdRef = useRef<string>("")
  if (!tabIdRef.current) tabIdRef.current = createChatRequestId()

  const broadcastSyncPing = useCallback(() => {
    const payload = { sender: tabIdRef.current, at: Date.now() }
    try {
      channelRef.current?.postMessage(payload)
    } catch {
      // Ignore closed channel.
    }
    try {
      window.localStorage.setItem(CHAT_SYNC_STORAGE_PING_KEY, JSON.stringify(payload))
    } catch {
      // Ignore restricted storage.
    }
  }, [])

  const loadInitial = useCallback(async () => {
    initialControllerRef.current?.abort()
    const controller = new AbortController()
    initialControllerRef.current = controller
    setHistoryLoading(true)
    setSyncStatus("syncing")
    setSyncError("")
    try {
      const page = await fetchChatSyncInitial({
        limit: DEFAULT_CHAT_SYNC_LIMIT,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      latestSyncSeqRef.current = page.latestSyncSeq
      nextBeforeCursorRef.current = page.nextBeforeCursor
      initializedRef.current = true
      setTurns((current) => mergeSyncedTurns(current, page.turns))
      setHasMoreBefore(page.hasMoreBefore)
      setOnline(true)
      setSyncStatus("synced")
      setSyncError("")
    } catch {
      if (controller.signal.aborted) return
      setOnline(false)
      setSyncStatus("offline")
      setSyncError("同步失败")
    } finally {
      if (!controller.signal.aborted) {
        setHistoryLoading(false)
      }
    }
  }, [])

  const syncDelta = useCallback(async () => {
    if (!initializedRef.current) {
      await loadInitial()
      return
    }
    if (deltaInFlightRef.current) {
      pendingResyncRef.current = true
      return
    }
    deltaInFlightRef.current = true
    setSyncStatus("syncing")
    try {
      const result = await fetchAllChatSyncDeltas({
        afterSeq: latestSyncSeqRef.current,
      })
      if (result.turns.length > 0) {
        setTurns((current) => mergeSyncedTurns(current, result.turns))
      }
      // Advance latestSyncSeq ONLY after all delta pages are exhausted.
      latestSyncSeqRef.current = Math.max(latestSyncSeqRef.current, result.latestSyncSeq)
      setOnline(true)
      setSyncStatus("synced")
      setSyncError("")
    } catch {
      setOnline(false)
      setSyncStatus("offline")
    } finally {
      deltaInFlightRef.current = false
      if (pendingResyncRef.current) {
        pendingResyncRef.current = false
        void syncDelta()
      }
    }
  }, [loadInitial])

  const loadOlder = useCallback(async (): Promise<boolean> => {
    const cursor = nextBeforeCursorRef.current
    if (!cursor || olderInFlightRef.current || !hasMoreBefore) return false
    olderInFlightRef.current = true
    setLoadingOlder(true)
    try {
      const page = await fetchChatSyncInitial({
        limit: DEFAULT_CHAT_SYNC_LIMIT,
        before: cursor,
      })
      // Strictly preserve latestSyncSeq — NEVER advance watermark from `before` pagination.
      nextBeforeCursorRef.current = page.nextBeforeCursor
      setHasMoreBefore(page.hasMoreBefore)
      if (page.turns.length > 0) {
        setTurns((current) => mergeSyncedTurns(current, page.turns))
      }
      return page.turns.length > 0
    } catch {
      return false
    } finally {
      olderInFlightRef.current = false
      setLoadingOlder(false)
    }
  }, [hasMoreBefore])

  useEffect(() => {
    void loadInitial()

    const handleVisibleSync = () => {
      if (document.visibilityState === "visible") {
        void syncDelta()
      }
    }
    const handleFocusOrOnline = () => {
      void syncDelta()
    }
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== CHAT_SYNC_STORAGE_PING_KEY || !event.newValue) return
      try {
        const parsed = JSON.parse(event.newValue) as { sender?: string }
        if (parsed.sender === tabIdRef.current) return
      } catch {
        // Trigger sync even if payload was plain text.
      }
      void syncDelta()
    }

    if (typeof BroadcastChannel !== "undefined") {
      try {
        const channel = new BroadcastChannel(CHAT_SYNC_CHANNEL_NAME)
        channelRef.current = channel
        channel.onmessage = (event) => {
          const sender = (event.data as { sender?: string } | null)?.sender
          if (sender === tabIdRef.current) return
          void syncDelta()
        }
      } catch {
        channelRef.current = null
      }
    }

    window.addEventListener("focus", handleFocusOrOnline)
    window.addEventListener("online", handleFocusOrOnline)
    window.addEventListener("storage", handleStorage)
    document.addEventListener("visibilitychange", handleVisibleSync)

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !activeSendControllerRef.current) {
        void syncDelta()
      }
    }, CHAT_SYNC_POLL_INTERVAL_MS)

    return () => {
      window.clearInterval(pollTimer)
      window.removeEventListener("focus", handleFocusOrOnline)
      window.removeEventListener("online", handleFocusOrOnline)
      window.removeEventListener("storage", handleStorage)
      document.removeEventListener("visibilitychange", handleVisibleSync)
      channelRef.current?.close()
      channelRef.current = null
      initialControllerRef.current?.abort()
      activeSendControllerRef.current?.abort()
      activeSendControllerRef.current = null
    }
  }, [loadInitial, syncDelta])

  const markActionStatus = useCallback((actionId: string, status: ChatActionStatus) => {
    setTurns((current) => patchTurnActionStatus(current, actionId, status))
    broadcastSyncPing()
    void syncDelta()
  }, [broadcastSyncPing, syncDelta])

  const clearMessages = useCallback(() => {
    setLocalAlerts([])
    void syncDelta()
  }, [syncDelta])

  const send = useCallback(async (event: FormEvent, settingsOverride?: AiSettingsConfig) => {
    event.preventDefault()
    const text = input.trim()
    if (!text || activeSendControllerRef.current) return

    const effectiveSettings = settingsOverride ?? settingsRef.current
    const settingsError = getAiSettingsError(effectiveSettings)
    if (settingsError) {
      setLocalAlerts((current) => [
        ...current,
        {
          id: `alert-${createChatRequestId()}`,
          role: "assistant",
          text: `AI 参数未完成：${settingsError}`,
          time: formatChatTime(),
          error: true,
        },
      ])
      return
    }

    const request = createChatRequest(
      text,
      typeof window !== "undefined" ? window.location.pathname : "/",
      PERSONAL_CONVERSATION_ID,
      retryRequestRef.current,
    )
    const optimisticJobId = `optimistic:${request.requestId}`
    const nowIso = new Date().toISOString()
    const optimisticTurn: SyncedChatTurn = {
      jobId: optimisticJobId,
      sourceEventId: optimisticJobId,
      replyEventId: null,
      clientRequestId: request.requestId,
      syncSeq: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      conversationId: PERSONAL_CONVERSATION_ID,
      status: "queued",
      origin: { channel: "web", label: "Workspace" },
      userText: text,
      replyText: null,
      errorMessage: null,
      actions: [],
      optimistic: true,
    }

    const controller = new AbortController()
    activeSendControllerRef.current = controller
    const timeoutMs = effectiveSettings.connectionMode === "custom" ? 30_000 : CHAT_REQUEST_TIMEOUT_MS
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)

    setInput("")
    setLoading(true)
    setLocalAlerts([])
    setTurns((current) => mergeSyncedTurns(current, [optimisticTurn]))

    try {
      const data = await postPersonaJson<PostChatResponse>(
        "/api/chat",
        {
          ...request,
          ai: buildAiRequest(effectiveSettings),
        },
        {
          headers: { "Idempotency-Key": request.requestId },
          signal: controller.signal,
        },
      )
      if (activeSendControllerRef.current !== controller) return
      const reply = data?.reply
      if (typeof reply !== "string" || !reply.trim()) throw new EmptyChatReplyError()

      const jobId = typeof data.jobId === "string" && data.jobId.trim()
        ? data.jobId.trim()
        : typeof data.conversationJobId === "string" && data.conversationJobId.trim()
          ? data.conversationJobId.trim()
          : optimisticJobId
      const sourceEventId = typeof data.sourceEventId === "string" && data.sourceEventId.trim()
        ? data.sourceEventId.trim()
        : typeof data.eventId === "string" && data.eventId.trim()
          ? data.eventId.trim()
          : jobId
      const replyEventId = typeof data.replyEventId === "string" && data.replyEventId.trim()
        ? data.replyEventId.trim()
        : null
      const syncSeq = typeof data.syncSeq === "number" && Number.isSafeInteger(data.syncSeq) && data.syncSeq >= 0
        ? data.syncSeq
        : 0
      const actions = normalizeChatActions(data.actions, sourceEventId)

      const resolvedTurn: SyncedChatTurn = {
        jobId,
        sourceEventId,
        replyEventId,
        clientRequestId: request.requestId,
        syncSeq,
        createdAt: nowIso,
        updatedAt: new Date().toISOString(),
        conversationId: PERSONAL_CONVERSATION_ID,
        status: "succeeded",
        origin: { channel: "web", label: "Workspace" },
        userText: text,
        replyText: reply,
        errorMessage: null,
        actions,
      }

      retryRequestRef.current = null
      setOnline(true)
      // Do NOT advance latestSyncSeqRef from POST /api/chat — reconcile turn locally,
      // then run incremental delta sync so interleaved cross-device turns are never skipped.
      setTurns((current) => mergeSyncedTurns(current, [resolvedTurn]))
      broadcastSyncPing()
      void syncDelta()
    } catch (error) {
      if (activeSendControllerRef.current !== controller) return
      retryRequestRef.current = request
      setOnline(error instanceof PersonaApiError || error instanceof EmptyChatReplyError || error instanceof SyntaxError)
      setInput((current) => (current.trim() ? current : text))
      setLocalAlerts((current) => [
        ...current,
        {
          id: `error-${request.requestId}`,
          role: "assistant",
          text: describeChatError(error, controller.signal.aborted, timeoutMs),
          time: formatChatTime(),
          error: true,
        },
      ])
      // Pull delta in case the server recorded a failed job on 500.
      if (error instanceof PersonaApiError && error.status && error.status >= 500) {
        void syncDelta()
      }
    } finally {
      window.clearTimeout(timeoutId)
      if (activeSendControllerRef.current === controller) {
        activeSendControllerRef.current = null
        setLoading(false)
      }
    }
  }, [input, broadcastSyncPing, syncDelta])

  const messages = useMemo(
    () => turnsToChatMessages(turns, localAlerts),
    [turns, localAlerts],
  )

  const value = useMemo<WorkspaceChatContextValue>(
    () => ({
      messages,
      turns,
      input,
      setInput,
      loading,
      historyLoading,
      loadingOlder,
      hasMoreBefore,
      syncStatus,
      online,
      syncError,
      loadOlder,
      syncNow: syncDelta,
      clearMessages,
      send,
      markActionStatus,
    }),
    [
      messages,
      turns,
      input,
      loading,
      historyLoading,
      loadingOlder,
      hasMoreBefore,
      syncStatus,
      online,
      syncError,
      loadOlder,
      syncDelta,
      clearMessages,
      send,
      markActionStatus,
    ],
  )

  return (
    <WorkspaceChatContext.Provider value={value}>
      {children}
    </WorkspaceChatContext.Provider>
  )
}

export function useOptionalWorkspaceChatContext(): WorkspaceChatContextValue | null {
  return useContext(WorkspaceChatContext)
}

export function describeChatError(error: unknown, timedOut: boolean, timeoutMs: number): string {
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
