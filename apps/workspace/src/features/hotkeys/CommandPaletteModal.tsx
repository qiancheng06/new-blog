"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Command, Search, X } from "lucide-react"
import {
  filterHotkeyCommands,
  formatHotkeyTokens,
  getEffectiveHotkeys,
  type HotkeyCommandId,
  type HotkeyOverrides,
  type HotkeyPlatform,
} from "./hotkeys"

interface CommandPaletteModalProps {
  open: boolean
  overrides: HotkeyOverrides
  platform: HotkeyPlatform
  onClose: () => void
  onExecute: (id: HotkeyCommandId) => void
}

export function CommandPaletteModal({
  open,
  overrides,
  platform,
  onClose,
  onExecute,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState("")
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const effective = useMemo(() => getEffectiveHotkeys(overrides), [overrides])
  const results = useMemo(
    () => filterHotkeyCommands(query, overrides, platform),
    [query, overrides, platform],
  )

  useEffect(() => {
    if (!open) return
    setQuery("")
    setSelectedIndex(0)
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  useEffect(() => {
    if (!open) return
    const activeEl = listRef.current?.querySelector<HTMLElement>('[data-palette-selected="true"]')
    activeEl?.scrollIntoView({ block: "nearest" })
  }, [selectedIndex, open])

  if (!open) return null

  function handleRun(id: HotkeyCommandId) {
    onClose()
    onExecute(id)
  }

  return (
    <div
      className="hotkey-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="command-palette-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        data-command-palette="true"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            onClose()
            return
          }
          if (event.key === "ArrowDown") {
            event.preventDefault()
            setSelectedIndex((idx) => (results.length > 0 ? (idx + 1) % results.length : 0))
            return
          }
          if (event.key === "ArrowUp") {
            event.preventDefault()
            setSelectedIndex((idx) => (results.length > 0 ? (idx - 1 + results.length) % results.length : 0))
            return
          }
          if (event.key === "Enter") {
            event.preventDefault()
            const target = results[selectedIndex] ?? results[0]
            if (target) handleRun(target.id)
          }
        }}
      >
        <div className="command-palette-input-row">
          <Search size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder="输入命令名称、分类或关键词…"
            aria-label="搜索命令"
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            type="button"
            className="command-palette-close"
            aria-label="关闭命令面板"
            onClick={onClose}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        <div ref={listRef} className="command-palette-list" role="listbox" aria-label="可用命令">
          {results.length === 0 ? (
            <p className="command-palette-empty">未找到匹配命令</p>
          ) : (
            results.map((cmd, idx) => {
              const selected = idx === selectedIndex
              const tokens = formatHotkeyTokens(effective[cmd.id], platform)
              return (
                <button
                  key={cmd.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-palette-command={cmd.id}
                  data-palette-selected={selected ? "true" : "false"}
                  className={`command-palette-item${selected ? " is-selected" : ""}`}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => handleRun(cmd.id)}
                >
                  <div className="command-palette-item-main">
                    <span className="command-palette-category">{cmd.category}</span>
                    <strong>{cmd.label}</strong>
                  </div>
                  <div className="command-palette-keys" aria-hidden="true">
                    {tokens.length > 0 ? (
                      tokens.map((token, i) => <kbd key={`${cmd.id}-${i}`}>{token}</kbd>)
                    ) : (
                      <span className="command-palette-unbound">未绑定</span>
                    )}
                  </div>
                </button>
              )
            })
          )}
        </div>

        <footer className="command-palette-foot">
          <span>
            <Command size={11} aria-hidden="true" /> ↑/↓ 选择 · Enter 执行 · Esc 关闭
          </span>
          <span>共 {results.length} 项</span>
        </footer>
      </div>
    </div>
  )
}
