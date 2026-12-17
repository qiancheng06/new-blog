"use client"

import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from "react"
import Link from "next/link"
import { Bell, Command, GripVertical, MessageCircle, Moon, Search, Sun } from "lucide-react"
import { ChatDock } from "@/features/chat/ChatDock"
import { AI_API_KEY_SESSION_KEY, AI_SETTINGS_KEY, defaultAiSettings, parseAiSettings } from "@/features/chat/aiSettings"
import { parseWorkspaceAppearance, WORKSPACE_APPEARANCE_KEY } from "./appearance"
import { MobileWorkspaceNav } from "./MobileWorkspaceNav"
import { WorkspaceSidebar } from "./WorkspaceSidebar"
import { WorkspaceDataProvider } from "./WorkspaceDataProvider"

interface ApplicationFrameProps { children: ReactNode; className?: string }

export function ApplicationFrame(props: ApplicationFrameProps) {
  return <WorkspaceDataProvider><WorkspaceFrame {...props} /></WorkspaceDataProvider>
}

/** The approved demo shell, with persistent settings and real Companion integration. */
function WorkspaceFrame({ children, className = "" }: ApplicationFrameProps) {
  const [dark, setDark] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [widths, setWidths] = useState({ left: 220, right: 340 })
  const [aiSettings, setAiSettings] = useState(defaultAiSettings)
  const searchRef = useRef<HTMLInputElement>(null)
  const assistantTriggerRef = useRef<HTMLButtonElement>(null)
  const assistantPanelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const sync = () => {
      const appearance = parseWorkspaceAppearance(localStorage.getItem(WORKSPACE_APPEARANCE_KEY))
      const resolved = appearance.theme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : appearance.theme === "dark"
      document.documentElement.dataset.theme = resolved ? "dark" : "light"
      document.documentElement.dataset.motion = appearance.motion ? "on" : "off"
      document.documentElement.style.setProperty("--accent-hue", String(appearance.accentHue))
      setDark(resolved)
      setAiSettings({ ...parseAiSettings(localStorage.getItem(AI_SETTINGS_KEY)), apiKey: sessionStorage.getItem(AI_API_KEY_SESSION_KEY) ?? "" })
    }
    sync()
    try {
      const saved = JSON.parse(localStorage.getItem("persona-panel-widths") ?? "null")
      if (saved) setWidths({ left: Math.max(168, Math.min(320, Number(saved.left) || 220)), right: Math.max(292, Math.min(440, Number(saved.right) || 340)) })
    } catch { /* Use the demo defaults when saved dimensions are invalid. */ }
    const media = matchMedia("(prefers-color-scheme: dark)")
    const events = ["persona-appearance-change", "persona-ai-settings-change", "storage", "focus"]
    media.addEventListener("change", sync)
    events.forEach(name => window.addEventListener(name, sync))
    const shortcuts = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); searchRef.current?.focus() }
    }
    window.addEventListener("keydown", shortcuts)
    return () => {
      media.removeEventListener("change", sync)
      events.forEach(name => window.removeEventListener(name, sync))
      window.removeEventListener("keydown", shortcuts)
    }
  }, [])
  useEffect(() => {
    if (!assistantOpen) return
    let focusFrame = requestAnimationFrame(() => {
      focusFrame = requestAnimationFrame(() => assistantPanelRef.current?.querySelector("textarea")?.focus())
    })
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAssistantOpen(false)
        requestAnimationFrame(() => assistantTriggerRef.current?.focus())
      }
      if (event.key === "Tab") {
        const controls = Array.from(assistantPanelRef.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), textarea') ?? []).filter(element => element.getClientRects().length > 0)
        const first = controls[0], last = controls[controls.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }
    }
    const desktop = matchMedia("(min-width: 901px)")
    const closeOnDesktop = () => { if (desktop.matches) setAssistantOpen(false) }
    window.addEventListener("keydown", closeOnEscape)
    desktop.addEventListener("change", closeOnDesktop)
    return () => {
      cancelAnimationFrame(focusFrame)
      window.removeEventListener("keydown", closeOnEscape)
      desktop.removeEventListener("change", closeOnDesktop)
    }
  }, [assistantOpen])
  function resize(side: "left" | "right", value: number) {
    setWidths(current => {
      const next = { ...current, [side]: Math.max(side === "left" ? 168 : 292, Math.min(side === "left" ? 320 : 440, value)) }
      localStorage.setItem("persona-panel-widths", JSON.stringify(next))
      return next
    })
  }
  function toggleTheme() {
    const appearance = parseWorkspaceAppearance(localStorage.getItem(WORKSPACE_APPEARANCE_KEY))
    localStorage.setItem(WORKSPACE_APPEARANCE_KEY, JSON.stringify({ ...appearance, theme: dark ? "light" : "dark" }))
    window.dispatchEvent(new Event("persona-appearance-change"))
  }
  const separator = (side: "left" | "right") => <div className={`resize-handle ${side}-handle`} role="separator" aria-label={side === "left" ? "调整左侧栏宽度" : "调整 AI 侧栏宽度"} aria-orientation="vertical" aria-valuemin={side === "left" ? 168 : 292} aria-valuemax={side === "left" ? 320 : 440} aria-valuenow={widths[side]} tabIndex={0}
    onKeyDown={event => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); resize(side, widths[side] + (event.key === "ArrowRight" ? 12 : -12) * (side === "left" ? 1 : -1)) } }}
    onPointerDown={event => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId) }}
    onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) { const bounds = event.currentTarget.parentElement!.getBoundingClientRect(); resize(side, side === "left" ? event.clientX - bounds.left : bounds.right - event.clientX) } }}
    onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }}><GripVertical size={16} /></div>
  return (
    <div className={`demo-shell theme-${dark ? "dark" : "light"} ${className}`} style={{ "--left-width": `${widths.left}px`, "--right-width": `${widths.right}px` } as CSSProperties}>
      <WorkspaceSidebar />
      {separator("left")}
      <section className="workspace-content" aria-label="工作区内容" inert={assistantOpen ? true : undefined}>
        <header className="topbar">
          <MobileWorkspaceNav compact />
          <form className="command-bar" action="/knowledge" method="get"><Search size={17} /><input ref={searchRef} name="q" aria-label="搜索知识库" placeholder="搜索知识库…" /><kbd><Command size={12} /> K</kbd></form>
          <div className="topbar-actions">
            <Link className="icon-button notification-button" href="/actions" aria-label="查看待办提醒"><Bell size={18} /></Link>
            <button className="icon-button" type="button" onClick={toggleTheme} aria-label={dark ? "切换白天模式" : "切换夜晚模式"}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
            <button ref={assistantTriggerRef} className="icon-button mobile-assistant-button" type="button" aria-label="打开 Companion" aria-expanded={assistantOpen} aria-controls="workspace-companion" onClick={() => setAssistantOpen(true)}><MessageCircle size={18} /></button>
            <Link href="/ai/settings" className="mini-avatar" aria-label="工作区设置">我</Link>
          </div>
        </header>
        <div className="workspace-scroll">{children}</div>
      </section>
      {separator("right")}
      <button className={`assistant-scrim ${assistantOpen ? "visible" : ""}`} type="button" aria-label="关闭 Companion" tabIndex={assistantOpen ? 0 : -1} onClick={() => setAssistantOpen(false)} />
      <div ref={assistantPanelRef} id="workspace-companion" role={assistantOpen ? "dialog" : undefined} aria-modal={assistantOpen ? true : undefined} aria-label={assistantOpen ? "Companion 助手" : undefined} className={`assistant-shell ${assistantOpen ? "mobile-open" : ""}`}>
        <ChatDock inline aiSettings={aiSettings} onClose={() => { setAssistantOpen(false); requestAnimationFrame(() => assistantTriggerRef.current?.focus()) }} />
      </div>
    </div>
  )
}
