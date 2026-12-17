"use client"

import { FormEvent, useEffect, useRef, useState } from "react"
import { MessageCircle, Send, X, BookOpen, Check, ChevronDown, FolderKanban, Layers3, PanelRight, Sparkles, UserRound } from "lucide-react"
import Link from "next/link"
import { getPersonaJson, PersonaApiError, postPersonaJson } from "@/shared/api/personaApi"
import { buildAiRequest, defaultAiSettings, getAiSettingsError, type AiSettingsConfig } from "./aiSettings"

const CHAT_REQUEST_TIMEOUT_MS = 30_000

interface ChatMessage {
  role: "user" | "assistant"
  text: string
  time: string
  error?: boolean
}

interface ChatResponse {
  reply?: unknown
}

class EmptyChatReplyError extends Error {}

const quickPrompts = [
  "总结今天的工作台状态",
  "检查活跃项目的风险",
  "帮我把笔记整理成下一步行动",
]

function formatTime(date: Date): string {
  return `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`
}

function describeChatError(error: unknown, timedOut: boolean): string {
  const recovery = "消息已保留在输入框，可直接重试。"
  if (timedOut) return `请求超过 ${CHAT_REQUEST_TIMEOUT_MS / 1000} 秒仍未完成。服务可能繁忙，请稍后重试；${recovery}`
  if (error instanceof EmptyChatReplyError) return `服务已响应，但没有返回有效回复。请稍后重试；${recovery}`
  if (error instanceof PersonaApiError && error.status) {
    if (error.status === 429) return `服务暂时繁忙（HTTP ${error.status}），请稍后重试；${recovery}`
    if (error.status >= 500) return `Persona 服务暂时不可用（HTTP ${error.status}）。请检查服务状态后重试；${recovery}`
    if (error.status === 401 || error.status === 403) return `服务未授权本次请求（HTTP ${error.status}）。请检查 AI/服务设置后重试；${recovery}`
    return `服务未接受本次请求（HTTP ${error.status}）。请检查设置或消息内容后重试；${recovery}`
  }
  if (error instanceof SyntaxError) return `服务返回了无法读取的响应。请检查 Persona 服务后重试；${recovery}`
  return `无法连接到 Persona 服务。请确认服务在线后重试；${recovery}`
}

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
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [contextOpen, setContextOpen] = useState(false)
  const [selectedRecall, setSelectedRecall] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    async function checkHealth() {
      try {
        await getPersonaJson("/health")
        setOnline(true)
      } catch {
        setOnline(false)
      }
    }

    void checkHealth()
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

  async function send(event: FormEvent) {
    event.preventDefault()
    const text = input.trim()
    if (!text || loading) return
    const settingsError = getAiSettingsError(aiSettings)
    if (settingsError) {
      setMessages((current) => [
        ...current,
        { role: "assistant", text: `AI 参数未完成：${settingsError}`, time: formatTime(new Date()), error: true },
      ])
      return
    }

    const controller = new AbortController()
    let timedOut = false
    const timeoutId = window.setTimeout(() => {
      timedOut = true
      controller.abort()
    }, CHAT_REQUEST_TIMEOUT_MS)
    setInput("")
    setMessages((current) => [...current, { role: "user", text, time: formatTime(new Date()) }])
    setLoading(true)

    try {
      const data = await postPersonaJson<ChatResponse>("/api/chat", {
        text,
        page: globalThis.location?.pathname ?? "/",
        ai: buildAiRequest(aiSettings),
      }, { signal: controller.signal })
      setOnline(true)
      const reply = data.reply
      if (typeof reply !== "string" || !reply.trim()) throw new EmptyChatReplyError()
      setMessages((current) => [
        ...current,
        { role: "assistant", text: reply, time: formatTime(new Date()) },
      ])
    } catch (error) {
      setOnline(error instanceof PersonaApiError || error instanceof EmptyChatReplyError || error instanceof SyntaxError)
      setInput((current) => current.trim() ? current : text)
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          text: describeChatError(error, timedOut),
          time: formatTime(new Date()),
          error: true,
        },
      ])
    } finally {
      window.clearTimeout(timeoutId)
      setLoading(false)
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
      <div className="assistant-header"><div><p className="eyebrow">COMPANION</p><h2>上下文助手</h2></div>{onClose && <button className="icon-button assistant-header-close" type="button" aria-label="收起助手" onClick={onClose}><PanelRight size={18} aria-hidden="true" /></button>}</div>
      <div className="assistant-context"><span className={`context-pulse ${online ? "" : "offline"}`} aria-hidden="true" /><span>{online ? "当前工作区" : "服务未连接"}</span><Link href="/ai/settings" className="context-toggle" aria-label="助手连接设置"><ChevronDown size={14} aria-hidden="true" /></Link></div>
      <div className="conversation" ref={scrollRef} role="log" aria-live="polite" aria-relevant="additions">
        {messages.length === 0 && <div className="message assistant"><div className="message-label"><Sparkles size={13} aria-hidden="true" /> Companion</div><p>你好，可以一起梳理待办、查找笔记，或聊聊工作区里的新想法。</p></div>}
        {messages.map((message, index) => <div key={`${message.role}-${index}`} className={`message ${message.role}`} role={message.error ? "alert" : undefined}><div className="message-label">{message.role === "assistant" ? <><Sparkles size={13} aria-hidden="true" /> Companion</> : <><UserRound size={13} aria-hidden="true" /> 你</>}<time>{message.time}</time></div><p>{message.text}</p></div>)}
        {loading && <div className="message assistant" role="status"><p>思考中…</p></div>}
      </div>
      <div className="assistant-footer">
        <div className="recall-heading"><span>召回上下文</span><span className="source-count">选择提示范围</span></div>
        <div className="recall-grid" role="group" aria-label="召回提示范围">{[["相关笔记", BookOpen], ["待办事项", Check], ["项目上下文", FolderKanban], ["近期记忆", Layers3]].map(([label, Icon]) => { const text = label as string; const RecallIcon = Icon as typeof BookOpen; return <button key={text} className={`recall-button ${selectedRecall === text ? "selected" : ""}`} type="button" aria-pressed={selectedRecall === text} onClick={() => { setSelectedRecall(text); setInput(`请结合当前工作区，帮我梳理${text}`); inputRef.current?.focus() }}><RecallIcon size={15} aria-hidden="true" /><span>{text}</span></button> })}</div>
        <form className="composer" onSubmit={send}><textarea ref={inputRef} value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(event) } }} placeholder="询问与当前工作区有关的内容…" aria-label="给 Companion 发送消息" rows={2} /><button className="send-button" type="submit" disabled={!input.trim() || loading} aria-label="发送消息"><Send size={17} aria-hidden="true" /></button></form>
        <div className="context-status"><span className="status-dot blue" aria-hidden="true" /><span>{aiSettings.connectionMode === "custom" ? aiSettings.model || "自定义模型" : "服务端模型"}</span><button className="context-toggle" type="button" aria-expanded={contextOpen} aria-label={contextOpen ? "收起相关上下文" : "展开相关上下文"} onClick={() => setContextOpen(current => !current)}>{contextOpen ? <X size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}</button></div>
        {contextOpen && <div className="context-drawer"><Link href="/knowledge"><BookOpen size={14} aria-hidden="true" />相关笔记</Link><Link href="/actions"><Check size={14} aria-hidden="true" />待办事项</Link><Link href="/projects"><FolderKanban size={14} aria-hidden="true" />项目上下文</Link><Link href="/ai/memory"><Layers3 size={14} aria-hidden="true" />近期记忆</Link></div>}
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
        {messages.map((message, index) => (
          <div key={`${message.role}-${index}`} className={`chat-message ${message.role}`} role={message.error ? "alert" : undefined}>
            {message.text}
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
            if (event.key === "Enter" && !event.shiftKey) {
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
