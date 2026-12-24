"use client"

import Link from "next/link"
import { BrainCircuit, ClipboardCheck, History, Layers3, Tag } from "lucide-react"
import type { MemoryOverviewCounts } from "./memoryApi"

export type MemoryPanoramaTab = "profile" | "topics" | "timeline" | "focus" | "proposals"

const TIER_ITEMS: Array<{
  tab: MemoryPanoramaTab
  tier: string
  label: string
  countKey: keyof MemoryOverviewCounts
  icon: typeof BrainCircuit
}> = [
  { tab: "profile", tier: "L1", label: "核心画像", countKey: "profile", icon: BrainCircuit },
  { tab: "topics", tier: "L2", label: "主题记忆", countKey: "topics", icon: Tag },
  { tab: "timeline", tier: "L3", label: "时间线", countKey: "timelineEvents", icon: History },
  { tab: "focus", tier: "L4", label: "工作态", countKey: "workingState", icon: Layers3 },
  { tab: "proposals", tier: "审", label: "待审提案", countKey: "pendingProposals", icon: ClipboardCheck },
]

export function MemoryOverviewStrip({
  counts,
  activeTab,
  loading = false,
  degraded = false,
  onSelectTab,
}: {
  counts: MemoryOverviewCounts | null
  activeTab?: string
  loading?: boolean
  degraded?: boolean
  onSelectTab?: (tab: MemoryPanoramaTab) => void
}) {
  return (
    <section
      className="memory-overview-strip"
      aria-label="四层记忆全景概览"
      data-memory-overview-degraded={degraded ? "true" : "false"}
    >
      {TIER_ITEMS.map(({ tab, tier, label, countKey, icon: Icon }) => {
        const count = counts ? counts[countKey] : null
        const active = activeTab === tab
        const highlight = tab === "proposals" && (count ?? 0) > 0
        const inner = (
          <>
            <span className="memory-overview-tier-code">{tier}</span>
            <Icon size={12} aria-hidden="true" />
            <span className="memory-overview-label">{label}</span>
            <strong className="memory-overview-count tabular-nums">
              {count === null ? (loading ? "…" : "0") : count}
            </strong>
          </>
        )
        const className = `memory-overview-card${active ? " active" : ""}${highlight ? " highlight" : ""}`
        if (onSelectTab) {
          return (
            <button
              key={tab}
              type="button"
              data-memory-overview-tier={tab}
              className={className}
              aria-pressed={active}
              onClick={() => onSelectTab(tab)}
            >
              {inner}
            </button>
          )
        }
        return (
          <Link
            key={tab}
            href={`/ai/memory?tab=${tab}`}
            data-memory-overview-tier={tab}
            className={className}
          >
            {inner}
          </Link>
        )
      })}
    </section>
  )
}
