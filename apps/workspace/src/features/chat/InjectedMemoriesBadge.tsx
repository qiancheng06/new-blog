"use client"

import { useState } from "react"
import { BookMarked, ChevronDown, ChevronRight } from "lucide-react"
import { injectedMemoryTierLabel, type InjectedMemoryRef } from "./chatSyncApi"

interface InjectedMemoriesBadgeProps {
  memories?: InjectedMemoryRef[]
  compact?: boolean
}

/**
 * Lightweight collapsible badge rendered beneath an assistant reply when
 * Persona injected memories into that turn. Renders nothing when empty.
 */
export function InjectedMemoriesBadge({ memories, compact = false }: InjectedMemoriesBadgeProps) {
  const [open, setOpen] = useState(false)

  if (!memories || memories.length === 0) return null

  return (
    <div className={`chat-injected-memories${compact ? " compact" : ""}`} data-injected-count={memories.length}>
      <button
        type="button"
        className="chat-injected-toggle"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <BookMarked size={11} aria-hidden="true" />
        <span>引用记忆 {memories.length}</span>
        {open ? <ChevronDown size={11} aria-hidden="true" /> : <ChevronRight size={11} aria-hidden="true" />}
      </button>
      {open ? (
        <ul className="chat-injected-list" aria-label="本轮引用的记忆">
          {memories.map((mem) => (
            <li key={`${mem.tier}-${mem.id}`} className="chat-injected-item">
              <span className={`chat-injected-tier tier-${mem.tier}`}>
                {injectedMemoryTierLabel(mem.tier)}
              </span>
              <span className="chat-injected-label" title={mem.label}>{mem.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
