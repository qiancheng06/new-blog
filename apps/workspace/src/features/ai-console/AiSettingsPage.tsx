"use client"

import {
  AppWindow,
  Bell,
  BellOff,
  BrainCircuit,
  Laptop,
  LayoutPanelLeft,
  LoaderCircle,
  MessageSquare,
  Monitor,
  Moon,
  MoonStar,
  Palette,
  PlugZap,
  Power,
  PowerOff,
  RotateCcw,
  Sun,
  Unlink,
  Volume2,
} from "lucide-react"
import Link from "next/link"
import { useEffect, useState } from "react"
import { defaultAiSettings } from "@/features/chat/aiSettings"
import {
  computeMuteUntilIso,
  DEFAULT_REMINDER_PREFERENCES,
  fetchReminders,
  formatReminderClockTime,
  isReminderMuted,
  REMINDERS_CHANGED_EVENT,
  updateReminderPreferences,
  type ReminderPreferences,
  type ReminderPreferencesPatch,
} from "@/features/reminders/remindersApi"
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
import { useLifeShortcut } from "@/features/life/LifeTodos"
import { WeatherSettings } from "@/features/life/weather"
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

const REMINDER_LEAD_OPTIONS = [0, 5, 10, 15, 30, 60] as const

export function AiSettingsPage({ embedded = false }: { embedded?: boolean }) {
  const { settings, setSettings, online, refreshHealth } = useAiConsole()
  const { isDesktop, session, unpairDesktop } = useDesktopSession()
  const lifeShortcut = useLifeShortcut()
  const videoShortcut = useLifeShortcut("video")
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

  const [reminderPrefs, setReminderPrefs] = useState<ReminderPreferences>(DEFAULT_REMINDER_PREFERENCES)
  const [reminderLoaded, setReminderLoaded] = useState(false)
  const [reminderDegraded, setReminderDegraded] = useState(false)
  const [reminderMuted, setReminderMuted] = useState(false)
  const [reminderSaving, setReminderSaving] = useState(false)
  const [reminderFeedback, setReminderFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  useEffect(() => {
    let active = true
    const loadReminderPrefs = () => {
      void fetchReminders(48)
        .then((feed) => {
          if (!active) return
          setReminderPrefs(feed.preferences)
          setReminderDegraded(feed.degraded)
          setReminderMuted(feed.muted)
        })
        .finally(() => {
          if (active) setReminderLoaded(true)
        })
    }
    loadReminderPrefs()
    window.addEventListener(REMINDERS_CHANGED_EVENT, loadReminderPrefs)
    return () => {
      active = false
      window.removeEventListener(REMINDERS_CHANGED_EVENT, loadReminderPrefs)
    }
  }, [])

  async function saveReminderPatch(patch: ReminderPreferencesPatch, okText: string) {
    if (reminderSaving || reminderDegraded) return
    const previous = reminderPrefs
    const optimistic: ReminderPreferences = { ...previous, ...patch }
    setReminderPrefs(optimistic)
    setReminderMuted(isReminderMuted(undefined, optimistic.mutedUntil))
    setReminderSaving(true)
    setReminderFeedback(null)
    try {
      const updated = await updateReminderPreferences(patch)
      if (!updated) {
        setReminderPrefs(previous)
        setReminderDegraded(true)
        setReminderFeedback({ tone: "error", text: "当前服务端暂未启用智能提醒偏好接口。" })
        return
      }
      setReminderPrefs(updated)
      setReminderMuted(isReminderMuted(undefined, updated.mutedUntil))
      setReminderFeedback({ tone: "ok", text: okText })
    } catch {
      setReminderPrefs(previous)
      setReminderMuted(isReminderMuted(undefined, previous.mutedUntil))
      setReminderFeedback({ tone: "error", text: "提醒偏好保存失败，请确认 Persona API 在线。" })
    } finally {
      setReminderSaving(false)
    }
  }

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
    } catch (error) {
      setDesktopPrefs(previous)
      const message =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : typeof error === "string" && error.trim()
            ? error.trim()
            : "保存托盘设置失败，请稍后重试。"
      setTrayFeedback({ tone: "error", text: message })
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

      <section
        className="ai-settings-panel reminder-preferences-panel"
        aria-label="智能提醒偏好"
        data-reminder-preferences-panel="true"
      >
        <header className="reminder-prefs-header">
          <div className="reminder-prefs-title">
            <Bell size={15} aria-hidden="true" />
            <div>
              <strong>智能提醒偏好</strong>
              <span>控制顶栏铃铛、系统通知与免打扰时段，修改即时同步提醒中心</span>
            </div>
          </div>
          {!reminderDegraded && reminderLoaded ? (
            <div className="reminder-prefs-master">
              <span>总开关</span>
              <button
                type="button"
                role="switch"
                aria-label="启用智能提醒"
                aria-checked={reminderPrefs.enabled}
                disabled={reminderSaving}
                className={reminderPrefs.enabled ? "on" : ""}
                onClick={() =>
                  void saveReminderPatch(
                    { enabled: !reminderPrefs.enabled },
                    !reminderPrefs.enabled ? "已开启智能提醒。" : "已暂停全部智能提醒。",
                  )
                }
              >
                <span />
              </button>
            </div>
          ) : null}
        </header>

        {!reminderLoaded ? (
          <p className="desktop-tray-note" role="status">正在加载智能提醒偏好…</p>
        ) : reminderDegraded ? (
          <p className="desktop-tray-note" role="status" data-reminder-prefs-degraded="true">
            当前服务端暂未启用智能提醒接口（404 兼容降级），升级后端后即可在此精细控制各来源提醒。
          </p>
        ) : (
          <>
            <div className="reminder-prefs-dnd-bar">
              <div className="reminder-prefs-dnd-status">
                {reminderMuted ? <BellOff size={13} aria-hidden="true" /> : <Volume2 size={13} aria-hidden="true" />}
                <span>
                  {reminderMuted
                    ? reminderPrefs.mutedUntil
                      ? `免打扰中 · 至 ${formatReminderClockTime(reminderPrefs.mutedUntil)}`
                      : "免打扰中"
                    : reminderPrefs.enabled
                      ? "提醒正常推送中"
                      : "智能提醒总开关已关闭"}
                </span>
              </div>
              <div className="reminder-prefs-dnd-actions" role="group" aria-label="免打扰快捷切换">
                <button
                  type="button"
                  className="system-mini-btn"
                  disabled={reminderSaving}
                  onClick={() =>
                    void saveReminderPatch(
                      { mutedUntil: computeMuteUntilIso("1h") },
                      "已开启 1 小时免打扰。",
                    )
                  }
                >
                  <BellOff size={11} aria-hidden="true" />
                  <span>免打扰 1 小时</span>
                </button>
                <button
                  type="button"
                  className="system-mini-btn"
                  disabled={reminderSaving}
                  onClick={() =>
                    void saveReminderPatch(
                      { mutedUntil: computeMuteUntilIso("tonight") },
                      "已开启今晚免打扰（至次日 08:00）。",
                    )
                  }
                >
                  <MoonStar size={11} aria-hidden="true" />
                  <span>今晚免打扰</span>
                </button>
                <button
                  type="button"
                  className={`system-mini-btn${reminderMuted ? " primary" : ""}`}
                  disabled={reminderSaving || !reminderMuted}
                  onClick={() =>
                    void saveReminderPatch({ mutedUntil: null }, "已取消免打扰。")
                  }
                >
                  <Volume2 size={11} aria-hidden="true" />
                  <span>取消免打扰</span>
                </button>
              </div>
            </div>

            <div className={`reminder-prefs-grid${!reminderPrefs.enabled ? " is-paused" : ""}`}>
              <div className="reminder-pref-row" data-reminder-pref="calendar">
                <div className="reminder-pref-info">
                  <strong>日程提醒</strong>
                  <small>按日历事件单独设置的提前量或指定时刻触发</small>
                </div>
                <div className="reminder-pref-controls">
                  <InlineToggle
                    label="日程提醒"
                    checked={reminderPrefs.calendarEnabled}
                    disabled={reminderSaving || !reminderPrefs.enabled}
                    onChange={(calendarEnabled) =>
                      void saveReminderPatch({ calendarEnabled }, "已更新日程提醒开关。")
                    }
                  />
                </div>
              </div>

              <div className="reminder-pref-row" data-reminder-pref="todo">
                <div className="reminder-pref-info">
                  <strong>待办到期提醒</strong>
                  <small>到期当日在指定时刻汇总提醒未完成待办</small>
                </div>
                <div className="reminder-pref-controls">
                  <input
                    type="time"
                    className="reminder-pref-input"
                    aria-label="待办到期提醒时刻"
                    value={reminderPrefs.todoReminderTime}
                    disabled={reminderSaving || !reminderPrefs.enabled || !reminderPrefs.todoEnabled}
                    onChange={(event) => {
                      const nextTime = event.target.value
                      if (nextTime) {
                        void saveReminderPatch({ todoReminderTime: nextTime }, `待办提醒时刻已更新为 ${nextTime}。`)
                      }
                    }}
                  />
                  <InlineToggle
                    label="待办到期提醒"
                    checked={reminderPrefs.todoEnabled}
                    disabled={reminderSaving || !reminderPrefs.enabled}
                    onChange={(todoEnabled) =>
                      void saveReminderPatch({ todoEnabled }, "已更新待办到期提醒开关。")
                    }
                  />
                </div>
              </div>

              <div className="reminder-pref-row" data-reminder-pref="study_block">
                <div className="reminder-pref-info">
                  <strong>考研学习块提醒</strong>
                  <small>学习块开始前按提前分钟数准时提醒</small>
                </div>
                <div className="reminder-pref-controls">
                  <select
                    className="reminder-pref-select"
                    aria-label="考研学习块提前提醒分钟数"
                    value={String(reminderPrefs.studyBlockLeadMinutes)}
                    disabled={reminderSaving || !reminderPrefs.enabled || !reminderPrefs.studyBlockEnabled}
                    onChange={(event) => {
                      const mins = Number(event.target.value)
                      void saveReminderPatch(
                        { studyBlockLeadMinutes: mins },
                        mins === 0 ? "考研学习块已设为准时提醒。" : `考研学习块已设为提前 ${mins} 分钟提醒。`,
                      )
                    }}
                  >
                    {REMINDER_LEAD_OPTIONS.map((mins) => (
                      <option key={mins} value={mins}>
                        {mins === 0 ? "准时" : `提前 ${mins} 分钟`}
                      </option>
                    ))}
                  </select>
                  <InlineToggle
                    label="考研学习块提醒"
                    checked={reminderPrefs.studyBlockEnabled}
                    disabled={reminderSaving || !reminderPrefs.enabled}
                    onChange={(studyBlockEnabled) =>
                      void saveReminderPatch({ studyBlockEnabled }, "已更新考研学习块提醒开关。")
                    }
                  />
                </div>
              </div>

              <div className="reminder-pref-row" data-reminder-pref="timetable">
                <div className="reminder-pref-info">
                  <strong>课表提醒</strong>
                  <small>上课前按提前量发送课表与教室提示</small>
                </div>
                <div className="reminder-pref-controls">
                  <select
                    className="reminder-pref-select"
                    aria-label="课表提前提醒分钟数"
                    value={String(reminderPrefs.timetableLeadMinutes)}
                    disabled={reminderSaving || !reminderPrefs.enabled || !reminderPrefs.timetableEnabled}
                    onChange={(event) => {
                      const mins = Number(event.target.value)
                      void saveReminderPatch(
                        { timetableLeadMinutes: mins },
                        mins === 0 ? "课表提醒已设为准时提醒。" : `课表提醒已设为提前 ${mins} 分钟。`,
                      )
                    }}
                  >
                    {REMINDER_LEAD_OPTIONS.map((mins) => (
                      <option key={mins} value={mins}>
                        {mins === 0 ? "准时" : `提前 ${mins} 分钟`}
                      </option>
                    ))}
                  </select>
                  <InlineToggle
                    label="课表提醒"
                    checked={reminderPrefs.timetableEnabled}
                    disabled={reminderSaving || !reminderPrefs.enabled}
                    onChange={(timetableEnabled) =>
                      void saveReminderPatch({ timetableEnabled }, "已更新课表提醒开关。")
                    }
                  />
                </div>
              </div>

              <div className="reminder-pref-row" data-reminder-pref="vocab_checkin">
                <div className="reminder-pref-info">
                  <strong>墨墨晚间未打卡提醒</strong>
                  <small>当日尚未达标背词目标时在晚间提醒</small>
                </div>
                <div className="reminder-pref-controls">
                  <input
                    type="time"
                    className="reminder-pref-input"
                    aria-label="墨墨晚间未打卡提醒时刻"
                    value={reminderPrefs.vocabCheckinTime}
                    disabled={reminderSaving || !reminderPrefs.enabled || !reminderPrefs.vocabCheckinEnabled}
                    onChange={(event) => {
                      const nextTime = event.target.value
                      if (nextTime) {
                        void saveReminderPatch({ vocabCheckinTime: nextTime }, `墨墨未打卡提醒时刻已更新为 ${nextTime}。`)
                      }
                    }}
                  />
                  <InlineToggle
                    label="墨墨晚间未打卡提醒"
                    checked={reminderPrefs.vocabCheckinEnabled}
                    disabled={reminderSaving || !reminderPrefs.enabled}
                    onChange={(vocabCheckinEnabled) =>
                      void saveReminderPatch({ vocabCheckinEnabled }, "已更新墨墨晚间提醒开关。")
                    }
                  />
                </div>
              </div>

              <div className="reminder-pref-row" data-reminder-pref="sleep_cutoff">
                <div className="reminder-pref-info">
                  <strong>01:00 停笔提醒</strong>
                  <small>夜间 01:00 提醒结束当日学习并保证作息</small>
                </div>
                <div className="reminder-pref-controls">
                  <InlineToggle
                    label="01:00 停笔提醒"
                    checked={reminderPrefs.sleepCutoffEnabled}
                    disabled={reminderSaving || !reminderPrefs.enabled}
                    onChange={(sleepCutoffEnabled) =>
                      void saveReminderPatch({ sleepCutoffEnabled }, "已更新 01:00 停笔提醒开关。")
                    }
                  />
                </div>
              </div>

              <div className="reminder-pref-row" data-reminder-pref="orca_needs_you">
                <div className="reminder-pref-info">
                  <strong>Orca Needs you 提醒</strong>
                  <small>协作代理等待你的决策或审批时立即提醒</small>
                </div>
                <div className="reminder-pref-controls">
                  <InlineToggle
                    label="Orca Needs you 提醒"
                    checked={reminderPrefs.orcaNeedsYouEnabled}
                    disabled={reminderSaving || !reminderPrefs.enabled}
                    onChange={(orcaNeedsYouEnabled) =>
                      void saveReminderPatch({ orcaNeedsYouEnabled }, "已更新 Orca Needs you 提醒开关。")
                    }
                  />
                </div>
              </div>
            </div>

            {reminderFeedback ? (
              <p
                className={`ai-runtime-message ${reminderFeedback.tone === "error" ? "error" : "success"}`}
                role={reminderFeedback.tone === "error" ? "alert" : "status"}
                data-reminder-prefs-feedback="true"
              >
                {reminderFeedback.text}
              </p>
            ) : null}
          </>
        )}
      </section>

      {isDesktop && (
        <section className="ai-settings-panel" aria-label="生活待办设置">
          <div className="reminder-pref-row">
            <div className="reminder-pref-info">
              <strong>今日快捷添加生活待办</strong>
              <small>仅本机显示「＋生活」。已确认的事项沿用待办提醒和免打扰，关闭入口不影响已有待办。</small>
              {lifeShortcut.error && <small role="alert">本机设置无法保存，请检查存储权限。</small>}
            </div>
            <InlineToggle label="今日快捷添加生活待办" checked={lifeShortcut.enabled} onChange={lifeShortcut.update} />
          </div>
          <div className="reminder-pref-row">
            <div className="reminder-pref-info">
              <strong>今日快捷添加待看视频</strong>
              <small>手动粘贴 B站或抖音地址。确认后同步名称、规范链接、用途和提醒时间。有已保存视频时保留入口。</small>
              {videoShortcut.error && <small role="alert">本机设置无法保存，请检查存储权限。</small>}
            </div>
            <InlineToggle label="今日快捷添加待看视频" checked={videoShortcut.enabled} onChange={videoShortcut.update} />
          </div>
          <p className="desktop-tray-note">晚间复盘可打开本机账单和微信读书。共用电脑或解除配对前，请先在本机账单内清除记录，并在微信读书内停用授权。</p>
        </section>
      )}
      {isDesktop && session?.paired && <WeatherSettings key={session.deviceId} />}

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

function InlineToggle({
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
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      className={`reminder-inline-switch${checked ? " on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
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
