"use client"

import { useEffect, useRef, useState } from "react"
import { AlertTriangle, Ban, Check, Clock3, Lock, Undo2 } from "lucide-react"
import { notifyRuntimeWorkChanged } from "../workspace/runtimeWorkApi"
import {
  CHAT_ACTION_STATE_EVENT,
  classifyChatActionError,
  confirmChatAction,
  dismissChatAction,
  getOrCreateActionRequestId,
  getSharedChatActionState,
  resolveChatActionDisplayState,
  setSharedChatActionState,
  summarizeChatAction,
  undoChatAction,
  type ChatActionItem,
  type ChatActionTransientState,
} from "./chatActionsApi"
import { useOptionalWorkspaceChatContext } from "./WorkspaceChatProvider"

interface ChatActionCardsProps {
  actions?: ChatActionItem[]
  compact?: boolean
}

export function ChatActionCards({ actions, compact = false }: ChatActionCardsProps) {
  const chatContext = useOptionalWorkspaceChatContext()
  const [transientStates, setTransientStates] = useState<Record<string, ChatActionTransientState>>(() => {
    const initial: Record<string, ChatActionTransientState> = {}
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

    setTransientStates((current) => {
      let changed = false
      const next = { ...current }
      for (const action of actions) {
        const existingLocal = next[action.actionId]
        const existingShared = getSharedChatActionState(action.actionId)
        const effectiveTransient = existingShared ?? existingLocal

        const isUndoConflict =
          effectiveTransient?.operation === "undo" && effectiveTransient.status === "conflict"
        const isUndoActiveOnConfirmed =
          action.kind === "todo"
          && action.status === "confirmed"
          && action.undone !== true
          && effectiveTransient?.operation === "undo"
          && (effectiveTransient.status === "undoing"
            || effectiveTransient.status === "undone"
            || effectiveTransient.status === "error")

        // Once the server confirms a terminal status, clear any stale transient UI state
        // unless preserving an active undo flow or a 409 undo conflict notice.
        if (action.status !== "pending") {
          if (isUndoConflict || isUndoActiveOnConfirmed) {
            if (existingShared && next[action.actionId] !== existingShared) {
              next[action.actionId] = existingShared
              changed = true
            }
            continue
          }
          if (next[action.actionId]) {
            delete next[action.actionId]
            changed = true
          }
          if (existingShared) {
            setSharedChatActionState(action.actionId, null)
          }
          continue
        }
        if (existingShared && next[action.actionId] !== existingShared) {
          next[action.actionId] = existingShared
          changed = true
        }
      }
      return changed ? next : current
    })

    const onActionStateChange = (event: Event) => {
      const detail = (event as CustomEvent<{ actionId?: string; state?: ChatActionTransientState | null }>).detail
      if (!detail?.actionId) return
      if (!actions.some((item) => item.actionId === detail.actionId)) return
      setTransientStates((current) => {
        const next = { ...current }
        if (!detail.state) {
          delete next[detail.actionId!]
        } else {
          next[detail.actionId!] = detail.state
        }
        return next
      })
    }

    window.addEventListener(CHAT_ACTION_STATE_EVENT, onActionStateChange)
    return () => window.removeEventListener(CHAT_ACTION_STATE_EVENT, onActionStateChange)
  }, [actions])

  if (!actions || actions.length === 0) return null

  async function handleConfirm(action: ChatActionItem, directApply?: boolean) {
    if (action.status !== "pending" || !action.canConfirm) return
    const current = transientStates[action.actionId]
    if (
      inFlightRef.current.has(action.actionId)
      || current?.status === "confirming"
      || current?.status === "dismissing"
    ) {
      return
    }

    const modeSuffix = action.kind === "memoryProposal" && typeof directApply === "boolean"
      ? (directApply ? ":direct" : ":pending")
      : ""
    const key = `confirm:${action.actionId}${modeSuffix}`
    if (
      current?.operation === "confirm"
      && current.directApply === directApply
      && current.requestId
      && !requestIdsRef.current.has(key)
    ) {
      requestIdsRef.current.set(key, current.requestId)
    }
    const requestId = getOrCreateActionRequestId(`${action.actionId}${modeSuffix}`, "confirm", requestIdsRef.current)
    inFlightRef.current.add(action.actionId)

    const confirmingState: ChatActionTransientState = {
      status: "confirming",
      operation: "confirm",
      ...(action.kind === "memoryProposal" && typeof directApply === "boolean" ? { directApply } : {}),
      requestId,
    }
    setTransientStates((prev) => ({ ...prev, [action.actionId]: confirmingState }))
    setSharedChatActionState(action.actionId, confirmingState)

    try {
      const res = await confirmChatAction(
        action,
        requestId,
        action.kind === "memoryProposal" && typeof directApply === "boolean"
          ? { directApply }
          : undefined,
      )
      requestIdsRef.current.delete(key)
      setSharedChatActionState(action.actionId, null)
      const confirmedDirect = typeof res?.directApply === "boolean"
        ? res.directApply
        : action.kind === "memoryProposal"
          ? directApply
          : undefined
      chatContext?.markActionStatus(
        action.actionId,
        "confirmed",
        {
          kind: res?.kind ?? action.kind,
          targetId: res?.targetId ?? "",
          ...(typeof confirmedDirect === "boolean" ? { directApply: confirmedDirect } : {}),
        },
        action.kind === "todo" ? { canUndo: true } : undefined,
      )
    } catch (error) {
      const classified = classifyChatActionError(error, "confirm")
      const errorMessage = classified.conversationArchived
        ? classified.message
        : action.kind === "memoryProposal" && directApply === true && classified.status === "conflict"
          ? "暂不支持直接记住，可改为「加入待审」（409）。"
          : classified.message
      const nextState: ChatActionTransientState = {
        status: classified.status,
        operation: "confirm",
        ...(action.kind === "memoryProposal" && typeof directApply === "boolean" ? { directApply } : {}),
        requestId,
        errorMessage,
      }
      setTransientStates((prev) => ({ ...prev, [action.actionId]: nextState }))
      setSharedChatActionState(action.actionId, nextState)
      if (classified.conversationArchived) {
        void chatContext?.handleConversationArchived()
      } else if (classified.status === "conflict") {
        void chatContext?.syncNow()
      }
    } finally {
      inFlightRef.current.delete(action.actionId)
    }
  }

  async function handleDismiss(action: ChatActionItem) {
    if (action.status !== "pending" || !action.canDismiss) return
    const current = transientStates[action.actionId]
    if (
      inFlightRef.current.has(action.actionId)
      || current?.status === "confirming"
      || current?.status === "dismissing"
    ) {
      return
    }

    const key = `dismiss:${action.actionId}`
    if (current?.operation === "dismiss" && current.requestId && !requestIdsRef.current.has(key)) {
      requestIdsRef.current.set(key, current.requestId)
    }
    const requestId = getOrCreateActionRequestId(action.actionId, "dismiss", requestIdsRef.current)
    inFlightRef.current.add(action.actionId)

    const dismissingState: ChatActionTransientState = {
      status: "dismissing",
      operation: "dismiss",
      requestId,
    }
    setTransientStates((prev) => ({ ...prev, [action.actionId]: dismissingState }))
    setSharedChatActionState(action.actionId, dismissingState)

    try {
      await dismissChatAction(action, requestId)
      requestIdsRef.current.delete(key)
      setSharedChatActionState(action.actionId, null)
      chatContext?.markActionStatus(action.actionId, "dismissed")
    } catch (error) {
      const classified = classifyChatActionError(error, "dismiss")
      const nextState: ChatActionTransientState = {
        status: classified.status,
        operation: "dismiss",
        requestId,
        errorMessage: classified.message,
      }
      setTransientStates((prev) => ({ ...prev, [action.actionId]: nextState }))
      setSharedChatActionState(action.actionId, nextState)
      if (classified.conversationArchived) {
        void chatContext?.handleConversationArchived()
      } else if (classified.status === "conflict") {
        void chatContext?.syncNow()
      }
    } finally {
      inFlightRef.current.delete(action.actionId)
    }
  }

  async function handleUndo(action: ChatActionItem) {
    if (action.kind !== "todo" || action.status !== "confirmed" || action.undone === true || action.canUndo !== true) {
      return
    }
    const current = transientStates[action.actionId]
    if (
      inFlightRef.current.has(action.actionId)
      || current?.status === "confirming"
      || current?.status === "dismissing"
      || current?.status === "undoing"
      || current?.status === "undone"
    ) {
      return
    }

    const key = `undo:${action.actionId}`
    if (current?.operation === "undo" && current.requestId && !requestIdsRef.current.has(key)) {
      requestIdsRef.current.set(key, current.requestId)
    }
    const requestId = getOrCreateActionRequestId(action.actionId, "undo", requestIdsRef.current)
    inFlightRef.current.add(action.actionId)

    const undoingState: ChatActionTransientState = {
      status: "undoing",
      operation: "undo",
      requestId,
    }
    setTransientStates((prev) => ({ ...prev, [action.actionId]: undoingState }))
    setSharedChatActionState(action.actionId, undoingState)

    try {
      await undoChatAction(action.actionId, requestId)
      requestIdsRef.current.delete(key)
      const undoneState: ChatActionTransientState = {
        status: "undone",
        operation: "undo",
      }
      setTransientStates((prev) => ({ ...prev, [action.actionId]: undoneState }))
      setSharedChatActionState(action.actionId, undoneState)
      chatContext?.markActionStatus(action.actionId, "dismissed", undefined, {
        undone: true,
        canUndo: false,
      })
    } catch (error) {
      const classified = classifyChatActionError(error, "undo")
      const nextState: ChatActionTransientState = {
        status: classified.status,
        operation: "undo",
        requestId,
        errorMessage: classified.message,
      }
      setTransientStates((prev) => ({ ...prev, [action.actionId]: nextState }))
      setSharedChatActionState(action.actionId, nextState)
      if (classified.conversationArchived) {
        void chatContext?.handleConversationArchived()
      } else if (classified.status === "conflict") {
        notifyRuntimeWorkChanged()
        void chatContext?.syncNow()
      }
    } finally {
      inFlightRef.current.delete(action.actionId)
    }
  }

  return (
    <div
      className={`chat-action-list${compact ? " compact" : ""}`}
      role="group"
      aria-label="可执行建议"
    >
      {actions.map((action) => {
        const summary = summarizeChatAction(action)
        const transient = transientStates[action.actionId]
        const display = resolveChatActionDisplayState(action, transient)
        const isConfirming = transient?.status === "confirming"
        const isDismissing = transient?.status === "dismissing"
        const isUndoing = transient?.status === "undoing"
        const isBusy = isConfirming || isDismissing || isUndoing
        const isConflict = transient?.status === "conflict"
        const showFeedback = Boolean(
          transient?.errorMessage && (action.status === "pending" || transient.operation === "undo"),
        )

        return (
          <div
            key={action.actionId}
            className={`chat-action-card status-${display.visualStatus}`}
            data-action-id={action.actionId}
            data-action-kind={action.kind}
            data-action-status={action.status}
            data-action-auto-applied={action.autoApplied ? "true" : undefined}
            data-action-undone={display.mode === "undone" ? "true" : undefined}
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
              {showFeedback ? (
                <p className={`chat-action-feedback ${isConflict ? "conflict" : "error"}`} role="alert">
                  <AlertTriangle size={11} aria-hidden="true" />
                  <span>{transient?.errorMessage}</span>
                </p>
              ) : null}
            </div>

            <div className="chat-action-controls">
              {display.mode === "undone" ? (
                <span className="chat-action-muted-state undone" role="status">
                  <Undo2 size={11} aria-hidden="true" />
                  已撤销
                </span>
              ) : display.mode === "auto_applied" || display.mode === "confirmed" ? (
                <>
                  <span className="chat-action-done" role="status">
                    <Check size={12} aria-hidden="true" />
                    {display.mode === "auto_applied"
                      ? "已加入待办"
                      : action.kind === "memoryProposal"
                        ? (action.result?.directApply ? "已记住" : "已加入待审")
                        : "已添加"}
                  </span>
                  {display.showUndoButton ? (
                    <button
                      type="button"
                      className="chat-action-btn undo"
                      disabled={isBusy}
                      onClick={() => void handleUndo(action)}
                    >
                      {isUndoing ? "撤销中…" : "撤销"}
                    </button>
                  ) : null}
                </>
              ) : display.mode === "dismissed" ? (
                <span className="chat-action-muted-state" role="status">
                  <Ban size={11} aria-hidden="true" />
                  已忽略
                </span>
              ) : display.mode === "expired" ? (
                <span className="chat-action-muted-state expired" role="status">
                  <Clock3 size={11} aria-hidden="true" />
                  已过期
                </span>
              ) : display.mode === "readonly_pending" ? (
                <span className="chat-action-readonly-state" role="status">
                  <Lock size={11} aria-hidden="true" />
                  待原设备确认
                </span>
              ) : (
                <>
                  {action.canConfirm && action.kind === "memoryProposal" ? (
                    <>
                      <button
                        type="button"
                        className="chat-action-btn confirm"
                        disabled={isBusy}
                        onClick={() => void handleConfirm(action, true)}
                      >
                        {isConfirming && transient?.directApply === true ? "处理中…" : "直接记住"}
                      </button>
                      <button
                        type="button"
                        className="chat-action-btn secondary"
                        disabled={isBusy}
                        onClick={() => void handleConfirm(action, false)}
                      >
                        {isConfirming && transient?.directApply === false ? "处理中…" : "加入待审"}
                      </button>
                    </>
                  ) : action.canConfirm ? (
                    <button
                      type="button"
                      className="chat-action-btn confirm"
                      disabled={isBusy}
                      onClick={() => void handleConfirm(action)}
                    >
                      {isConfirming ? "确认中…" : "确认"}
                    </button>
                  ) : null}
                  {action.canDismiss ? (
                    <button
                      type="button"
                      className="chat-action-btn dismiss"
                      disabled={isBusy}
                      onClick={() => void handleDismiss(action)}
                    >
                      {isDismissing ? "忽略中…" : "忽略"}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
