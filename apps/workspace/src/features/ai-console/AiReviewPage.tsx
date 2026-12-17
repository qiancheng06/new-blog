"use client"

import Link from "next/link"
import { CalendarClock, Database, MessageSquareText } from "lucide-react"
import { DailySummaryPanel } from "@/features/daily-summary/DailySummaryPanel"

export function AiReviewPage() {
  return (
    <div className="ai-page ai-review-page">
      <header className="ai-page-header">
        <div>
          <span className="ai-page-kicker"><CalendarClock size={14} />复盘与记忆 / 每日复盘</span>
          <h1>每日总结复盘</h1>
        </div>
        <div className="ai-page-header-actions">
          <Link className="ai-secondary-button" href="/ai">
            <MessageSquareText size={15} />回到对话
          </Link>
          <Link className="ai-secondary-button" href="/ai/memory">
            <Database size={15} />记忆与提案
          </Link>
        </div>
      </header>

      <DailySummaryPanel />
    </div>
  )
}
