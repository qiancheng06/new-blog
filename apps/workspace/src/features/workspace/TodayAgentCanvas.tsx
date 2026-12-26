"use client"

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react"
import ReactMarkdown from "react-markdown"
import { Check, Copy, History, PanelRightClose, PanelRightOpen, Plus, RefreshCw, Send, Sparkles, X } from "lucide-react"
import { ChatActionCards } from "@/features/chat/ChatActionCards"
import { InjectedMemoriesBadge } from "@/features/chat/InjectedMemoriesBadge"
import { validateConversationTitle } from "@/features/chat/chatSyncApi"
import { useWorkspaceChat } from "@/features/chat/useWorkspaceChat"
import { HOTKEY_FOCUS_AGENT_EVENT } from "@/features/hotkeys/hotkeys"
import { useWorkspaceShellControls } from "./ApplicationFrame"
import { writeClipboardText } from "./clipboardUtils"
import { TodayFocus } from "./TodayFocus"
import { useWorkspaceContextMenu } from "./WorkspaceContextMenu"

const STARTER_PROMPTS = [
  "梳理今天最值得优先推进的三件事",
  "检查当前活跃项目进度与潜在风险",
  "帮我把刚想到的点子拆成可执行待办",
]

export function HomeLayoutSwapIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" strokeWidth="1.25" />
      <path d="M8 2.5V13.5" stroke="currentColor" strokeWidth="1.1" strokeDasharray="1.5 1.5" strokeOpacity="0.45" />
      <path d="M4.5 6.2H11.5M11.5 6.2L9.7 4.6M11.5 6.2L9.7 7.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11.5 9.8H4.5M4.5 9.8L6.3 8.2M4.5 9.8L6.3 11.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

interface TodayAgentCanvasProps {
  now: Date | null
  runtimeLoading: boolean
  onRefreshAll: () => void
  placement?: "center" | "rail"
}

