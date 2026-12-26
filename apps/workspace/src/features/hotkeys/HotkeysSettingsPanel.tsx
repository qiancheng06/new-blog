"use client"

import { useEffect, useMemo, useState } from "react"
import { AlertTriangle, Keyboard, RotateCcw, Search, Trash2 } from "lucide-react"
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

export function HotkeysSettingsPanel() {
  const [platform, setPlatform] = useState<HotkeyPlatform>("windows")
  const [overrides, setOverrides] = useState<HotkeyOverrides>({})
  const [query, setQuery] = useState("")
  const [filterMode, setFilterMode] = useState<HotkeyFilterMode>("all")
  const [recordingId, setRecordingId] = useState<HotkeyCommandId | null>(null)
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null)
  const [confirmResetAll, setConfirmResetAll] = useState(false)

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

  return (
    <section className="system-section hotkeys-settings-panel" aria-label="快捷键设置" data-hotkeys-panel="true">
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
