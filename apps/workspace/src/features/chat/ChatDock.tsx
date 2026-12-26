"use client"

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react"
import ReactMarkdown from "react-markdown"
import { BookOpen, Check, ChevronDown, Copy, FolderKanban, History, Layers3, MessageCircle, PanelRightClose, Plus, Send, X } from "lucide-react"
import Link from "next/link"
import { writeClipboardText } from "@/features/workspace/clipboardUtils"
import { useWorkspaceContextMenu } from "@/features/workspace/WorkspaceContextMenu"
import { getPersonaJson } from "@/shared/api/personaApi"
import { HOTKEY_FOCUS_AGENT_EVENT } from "../hotkeys/hotkeys"
import { defaultAiSettings, type AiSettingsConfig } from "./aiSettings"
import { ChatActionCards } from "./ChatActionCards"
import { validateConversationTitle } from "./chatSyncApi"
import { InjectedMemoriesBadge } from "./InjectedMemoriesBadge"
import { useWorkspaceChat } from "./useWorkspaceChat"

const quickPrompts = [
  "总结今天的工作台状态",
  "检查活跃项目的风险",
  "帮我把笔记整理成下一步行动",
]

export function ChatDock({
  openSignal = 0,
  aiSettings = defaultAiSettings,
  inline = false,
  onClose,
}: {
  openSignal?: number
  aiSettings?: AiSettingsConfig
  inline?: boolean
  onClose?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [online, setOnline] = useState(false)
  const { openContextMenu } = useWorkspaceContextMenu()
  const {
    input,
    setInput,
    loading,
    loadingOlder,
    hasMoreBefore,
    loadOlder,
    messages,
    send,
    activeConversationId,
    activeConversation,
    isActiveArchived,
    conversationMutating,
    openHistoryModal,
    createConversation,
    renameConversation,
    restoreConversation,
  } = useWorkspaceChat(aiSettings, setOnline)
  const [contextOpen, setContextOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState("")
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const prependAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null)
  const lastTailIdRef = useRef<string>("")

  useEffect(() => {
    lastTailIdRef.current = ""
    prependAnchorRef.current = null
    setRenaming(false)
  }, [activeConversationId])

  useEffect(() => {
    const onFocusAgent = () => {
      inputRef.current?.focus()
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

  useEffect(() => {
    let cancelled = false
    void getPersonaJson("/health").then(
      () => { if (!cancelled) setOnline(true) },
      () => { if (!cancelled) setOnline(false) },
    )
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (openSignal > 0) openChat()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal])

  useEffect(() => {
    if (!open) return
    window.requestAnimationFrame(() => inputRef.current?.focus())

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeChat()
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [open])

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
  }, [messages, loading])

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

  function openChat() {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setOpen(true)
  }

  function closeChat() {
    setOpen(false)
    window.requestAnimationFrame(() => previousFocusRef.current?.focus())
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
      window.requestAnimationFrame(() => inputRef.current?.focus())
    }
  }

  if (!open && !inline) {
    return (
      <div className="chat-dock">
        <button className="chat-fab" type="button" aria-label="打开 Companion 对话" title="打开 Companion" onClick={openChat}>
          <span className={`chat-fab-dot ${online ? "online" : "offline"}`} aria-hidden="true" />
          <MessageCircle size={20} aria-hidden="true" />
        </button>
      </div>
    )
  }

  if (inline) return (
    <aside className="assistant-sidebar" aria-label="Companion 助手" data-conversation-id={activeConversationId}>
      <div className="assistant-header">
        <div className="assistant-title-row">
          <span
            className={`context-pulse ${online ? "" : "offline"}`}
            title={online ? "在线" : "离线"}
            aria-hidden="true"
          />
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
        </div>
        <div className="assistant-header-actions">
          <button
            type="button"
            className="today-card-icon-btn"
            disabled={conversationMutating}
            onClick={() => void handleNewConversation()}
            title="新建对话"
            aria-label="新建对话"
          >
            <Plus size={12} aria-hidden="true" />
          </button>
          <Link href="/system?tab=models" className="icon-button" title="模型与连接设置" aria-label="系统与连接设置">
            <ChevronDown size={13} aria-hidden="true" />
          </Link>
          {onClose ? (
            <button
              className="icon-button assistant-header-close"
              type="button"
              title="收起助手"
              aria-label="收起助手"
              onClick={onClose}
            >
              <PanelRightClose size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="conversation" ref={scrollRef} role="log" aria-live="polite" aria-relevant="additions">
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
        {messages.length === 0 ? (
          <div className="dock-empty-note">
            <p>有什么需要整理的待办、日程或想法？</p>
          </div>
        ) : null}
        {messages.map((message) => (
          <div
            key={message.id}
            className={`message ${message.role}${message.error ? " is-error" : ""}`}
            role={message.error ? "alert" : undefined}
            onContextMenu={(event) => {
              const selected = window.getSelection()?.toString() ?? ""
              const items = selected.trim().length > 0
                ? [
                    {
                      id: "chat-copy-selection",
                      label: "复制选中文本",
                      shortcut: "Ctrl+C",
                      icon: <Copy size={12.5} />,
                      onSelect: () => writeClipboardText(selected),
                    },
                    {
                      id: "chat-copy-message",
                      label: "复制整条消息",
                      icon: <Copy size={12.5} />,
                      onSelect: () => writeClipboardText(message.text),
                    },
                  ]
                : [
                    {
                      id: "chat-copy-message",
                      label: "复制消息文本",
                      icon: <Copy size={12.5} />,
                      onSelect: () => writeClipboardText(message.text),
                    },
                  ]
              openContextMenu(event, items, { label: "消息操作" })
            }}
          >
            {message.role === "user" ? (
              <div className="dock-user-bubble">
                <p>{message.text}</p>
                <div className="dock-user-meta">
                  {message.originBadge ? <span className="chat-origin-badge">{message.originBadge}</span> : null}
                  <time>{message.time}</time>
                </div>
              </div>
            ) : (
              <div className="dock-assistant-turn">
                <div className="message-label">
                  <span className="agent-assistant-dot" aria-hidden="true" />
                  <span>Companion</span>
                  {message.originBadge ? <span className="chat-origin-badge">{message.originBadge}</span> : null}
                  <time>{message.time}</time>
                </div>
                <div className="agent-assistant-prose">
                  <ReactMarkdown>{message.text}</ReactMarkdown>
                </div>
                {!message.error ? <InjectedMemoriesBadge memories={message.injectedMemories} compact /> : null}
                {!message.error ? <ChatActionCards actions={message.actions} compact /> : null}
              </div>
            )}
          </div>
        ))}
        {loading ? (
          <div className="message assistant" role="status">
            <div className="ai-thinking"><i /><i /><i /></div>
          </div>
        ) : null}
      </div>

      <div className="assistant-footer">
        {isActiveArchived ? (
          <div className="chat-archived-bar compact" role="status">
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
        <form className="composer" onSubmit={send}>
          <textarea
            ref={inputRef}
            value={input}
            disabled={isActiveArchived}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (!isActiveArchived) void send(event)
              }
            }}
            placeholder={isActiveArchived ? "已归档 · 恢复后可发送" : "输入消息…"}
            aria-label="给 Companion 发送消息"
            rows={2}
          />
          <button className="send-button" type="submit" disabled={isActiveArchived || !input.trim() || loading} aria-label="发送消息">
            <Send size={13} aria-hidden="true" />
          </button>
        </form>
        <div className="context-status">
          <span className="status-dot blue" aria-hidden="true" />
          <span>{aiSettings.connectionMode === "custom" ? aiSettings.model || "自定义模型" : "服务端模型"}</span>
          <button
            className="context-toggle"
            type="button"
            aria-expanded={contextOpen}
            aria-label={contextOpen ? "收起快捷链接" : "展开快捷链接"}
            onClick={() => setContextOpen((current) => !current)}
          >
            {contextOpen ? <X size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
          </button>
        </div>
        {contextOpen ? (
          <div className="context-drawer">
            <Link href="/plan?tab=actions"><Check size={12} aria-hidden="true" />待办行动</Link>
            <Link href="/plan?tab=projects"><FolderKanban size={12} aria-hidden="true" />运行项目</Link>
            <Link href="/ai/memory"><Layers3 size={12} aria-hidden="true" />记忆与提案</Link>
            <Link href="/ai/review"><BookOpen size={12} aria-hidden="true" />每日复盘</Link>
          </div>
        ) : null}
      </div>
    </aside>
  )

  return (
    <section className={`chat-dock chat-panel ${inline ? "companion-inline" : ""}`} role="dialog" aria-modal="false" aria-label="Companion 对话">
      <header className="chat-header">
        <div>
          <strong>Companion</strong>
          <span>
            {online ? "Persona API 在线" : "Persona API 离线"} · {aiSettings.connectionMode === "custom" ? aiSettings.model || "自定义模型" : "服务端模型"}
          </span>
        </div>
        {!inline && <button className="icon-button" type="button" aria-label="关闭对话" title="关闭对话" onClick={closeChat}>
          <X size={16} aria-hidden="true" />
        </button>}
      </header>

      <div className="chat-messages" ref={scrollRef} role="log" aria-live="polite" aria-relevant="additions">
        {messages.length === 0 ? (
          <div className="chat-empty">
            <p className="empty-state">有什么需要处理的？</p>
            <div className="quick-prompt-row" role="group" aria-label="快捷提示">
              {quickPrompts.map((prompt) => (
                <button key={prompt} type="button" onClick={() => setInput(prompt)}>
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {messages.map((message) => (
          <div
            key={message.id}
            className={`chat-message ${message.role}`}
            role={message.error ? "alert" : undefined}
            onContextMenu={(event) => {
              const selected = window.getSelection()?.toString() ?? ""
              const items = selected.trim().length > 0
                ? [
                    {
                      id: "chat-copy-selection",
                      label: "复制选中文本",
                      shortcut: "Ctrl+C",
                      icon: <Copy size={12.5} />,
                      onSelect: () => writeClipboardText(selected),
                    },
                    {
                      id: "chat-copy-message",
                      label: "复制整条消息",
                      icon: <Copy size={12.5} />,
                      onSelect: () => writeClipboardText(message.text),
                    },
                  ]
                : [
                    {
                      id: "chat-copy-message",
                      label: "复制消息文本",
                      icon: <Copy size={12.5} />,
                      onSelect: () => writeClipboardText(message.text),
                    },
                  ]
              openContextMenu(event, items, { label: "消息操作" })
            }}
          >
            {message.text}
            {message.role === "assistant" && !message.error ? <InjectedMemoriesBadge memories={message.injectedMemories} compact /> : null}
            {message.role === "assistant" && !message.error ? <ChatActionCards actions={message.actions} compact /> : null}
            <span className="chat-time">{message.time}</span>
          </div>
        ))}
        {loading ? <div className="chat-message assistant" role="status">思考中…</div> : null}
      </div>

      <form className="chat-input-row" onSubmit={send}>
        <textarea
          ref={inputRef}
          className="input chat-input"
          aria-label="给 Companion 发送消息"
          value={input}
          rows={1}
          placeholder="输入消息…"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void send(event)
            }
          }}
        />
        <button className="chat-send" type="submit" disabled={!input.trim() || loading} aria-label="发送消息" title="发送">
          <Send size={15} aria-hidden="true" />
        </button>
      </form>
    </section>
  )
}