/** Companion Agent canvas for Plan B Today home workspace (supports wide center stage and compact right rail). */
export function TodayAgentCanvas({
  now,
  runtimeLoading,
  onRefreshAll,
  placement = "center",
}: TodayAgentCanvasProps) {
  const { aiSettings, todayRailOpen, toggleTodayRail, toggleHomeLayout } = useWorkspaceShellControls()
  const { openContextMenu } = useWorkspaceContextMenu()
  const isRail = placement === "rail"
  const {
    messages,
    input,
    setInput,
    loading,
    historyLoading,
    loadingOlder,
    hasMoreBefore,
    syncStatus,
    online,
    loadOlder,
    syncNow,
    send: sendChat,
    activeConversationId,
    activeConversation,
    isActiveArchived,
    conversationMutating,
    openHistoryModal,
    createConversation,
    renameConversation,
    restoreConversation,
  } = useWorkspaceChat(aiSettings)

  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState("")

  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)
  const prependAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null)
  const lastTailIdRef = useRef<string>("")

  // Reset scroll tracking and inline rename when switching conversations.
  useEffect(() => {
    lastTailIdRef.current = ""
    prependAnchorRef.current = null
    setRenaming(false)
  }, [activeConversationId])

  useEffect(() => {
    const onFocusAgent = () => {
      textareaRef.current?.focus()
    }
    window.addEventListener(HOTKEY_FOCUS_AGENT_EVENT, onFocusAgent)
    return () => window.removeEventListener(HOTKEY_FOCUS_AGENT_EVENT, onFocusAgent)
  }, [])

  useEffect(() => {
    if (!renaming) return
    const frame = window.requestAnimationFrame(() => {
      renameInputRef.current?.focus()
      renameInputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [renaming])

  useLayoutEffect(() => {
    const container = scrollRef.current
    if (!container) return
    if (prependAnchorRef.current) {
      const { scrollHeight, scrollTop } = prependAnchorRef.current
      container.scrollTop = scrollTop + (container.scrollHeight - scrollHeight)
      prependAnchorRef.current = null
      return
    }
    const tailId = messages.at(-1)?.id ?? ""
    if (tailId !== lastTailIdRef.current || loading) {
      lastTailIdRef.current = tailId
      container.scrollTo({ top: container.scrollHeight })
    }
  }, [messages, loading, activeConversationId])

  useEffect(() => {
    const container = scrollRef.current
    if (!container || !hasMoreBefore) return
    const onScroll = () => {
      if (container.scrollTop <= 24 && hasMoreBefore && !loadingOlder && !prependAnchorRef.current) {
        void handleLoadOlder()
      }
    }
    container.addEventListener("scroll", onScroll, { passive: true })
    return () => container.removeEventListener("scroll", onScroll)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMoreBefore, loadingOlder, activeConversationId])

  async function handleLoadOlder() {
    const container = scrollRef.current
    if (container) {
      prependAnchorRef.current = {
        scrollHeight: container.scrollHeight,
        scrollTop: container.scrollTop,
      }
    }
    const loaded = await loadOlder()
    if (!loaded) {
      prependAnchorRef.current = null
    }
  }

  async function handleSubmit(event: FormEvent) {
    await sendChat(event)
    window.requestAnimationFrame(() => textareaRef.current?.focus())
  }

  function startRename() {
    setRenameDraft(activeConversation.title)
    setRenaming(true)
  }

  async function submitRename(event: FormEvent) {
    event.preventDefault()
    const validation = validateConversationTitle(renameDraft)
    if (!validation.valid) {
      setRenaming(false)
      return
    }
    await renameConversation(activeConversationId, validation.title)
    setRenaming(false)
  }

  async function handleNewConversation() {
    const created = await createConversation()
    if (created) {
      window.requestAnimationFrame(() => textareaRef.current?.focus())
    }
  }

  const dateLabel = now
    ? now.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "short" })
    : "今天"

  const modelLabel = aiSettings.connectionMode === "custom"
    ? aiSettings.model || "自定义"
    : ""

  const syncLabel = historyLoading || syncStatus === "syncing"
    ? "同步中"
    : online
      ? "已同步"
      : "离线"

  const swapLabel = isRail ? "换位：Agent 居中" : "换位：今日居中"

  return (
    <section
      id={isRail ? "today-agent-rail" : "today-agent-center"}
      className={`today-agent-canvas ${isRail ? "is-rail" : "is-center"}`}
      aria-label={isRail ? "Companion 对话伴随栏" : "Companion 对话主画布"}
      data-conversation-id={activeConversationId}
      data-agent-placement={placement}
    >
      <header className="today-agent-header">
        <div className="today-agent-header-left">
          {!isRail ? (
            <>
              <h1>今日</h1>
              <span className="today-date">{dateLabel}</span>
              <span className="agent-header-sep" aria-hidden="true">/</span>
            </>
          ) : null}
          {renaming ? (
            <form className="agent-conv-rename-form" onSubmit={(event) => void submitRename(event)}>
              <input
                ref={renameInputRef}
                type="text"
                maxLength={60}
                value={renameDraft}
                aria-label="重命名当前对话"
                onChange={(event) => setRenameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault()
                    setRenaming(false)
                  }
                }}
              />
              <button type="submit" className="today-card-icon-btn" aria-label="保存标题" title="保存">
                <Check size={11} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="today-card-icon-btn"
                aria-label="取消重命名"
                title="取消"
                onClick={() => setRenaming(false)}
              >
                <X size={11} aria-hidden="true" />
              </button>
            </form>
          ) : (
            <div className="agent-conv-title-group">
              <button
                type="button"
                className="agent-conv-title-btn"
                title={`${activeConversation.title}（点击重命名）`}
                onClick={startRename}
              >
                <span>{activeConversation.title}</span>
              </button>
              {isActiveArchived ? <span className="agent-conv-archived-tag">已归档</span> : null}
              <button
                type="button"
                className="today-card-icon-btn"
                title="历史对话"
                aria-label="历史对话"
                onClick={openHistoryModal}
              >
                <History size={12} aria-hidden="true" />
              </button>
            </div>
          )}
          {!isRail ? <TodayFocus /> : null}
        </div>

        <div className="today-agent-header-right">
          {isRail ? (
            <>
              <button
                type="button"
                className="today-card-icon-btn agent-rail-new-btn"
                disabled={conversationMutating}
                onClick={() => void handleNewConversation()}
                title="新建对话"
                aria-label="新建对话"
              >
                <Plus size={12} aria-hidden="true" />
              </button>
              <span
                className={`agent-sync-badge dot-only ${online ? "online" : "offline"}`}
                role="status"
                title={syncLabel}
                aria-label={syncLabel}
              >
                <i aria-hidden="true" />
              </span>
              <button
                type="button"
                className="today-card-icon-btn home-layout-swap-btn"
                data-home-layout-swap="to-agent-center"
                onClick={toggleHomeLayout}
                title={swapLabel}
                aria-label={swapLabel}
              >
                <HomeLayoutSwapIcon size={12.5} />
              </button>
              <button
                type="button"
                className="today-card-icon-btn"
                onClick={toggleTodayRail}
                title="收起 Agent 栏"
                aria-label="收起 Agent 栏"
              >
                <PanelRightClose size={12.5} aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="agent-new-conv-btn"
                disabled={conversationMutating}
                onClick={() => void handleNewConversation()}
                title="新建对话"
                aria-label="新建对话"
              >
                <Plus size={11.5} aria-hidden="true" />
                <span>新对话</span>
              </button>
              <span className={`agent-sync-badge ${online ? "online" : "offline"}`} role="status">
                <i aria-hidden="true" />
                <span>{syncLabel}</span>
              </span>
              <button
                type="button"
                className="today-card-icon-btn home-layout-swap-btn"
                data-home-layout-swap="to-today-center"
                onClick={toggleHomeLayout}
                title={swapLabel}
                aria-label={swapLabel}
              >
                <HomeLayoutSwapIcon size={13} />
              </button>
              <button
                type="button"
                className="today-card-icon-btn"
                onClick={() => {
                  onRefreshAll()
                  void syncNow()
                }}
                disabled={runtimeLoading}
                title="刷新"
                aria-label="刷新"
              >
                <RefreshCw size={12} aria-hidden="true" />
              </button>
              {!todayRailOpen ? (
                <button
                  type="button"
                  className="agent-expand-rail-btn"
                  onClick={toggleTodayRail}
                  aria-label="展开今日上下文栏"
                >
                  <PanelRightOpen size={12} aria-hidden="true" />
                  <span>今日栏</span>
                </button>
              ) : null}
            </>
          )}
        </div>
      </header>

      <div className="today-agent-stream" ref={scrollRef} role="log" aria-live="polite" aria-relevant="additions">
        <div className="today-agent-stream-inner">
          {hasMoreBefore ? (
            <div className="chat-load-older-row">
              <button
                type="button"
                className="chat-load-older-btn"
                disabled={loadingOlder}
                onClick={() => void handleLoadOlder()}
              >
                {loadingOlder ? "加载中…" : "加载更早记录"}
              </button>
            </div>
          ) : null}

          {historyLoading && messages.length === 0 ? (
            <div className="today-agent-empty">
              <p className="today-empty">同步中…</p>
            </div>
          ) : null}

          {!historyLoading && messages.length === 0 ? (
            <div className="today-agent-empty">
              <span className="today-agent-mark" aria-hidden="true">
                <Sparkles size={16} />
              </span>
              <h2>今天想推进什么？</h2>
              {!isActiveArchived ? (
                <div className="today-agent-starters" role="group" aria-label="快捷开场">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => {
                        setInput(prompt)
                        textareaRef.current?.focus()
                      }}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {messages.map((message) => (
            <article
              key={message.id}
              className={`agent-turn ${message.role}${message.error ? " is-error" : ""}${message.pending ? " pending" : ""}`}
              role={message.error ? "alert" : undefined}
              data-job-id={message.jobId}
              onContextMenu={(event) => {
                const selected = window.getSelection()?.toString() ?? ""
                const items = selected.trim().length > 0
                  ? [
                      {
                        id: "agent-copy-selection",
                        label: "复制选中文本",
                        shortcut: "Ctrl+C",
                        icon: <Copy size={12.5} />,
                        onSelect: () => writeClipboardText(selected),
                      },
                      {
                        id: "agent-copy-message",
                        label: "复制整条消息",
                        icon: <Copy size={12.5} />,
                        onSelect: () => writeClipboardText(message.text),
                      },
                    ]
                  : [
                      {
                        id: "agent-copy-message",
                        label: "复制消息文本",
                        icon: <Copy size={12.5} />,
                        onSelect: () => writeClipboardText(message.text),
                      },
                    ]
                openContextMenu(event, items, { label: "消息操作" })
              }}
            >
              {message.role === "user" ? (
                <div className="agent-user-bubble-wrap">
                  <div className="agent-user-bubble">{message.text}</div>
                  <div className="agent-user-meta">
                    {message.originBadge ? (
                      <span className="chat-origin-badge">{message.originBadge}</span>
                    ) : null}
                    <time className="agent-turn-time">{message.time}</time>
                  </div>
                </div>
              ) : (
                <div className="agent-assistant-body">
                  <div className="agent-assistant-meta">
                    <span className="agent-assistant-dot" aria-hidden="true" />
                    <strong>Companion</strong>
                    {message.originBadge ? (
                      <span className="chat-origin-badge">{message.originBadge}</span>
                    ) : null}
                    <time className="agent-turn-time">{message.time}</time>
                  </div>
                  <div className="agent-assistant-prose">
                    <ReactMarkdown>{message.text}</ReactMarkdown>
                  </div>
                  {!message.error ? <InjectedMemoriesBadge memories={message.injectedMemories} compact={isRail} /> : null}
                  {!message.error ? <ChatActionCards actions={message.actions} compact={isRail} /> : null}
                </div>
              )}
            </article>
          ))}

          {loading ? (
            <article className="agent-turn assistant pending" role="status">
              <div className="agent-assistant-body">
                <div className="agent-assistant-meta">
                  <span className="agent-assistant-dot" aria-hidden="true" />
                  <strong>Companion</strong>
                </div>
                <div className="ai-thinking" aria-label="思考中">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </article>
          ) : null}
        </div>
      </div>

      <div className="today-agent-composer-wrap">
        {isActiveArchived ? (
          <div className={`chat-archived-bar${isRail ? " compact" : ""}`} role="status">
            <span>已归档</span>
            <button
              type="button"
              className="chat-archived-restore-btn"
              disabled={conversationMutating}
              onClick={() => void restoreConversation(activeConversationId)}
            >
              恢复对话
            </button>
          </div>
        ) : null}
        <form className={`today-agent-composer${isActiveArchived ? " is-disabled" : ""}`} onSubmit={(event) => void handleSubmit(event)}>
          <textarea
            ref={textareaRef}
            rows={2}
            value={input}
            disabled={isActiveArchived}
            placeholder={isActiveArchived ? "已归档 · 恢复对话后可继续发送" : "向 Companion 提问、梳理计划或安排日程…"}
            aria-label="给 Companion 发送消息"
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (!isActiveArchived) void handleSubmit(event)
              }
            }}
          />
          <div className="today-agent-composer-foot">
            {modelLabel ? <span className="today-agent-composer-meta">{modelLabel}</span> : <span />}
            <button
              type="submit"
              className="today-agent-send-btn"
              disabled={isActiveArchived || !input.trim() || loading}
              aria-label="发送消息"
              title="发送"
            >
              <Send size={13} aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
    </section>
  )
}
