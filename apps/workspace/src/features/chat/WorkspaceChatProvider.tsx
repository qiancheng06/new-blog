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
import { isDesktopBundle } from "@/shared/desktop/desktopBridge"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
import { notifyRuntimeWorkChanged } from "../workspace/runtimeWorkApi"
import { buildAiRequest, defaultAiSettings, getAiSettingsError, type AiSettingsConfig } from "./aiSettings"
import {
  collectUnseenAutoAppliedTodoActionIds,
  collectUnseenUndoneTodoActionIds,
  normalizeChatActions,
  type ChatActionResult,
  type ChatActionStatus,
} from "./chatActionsApi"
import {
  applyDeltaSyncResult,
  applyInitialSyncPage,
  applyLocalSendReceipt,
  applyOlderSyncPage,
  archiveChatConversation,
  buildTurnFromPostChatResponse,
  createChatConversation,
  createEmptyConversationSyncState,
  DEFAULT_CHAT_SYNC_LIMIT,
  DEFAULT_CONVERSATIONS_LIMIT,
  fetchAllChatSyncDeltas,
  fetchChatConversations,
  fetchChatSyncInitial,
  formatChatTime,
  getOrCreateConversationSyncState,
  isConversationArchivedError,
  isConversationNotFoundError,
  isProtectedDefaultConversation,
  mergeSyncedTurns,
  patchTurnActionStatus,
  removeOptimisticTurn,
  resolveActiveConversationId,
  sortConversations,
  turnsToChatMessages,
  updateChatConversation,
  upsertConversationSummary,
  type ChatConversationSummary,
  type ChatConversationsResponse,
  type ChatMessage,
  type ChatSyncStatus,
  type ConversationSyncState,
  type PostChatReceiptPayload,
  type SyncedChatTurn,
} from "./chatSyncApi"
import {
  createChatRequest,
  createChatRequestId,
  isValidPersonalConversationId,
  normalizePersonalConversationId,
  PERSONAL_CONVERSATION_ID,
  type WorkspaceChatRequest,
} from "./conversationId"

const CHAT_REQUEST_TIMEOUT_MS = 130_000
const CHAT_SYNC_POLL_INTERVAL_MS = 15_000
const CHAT_SYNC_CHANNEL_NAME = "persona-personal-chat-sync"
const CHAT_SYNC_STORAGE_PING_KEY = "persona.chat.sync.ping"
const ACTIVE_CONVERSATION_STORAGE_KEY = "persona.chat.activeConversationId"

export type { ChatSyncStatus }

type BroadcastEventType =
  | "chat_updated"
  | "conversation_created"
  | "conversation_updated"
  | "conversation_archived"
  | "conversation_restored"
  | "action_updated"

interface ChatSyncBroadcastPayload {
  sender: string
  type: BroadcastEventType
  conversationId?: string
  at: number
}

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
  markActionStatus: (
    actionId: string,
    status: ChatActionStatus,
    result?: ChatActionResult,
    meta?: { undone?: boolean; canUndo?: boolean },
  ) => void
  handleConversationArchived: (conversationId?: string) => Promise<void>
  // Multi-conversation management
  conversations: ChatConversationSummary[]
  defaultConversationId: string
  activeConversationId: string
  activeConversation: ChatConversationSummary
  isActiveArchived: boolean
  conversationsLoading: boolean
  conversationMutating: boolean
  historyModalOpen: boolean
  openHistoryModal: () => void
  closeHistoryModal: () => void
  selectConversation: (conversationId: string, summary?: ChatConversationSummary) => void
  createConversation: (title?: string) => Promise<ChatConversationSummary | null>
  renameConversation: (conversationId: string, title: string) => Promise<ChatConversationSummary | null>
  archiveConversation: (conversationId: string, options?: { switchIfActive?: boolean }) => Promise<boolean>
  restoreConversation: (conversationId: string) => Promise<ChatConversationSummary | null>
  refreshConversations: () => Promise<ChatConversationSummary[]>
  searchConversations: (options: {
    q?: string
    includeArchived?: boolean
    limit?: number
    signal?: AbortSignal
  }) => Promise<ChatConversationsResponse>
}

const WorkspaceChatContext = createContext<WorkspaceChatContextValue | null>(null)

class EmptyChatReplyError extends Error {}

type PostChatResponse = PostChatReceiptPayload

function buildFallbackConversationSummary(
  conversationId: string,
  defaultConversationId: string,
): ChatConversationSummary {
  const isDefault = conversationId === defaultConversationId || conversationId === PERSONAL_CONVERSATION_ID
  const nowIso = new Date().toISOString()
  return {
    conversationId,
    title: isDefault ? "默认对话" : "新对话",
    titleSource: "default",
    isDefault,
    turnCount: 0,
    lastMessagePreview: null,
    lastOrigin: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    archivedAt: null,
    latestSyncSeq: 0,
  }
}

