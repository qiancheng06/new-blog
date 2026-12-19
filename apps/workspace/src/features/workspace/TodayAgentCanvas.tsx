"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import ReactMarkdown from "react-markdown"
import { PanelRightOpen, RefreshCw, Send, Sparkles } from "lucide-react"
import { ChatActionCards } from "@/features/chat/ChatActionCards"
import { useWorkspaceChat } from "@/features/chat/useWorkspaceChat"
import { getPersonaJson } from "@/shared/api/personaApi"
import { useWorkspaceShellControls } from "./ApplicationFrame"
import { TodayFocus } from "./TodayFocus"

const STARTER_PROMPTS = [
  "梳理今天最值得优先推进的三件事",
  "检查当前活跃项目进度与潜在风险",
  "帮我把刚想到的点子拆成可执行待办",
]

interface TodayAgentCanvasProps {
  now: Date | null
  openCount: number
  waitingCount: number
  activeProjectCount: number
  progress: number
  runtimeLoading: boolean
  onRefreshAll: () => void
}

/** Center C-Position Companion Agent canvas for the Plan B Today home workspace. */
export function TodayAgentCanvas({
  now,
  openCount,
  waitingCount,
  activeProjectCount,
  progress,
  runtimeLoading,
  onRefreshAll,
}: TodayAgentCanvasProps) {
  const { aiSettings, todayRailOpen, toggleTodayRail } = useWorkspaceShellControls()
  const [online, setOnline] = useState(false)
  const { messages, input, setInput, loading, historyLoading, send: sendChat } = useWorkspaceChat(aiSettings, setOnline)
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    let active = true
    void getPersonaJson("/health").then(
      () => {
        if (active) setOnline(true)
      },
      () => {
        if (active) setOnline(false)
      },
    )
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight })
  }, [messages, loading])

  async function handleSubmit(event: FormEvent) {
    await sendChat(event)
    window.requestAnimationFrame(() => textareaRef.current?.focus())
  }

  const dateLabel = now
    ? now.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "short" })
    : "今天"

  const modelLabel = aiSettings.connectionMode === "custom"
    ? aiSettings.model || "自定义模型"
    : "服务端模型"

  return (
    <section className="today-agent-canvas" aria-label="Companion 对话主画布">
      <header className="today-agent-header">
        <div className="today-agent-header-left">
          <h1>今日</h1>
          <span className="today-date">{dateLabel}</span>
          <span className="today-stat-line">
            {runtimeLoading && openCount === 0 && activeProjectCount === 0
              ? "同步中…"
              : `待办 ${openCount} · 等待 ${waitingCount} · 项目 ${activeProjectCount} · 完成 ${progress}%`}
          </span>
          <TodayFocus />
        </div>

        <div className="today-agent-header-right">
          <span className={`agent-sync-badge ${online ? "online" : "offline"}`} role="status">
            <i aria-hidden="true" />
            <span>{historyLoading ? "同步中" : online ? "对话已同步" : "离线"}</span>
          </span>
          <button
            type="button"
            className="today-card-icon-btn"
            onClick={onRefreshAll}
            disabled={runtimeLoading}
            title="刷新数据"
            aria-label="刷新数据"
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
        </div>
      </header>

      <div className="today-agent-stream" ref={scrollRef} role="log" aria-live="polite" aria-relevant="additions">
        <div className="today-agent-stream-inner">
          {historyLoading && messages.length === 0 ? (
            <div className="today-agent-empty">
              <p className="today-empty">正在同步对话…</p>
            </div>
          ) : null}

          {!historyLoading && messages.length === 0 ? (
            <div className="today-agent-empty">
              <span className="today-agent-mark" aria-hidden="true">
                <Sparkles size={16} />
              </span>
              <h2>今天想推进什么？</h2>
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
            </div>
          ) : null}

          {messages.map((message) => (
            <article
              key={message.id}
              className={`agent-turn ${message.role}${message.error ? " is-error" : ""}`}
              role={message.error ? "alert" : undefined}
            >
              {message.role === "user" ? (
                <div className="agent-user-bubble-wrap">
                  <div className="agent-user-bubble">{message.text}</div>
                  <time className="agent-turn-time">{message.time}</time>
                </div>
              ) : (
                <div className="agent-assistant-body">
                  <div className="agent-assistant-meta">
                    <span className="agent-assistant-dot" aria-hidden="true" />
                    <strong>Companion</strong>
                    <time className="agent-turn-time">{message.time}</time>
                  </div>
                  <div className="agent-assistant-prose">
                    <ReactMarkdown>{message.text}</ReactMarkdown>
                  </div>
                  {!message.error ? <ChatActionCards actions={message.actions} /> : null}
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
        <form className="today-agent-composer" onSubmit={(event) => void handleSubmit(event)}>
          <textarea
            ref={textareaRef}
            rows={2}
            value={input}
            placeholder="向 Companion 提问、梳理计划或安排日程…"
            aria-label="给 Companion 发送消息"
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void handleSubmit(event)
              }
            }}
          />
          <div className="today-agent-composer-foot">
            <span className="today-agent-composer-meta">
              {modelLabel} · Enter 发送 · Shift+Enter 换行
            </span>
            <button
              type="submit"
              className="today-agent-send-btn"
              disabled={!input.trim() || loading}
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
