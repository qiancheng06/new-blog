"use client"

import { useCallback, useEffect, type FormEvent } from "react"
import type { AiSettingsConfig } from "./aiSettings"
import {
  useOptionalWorkspaceChatContext,
  type ChatSyncStatus,
} from "./WorkspaceChatProvider"
import type { ChatMessage } from "./chatSyncApi"

export type { ChatMessage, ChatSyncStatus }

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
  }
}
