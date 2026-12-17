"use client"

import Link from "next/link"
import ReactMarkdown from "react-markdown"
import { FormEvent, useEffect, useRef } from "react"
import { Bot, Eraser, MessageSquareText, Send, Settings2, Sparkles, UserRound } from "lucide-react"
import { useWorkspaceChat } from "@/features/chat/useWorkspaceChat"
import { useAiConsole } from "./AiConsoleShell"

const quickPrompts = [
  "总结今天最值得推进的三件事",
  "根据最近对话指出一个潜在风险",
  "把当前想法整理成可执行步骤",
]

export function AiChatPage() {
  const { settings, setSettings, online } = useAiConsole()
  const { messages, input, setInput, loading, historyLoading, clearMessages, send: sendChat } = useWorkspaceChat(settings)
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [messages, loading])

  async function send(event: FormEvent) {
    await sendChat(event)
    window.requestAnimationFrame(() => textareaRef.current?.focus())
  }

  return (
    <div className="ai-page ai-chat-page">
      <header className="ai-page-header">
        <div>
          <span className="ai-page-kicker"><MessageSquareText size={14} />AI 对话</span>
          <h1>对话工作区</h1>
        </div>
        <div className="ai-page-header-status">
          <span className={`ai-health-dot ${online ? "online" : "offline"}`} />
          {online ? "已连接 Persona API" : "Persona API 离线"}
        </div>
      </header>

      <div className="ai-chat-layout">
        <section className="ai-chat-surface" aria-label="AI 对话">
          <header>
            <div>
              <Bot size={17} />
              <strong>当前会话</strong>
              <span>{settings.connectionMode === "custom" ? settings.model || "自定义模型" : "服务端模型"}</span>
            </div>
            <button type="button" title="清空当前视图" aria-label="清空当前视图" disabled={loading} onClick={clearMessages}>
              <Eraser size={16} />
            </button>
          </header>

          <div className="ai-message-scroll" ref={scrollRef} role="log" aria-live="polite">
            {historyLoading ? <div className="ai-message-state">正在读取最近对话</div> : null}
            {!historyLoading && messages.length === 0 ? (
              <div className="ai-chat-empty">
                <span><Sparkles size={21} /></span>
                <strong>开始一段对话</strong>
                <div className="ai-quick-prompts">
                  {quickPrompts.map((prompt) => (
                    <button key={prompt} type="button" onClick={() => setInput(prompt)}>{prompt}</button>
                  ))}
                </div>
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
                    <time>{message.time}</time>
                  </div>
                  <div className="ai-message-content">
                    {message.role === "assistant" ? <ReactMarkdown>{message.text}</ReactMarkdown> : message.text}
                  </div>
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

          <form className="ai-composer" onSubmit={send}>
            <textarea
              ref={textareaRef}
              rows={3}
              value={input}
              placeholder="输入消息"
              aria-label="输入 AI 消息"
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  void send(event)
                }
              }}
            />
            <div>
              <span>{settings.historyLimit} 条上下文 · 最长 {settings.maxTokens} tokens</span>
              <button type="submit" title="发送" aria-label="发送" disabled={!input.trim() || loading}><Send size={17} /></button>
            </div>
          </form>
        </section>

        <aside className="ai-chat-inspector" aria-label="当前对话参数">
          <header>
            <div><Settings2 size={16} /><strong>对话参数</strong></div>
            <Link href="/ai/models">模型连接</Link>
          </header>
          <RangeControl label="创造性" value={settings.temperature} output={settings.temperature.toFixed(1)} min={0} max={2} step={0.1} onChange={(temperature) => setSettings({ ...settings, temperature })} />
          <RangeControl label="采样范围" value={settings.topP} output={settings.topP.toFixed(2)} min={0.1} max={1} step={0.05} onChange={(topP) => setSettings({ ...settings, topP })} />
          <RangeControl label="最长回复" value={settings.maxTokens} output={`${settings.maxTokens}`} min={128} max={4096} step={128} onChange={(maxTokens) => setSettings({ ...settings, maxTokens })} />
          <RangeControl label="最近对话" value={settings.historyLimit} output={`${settings.historyLimit} 条`} min={0} max={10} step={1} onChange={(historyLimit) => setSettings({ ...settings, historyLimit })} />
          <p className="ai-analysis-note">输入和回复各算一条。Hermes 只在首次导入 Persona 历史时应用此限制，不会因此截短已有会话。</p>
          <div className="ai-inspector-divider" />
          <SwitchControl label="使用长期记忆" checked={settings.memoryEnabled} onChange={(memoryEnabled) => setSettings({ ...settings, memoryEnabled })} />
          <SwitchControl label="后台记忆分析" checked={settings.backgroundAnalysis} onChange={(backgroundAnalysis) => setSettings({ ...settings, backgroundAnalysis })} />
        </aside>
      </div>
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
