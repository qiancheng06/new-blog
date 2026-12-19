"use client"

import { useCallback, useEffect, type FormEvent } from "react"
import type { AiSettingsConfig } from "./aiSettings"
import {
  useOptionalWorkspaceChatContext,
  type ChatSyncStatus,
} from "./WorkspaceChatProvider"
import type {
  ChatConversationSummary,
  ChatConversationsResponse,
  ChatMessage,
} from "./chatSyncApi"
import { PERSONAL_CONVERSATION_ID } from "./conversationId"

export type { ChatConversationSummary, ChatConversationsResponse, ChatMessage, ChatSyncStatus }

const FALLBACK_CONVERSATION: ChatConversationSummary = {
  conversationId: PERSONAL_CONVERSATION_ID,
  title: "默认对话",
  titleSource: "default",
  isDefault: true,
  turnCount: 0,
  lastMessagePreview: null,
  lastOrigin: null,
  createdAt: "",
  updatedAt: "",
  archivedAt: null,
  latestSyncSeq: 0,
}

export function useWorkspaceChat(
  settings: AiSettingsConfig,
  setOnline?: (online: boolean) => void,
) {
  const ctx = useOptionalWorkspaceChatContext()

  useEffect(() => {
    if (ctx && setOnline) {
      setOnline(ctx.online)
    }
  }, [ctx, ctx?.online, setOnline])

  const send = useCallback(
    async (event: FormEvent) => {
      if (!ctx) {
        event.preventDefault()
        return
      }
      await ctx.send(event, settings)
    },
    [ctx, settings],
  )

  if (!ctx) {
    return {
      messages: [] as ChatMessage[],
      input: "",
      setInput: () => {},
      loading: false,
      historyLoading: false,
      loadingOlder: false,
      hasMoreBefore: false,
      syncStatus: "offline" as ChatSyncStatus,
      online: false,
      syncError: "",
      loadOlder: async () => false,
      syncNow: async () => {},
      clearMessages: () => {},
      send,
      conversations: [] as ChatConversationSummary[],
      defaultConversationId: PERSONAL_CONVERSATION_ID,
      activeConversationId: PERSONAL_CONVERSATION_ID,
      activeConversation: FALLBACK_CONVERSATION,
      isActiveArchived: false,
      conversationsLoading: false,
      conversationMutating: false,
      historyModalOpen: false,
      openHistoryModal: () => {},
      closeHistoryModal: () => {},
      selectConversation: () => {},
      createConversation: async () => null,
      renameConversation: async () => null,
      archiveConversation: async () => false,
      restoreConversation: async () => null,
      refreshConversations: async () => [],
      searchConversations: async () => ({
        defaultConversationId: PERSONAL_CONVERSATION_ID,
        items: [],
      }),
    }
  }

  return {
    messages: ctx.messages,
    input: ctx.input,
    setInput: ctx.setInput,
    loading: ctx.loading,
    historyLoading: ctx.historyLoading,
    loadingOlder: ctx.loadingOlder,
    hasMoreBefore: ctx.hasMoreBefore,
    syncStatus: ctx.syncStatus,
    online: ctx.online,
    syncError: ctx.syncError,
    loadOlder: ctx.loadOlder,
    syncNow: ctx.syncNow,
    clearMessages: ctx.clearMessages,
    send,
    conversations: ctx.conversations,
    defaultConversationId: ctx.defaultConversationId,
    activeConversationId: ctx.activeConversationId,
    activeConversation: ctx.activeConversation,
    isActiveArchived: ctx.isActiveArchived,
    conversationsLoading: ctx.conversationsLoading,
    conversationMutating: ctx.conversationMutating,
    historyModalOpen: ctx.historyModalOpen,
    openHistoryModal: ctx.openHistoryModal,
    closeHistoryModal: ctx.closeHistoryModal,
    selectConversation: ctx.selectConversation,
    createConversation: ctx.createConversation,
    renameConversation: ctx.renameConversation,
    archiveConversation: ctx.archiveConversation,
    restoreConversation: ctx.restoreConversation,
    refreshConversations: ctx.refreshConversations,
    searchConversations: ctx.searchConversations,
  }
}
