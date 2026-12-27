"use client"

import {
  AppWindow,
  BrainCircuit,
  Laptop,
  LayoutPanelLeft,
  LoaderCircle,
  MessageSquare,
  Monitor,
  Moon,
  Palette,
  PlugZap,
  Power,
  PowerOff,
  RotateCcw,
  Sun,
  Unlink,
} from "lucide-react"
import Link from "next/link"
import { useEffect, useState } from "react"
import { defaultAiSettings } from "@/features/chat/aiSettings"
import {
  defaultWorkspaceAppearance,
  readWorkspaceAppearance,
  saveWorkspaceAppearance,
  WORKSPACE_APPEARANCE_CHANGE_EVENT,
  type WorkspaceAppearanceConfig,
  type WorkspaceHomeLayout,
  type WorkspaceTheme,
} from "@/features/workspace/appearance"
import { useDesktopSession } from "@/features/workspace/DesktopPairingGate"
import {
  desktopGetPreferences,
  desktopUpdatePreferences,
  type DesktopPreferences,
} from "@/shared/desktop/desktopBridge"
import { MobileDevicesPanel } from "./MobileDevicesPanel"
import { useAiConsole } from "./AiConsoleShell"

const themes: Array<{ value: WorkspaceTheme; label: string; icon: typeof Sun }> = [
  { value: "light", label: "明亮", icon: Sun },
  { value: "dark", label: "暗色", icon: Moon },
  { value: "system", label: "跟随系统", icon: Monitor },
]

const homeLayouts: Array<{ value: WorkspaceHomeLayout; label: string; icon: typeof LayoutPanelLeft }> = [
  { value: "today-center", label: "今日居中", icon: LayoutPanelLeft },
  { value: "agent-center", label: "Agent 居中", icon: MessageSquare },
]

