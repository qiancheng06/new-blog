"use client"

import Link from "next/link"
import ReactMarkdown from "react-markdown"
import { FormEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  Bot,
  Check,
  Eraser,
  History,
  Plus,
  Send,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  X,
} from "lucide-react"
import { ChatActionCards } from "@/features/chat/ChatActionCards"
import { InjectedMemoriesBadge } from "@/features/chat/InjectedMemoriesBadge"
import { validateConversationTitle } from "@/features/chat/chatSyncApi"
import { useWorkspaceChat } from "@/features/chat/useWorkspaceChat"
import { useAiConsole } from "./AiConsoleShell"

const quickPrompts = [
  "总结今天最值得推进的三件事",
  "根据最近对话指出一个潜在风险",
  "把当前想法整理成可执行步骤",
]

export function AiChatPage() {
  const { settings, setSettings, online } = useAiConsole()
  const {
    messages,
    input,
    setInput,
    loading,
    historyLoading,
    loadingOlder,
    hasMoreBefore,
    loadOlder,
    clearMessages,
    send: sendChat,
    activeConversationId,
    activeConversation,
    isActiveArchived,
    conversationMutating,
    openHistoryModal,
    createConversation,
    renameConversation,
    restoreConversation,
  } = useWorkspaceChat(settings)
  const [paramsOpen, setParamsOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState("")
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)
  const paramsTriggerRef = useRef<HTMLButtonElement>(null)
  const prependAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null)
  const lastTailIdRef = useRef<string>("")

  useEffect(() => {
    lastTailIdRef.current = ""
    prependAnchorRef.current = null
    setRenaming(false)
  }, [activeConversationId])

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

  useEffect(() => {
    if (!paramsOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setParamsOpen(false)
        window.requestAnimationFrame(() => paramsTriggerRef.current?.focus())
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [paramsOpen])

  async function send(event: FormEvent) {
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

  return (
    <div className="ai-page ai-chat-page">
      <div className="ai-chat-layout ai-chat-layout-focused">
        <section className="ai-chat-surface" aria-label="AI 对话" data-conversation-id={activeConversationId}>
          <header>
            <div className="ai-chat-header-left">
              <Bot size={15} />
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
                  <button type="submit" className="today-card-icon-btn" aria-label="保存标题">
                    <Check size={11} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="today-card-icon-btn"
                    aria-label="取消重命名"
                    onClick={() => setRenaming(false)}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </form>
              ) : (
                <>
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
                </>
              )}
              <span>{settings.connectionMode === "custom" ? settings.model || "自定义模型" : "服务端模型"}</span>
              <span className={`ai-inline-status ${online ? "online" : "offline"}`}>
                <i className={`ai-health-dot ${online ? "online" : "offline"}`} />
                {online ? "在线" : "离线"}
              </span>
            </div>
            <div className="ai-chat-surface-actions">
              <button
                type="button"
                className="agent-new-conv-btn"
                title="新建对话"
                aria-label="新建对话"
                disabled={conversationMutating}
                onClick={() => void handleNewConversation()}
              >
                <Plus size={11.5} aria-hidden="true" />
                <span>新对话</span>
              </button>
              <button
                ref={paramsTriggerRef}
                type="button"
                className="ai-surface-text-btn"
                title="对话参数"
                aria-label="对话参数"
                aria-expanded={paramsOpen}
                aria-controls="ai-chat-params-drawer"
                onClick={() => setParamsOpen(true)}
              >
                <SlidersHorizontal size={13} />
                <span>参数</span>
              </button>
              <button type="button" title="清空当前视图" aria-label="清空当前视图" disabled={loading} onClick={clearMessages}>
                <Eraser size={14} />
              </button>
            </div>
          </header>

          <div className="ai-message-scroll" ref={scrollRef} role="log" aria-live="polite">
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
            {historyLoading && messages.length === 0 ? <div className="ai-message-state">同步中…</div> : null}
            {!historyLoading && messages.length === 0 ? (
              <div className="ai-chat-empty">
                <span><Sparkles size={21} /></span>
                <strong>开始一段对话</strong>
                {!isActiveArchived ? (
                  <div className="ai-quick-prompts">
                    {quickPrompts.map((prompt) => (
                      <button key={prompt} type="button" onClick={() => setInput(prompt)}>{prompt}</button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            {messages.map((message) => (
              <article key={message.id} role={message.error ? "alert" : undefined} className={`ai-message ${message.role}`}>
                <span className="ai-message-avatar">
                  {message.role === "assistant" ? <Bot size={15} /> : <UserRound size={15} />}
                </span>
                <div>
                  <div className="ai-message-author">
                    <strong>{message.role === "assistant" ? "Persona" : "你"}</strong>
                    {message.originBadge ? <span className="chat-origin-badge">{message.originBadge}</span> : null}
                    <time>{message.time}</time>
                  </div>
                  <div className="ai-message-content">
                    {message.role === "assistant" ? <ReactMarkdown>{message.text}</ReactMarkdown> : message.text}
                  </div>
                  {message.role === "assistant" && !message.error ? (
                    <InjectedMemoriesBadge memories={message.injectedMemories} />
                  ) : null}
                  {message.role === "assistant" && !message.error ? (
                    <ChatActionCards actions={message.actions} />
                  ) : null}
                </div>
              </article>
            ))}
            {loading ? (
              <article className="ai-message assistant pending" role="status">
                <span className="ai-message-avatar"><Bot size={15} /></span>
                <div><div className="ai-message-author"><strong>Persona</strong></div><div className="ai-thinking"><i /><i /><i /></div></div>
              </article>
            ) : null}
          </div>

          <div className="ai-composer-wrap">
            {isActiveArchived ? (
              <div className="chat-archived-bar ai-archived-bar" role="status">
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
            <form className={`ai-composer${isActiveArchived ? " is-disabled" : ""}`} onSubmit={send}>
              <textarea
                ref={textareaRef}
                rows={3}
                value={input}
                disabled={isActiveArchived}
                placeholder={isActiveArchived ? "已归档 · 恢复对话后可继续发送" : "输入消息"}
                aria-label="输入 AI 消息"
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    if (!isActiveArchived) void send(event)
                  }
                }}
              />
              <div>
                <span />
                <button type="submit" title="发送" aria-label="发送" disabled={isActiveArchived || !input.trim() || loading}><Send size={17} /></button>
              </div>
            </form>
          </div>
        </section>
      </div>

      {paramsOpen ? (
        <div
          className="ai-param-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setParamsOpen(false)
          }}
        >
          <aside
            id="ai-chat-params-drawer"
            className="ai-chat-inspector ai-param-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="当前对话参数"
          >
            <header>
              <div><SlidersHorizontal size={16} /><strong>对话参数</strong></div>
              <div className="ai-param-drawer-actions">
                <Link href="/system?tab=models" onClick={() => setParamsOpen(false)}>模型连接</Link>
                <button
                  type="button"
                  aria-label="关闭对话参数"
                  onClick={() => {
                    setParamsOpen(false)
                    window.requestAnimationFrame(() => paramsTriggerRef.current?.focus())
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </header>
            <div className="ai-param-drawer-body">
              <RangeControl label="创造性" value={settings.temperature} output={settings.temperature.toFixed(1)} min={0} max={2} step={0.1} onChange={(temperature) => setSettings({ ...settings, temperature })} />
              <RangeControl label="采样范围" value={settings.topP} output={settings.topP.toFixed(2)} min={0.1} max={1} step={0.05} onChange={(topP) => setSettings({ ...settings, topP })} />
              <RangeControl label="最长回复" value={settings.maxTokens} output={`${settings.maxTokens}`} min={128} max={4096} step={128} onChange={(maxTokens) => setSettings({ ...settings, maxTokens })} />
              <RangeControl label="最近对话" value={settings.historyLimit} output={`${settings.historyLimit} 条`} min={0} max={10} step={1} onChange={(historyLimit) => setSettings({ ...settings, historyLimit })} />
              <div className="ai-inspector-divider" />
              <SwitchControl label="使用长期记忆" checked={settings.memoryEnabled} onChange={(memoryEnabled) => setSettings({ ...settings, memoryEnabled })} />
              <SwitchControl label="后台记忆分析" checked={settings.backgroundAnalysis} onChange={(backgroundAnalysis) => setSettings({ ...settings, backgroundAnalysis })} />
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  )
}

function RangeControl(props: { label: string; value: number; output: string; min: number; max: number; step: number; onChange: (value: number) => void }) {
  return (
    <label className="ai-inspector-range">
      <span><b>{props.label}</b><output>{props.output}</output></span>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(event) => props.onChange(Number(event.target.value))} />
    </label>
  )
}

function SwitchControl({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="ai-inspector-switch">
      <b>{label}</b>
      <button type="button" role="switch" aria-label={label} aria-checked={checked} className={checked ? "on" : ""} onClick={() => onChange(!checked)}><span /></button>
    </div>
  )
}
