"use client"

import { useEffect, useRef, useState } from "react"
import { MessageCircle, Send, X, BookOpen, Check, ChevronDown, FolderKanban, Layers3, PanelRight, Sparkles, UserRound } from "lucide-react"
import Link from "next/link"
import { getPersonaJson } from "@/shared/api/personaApi"
import { defaultAiSettings, type AiSettingsConfig } from "./aiSettings"
import { ChatActionCards } from "./ChatActionCards"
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
  const { input, setInput, loading, messages, send } = useWorkspaceChat(aiSettings, setOnline)
  const [contextOpen, setContextOpen] = useState(false)
  const [selectedRecall, setSelectedRecall] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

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

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [messages, loading])

  function openChat() {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setOpen(true)
  }

  function closeChat() {
    setOpen(false)
    window.requestAnimationFrame(() => previousFocusRef.current?.focus())
  }

  if (!open && !inline) {
    return (
      <div className="chat-dock">
        <button className="chat-fab" type="button" aria-label="打开 Companion 对话" title="打开 Companion" onClick={openChat}>
          <span className={`chat-fab-dot ${online ? "online" : "offline"}`} aria-hidden="true" />
          <MessageCircle size={22} aria-hidden="true" />
        </button>
      </div>
    )
  }

  if (inline) return (
    <aside className="assistant-sidebar" aria-label="Companion 助手">
      <div className="assistant-header">
        <div className="assistant-title-row">
          <span className={`context-pulse ${online ? "" : "offline"}`} aria-hidden="true" />
          <h2>Companion</h2>
          <span className="assistant-state-badge">{online ? "在线" : "离线"}</span>
        </div>
        <div className="assistant-header-actions">
          <Link href="/system" className="icon-button" aria-label="系统与连接设置"><ChevronDown size={14} aria-hidden="true" /></Link>
          {onClose && <button className="icon-button assistant-header-close" type="button" aria-label="收起助手" onClick={onClose}><PanelRight size={15} aria-hidden="true" /></button>}
        </div>
      </div>
      <div className="conversation" ref={scrollRef} role="log" aria-live="polite" aria-relevant="additions">
        {messages.length === 0 && <div className="message assistant"><div className="message-label"><Sparkles size={12} aria-hidden="true" /> Companion</div><p>有什么需要整理的待办、日程或想法？</p></div>}
        {messages.map((message) => (
          <div key={message.id} className={`message ${message.role}`} role={message.error ? "alert" : undefined}>
            <div className="message-label">{message.role === "assistant" ? <><Sparkles size={12} aria-hidden="true" /> Companion</> : <><UserRound size={12} aria-hidden="true" /> 你</>}<time>{message.time}</time></div>
            <p>{message.text}</p>
            {message.role === "assistant" && !message.error ? <ChatActionCards actions={message.actions} compact /> : null}
          </div>
        ))}
        {loading && <div className="message assistant" role="status"><p>思考中…</p></div>}
      </div>
      <div className="assistant-footer">
        <div className="recall-grid" role="group" aria-label="快捷提示">{[["相关笔记", BookOpen], ["待办事项", Check], ["项目上下文", FolderKanban], ["近期记忆", Layers3]].map(([label, Icon]) => { const text = label as string; const RecallIcon = Icon as typeof BookOpen; return <button key={text} className={`recall-button ${selectedRecall === text ? "selected" : ""}`} type="button" aria-pressed={selectedRecall === text} onClick={() => { setSelectedRecall(text); setInput(`请结合当前工作区，帮我梳理${text}`); inputRef.current?.focus() }}><RecallIcon size={13} aria-hidden="true" /><span>{text}</span></button> })}</div>
        <form className="composer" onSubmit={send}><textarea ref={inputRef} value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(event) } }} placeholder="输入消息…" aria-label="给 Companion 发送消息" rows={2} /><button className="send-button" type="submit" disabled={!input.trim() || loading} aria-label="发送消息"><Send size={14} aria-hidden="true" /></button></form>
        <div className="context-status"><span className="status-dot blue" aria-hidden="true" /><span>{aiSettings.connectionMode === "custom" ? aiSettings.model || "自定义模型" : "服务端模型"}</span><button className="context-toggle" type="button" aria-expanded={contextOpen} aria-label={contextOpen ? "收起快捷链接" : "展开快捷链接"} onClick={() => setContextOpen(current => !current)}>{contextOpen ? <X size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}</button></div>
        {contextOpen && <div className="context-drawer"><Link href="/plan?tab=actions"><Check size={13} aria-hidden="true" />待办行动</Link><Link href="/plan?tab=projects"><FolderKanban size={13} aria-hidden="true" />运行项目</Link><Link href="/ai/memory"><Layers3 size={13} aria-hidden="true" />记忆与提案</Link><Link href="/ai/review"><BookOpen size={13} aria-hidden="true" />每日复盘</Link></div>}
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
          <X size={18} aria-hidden="true" />
        </button>}
      </header>

      <div className="chat-messages" ref={scrollRef} role="log" aria-live="polite" aria-relevant="additions">
        {messages.length === 0 ? (
          <div className="chat-empty">
            <p className="empty-state">你好，我是你的工作区助手。可以一起梳理任务、查找笔记，或聊聊新的想法。</p>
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
          <div key={message.id} className={`chat-message ${message.role}`} role={message.error ? "alert" : undefined}>
            {message.text}
            {message.role === "assistant" && !message.error ? <ChatActionCards actions={message.actions} compact /> : null}
            <span className="chat-time">{message.time}</span>
          </div>
        ))}
        {loading ? <div className="chat-message assistant" role="status">思考中…</div> : null}
      </div>

      {inline && <div className="companion-recall" role="group" aria-label="召回相关内容">{["相关笔记", "待办任务", "项目上下文", "近期记忆"].map(label => <button key={label} type="button" onClick={() => { setInput(`请结合当前页面，帮我查找${label}`); inputRef.current?.focus() }}>{label}</button>)}</div>}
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
          <Send size={17} aria-hidden="true" />
        </button>
      </form>
    </section>
  )
}
