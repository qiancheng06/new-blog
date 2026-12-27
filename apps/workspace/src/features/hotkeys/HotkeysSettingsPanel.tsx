"use client"

import { useEffect, useMemo, useState } from "react"
import {
  AlertTriangle,
  CheckCircle2,
  Keyboard,
  Laptop,
  LoaderCircle,
  PowerOff,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react"
import {
  DEFAULT_DESKTOP_SUMMON_HOTKEY,
  desktopGetPreferences,
  desktopUpdatePreferences,
  isDesktopBundle,
  isDesktopBundleBuild,
  type DesktopHotkeyStatus,
  type DesktopPreferences,
} from "@/shared/desktop/desktopBridge"
import {
  clearCommandHotkey,
  detectHotkeyPlatform,
  extractHotkeyComboFromEvent,
  filterHotkeyCommands,
  findHotkeyConflicts,
  formatHotkeyDisplay,
  formatHotkeyTokens,
  getConflictsForCommand,
  getEffectiveHotkeys,
  getHotkeyCommand,
  HOTKEY_COMMANDS,
  isCommandCustomized,
  isHotkeyComposingEvent,
  isRecordableHotkeyCombo,
  overrideCommandHotkeyResolvingConflicts,
  readHotkeyOverrides,
  resetAllHotkeys,
  resetCommandHotkey,
  saveHotkeyOverrides,
  setCommandHotkey,
  setHotkeyRecordingActive,
  WORKSPACE_HOTKEYS_CHANGE_EVENT,
  type HotkeyCommandId,
  type HotkeyOverrides,
  type HotkeyPlatform,
} from "./hotkeys"

type HotkeyFilterMode = "all" | "customized" | "conflicts"

function toDesktopGlobalHotkeyCombo(combo: string, platform: HotkeyPlatform): string {
  return combo
    .split("+")
    .map((part) => {
      if (part === "Mod") return platform === "mac" ? "Cmd" : "Ctrl"
      return part
    })
    .join("+")
}

function formatDesktopHotkeyStatusBadge(
  status: DesktopHotkeyStatus,
  platform: HotkeyPlatform,
): { tone: "ok" | "warn" | "error" | "unknown"; label: string } {
  switch (status.state) {
    case "active":
      return { tone: "ok", label: "已生效" }
    case "fallback": {
      const effective = status.registeredHotkey || status.fallbackHotkey
      const display = effective ? formatHotkeyDisplay(effective, platform, "+") : ""
      return {
        tone: "warn",
        label: display ? `已自动回退至 ${display}` : "已自动回退",
      }
    }
    case "conflict":
      return { tone: "error", label: "已被其他程序占用" }
    case "disabled":
      return { tone: "unknown", label: "已禁用" }
    default:
      return { tone: "unknown", label: "未检测" }
  }
}

export function HotkeysSettingsPanel() {
  const [platform, setPlatform] = useState<HotkeyPlatform>("windows")
  const [overrides, setOverrides] = useState<HotkeyOverrides>({})
  const [query, setQuery] = useState("")
  const [filterMode, setFilterMode] = useState<HotkeyFilterMode>("all")
  const [recordingId, setRecordingId] = useState<HotkeyCommandId | null>(null)
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null)
  const [confirmResetAll, setConfirmResetAll] = useState(false)

  // Desktop system-level global summon hotkey state (Windows Tauri bundle only)
  const [desktopMode, setDesktopMode] = useState(() => isDesktopBundleBuild())
  const [desktopPrefs, setDesktopPrefs] = useState<DesktopPreferences | null>(null)
  const [desktopLoading, setDesktopLoading] = useState(false)
  const [desktopSaving, setDesktopSaving] = useState(false)
  const [desktopRecording, setDesktopRecording] = useState(false)
  const [desktopNotice, setDesktopNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  useEffect(() => {
    setPlatform(detectHotkeyPlatform())
    const sync = () => {
      setOverrides(readHotkeyOverrides())
    }
    sync()
    window.addEventListener(WORKSPACE_HOTKEYS_CHANGE_EVENT, sync)
    window.addEventListener("storage", sync)
    return () => {
      window.removeEventListener(WORKSPACE_HOTKEYS_CHANGE_EVENT, sync)
      window.removeEventListener("storage", sync)
    }
  }, [])

  useEffect(() => {
    const detected = isDesktopBundle()
    setDesktopMode(detected)
    if (!detected) return
    let active = true
    setDesktopLoading(true)
    void desktopGetPreferences()
      .then((prefs) => {
        if (!active) return
        setDesktopPrefs(prefs)
      })
      .finally(() => {
        if (active) setDesktopLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function saveDesktopGlobalHotkey(nextHotkey: string | null, okText: string) {
    if (desktopSaving) return
    setDesktopSaving(true)
    setDesktopNotice(null)
    try {
      const updated = await desktopUpdatePreferences({ globalSummonHotkey: nextHotkey })
      if (!updated) {
        setDesktopNotice({ tone: "error", text: "当前桌面壳暂不支持保存全局快捷键，请更新桌面客户端。" })
        return
      }
      setDesktopPrefs(updated)
      if (updated.hotkeyStatus.state === "conflict") {
        setDesktopNotice({
          tone: "error",
          text: updated.hotkeyStatus.message || "该系统快捷键已被其他程序占用，请尝试更换其他组合键。",
        })
      } else if (updated.hotkeyStatus.state === "fallback") {
        const fallbackDisplay = formatHotkeyDisplay(
          updated.hotkeyStatus.registeredHotkey || updated.hotkeyStatus.fallbackHotkey,
          platform,
          "+",
        )
        setDesktopNotice({
          tone: "ok",
          text: updated.hotkeyStatus.message || `原快捷键已被占用，已自动回退至 ${fallbackDisplay || "备选组合键"}。`,
        })
      } else {
        setDesktopNotice({ tone: "ok", text: okText })
      }
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : typeof error === "string" && error.trim()
            ? error.trim()
            : "保存系统全局快捷键失败，请更换组合键后重试。"
      setDesktopNotice({ tone: "error", text: message })
    } finally {
      setDesktopSaving(false)
    }
  }

  // Record system-level desktop summon hotkey.
  useEffect(() => {
    if (!desktopRecording) return
    setHotkeyRecordingActive(true)
    const onKeyDown = (event: KeyboardEvent) => {
      if (isHotkeyComposingEvent(event)) return
      event.preventDefault()
      event.stopPropagation()

      if (event.key === "Escape") {
        setDesktopRecording(false)
        setDesktopNotice({ tone: "ok", text: "已取消系统全局快捷键录制。" })
        return
      }

      const combo = extractHotkeyComboFromEvent(event, platform)
      if (!combo) return

      if (!isRecordableHotkeyCombo(combo)) {
        setDesktopNotice({
          tone: "error",
          text: `「${formatHotkeyDisplay(combo, platform)}」缺少修饰键，请使用 Ctrl/Alt + 按键或 F1–F12。`,
        })
        return
      }

      const desktopCombo = toDesktopGlobalHotkeyCombo(combo, platform)
      setDesktopRecording(false)
      void saveDesktopGlobalHotkey(
        desktopCombo,
        `已将全局唤起快捷键更新为 ${formatHotkeyDisplay(desktopCombo, platform, "+")}。`,
      )
    }

    window.addEventListener("keydown", onKeyDown, true)
    return () => {
      window.removeEventListener("keydown", onKeyDown, true)
      setHotkeyRecordingActive(false)
    }
  }, [desktopRecording, platform])

  // Pause global hotkey dispatcher while recording a key combo.
  useEffect(() => {
    if (!recordingId) return
    setHotkeyRecordingActive(true)
    const onKeyDown = (event: KeyboardEvent) => {
      if (isHotkeyComposingEvent(event)) return
      event.preventDefault()
      event.stopPropagation()

      if (event.key === "Escape") {
        setRecordingId(null)
        setNotice({ tone: "ok", text: "已取消按键录制。" })
        return
      }

      const combo = extractHotkeyComboFromEvent(event, platform)
      if (!combo) return

      if (!isRecordableHotkeyCombo(combo)) {
        setNotice({
          tone: "error",
          text: `「${formatHotkeyDisplay(combo, platform)}」缺少修饰键，请使用 Ctrl/Alt/⌘ + 按键或 F1–F12。`,
        })
        return
      }

      const next = setCommandHotkey(overrides, recordingId, combo)
      const saved = saveHotkeyOverrides(next)
      setOverrides(saved)
      setRecordingId(null)

      const conflicts = getConflictsForCommand(saved, recordingId)
      const display = formatHotkeyDisplay(combo, platform)
      if (conflicts.length > 0) {
        const conflictNames = conflicts.map((cid) => getHotkeyCommand(cid).label).join("、")
        setNotice({
          tone: "error",
          text: `已绑定「${display}」，但与「${conflictNames}」冲突，可一键覆盖并解除旧绑定。`,
        })
      } else {
        setNotice({
          tone: "ok",
          text: `已将「${getHotkeyCommand(recordingId).label}」更新为 ${display}。`,
        })
      }
    }

    window.addEventListener("keydown", onKeyDown, true)
    return () => {
      window.removeEventListener("keydown", onKeyDown, true)
      setHotkeyRecordingActive(false)
    }
  }, [recordingId, overrides, platform])

  const effective = useMemo(() => getEffectiveHotkeys(overrides), [overrides])
  const conflictsMap = useMemo(() => findHotkeyConflicts(overrides), [overrides])

  const customizedCount = useMemo(
    () => HOTKEY_COMMANDS.filter((cmd) => isCommandCustomized(overrides, cmd.id)).length,
    [overrides],
  )
  const conflictCommandCount = useMemo(() => {
    const ids = new Set<HotkeyCommandId>()
    for (const list of Object.values(conflictsMap)) {
      for (const id of list) ids.add(id)
    }
    return ids.size
  }, [conflictsMap])

  const filteredCommands = useMemo(() => {
    const searched = filterHotkeyCommands(query, overrides, platform)
    return searched.filter((cmd) => {
      if (filterMode === "customized") return isCommandCustomized(overrides, cmd.id)
      if (filterMode === "conflicts") return getConflictsForCommand(overrides, cmd.id).length > 0
      return true
    })
  }, [query, overrides, platform, filterMode])

  function commitOverrides(next: HotkeyOverrides, okText: string) {
    const saved = saveHotkeyOverrides(next)
    setOverrides(saved)
    setConfirmResetAll(false)
    setNotice({ tone: "ok", text: okText })
  }

  const desktopHotkeyBadge = useMemo(
    () => (desktopPrefs ? formatDesktopHotkeyStatusBadge(desktopPrefs.hotkeyStatus, platform) : null),
    [desktopPrefs, platform],
  )
  const desktopHotkeyTokens = useMemo(
    () => formatHotkeyTokens(desktopPrefs?.globalSummonHotkey ?? null, platform),
    [desktopPrefs?.globalSummonHotkey, platform],
  )
  const desktopHotkeyInlineHint = useMemo(() => {
    if (!desktopPrefs) return ""
    const { state, registeredHotkey, requestedHotkey, fallbackHotkey, message } = desktopPrefs.hotkeyStatus
    if (state === "fallback") {
      if (message) return message
      const req = requestedHotkey ? formatHotkeyDisplay(requestedHotkey, platform, "+") : "目标快捷键"
      const fb = (registeredHotkey || fallbackHotkey)
        ? formatHotkeyDisplay(registeredHotkey || fallbackHotkey, platform, "+")
        : "备选快捷键"
      return `首选快捷键 ${req} 已被其他程序占用，当前已自动回退至 ${fb}，点击「修改」可更换。`
    }
    if (state === "conflict") {
      return message || "当前系统快捷键与其他应用冲突，暂未生效，请点击「修改」重新录制。"
    }
    return ""
  }, [desktopPrefs, platform])

  return (
    <section className="system-section hotkeys-settings-panel" aria-label="快捷键设置" data-hotkeys-panel="true">
      {desktopMode ? (
        <div
          className={`desktop-global-hotkey-card${desktopRecording ? " is-recording" : ""}${
            desktopPrefs?.hotkeyStatus.state === "conflict" ? " is-conflict" : ""
          }`}
          data-desktop-global-hotkey="true"
        >
          <div className="desktop-global-hotkey-head">
            <div className="desktop-global-hotkey-title">
              <Laptop size={14} aria-hidden="true" />
              <strong>桌面端全局唤起快捷键（系统级）</strong>
              {desktopHotkeyBadge ? (
                <span
                  className={`system-badge tone-${desktopHotkeyBadge.tone} desktop-global-hotkey-badge`}
                  data-desktop-hotkey-state={desktopPrefs?.hotkeyStatus.state}
                >
                  {desktopPrefs?.hotkeyStatus.state === "active" ? (
                    <CheckCircle2 size={11} aria-hidden="true" />
                  ) : desktopPrefs?.hotkeyStatus.state === "conflict" || desktopPrefs?.hotkeyStatus.state === "fallback" ? (
                    <AlertTriangle size={11} aria-hidden="true" />
                  ) : null}
                  <span>{desktopHotkeyBadge.label}</span>
                </span>
              ) : null}
            </div>
            <p className="desktop-global-hotkey-desc">
              在 Windows 任意应用或最小化到系统托盘时，一键唤起并聚焦 Today 工作台窗口。
            </p>
          </div>

          {desktopLoading ? (
            <div className="desktop-global-hotkey-loading" role="status">
              <LoaderCircle size={13} className="spinning" aria-hidden="true" />
              <span>正在读取桌面壳快捷键状态…</span>
            </div>
          ) : !desktopPrefs ? (
            <p className="desktop-global-hotkey-fallback" role="status">
              当前桌面壳版本暂未开放系统级快捷键控制，请升级新版 Today 桌面客户端。
            </p>
          ) : (
            <>
              <div className="desktop-global-hotkey-row">
                <div className="desktop-global-hotkey-binding">
                  <span className="desktop-global-hotkey-label">唤起 / 隐藏主窗口</span>
                  {desktopRecording ? (
                    <span className="hotkeys-recording-pill" role="status">
                      请按下全局组合键…（Esc 取消）
                    </span>
                  ) : (
                    <span className="command-palette-keys" data-desktop-hotkey-display="true">
                      {desktopHotkeyTokens.length > 0 ? (
                        desktopHotkeyTokens.map((t, i) => <kbd key={`desktop-summon-${i}`}>{t}</kbd>)
                      ) : (
                        <span className="command-palette-unbound">已禁用</span>
                      )}
                    </span>
                  )}
                </div>

                <div className="hotkeys-row-controls">
                  <button
                    type="button"
                    className={`system-mini-btn${desktopRecording ? " primary" : ""}`}
                    disabled={desktopSaving}
                    data-desktop-hotkey-record="true"
                    onClick={() => {
                      setRecordingId(null)
                      setDesktopNotice(null)
                      setDesktopRecording((cur) => !cur)
                    }}
                  >
                    {desktopRecording ? "取消录制" : "修改"}
                  </button>

                  <button
                    type="button"
                    className="system-mini-btn"
                    disabled={desktopSaving || desktopPrefs.globalSummonHotkey === null}
                    data-desktop-hotkey-disable="true"
                    onClick={() => {
                      setDesktopRecording(false)
                      void saveDesktopGlobalHotkey(null, "已禁用系统级全局唤起快捷键。")
                    }}
                  >
                    <PowerOff size={10.5} aria-hidden="true" />
                    <span>禁用</span>
                  </button>

                  <button
                    type="button"
                    className="system-mini-btn"
                    disabled={
                      desktopSaving
                      || (
                        desktopPrefs.globalSummonHotkey === DEFAULT_DESKTOP_SUMMON_HOTKEY
                        && desktopPrefs.hotkeyStatus.state === "active"
                      )
                    }
                    data-desktop-hotkey-reset="true"
                    onClick={() => {
                      setDesktopRecording(false)
                      void saveDesktopGlobalHotkey(
                        DEFAULT_DESKTOP_SUMMON_HOTKEY,
                        `已恢复默认全局唤起快捷键（${formatHotkeyDisplay(DEFAULT_DESKTOP_SUMMON_HOTKEY, platform, "+")}）。`,
                      )
                    }}
                  >
                    <RotateCcw size={10.5} aria-hidden="true" />
                    <span>恢复默认</span>
                  </button>
                </div>
              </div>

              {desktopHotkeyInlineHint ? (
                <p
                  className={`desktop-global-hotkey-hint${
                    desktopPrefs.hotkeyStatus.state === "conflict" ? " is-error" : " is-warn"
                  }`}
                  role={desktopPrefs.hotkeyStatus.state === "conflict" ? "alert" : "status"}
                  data-desktop-hotkey-hint="true"
                >
                  <AlertTriangle size={12} aria-hidden="true" />
                  <span>{desktopHotkeyInlineHint}</span>
                </p>
              ) : null}

              {desktopNotice ? (
                <p
                  className={`system-inline-feedback hotkeys-notice${desktopNotice.tone === "error" ? " is-error" : ""}`}
                  role={desktopNotice.tone === "error" ? "alert" : "status"}
                  data-desktop-hotkey-notice="true"
                >
                  {desktopNotice.text}
                </p>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      <header className="system-section-head">
        <div>
          <Keyboard size={14} aria-hidden="true" />
          <strong>快捷键设置</strong>
          <span className="hotkeys-platform-chip">{platform === "mac" ? "macOS 符号" : "Windows / Linux"}</span>
        </div>
        <div className="hotkeys-head-actions">
          {confirmResetAll ? (
            <div className="hotkeys-inline-confirm" role="group" aria-label="确认恢复全部默认快捷键">
              <span>确认恢复全部默认？</span>
              <button
                type="button"
                className="system-mini-btn"
                onClick={() => setConfirmResetAll(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="system-mini-btn danger active"
                onClick={() => {
                  setRecordingId(null)
                  commitOverrides(resetAllHotkeys(), "已恢复全部默认快捷键。")
                }}
              >
                确认恢复
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="system-mini-btn"
              disabled={customizedCount === 0}
              onClick={() => setConfirmResetAll(true)}
            >
              <RotateCcw size={11} aria-hidden="true" />
              <span>恢复全部默认</span>
            </button>
          )}
        </div>
      </header>

      <div className="hotkeys-toolbar">
        <div className="hotkeys-search-box">
          <Search size={13} aria-hidden="true" />
          <input
            type="text"
            value={query}
            placeholder="搜索命令名称、分类或按键（如 Ctrl K / 主题）…"
            aria-label="搜索快捷键命令"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="hotkeys-filter-pills" role="group" aria-label="按绑定状态筛选">
          <button
            type="button"
            className={`system-queue-filter-pill${filterMode === "all" ? " active" : ""}`}
            aria-pressed={filterMode === "all"}
            onClick={() => setFilterMode("all")}
          >
            <span>全部</span>
            <small>{HOTKEY_COMMANDS.length}</small>
          </button>
          <button
            type="button"
            className={`system-queue-filter-pill${filterMode === "customized" ? " active" : ""}`}
            aria-pressed={filterMode === "customized"}
            onClick={() => setFilterMode("customized")}
          >
            <span>已自定义</span>
            {customizedCount > 0 ? <small>{customizedCount}</small> : null}
          </button>
          <button
            type="button"
            className={`system-queue-filter-pill${filterMode === "conflicts" ? " active" : ""}${conflictCommandCount > 0 ? " has-conflict" : ""}`}
            aria-pressed={filterMode === "conflicts"}
            onClick={() => setFilterMode("conflicts")}
          >
            <span>有冲突</span>
            {conflictCommandCount > 0 ? <small>{conflictCommandCount}</small> : null}
          </button>
        </div>
      </div>

      {notice ? (
        <p
          className={`system-inline-feedback hotkeys-notice${notice.tone === "error" ? " is-error" : ""}`}
          role={notice.tone === "error" ? "alert" : "status"}
        >
          {notice.text}
        </p>
      ) : null}

      <div className="hotkeys-command-list">
        {filteredCommands.length === 0 ? (
          <p className="system-queue-empty">暂无匹配的快捷键命令</p>
        ) : (
          filteredCommands.map((cmd) => {
            const combo = effective[cmd.id]
            const tokens = formatHotkeyTokens(combo, platform)
            const customized = isCommandCustomized(overrides, cmd.id)
            const conflicts = getConflictsForCommand(overrides, cmd.id)
            const isRecording = recordingId === cmd.id
            return (
              <div
                key={cmd.id}
                data-hotkey-row={cmd.id}
                data-hotkey-conflict={conflicts.length > 0 ? "true" : "false"}
                className={`hotkeys-row${conflicts.length > 0 ? " is-conflict" : ""}${isRecording ? " is-recording" : ""}`}
              >
                <div className="hotkeys-row-main">
                  <div className="hotkeys-row-title">
                    <span className="command-palette-category">{cmd.category}</span>
                    <strong>{cmd.label}</strong>
                    {customized ? <span className="hotkeys-custom-tag">已自定义</span> : null}
                  </div>
                  {conflicts.length > 0 ? (
                    <div className="hotkeys-conflict-line" role="alert">
                      <AlertTriangle size={11.5} aria-hidden="true" />
                      <span>
                        与「{conflicts.map((cid) => getHotkeyCommand(cid).label).join("、")}」按键冲突
                      </span>
                      {combo ? (
                        <button
                          type="button"
                          className="hotkeys-resolve-btn"
                          onClick={() => {
                            const resolved = overrideCommandHotkeyResolvingConflicts(overrides, cmd.id, combo)
                            commitOverrides(
                              resolved,
                              `已为「${cmd.label}」保留 ${formatHotkeyDisplay(combo, platform)} 并解除冲突命令的旧绑定。`,
                            )
                          }}
                        >
                          覆盖并解除旧绑定
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="hotkeys-row-controls">
                  {isRecording ? (
                    <span className="hotkeys-recording-pill" role="status">
                      请按下组合键…（Esc 取消）
                    </span>
                  ) : (
                    <span className="command-palette-keys" data-hotkey-display={cmd.id}>
                      {tokens.length > 0 ? (
                        tokens.map((t, i) => <kbd key={`${cmd.id}-${i}`}>{t}</kbd>)
                      ) : (
                        <span className="command-palette-unbound">未绑定</span>
                      )}
                    </span>
                  )}

                  <button
                    type="button"
                    className={`system-mini-btn${isRecording ? " primary" : ""}`}
                    data-hotkey-record={cmd.id}
                    onClick={() => {
                      setDesktopRecording(false)
                      setNotice(null)
                      setRecordingId((cur) => (cur === cmd.id ? null : cmd.id))
                    }}
                  >
                    {isRecording ? "取消录制" : "修改"}
                  </button>

                  <button
                    type="button"
                    className="system-mini-btn"
                    title="清空此快捷键"
                    disabled={combo === null}
                    onClick={() => {
                      setRecordingId(null)
                      commitOverrides(clearCommandHotkey(overrides, cmd.id), `已清空「${cmd.label}」的快捷键。`)
                    }}
                  >
                    <Trash2 size={10.5} aria-hidden="true" />
                    <span>清空</span>
                  </button>

                  <button
                    type="button"
                    className="system-mini-btn"
                    title="恢复此命令默认键位"
                    disabled={!customized}
                    onClick={() => {
                      setRecordingId(null)
                      commitOverrides(
                        resetCommandHotkey(overrides, cmd.id),
                        `已恢复「${cmd.label}」默认键位（${formatHotkeyDisplay(cmd.defaultCombo, platform)}）。`,
                      )
                    }}
                  >
                    <RotateCcw size={10.5} aria-hidden="true" />
                    <span>恢复默认</span>
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}