function readStoredConversationPreference(): string | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_CONVERSATION_STORAGE_KEY)?.trim()
    return isValidPersonalConversationId(raw) ? raw.toLowerCase() : null
  } catch {
    return null
  }
}

function persistConversationPreference(conversationId: string): void {
  try {
    window.localStorage.setItem(
      ACTIVE_CONVERSATION_STORAGE_KEY,
      normalizePersonalConversationId(conversationId, PERSONAL_CONVERSATION_ID),
    )
  } catch {
    // Ignore restricted storage.
  }
}

export function WorkspaceChatProvider({
  aiSettings = defaultAiSettings,
  children,
}: {
  aiSettings?: AiSettingsConfig
  children: ReactNode
}) {
  const [defaultConversationId, setDefaultConversationId] = useState<string>(PERSONAL_CONVERSATION_ID)
  const [activeConversationId, setActiveConversationId] = useState<string>(PERSONAL_CONVERSATION_ID)
  const [conversations, setConversations] = useState<ChatConversationSummary[]>([])
  const [conversationMetaMap, setConversationMetaMap] = useState<Record<string, ChatConversationSummary>>({})
  const [conversationsLoading, setConversationsLoading] = useState<boolean>(true)
  const [conversationMutating, setConversationMutating] = useState<boolean>(false)
  const [historyModalOpen, setHistoryModalOpen] = useState<boolean>(false)

  const [syncStateMap, setSyncStateMap] = useState<Record<string, ConversationSyncState>>(() => ({
    [PERSONAL_CONVERSATION_ID]: {
      ...createEmptyConversationSyncState(PERSONAL_CONVERSATION_ID),
      historyLoading: true,
    },
  }))
  const [inputsMap, setInputsMap] = useState<Record<string, string>>({})
  const [sendingMap, setSendingMap] = useState<Record<string, boolean>>({})
  const [online, setOnline] = useState(false)

  const settingsRef = useRef<AiSettingsConfig>(aiSettings)
  settingsRef.current = aiSettings

  const defaultConversationIdRef = useRef<string>(PERSONAL_CONVERSATION_ID)
  defaultConversationIdRef.current = defaultConversationId

  const activeConversationIdRef = useRef<string>(PERSONAL_CONVERSATION_ID)
  activeConversationIdRef.current = activeConversationId

  const conversationMetaMapRef = useRef<Record<string, ChatConversationSummary>>(conversationMetaMap)
  conversationMetaMapRef.current = conversationMetaMap

  const syncStateMapRef = useRef<Record<string, ConversationSyncState>>(syncStateMap)
  const initialControllersRef = useRef<Map<string, AbortController>>(new Map())
  const olderInFlightRef = useRef<Map<string, boolean>>(new Map())
  const deltaInFlightRef = useRef<Map<string, boolean>>(new Map())
  const pendingResyncRef = useRef<Map<string, boolean>>(new Map())
  const activeSendControllersRef = useRef<Map<string, AbortController>>(new Map())
  const retryRequestMapRef = useRef<Map<string, WorkspaceChatRequest | null>>(new Map())
  const seenAutoAppliedTodoIdsRef = useRef<Set<string>>(new Set())
  const seenUndoneTodoIdsRef = useRef<Set<string>>(new Set())
  const channelRef = useRef<BroadcastChannel | null>(null)
  const tabIdRef = useRef<string>("")
  if (!tabIdRef.current) tabIdRef.current = createChatRequestId()

  const updateSyncState = useCallback(
    (
      conversationId: string,
      updater: (current: ConversationSyncState) => ConversationSyncState,
    ) => {
      const current = getOrCreateConversationSyncState(syncStateMapRef.current, conversationId)
      const next = updater(current)
      const nextMap = {
        ...syncStateMapRef.current,
        [conversationId]: next,
      }
      syncStateMapRef.current = nextMap
      setSyncStateMap(nextMap)
    },
    [],
  )

  const cacheConversationMeta = useCallback((items: ChatConversationSummary[]) => {
    if (items.length === 0) return
    setConversationMetaMap((current) => {
      const next = { ...current }
      for (const item of items) {
        next[item.conversationId] = item
      }
      conversationMetaMapRef.current = next
      return next
    })
  }, [])

  const broadcastSyncPing = useCallback(
    (type: BroadcastEventType = "chat_updated", conversationId?: string) => {
      const payload: ChatSyncBroadcastPayload = {
        sender: tabIdRef.current,
        type,
        conversationId,
        at: Date.now(),
      }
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
    },
    [],
  )

  // Refresh active conversations metadata ONLY.
  // STRICT WATERMARK RULE: Never touches syncStateMap[id].latestSyncSeq.
  const refreshConversations = useCallback(async (): Promise<ChatConversationSummary[]> => {
    try {
      const response = await fetchChatConversations({
        includeArchived: false,
        limit: DEFAULT_CONVERSATIONS_LIMIT,
      })
      const sorted = sortConversations(response.items)
      defaultConversationIdRef.current = response.defaultConversationId
      setDefaultConversationId(response.defaultConversationId)
      setConversations(sorted)
      cacheConversationMeta(sorted)
      setOnline(true)
      setConversationsLoading(false)
      return sorted
    } catch {
      setConversationsLoading(false)
      return []
    }
  }, [cacheConversationMeta])

  const loadInitialForConversation = useCallback(
    async (conversationId: string) => {
      initialControllersRef.current.get(conversationId)?.abort()
      const controller = new AbortController()
      initialControllersRef.current.set(conversationId, controller)

      updateSyncState(conversationId, (current) => ({
        ...current,
        historyLoading: true,
        syncStatus: "syncing",
        syncError: "",
      }))

      try {
        const page = await fetchChatSyncInitial({
          conversationId,
          limit: DEFAULT_CHAT_SYNC_LIMIT,
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        for (const turn of page.turns) {
          collectUnseenAutoAppliedTodoActionIds(turn.actions, seenAutoAppliedTodoIdsRef.current)
          collectUnseenUndoneTodoActionIds(turn.actions, seenUndoneTodoIdsRef.current)
        }
        updateSyncState(conversationId, (current) => applyInitialSyncPage(current, page))
        setOnline(true)
      } catch (error) {
        if (controller.signal.aborted) return
        if (isConversationNotFoundError(error) && conversationId !== defaultConversationIdRef.current) {
          const fallbackId = defaultConversationIdRef.current || PERSONAL_CONVERSATION_ID
          activeConversationIdRef.current = fallbackId
          setActiveConversationId(fallbackId)
          persistConversationPreference(fallbackId)
          void loadInitialForConversation(fallbackId)
          return
        }
        updateSyncState(conversationId, (current) => ({
          ...current,
          historyLoading: false,
          syncStatus: "offline",
          syncError: "同步失败",
        }))
        setOnline(false)
      }
    },
    [updateSyncState],
  )

  const syncDeltaForConversation = useCallback(
    async (conversationId: string) => {
      const existing = syncStateMapRef.current[conversationId]
      if (!existing || !existing.hydrated) {
        await loadInitialForConversation(conversationId)
        return
      }
      if (deltaInFlightRef.current.get(conversationId)) {
        pendingResyncRef.current.set(conversationId, true)
        return
      }
      deltaInFlightRef.current.set(conversationId, true)
      updateSyncState(conversationId, (current) => ({
        ...current,
        syncStatus: "syncing",
      }))
      try {
        const afterSeq = syncStateMapRef.current[conversationId]?.latestSyncSeq ?? 0
        const result = await fetchAllChatSyncDeltas({
          conversationId,
          afterSeq,
        })
        let shouldNotifyRuntime = false
        for (const turn of result.turns) {
          if (collectUnseenAutoAppliedTodoActionIds(turn.actions, seenAutoAppliedTodoIdsRef.current).length > 0) {
            shouldNotifyRuntime = true
          }
          if (collectUnseenUndoneTodoActionIds(turn.actions, seenUndoneTodoIdsRef.current).length > 0) {
            shouldNotifyRuntime = true
          }
        }
        // Advance latestSyncSeq ONLY after all delta pages are exhausted (`hasMoreAfter=false`).
        updateSyncState(conversationId, (current) => applyDeltaSyncResult(current, result))
        if (shouldNotifyRuntime) {
          notifyRuntimeWorkChanged()
        }
        setOnline(true)
      } catch (error) {
        if (isConversationNotFoundError(error) && conversationId !== defaultConversationIdRef.current) {
          const fallbackId = defaultConversationIdRef.current || PERSONAL_CONVERSATION_ID
          activeConversationIdRef.current = fallbackId
          setActiveConversationId(fallbackId)
          persistConversationPreference(fallbackId)
          void loadInitialForConversation(fallbackId)
          return
        }
        updateSyncState(conversationId, (current) => ({
          ...current,
          syncStatus: "offline",
        }))
        setOnline(false)
      } finally {
        deltaInFlightRef.current.set(conversationId, false)
        if (pendingResyncRef.current.get(conversationId)) {
          pendingResyncRef.current.set(conversationId, false)
          void syncDeltaForConversation(conversationId)
        }
      }
    },
    [loadInitialForConversation, updateSyncState],
  )

  const loadOlder = useCallback(async (): Promise<boolean> => {
    const conversationId = activeConversationIdRef.current
    const state = syncStateMapRef.current[conversationId]
    const cursor = state?.nextBeforeCursor
    if (!cursor || olderInFlightRef.current.get(conversationId) || !state?.hasMoreBefore) {
      return false
    }
    olderInFlightRef.current.set(conversationId, true)
    updateSyncState(conversationId, (current) => ({ ...current, loadingOlder: true }))
    try {
      const page = await fetchChatSyncInitial({
        conversationId,
        limit: DEFAULT_CHAT_SYNC_LIMIT,
        before: cursor,
      })
      for (const turn of page.turns) {
        collectUnseenAutoAppliedTodoActionIds(turn.actions, seenAutoAppliedTodoIdsRef.current)
        collectUnseenUndoneTodoActionIds(turn.actions, seenUndoneTodoIdsRef.current)
      }
      // Strictly preserve latestSyncSeq — NEVER advance watermark from `before` pagination.
      updateSyncState(conversationId, (current) => applyOlderSyncPage(current, page))
      return page.turns.length > 0
    } catch {
      updateSyncState(conversationId, (current) => ({ ...current, loadingOlder: false }))
      return false
    } finally {
      olderInFlightRef.current.set(conversationId, false)
    }
  }, [updateSyncState])

  const syncNow = useCallback(async () => {
    const currentId = activeConversationIdRef.current
    await Promise.all([
      syncDeltaForConversation(currentId),
      refreshConversations(),
    ])
  }, [refreshConversations, syncDeltaForConversation])

  const selectConversation = useCallback(
    (conversationId: string, summary?: ChatConversationSummary) => {
      const fallbackId = normalizePersonalConversationId(
        defaultConversationIdRef.current,
        PERSONAL_CONVERSATION_ID,
      )
      const targetId = isValidPersonalConversationId(conversationId)
        ? conversationId.trim().toLowerCase()
        : fallbackId
      if (summary && isValidPersonalConversationId(summary.conversationId)) {
        cacheConversationMeta([summary])
      }
      activeConversationIdRef.current = targetId
      setActiveConversationId(targetId)
      persistConversationPreference(targetId)

      const existing = syncStateMapRef.current[targetId]
      if (!existing || !existing.hydrated) {
        void loadInitialForConversation(targetId)
      } else {
        void syncDeltaForConversation(targetId)
      }
    },
    [cacheConversationMeta, loadInitialForConversation, syncDeltaForConversation],
  )

  const createConversation = useCallback(
    async (title?: string): Promise<ChatConversationSummary | null> => {
      setConversationMutating(true)
      try {
        const created = await createChatConversation({ title })
        cacheConversationMeta([created])
        setConversations((current) => upsertConversationSummary(current, created))
        // Initialize isolated sync state at latestSyncSeq = 0; NEVER copy list metadata's latestSyncSeq.
        updateSyncState(created.conversationId, () => ({
          ...createEmptyConversationSyncState(created.conversationId),
          hydrated: true,
          historyLoading: false,
          syncStatus: "synced",
        }))
        activeConversationIdRef.current = created.conversationId
        setActiveConversationId(created.conversationId)
        persistConversationPreference(created.conversationId)
        setOnline(true)
        broadcastSyncPing("conversation_created", created.conversationId)
        return created
      } catch {
        return null
      } finally {
        setConversationMutating(false)
      }
    },
    [broadcastSyncPing, cacheConversationMeta, updateSyncState],
  )

  const renameConversation = useCallback(
    async (conversationId: string, title: string): Promise<ChatConversationSummary | null> => {
      setConversationMutating(true)
      try {
        const updated = await updateChatConversation(conversationId, { title })
        cacheConversationMeta([updated])
        if (!updated.archivedAt) {
          setConversations((current) => upsertConversationSummary(current, updated))
        }
        setOnline(true)
        broadcastSyncPing("conversation_updated", conversationId)
        return updated
      } catch {
        return null
      } finally {
        setConversationMutating(false)
      }
    },
    [broadcastSyncPing, cacheConversationMeta],
  )

  const archiveConversation = useCallback(
    async (
      conversationId: string,
      options: { switchIfActive?: boolean } = {},
    ): Promise<boolean> => {
      if (isProtectedDefaultConversation(conversationId, conversationMetaMapRef.current[conversationId])) {
        return false
      }
      setConversationMutating(true)
      try {
        const res = await archiveChatConversation(conversationId)
        const existing = conversationMetaMapRef.current[conversationId]
          ?? buildFallbackConversationSummary(conversationId, defaultConversationIdRef.current)
        const archivedSummary: ChatConversationSummary = {
          ...existing,
          archivedAt: res.archivedAt ?? new Date().toISOString(),
        }
        cacheConversationMeta([archivedSummary])
        setConversations((current) => current.filter((item) => item.conversationId !== conversationId))

        if (options.switchIfActive !== false && activeConversationIdRef.current === conversationId) {
          const fallbackId = defaultConversationIdRef.current || PERSONAL_CONVERSATION_ID
          activeConversationIdRef.current = fallbackId
          setActiveConversationId(fallbackId)
          persistConversationPreference(fallbackId)
          const fallbackState = syncStateMapRef.current[fallbackId]
          if (!fallbackState || !fallbackState.hydrated) {
            void loadInitialForConversation(fallbackId)
          } else {
            void syncDeltaForConversation(fallbackId)
          }
        }

        setOnline(true)
        broadcastSyncPing("conversation_archived", conversationId)
        return true
      } catch {
        return false
      } finally {
        setConversationMutating(false)
      }
    },
    [broadcastSyncPing, cacheConversationMeta, loadInitialForConversation, syncDeltaForConversation],
  )

  const restoreConversation = useCallback(
    async (conversationId: string): Promise<ChatConversationSummary | null> => {
      setConversationMutating(true)
      try {
        const restored = await updateChatConversation(conversationId, { archived: false })
        cacheConversationMeta([restored])
        setConversations((current) => upsertConversationSummary(current, restored))
        updateSyncState(conversationId, (current) => ({
          ...current,
          localAlerts: [],
        }))
        setOnline(true)
        broadcastSyncPing("conversation_restored", conversationId)
        return restored
      } catch {
        return null
      } finally {
        setConversationMutating(false)
      }
    },
    [broadcastSyncPing, cacheConversationMeta, updateSyncState],
  )

  const searchConversations = useCallback(
    async (options: {
      q?: string
      includeArchived?: boolean
      limit?: number
      signal?: AbortSignal
    }): Promise<ChatConversationsResponse> => {
      const response = await fetchChatConversations({
        q: options.q,
        includeArchived: options.includeArchived,
        limit: options.limit ?? DEFAULT_CONVERSATIONS_LIMIT,
        signal: options.signal,
      })
      cacheConversationMeta(response.items)
      return response
    },
    [cacheConversationMeta],
  )

  // Initial mount: restore preferred conversation (fallback to personal:main if missing) + load history + bind listeners.
  useEffect(() => {
    let cancelled = false

    const bootstrap = async () => {
      const preferred = readStoredConversationPreference()
      let activeList: ChatConversationSummary[] = []
      let resolvedDefault = PERSONAL_CONVERSATION_ID
      let initialTarget = PERSONAL_CONVERSATION_ID

      try {
        const res = await fetchChatConversations({
          includeArchived: false,
          limit: DEFAULT_CONVERSATIONS_LIMIT,
        })
        if (cancelled) return
        resolvedDefault = res.defaultConversationId
        activeList = sortConversations(res.items)
        defaultConversationIdRef.current = resolvedDefault
        setDefaultConversationId(resolvedDefault)
        setConversations(activeList)
        cacheConversationMeta(activeList)
        setOnline(true)
        setConversationsLoading(false)

        if (preferred && preferred !== resolvedDefault) {
          if (activeList.some((item) => item.conversationId === preferred)) {
            initialTarget = preferred
          } else {
            // Check once if preferred conversation is archived; if missing entirely, fall back to personal:main.
            try {
              const allRes = await fetchChatConversations({ includeArchived: true, limit: 100 })
              if (cancelled) return
              cacheConversationMeta(allRes.items)
              const archivedHit = allRes.items.find((item) => item.conversationId === preferred)
              initialTarget = archivedHit ? preferred : resolvedDefault
            } catch {
              initialTarget = resolvedDefault
            }
          }
        } else {
          initialTarget = resolveActiveConversationId(preferred, activeList, resolvedDefault)
        }
      } catch {
        if (cancelled) return
        setConversationsLoading(false)
        initialTarget = PERSONAL_CONVERSATION_ID
      }

      if (cancelled) return
      activeConversationIdRef.current = initialTarget
      setActiveConversationId(initialTarget)
      persistConversationPreference(initialTarget)
      await loadInitialForConversation(initialTarget)
    }

    void bootstrap()

    const handlePeerBroadcast = (payload?: Partial<ChatSyncBroadcastPayload> | null) => {
      if (payload?.sender && payload.sender === tabIdRef.current) return
      void refreshConversations()
      if (payload?.type === "action_updated") {
        notifyRuntimeWorkChanged()
      }
      const currentId = activeConversationIdRef.current
      if (
        (payload?.type === "conversation_archived" || payload?.type === "conversation_restored")
        && payload.conversationId === currentId
      ) {
        void fetchChatConversations({ includeArchived: true, limit: 100 })
          .then((res) => cacheConversationMeta(res.items))
          .catch(() => {})
      }
      if (!payload?.conversationId || payload.conversationId === currentId) {
        void syncDeltaForConversation(currentId)
      }
    }

    const handleVisibleSync = () => {
      if (document.visibilityState === "visible") {
        void refreshConversations()
        void syncDeltaForConversation(activeConversationIdRef.current)
      }
    }
    const handleFocusOrOnline = () => {
      void refreshConversations()
      void syncDeltaForConversation(activeConversationIdRef.current)
    }
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== CHAT_SYNC_STORAGE_PING_KEY || !event.newValue) return
      try {
        const parsed = JSON.parse(event.newValue) as Partial<ChatSyncBroadcastPayload>
        handlePeerBroadcast(parsed)
      } catch {
        handlePeerBroadcast(null)
      }
    }

    if (typeof BroadcastChannel !== "undefined") {
      try {
        const channel = new BroadcastChannel(CHAT_SYNC_CHANNEL_NAME)
        channelRef.current = channel
        channel.onmessage = (event) => {
          handlePeerBroadcast(event.data as Partial<ChatSyncBroadcastPayload> | null)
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
      const currentId = activeConversationIdRef.current
      if (document.visibilityState === "visible" && !activeSendControllersRef.current.get(currentId)) {
        void syncDeltaForConversation(currentId)
      }
    }, CHAT_SYNC_POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      window.clearInterval(pollTimer)
      window.removeEventListener("focus", handleFocusOrOnline)
      window.removeEventListener("online", handleFocusOrOnline)
      window.removeEventListener("storage", handleStorage)
      document.removeEventListener("visibilitychange", handleVisibleSync)
      channelRef.current?.close()
      channelRef.current = null
      for (const controller of initialControllersRef.current.values()) controller.abort()
      initialControllersRef.current.clear()
      for (const controller of activeSendControllersRef.current.values()) controller.abort()
      activeSendControllersRef.current.clear()
    }
  }, [cacheConversationMeta, loadInitialForConversation, refreshConversations, syncDeltaForConversation])

  const markActionStatus = useCallback(
    (
      actionId: string,
      status: ChatActionStatus,
      result?: ChatActionResult,
      meta?: { undone?: boolean; canUndo?: boolean },
    ) => {
      const currentId = activeConversationIdRef.current
      if (meta?.undone === true) {
        seenUndoneTodoIdsRef.current.add(actionId)
      }
      updateSyncState(currentId, (current) => ({
        ...current,
        turns: patchTurnActionStatus(current.turns, actionId, status, result, meta),
      }))
      broadcastSyncPing("action_updated", currentId)
      void syncDeltaForConversation(currentId)
    },
    [broadcastSyncPing, syncDeltaForConversation, updateSyncState],
  )

  const handleConversationArchived = useCallback(
    async (conversationId?: string) => {
      const targetId = normalizePersonalConversationId(
        conversationId ?? activeConversationIdRef.current,
        defaultConversationIdRef.current,
      )
      if (!isProtectedDefaultConversation(targetId, conversationMetaMapRef.current[targetId])) {
        const prevMeta = conversationMetaMapRef.current[targetId]
          ?? buildFallbackConversationSummary(targetId, defaultConversationIdRef.current)
        cacheConversationMeta([
          { ...prevMeta, archivedAt: prevMeta.archivedAt ?? new Date().toISOString() },
        ])
        setConversations((current) =>
          current.filter((item) => item.conversationId !== targetId),
        )
      }
      setOnline(true)
      broadcastSyncPing("conversation_archived", targetId)
      await Promise.all([
        refreshConversations(),
        fetchChatConversations({ includeArchived: true, limit: 100 })
          .then((res) => cacheConversationMeta(res.items))
          .catch(() => {}),
        syncDeltaForConversation(targetId),
      ])
    },
    [broadcastSyncPing, cacheConversationMeta, refreshConversations, syncDeltaForConversation],
  )

  const clearMessages = useCallback(() => {
    const currentId = activeConversationIdRef.current
    updateSyncState(currentId, (current) => ({ ...current, localAlerts: [] }))
    void syncDeltaForConversation(currentId)
  }, [syncDeltaForConversation, updateSyncState])

  const setInput = useCallback((value: string | ((current: string) => string)) => {
    const currentId = activeConversationIdRef.current
    setInputsMap((prev) => {
      const prevVal = prev[currentId] ?? ""
      const nextVal = typeof value === "function" ? value(prevVal) : value
      return { ...prev, [currentId]: nextVal }
    })
  }, [])

  const activeConversation = useMemo<ChatConversationSummary>(() => {
    const found = conversations.find((item) => item.conversationId === activeConversationId)
      ?? conversationMetaMap[activeConversationId]
    return found ?? buildFallbackConversationSummary(activeConversationId, defaultConversationId)
  }, [activeConversationId, conversationMetaMap, conversations, defaultConversationId])

  const isActiveArchived = Boolean(activeConversation.archivedAt)

  const send = useCallback(
    async (event: FormEvent, settingsOverride?: AiSettingsConfig) => {
      event.preventDefault()
      const targetConversationId = normalizePersonalConversationId(
        activeConversationIdRef.current,
        defaultConversationIdRef.current,
      )
      const text = (inputsMap[targetConversationId] ?? "").trim()
      if (!text || activeSendControllersRef.current.get(targetConversationId)) return

      const knownSummary = conversationMetaMapRef.current[targetConversationId]
      if (knownSummary?.archivedAt) {
        updateSyncState(targetConversationId, (current) => ({
          ...current,
          localAlerts: [
            ...current.localAlerts,
            {
              id: `archived-${createChatRequestId()}`,
              role: "assistant",
              text: "该对话已归档，请先恢复对话后再发送消息。",
              time: formatChatTime(),
              error: true,
            },
          ],
        }))
        return
      }

      const effectiveSettings = settingsOverride ?? settingsRef.current
      const settingsError = getAiSettingsError(effectiveSettings)
      if (settingsError) {
        updateSyncState(targetConversationId, (current) => ({
          ...current,
          localAlerts: [
            ...current.localAlerts,
            {
              id: `alert-${createChatRequestId()}`,
              role: "assistant",
              text: `AI 参数未完成：${settingsError}`,
              time: formatChatTime(),
              error: true,
            },
          ],
        }))
        return
      }

      const request = createChatRequest(
        text,
        typeof window !== "undefined" ? normalizeWorkspacePathname(window.location.pathname) : "/",
        targetConversationId,
        retryRequestMapRef.current.get(targetConversationId) ?? null,
      )
      const optimisticJobId = `optimistic:${request.requestId}`
      const nowIso = new Date().toISOString()
      const localOrigin = isDesktopBundle()
        ? { channel: "mobile", label: "Windows" }
        : { channel: "web", label: "Workspace" }
      const optimisticTurn: SyncedChatTurn = {
        jobId: optimisticJobId,
        sourceEventId: optimisticJobId,
        replyEventId: null,
        clientRequestId: request.requestId,
        syncSeq: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
        conversationId: targetConversationId,
        status: "queued",
        origin: localOrigin,
        userText: text,
        replyText: null,
        errorMessage: null,
        actions: [],
        optimistic: true,
      }

      const controller = new AbortController()
      activeSendControllersRef.current.set(targetConversationId, controller)
      const timeoutMs = effectiveSettings.connectionMode === "custom" ? 30_000 : CHAT_REQUEST_TIMEOUT_MS
      const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)

      setInputsMap((prev) => ({ ...prev, [targetConversationId]: "" }))
      setSendingMap((prev) => ({ ...prev, [targetConversationId]: true }))
      updateSyncState(targetConversationId, (current) => ({
        ...current,
        localAlerts: [],
        turns: mergeSyncedTurns(current.turns, [optimisticTurn]),
      }))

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
        if (activeSendControllersRef.current.get(targetConversationId) !== controller) return
        const resolvedTurn = buildTurnFromPostChatResponse(data, {
          conversationId: targetConversationId,
          clientRequestId: request.requestId,
          optimisticJobId,
          userText: text,
          origin: localOrigin,
          createdAt: nowIso,
          normalizeActions: normalizeChatActions,
        })
        if (!resolvedTurn) throw new EmptyChatReplyError()

        const hasNewAutoAppliedTodo =
          collectUnseenAutoAppliedTodoActionIds(resolvedTurn.actions, seenAutoAppliedTodoIdsRef.current).length > 0

        retryRequestMapRef.current.set(targetConversationId, null)
        setOnline(true)
        // Do NOT advance latestSyncSeq from POST /api/chat — reconcile turn locally
        // (immediately mounting top-level injectedMemories & actions), then run incremental
        // delta sync AND refresh conversation list (for auto title).
        updateSyncState(targetConversationId, (current) => applyLocalSendReceipt(current, resolvedTurn))
        if (hasNewAutoAppliedTodo) {
          notifyRuntimeWorkChanged()
        }
        broadcastSyncPing("chat_updated", targetConversationId)
        void syncDeltaForConversation(targetConversationId)
        void refreshConversations()
      } catch (error) {
        if (activeSendControllersRef.current.get(targetConversationId) !== controller) return

        if (isConversationArchivedError(error)) {
          retryRequestMapRef.current.set(targetConversationId, null)
          setInputsMap((prev) => ({
            ...prev,
            [targetConversationId]: (prev[targetConversationId] ?? "").trim()
              ? prev[targetConversationId]
              : text,
          }))
          updateSyncState(targetConversationId, (current) => ({
            ...removeOptimisticTurn(current, request.requestId),
            localAlerts: [
              ...current.localAlerts,
              {
                id: `archived-${request.requestId}`,
                role: "assistant",
                text: "该对话已被归档，无法继续发送。点击底部「恢复对话」即可继续。",
                time: formatChatTime(),
                error: true,
              },
            ],
          }))
          void handleConversationArchived(targetConversationId)
          return
        }

        retryRequestMapRef.current.set(targetConversationId, request)
        setOnline(
          error instanceof PersonaApiError
          || error instanceof EmptyChatReplyError
          || error instanceof SyntaxError,
        )
        setInputsMap((prev) => {
          const current = prev[targetConversationId] ?? ""
          return {
            ...prev,
            [targetConversationId]: current.trim() ? current : text,
          }
        })
        updateSyncState(targetConversationId, (current) => ({
          ...current,
          localAlerts: [
            ...current.localAlerts,
            {
              id: `error-${request.requestId}`,
              role: "assistant",
              text: describeChatError(error, controller.signal.aborted, timeoutMs),
              time: formatChatTime(),
              error: true,
            },
          ],
        }))
        // Pull delta in case the server recorded a failed job on 500.
        if (error instanceof PersonaApiError && error.status && error.status >= 500) {
          void syncDeltaForConversation(targetConversationId)
        }
      } finally {
        window.clearTimeout(timeoutId)
        if (activeSendControllersRef.current.get(targetConversationId) === controller) {
          activeSendControllersRef.current.delete(targetConversationId)
          setSendingMap((prev) => ({ ...prev, [targetConversationId]: false }))
        }
      }
    },
    [
      broadcastSyncPing,
      handleConversationArchived,
      inputsMap,
      refreshConversations,
      syncDeltaForConversation,
      updateSyncState,
    ],
  )

  const openHistoryModal = useCallback(() => setHistoryModalOpen(true), [])
  const closeHistoryModal = useCallback(() => setHistoryModalOpen(false), [])

  const activeSyncState = useMemo(
    () => getOrCreateConversationSyncState(syncStateMap, activeConversationId),
    [activeConversationId, syncStateMap],
  )

  const messages = useMemo(
    () => turnsToChatMessages(activeSyncState.turns, activeSyncState.localAlerts),
    [activeSyncState.localAlerts, activeSyncState.turns],
  )

  const input = inputsMap[activeConversationId] ?? ""
  const loading = Boolean(sendingMap[activeConversationId])

  const value = useMemo<WorkspaceChatContextValue>(
    () => ({
      messages,
      turns: activeSyncState.turns,
      input,
      setInput,
      loading,
      historyLoading: activeSyncState.historyLoading,
      loadingOlder: activeSyncState.loadingOlder,
      hasMoreBefore: activeSyncState.hasMoreBefore,
      syncStatus: activeSyncState.syncStatus,
      online,
      syncError: activeSyncState.syncError,
      loadOlder,
      syncNow,
      clearMessages,
      send,
      markActionStatus,
      handleConversationArchived,
      conversations,
      defaultConversationId,
      activeConversationId,
      activeConversation,
      isActiveArchived,
      conversationsLoading,
      conversationMutating,
      historyModalOpen,
      openHistoryModal,
      closeHistoryModal,
      selectConversation,
      createConversation,
      renameConversation,
      archiveConversation,
      restoreConversation,
      refreshConversations,
      searchConversations,
    }),
    [
      messages,
      activeSyncState.turns,
      activeSyncState.historyLoading,
      activeSyncState.loadingOlder,
      activeSyncState.hasMoreBefore,
      activeSyncState.syncStatus,
      activeSyncState.syncError,
      input,
      setInput,
      loading,
      online,
      loadOlder,
      syncNow,
      clearMessages,
      send,
      markActionStatus,
      handleConversationArchived,
      conversations,
      defaultConversationId,
      activeConversationId,
      activeConversation,
      isActiveArchived,
      conversationsLoading,
      conversationMutating,
      historyModalOpen,
      openHistoryModal,
      closeHistoryModal,
      selectConversation,
      createConversation,
      renameConversation,
      archiveConversation,
      restoreConversation,
      refreshConversations,
      searchConversations,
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
    if (error.status === 409 && error.message.trim().toLowerCase() === "conversation_archived") {
      return "该对话已归档，恢复后可继续发送。"
    }
    if (error.status === 429) return `服务暂时繁忙（HTTP ${error.status}），请稍后再试。${recovery}`
    if (error.status >= 500) return `Persona 服务暂时不可用（HTTP ${error.status}）。请检查服务状态。${recovery}`
    if (error.status === 401 || error.status === 403) return `服务未授权本次请求（HTTP ${error.status}）。请检查 AI/服务设置。${recovery}`
    return `服务未接受本次请求（HTTP ${error.status}）。请检查设置或消息内容。${recovery}`
  }
  if (error instanceof SyntaxError) return `服务返回了无法读取的响应。请检查 Persona 服务。${recovery}`
  return `无法连接到 Persona 服务。请确认服务在线。${recovery}`
}