export function AiSettingsPage({ embedded = false }: { embedded?: boolean }) {
  const { settings, setSettings, online, refreshHealth } = useAiConsole()
  const { isDesktop, session, unpairDesktop } = useDesktopSession()
  const runtimeExternallyManaged = process.env.NEXT_PUBLIC_PERSONA_RUNTIME_MODE === "external" || isDesktop
  const [appearance, setAppearance] = useState<WorkspaceAppearanceConfig>(defaultWorkspaceAppearance)
  const [runtimeAction, setRuntimeAction] = useState<"start" | "stop" | null>(null)
  const [runtimeMessage, setRuntimeMessage] = useState("")
  const [runtimeError, setRuntimeError] = useState(false)
  const [confirmUnpairOpen, setConfirmUnpairOpen] = useState(false)
  const [unpairing, setUnpairing] = useState(false)
  const [unpairError, setUnpairError] = useState("")
  const [desktopPrefs, setDesktopPrefs] = useState<DesktopPreferences | null>(null)
  const [desktopPrefsLoaded, setDesktopPrefsLoaded] = useState(false)
  const [traySaving, setTraySaving] = useState(false)
  const [trayFeedback, setTrayFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  useEffect(() => {
    if (!isDesktop) return
    let active = true
    void desktopGetPreferences()
      .then((prefs) => {
        if (!active) return
        setDesktopPrefs(prefs)
      })
      .finally(() => {
        if (active) setDesktopPrefsLoaded(true)
      })
    return () => {
      active = false
    }
  }, [isDesktop])

  async function handleToggleCloseToTray(nextValue: boolean) {
    if (traySaving || !desktopPrefs) return
    const previous = desktopPrefs
    setDesktopPrefs({ ...previous, closeToTray: nextValue })
    setTraySaving(true)
    setTrayFeedback(null)
    try {
      const updated = await desktopUpdatePreferences({ closeToTray: nextValue })
      if (!updated) {
        setDesktopPrefs(previous)
        setTrayFeedback({ tone: "error", text: "当前桌面客户端暂不支持保存托盘设置，请更新桌面客户端。" })
        return
      }
      setDesktopPrefs(updated)
      setTrayFeedback({
        tone: "ok",
        text: updated.closeToTray
          ? "已开启：关闭主窗口时将最小化到系统托盘继续运行。"
          : "已关闭：点击窗口关闭按钮将直接退出应用。",
      })
    } finally {
      setTraySaving(false)
    }
  }

  useEffect(() => {
    const syncAppearance = () => {
      const next = readWorkspaceAppearance()
      setAppearance((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
    }
    syncAppearance()
    window.addEventListener(WORKSPACE_APPEARANCE_CHANGE_EVENT, syncAppearance)
    window.addEventListener("storage", syncAppearance)
    return () => {
      window.removeEventListener(WORKSPACE_APPEARANCE_CHANGE_EVENT, syncAppearance)
      window.removeEventListener("storage", syncAppearance)
    }
  }, [])

  function updateAppearance(next: WorkspaceAppearanceConfig) {
    const saved = saveWorkspaceAppearance(next)
    setAppearance(saved)
    const root = document.documentElement
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)")
    const resolved = saved.theme === "system" ? (systemDark.matches ? "dark" : "light") : saved.theme
    root.dataset.theme = resolved
    root.dataset.motion = saved.motion ? "on" : "off"
    root.dataset.homeLayout = saved.homeLayout
    root.style.setProperty("--accent-hue", String(saved.accentHue))
  }

  function resetAiBehavior() {
    setSettings({
      ...settings,
      temperature: defaultAiSettings.temperature,
      topP: defaultAiSettings.topP,
      maxTokens: defaultAiSettings.maxTokens,
      historyLimit: defaultAiSettings.historyLimit,
      memoryEnabled: defaultAiSettings.memoryEnabled,
      backgroundAnalysis: defaultAiSettings.backgroundAnalysis,
      instructions: defaultAiSettings.instructions,
    })
  }

  async function startPersonaApi() {
    if (runtimeAction || online) return
    setRuntimeAction("start")
    setRuntimeMessage("")
    setRuntimeError(false)
    try {
      const response = await fetch("/api/persona/runtime", { method: "POST" })
      const result = await response.json() as { online?: boolean; started?: boolean; error?: string }
      if (!response.ok || !result.online) throw new Error(result.error || "Persona API 启动失败。")
      await refreshHealth()
      setRuntimeMessage(result.started ? "Persona API 已启动。" : "Persona API 已在运行。")
    } catch (error) {
      setRuntimeError(true)
      setRuntimeMessage(error instanceof Error ? error.message : "Persona API 启动失败。")
    } finally {
      setRuntimeAction(null)
    }
  }

  async function stopPersonaApi() {
    if (runtimeAction || !online) return
    setRuntimeAction("stop")
    setRuntimeMessage("")
    setRuntimeError(false)
    try {
      const response = await fetch("/api/persona/runtime", { method: "DELETE" })
      const result = await response.json() as { online?: boolean; stopped?: boolean; error?: string }
      if (!response.ok || result.online) throw new Error(result.error || "Persona API 停止失败。")
      await refreshHealth()
      setRuntimeMessage(result.stopped ? "Persona API 已停止。" : "Persona API 当前未运行。")
    } catch (error) {
      setRuntimeError(true)
      setRuntimeMessage(error instanceof Error ? error.message : "Persona API 停止失败。")
    } finally {
      setRuntimeAction(null)
    }
  }

  async function handleConfirmUnpair() {
    if (unpairing) return
    setUnpairing(true)
    setUnpairError("")
    try {
      await unpairDesktop()
    } catch (error) {
      setUnpairError(error instanceof Error && error.message ? error.message : "解除配对失败，请重试")
      setUnpairing(false)
    }
  }

  return (
    <div className="ai-page ai-settings-page">
      {!embedded ? (
        <header className="ai-page-header ai-page-header-compact">
          <h1>外观与服务</h1>
          <Link className="ai-secondary-button" href="/ai/models"><PlugZap size={13} />模型连接</Link>
        </header>
      ) : null}

      <section className="ai-settings-panel ai-runtime-control">
        <header><Power size={15} /><div><strong>{runtimeExternallyManaged ? "Persona API" : "本地 Persona API"}</strong></div></header>
        <div className="ai-runtime-control-row">
          <span className={`ai-runtime-state ${online ? "online" : "offline"}`}><i />{online ? "运行中" : "未运行"}</span>
          {runtimeExternallyManaged
            ? <span className="ai-runtime-managed">{isDesktop ? "桌面端代理连接" : "NAS 托管"}</span>
            : <button className={online ? "ai-danger-button" : "ai-primary-button"} type="button" disabled={runtimeAction !== null} onClick={() => void (online ? stopPersonaApi() : startPersonaApi())}>
                {runtimeAction ? <LoaderCircle className="spinning" size={16} /> : online ? <PowerOff size={16} /> : <Power size={16} />}
                {runtimeAction === "start" ? "启动中" : runtimeAction === "stop" ? "停止中" : online ? "停止 Persona API" : "启动 Persona API"}
              </button>}
        </div>
        {runtimeMessage ? <p className={`ai-runtime-message ${runtimeError ? "error" : "success"}`} role="status">{runtimeMessage}</p> : null}
      </section>

      {isDesktop ? (
        <div className="ai-settings-page-grid desktop-settings-top-grid">
          <section className="ai-settings-panel desktop-connection-panel" aria-label="本机连接信息">
            <header>
              <Laptop size={15} aria-hidden="true" />
              <div><strong>本机连接</strong></div>
            </header>
            <div className="desktop-connection-rows">
              <div className="desktop-connection-row">
                <span>设备名</span>
                <strong>{session?.deviceName || "Windows Desktop"}</strong>
              </div>
              <div className="desktop-connection-row">
                <span>服务端地址</span>
                <code>{session?.apiBaseUrl || "未连接"}</code>
              </div>
            </div>
            {unpairError ? <p className="ai-runtime-message error" role="alert">{unpairError}</p> : null}
            <div className="desktop-connection-actions">
              {confirmUnpairOpen ? (
                <div className="desktop-unpair-confirm" role="group" aria-label="确认解除本机配对">
                  <span>确认解除本机配对？</span>
                  <button
                    type="button"
                    className="ai-danger-button"
                    disabled={unpairing}
                    onClick={() => void handleConfirmUnpair()}
                  >
                    {unpairing ? <LoaderCircle className="spinning" size={13} aria-hidden="true" /> : <Unlink size={13} aria-hidden="true" />}
                    <span>{unpairing ? "解除中…" : "确认解除"}</span>
                  </button>
                  <button
                    type="button"
                    className="ai-secondary-button"
                    disabled={unpairing}
                    onClick={() => {
                      setConfirmUnpairOpen(false)
                      setUnpairError("")
                    }}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="ai-danger-button"
                  onClick={() => {
                    setUnpairError("")
                    setConfirmUnpairOpen(true)
                  }}
                >
                  <Unlink size={13} aria-hidden="true" />
                  <span>解除本机配对</span>
                </button>
              )}
            </div>
          </section>

          <section
            className="ai-settings-panel desktop-tray-panel"
            aria-label="桌面端托盘与窗口行为"
            data-desktop-tray-panel="true"
          >
            <header>
              <AppWindow size={15} aria-hidden="true" />
              <div><strong>桌面端窗口与托盘</strong></div>
            </header>
            {!desktopPrefsLoaded ? (
              <p className="desktop-tray-note" role="status">正在读取桌面端偏好…</p>
            ) : !desktopPrefs ? (
              <p className="desktop-tray-note" role="status">
                当前桌面客户端暂未启用系统托盘控制，请更新至新版 Windows 客户端。
              </p>
            ) : (
              <>
                <SettingSwitch
                  label="关闭窗口时最小化到系统托盘"
                  checked={desktopPrefs.closeToTray}
                  disabled={traySaving}
                  onChange={(checked) => void handleToggleCloseToTray(checked)}
                />
                <p className="desktop-tray-note">
                  开启后点击右上角关闭按钮会隐藏至托盘驻留后台，持续响应全局唤起快捷键与提醒；右键托盘图标可随时彻底退出。
                </p>
                {trayFeedback ? (
                  <p
                    className={`ai-runtime-message ${trayFeedback.tone === "error" ? "error" : "success"}`}
                    role={trayFeedback.tone === "error" ? "alert" : "status"}
                    data-desktop-tray-feedback="true"
                  >
                    {trayFeedback.text}
                  </p>
                ) : null}
              </>
            )}
          </section>
        </div>
      ) : (
        online && <MobileDevicesPanel />
      )}

      <div className="ai-settings-page-grid">
        <section className="ai-settings-panel">
          <header><Palette size={15} /><div><strong>外观</strong></div></header>
          <div className="ai-theme-segments" role="group" aria-label="界面主题">
            {themes.map(({ value, label, icon: Icon }) => (
              <button key={value} type="button" className={appearance.theme === value ? "active" : ""} onClick={() => updateAppearance({ ...appearance, theme: value })}>
                <Icon size={15} /><span>{label}</span>
              </button>
            ))}
          </div>
          <div className="ai-setting-group">
            <span className="ai-setting-label">首页布局</span>
            <div className="ai-layout-segments" role="group" aria-label="首页布局">
              {homeLayouts.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={appearance.homeLayout === value}
                  data-home-layout-option={value}
                  className={appearance.homeLayout === value ? "active" : ""}
                  onClick={() => updateAppearance({ ...appearance, homeLayout: value })}
                >
                  <Icon size={14} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
          <label className="ai-setting-range">
            <span><b>强调色微调</b><output>{appearance.accentHue}</output></span>
            <input type="range" min="250" max="270" value={appearance.accentHue} onChange={(event) => updateAppearance({ ...appearance, accentHue: Number(event.target.value) })} />
          </label>
          <SettingSwitch label="界面动效" checked={appearance.motion} onChange={(motion) => updateAppearance({ ...appearance, motion })} />
          <button
            className="ai-secondary-button ai-settings-reset"
            type="button"
            title="重置主题、分栏宽度、左栏分组顺序、对话/项目置顶排序及今日卡片排布与折叠态"
            onClick={() => updateAppearance(defaultWorkspaceAppearance)}
          >
            <RotateCcw size={13} />恢复外观默认（含分栏与卡片排序）
          </button>
        </section>

        <section className="ai-settings-panel">
          <header><BrainCircuit size={15} /><div><strong>AI 默认行为</strong></div></header>
          <label className="ai-setting-range">
            <span><b>最近对话</b><output>{settings.historyLimit} 条</output></span>
            <input type="range" min="0" max="10" step="1" value={settings.historyLimit} onChange={(event) => setSettings({ ...settings, historyLimit: Number(event.target.value) })} />
          </label>
          <label className="ai-setting-range">
            <span><b>最长回复</b><output>{settings.maxTokens} tokens</output></span>
            <input type="range" min="128" max="4096" step="128" value={settings.maxTokens} onChange={(event) => setSettings({ ...settings, maxTokens: Number(event.target.value) })} />
          </label>
          <SettingSwitch label="使用长期记忆" checked={settings.memoryEnabled} onChange={(memoryEnabled) => setSettings({ ...settings, memoryEnabled })} />
          <SettingSwitch label="后台分析与记忆更新" checked={settings.backgroundAnalysis} onChange={(backgroundAnalysis) => setSettings({ ...settings, backgroundAnalysis })} />
          <button className="ai-secondary-button ai-settings-reset" type="button" onClick={resetAiBehavior}><RotateCcw size={13} />恢复 AI 默认</button>
        </section>
      </div>

      <section className="ai-settings-panel ai-settings-instructions">
        <header><BrainCircuit size={15} /><div><strong>补充指令</strong></div></header>
        <textarea rows={4} maxLength={1000} value={settings.instructions} placeholder="例如：回答简洁，优先给出下一步行动。" onChange={(event) => setSettings({ ...settings, instructions: event.target.value })} />
        <small>{settings.instructions.length}/1000</small>
      </section>
    </div>
  )
}

function SettingSwitch({
  label,
  checked,
  disabled = false,
  onChange,
}: {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <div className={`ai-setting-switch${disabled ? " is-disabled" : ""}`}>
      <b>{label}</b>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        disabled={disabled}
        className={checked ? "on" : ""}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </div>
  )
}
