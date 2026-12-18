"use client"

import { useEffect, useRef, useState } from "react"
import { AlertTriangle, Check, X } from "lucide-react"
import {
  CHAT_ACTION_STATE_EVENT,
  classifyChatActionConfirmError,
  confirmChatAction,
  getOrCreateActionConfirmRequestId,
  getSharedChatActionState,
  setSharedChatActionState,
  summarizeChatAction,
  type ChatActionItem,
  type ChatActionUiState,
} from "./chatActionsApi"

interface ChatActionCardsProps {
  actions?: ChatActionItem[]
  compact?: boolean
}

export function ChatActionCards({ actions, compact = false }: ChatActionCardsProps) {
  const [states, setStates] = useState<Record<string, ChatActionUiState>>(() => {
    const initial: Record<string, ChatActionUiState> = {}
    if (actions) {
      for (const action of actions) {
        const existing = getSharedChatActionState(action.actionId)
        if (existing) initial[action.actionId] = existing
      }
    }
    return initial
  })

  const requestIdsRef = useRef<Map<string, string>>(new Map())
  const inFlightRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!actions || actions.length === 0) return

    setStates((current) => {
      let changed = false
      const next = { ...current }
      for (const action of actions) {
        const shared = getSharedChatActionState(action.actionId)
        if (shared && next[action.actionId] !== shared) {
          next[action.actionId] = shared
          changed = true
        }
      }
      return changed ? next : current
    })

    const onActionStateChange = (event: Event) => {
      const detail = (event as CustomEvent<{ actionId?: string; state?: ChatActionUiState }>).detail
      if (!detail?.actionId || !detail.state) return
      if (!actions.some((item) => item.actionId === detail.actionId)) return
      setStates((current) => ({ ...current, [detail.actionId!]: detail.state! }))
    }

    window.addEventListener(CHAT_ACTION_STATE_EVENT, onActionStateChange)
    return () => window.removeEventListener(CHAT_ACTION_STATE_EVENT, onActionStateChange)
  }, [actions])

  if (!actions || actions.length === 0) return null

  const visibleActions = actions.filter((action) => states[action.actionId]?.status !== "dismissed")
  if (visibleActions.length === 0) return null

  async function handleConfirm(action: ChatActionItem) {
    const current = states[action.actionId]
    if (
      inFlightRef.current.has(action.actionId)
      || current?.status === "confirming"
      || current?.status === "confirmed"
    ) {
      return
    }

    if (current?.requestId && !requestIdsRef.current.has(action.actionId)) {
      requestIdsRef.current.set(action.actionId, current.requestId)
    }
    const requestId = getOrCreateActionConfirmRequestId(action.actionId, requestIdsRef.current)
    inFlightRef.current.add(action.actionId)

    const confirmingState: ChatActionUiState = { status: "confirming", requestId }
    setStates((prev) => ({ ...prev, [action.actionId]: confirmingState }))
    setSharedChatActionState(action.actionId, confirmingState)

    try {
      const response = await confirmChatAction(action, requestId)
      requestIdsRef.current.delete(action.actionId)
      const confirmedState: ChatActionUiState = {
        status: "confirmed",
        duplicate: Boolean(response?.duplicate),
      }
      setStates((prev) => ({ ...prev, [action.actionId]: confirmedState }))
      setSharedChatActionState(action.actionId, confirmedState)
    } catch (error) {
      const classified = classifyChatActionConfirmError(error)
      const nextState: ChatActionUiState = {
        status: classified.status,
        requestId,
        errorMessage: classified.message,
      }
      setStates((prev) => ({ ...prev, [action.actionId]: nextState }))
      setSharedChatActionState(action.actionId, nextState)
    } finally {
      inFlightRef.current.delete(action.actionId)
    }
  }

  function handleDismiss(actionId: string) {
    if (inFlightRef.current.has(actionId)) return
    const dismissedState: ChatActionUiState = { status: "dismissed" }
    setStates((prev) => ({ ...prev, [actionId]: dismissedState }))
    setSharedChatActionState(actionId, dismissedState)
  }

  return (
    <div
      className={`chat-action-list${compact ? " compact" : ""}`}
      role="group"
      aria-label="可执行建议"
    >
      {visibleActions.map((action) => {
        const summary = summarizeChatAction(action)
        const uiState = states[action.actionId] ?? { status: "idle" as const }
        const isConfirming = uiState.status === "confirming"
        const isConfirmed = uiState.status === "confirmed"
        const isConflict = uiState.status === "conflict"

        return (
          <div
            key={action.actionId}
            className={`chat-action-card status-${uiState.status}`}
            data-action-id={action.actionId}
            data-action-kind={action.kind}
          >
            <div className="chat-action-main">
              <div className="chat-action-head">
                <span className={`chat-action-kind kind-${action.kind}`}>{summary.kindLabel}</span>
                <strong className="chat-action-title" title={summary.title}>{summary.title}</strong>
              </div>
              {summary.details.length > 0 ? (
                <div className="chat-action-details">
                  {summary.details.map((detail) => (
                    <span key={`${action.actionId}-${detail.label}`} title={`${detail.label}：${detail.value}`}>
                      <em>{detail.label}</em>
                      {detail.value}
                    </span>
                  ))}
                </div>
              ) : null}
              {uiState.errorMessage ? (
                <p className={`chat-action-feedback ${isConflict ? "conflict" : "error"}`} role="alert">
                  <AlertTriangle size={11} aria-hidden="true" />
                  <span>{uiState.errorMessage}</span>
                </p>
              ) : null}
            </div>

            <div className="chat-action-controls">
              {isConfirmed ? (
                <span className="chat-action-done" role="status">
                  <Check size={12} aria-hidden="true" />
                  已添加
                </span>
              ) : isConflict ? (
                <button
                  type="button"
                  className="chat-action-btn dismiss"
                  onClick={() => handleDismiss(action.actionId)}
                >
                  <X size={11} aria-hidden="true" />
                  收起
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="chat-action-btn confirm"
                    disabled={isConfirming}
                    onClick={() => void handleConfirm(action)}
                  >
                    {isConfirming ? "确认中…" : "确认"}
                  </button>
                  <button
                    type="button"
                    className="chat-action-btn dismiss"
                    disabled={isConfirming}
                    onClick={() => handleDismiss(action.actionId)}
                  >
                    忽略
                  </button>
                </>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
