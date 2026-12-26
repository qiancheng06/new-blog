"use client"

import { useEffect, useMemo } from "react"
import Link from "next/link"
import { Keyboard, SlidersHorizontal, X } from "lucide-react"
import {
  formatHotkeyTokens,
  getEffectiveHotkeys,
  HOTKEY_COMMANDS,
  type HotkeyCategory,
  type HotkeyOverrides,
  type HotkeyPlatform,
} from "./hotkeys"

const CATEGORIES: readonly HotkeyCategory[] = ["导航", "面板与视图", "快捷操作", "系统"]

interface HotkeysHelpModalProps {
  open: boolean
  overrides: HotkeyOverrides
  platform: HotkeyPlatform
  onClose: () => void
}

export function HotkeysHelpModal({
  open,
  overrides,
  platform,
  onClose,
}: HotkeysHelpModalProps) {
  const effective = useMemo(() => getEffectiveHotkeys(overrides), [overrides])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="hotkey-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="hotkeys-help-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="快捷键速查"
        data-hotkeys-help="true"
      >
        <header className="hotkeys-help-head">
          <div>
            <Keyboard size={14} aria-hidden="true" />
            <strong>快捷键速查</strong>
            <span className="hotkeys-platform-chip">{platform === "mac" ? "macOS" : "Windows / Linux"}</span>
          </div>
          <button type="button" className="command-palette-close" aria-label="关闭快捷键速查" onClick={onClose}>
            <X size={13} aria-hidden="true" />
          </button>
        </header>

        <div className="hotkeys-help-grid">
          {CATEGORIES.map((category) => {
            const cmds = HOTKEY_COMMANDS.filter((cmd) => cmd.category === category)
            return (
              <section key={category} className="hotkeys-help-group" aria-label={category}>
                <h3>{category}</h3>
                <ul>
                  {cmds.map((cmd) => {
                    const tokens = formatHotkeyTokens(effective[cmd.id], platform)
                    return (
                      <li key={cmd.id}>
                        <span>{cmd.label}</span>
                        <span className="command-palette-keys">
                          {tokens.length > 0 ? (
                            tokens.map((t, i) => <kbd key={`${cmd.id}-${i}`}>{t}</kbd>)
                          ) : (
                            <span className="command-palette-unbound">未绑定</span>
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </div>

        <footer className="hotkeys-help-foot">
          <span className="hotkeys-help-hint">中文输入法合成中自动防误触；输入框内仅放行全局修饰键</span>
          <Link
            href="/system?tab=hotkeys"
            className="hotkeys-help-settings-link"
            onClick={onClose}
          >
            <SlidersHorizontal size={12} aria-hidden="true" />
            <span>自定义快捷键</span>
          </Link>
        </footer>
      </div>
    </div>
  )
}
