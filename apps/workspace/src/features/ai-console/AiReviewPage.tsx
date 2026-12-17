"use client"

import { DailySummaryPanel } from "@/features/daily-summary/DailySummaryPanel"

export function AiReviewPage() {
  return (
    <div className="ai-page ai-review-page">
      <header className="ai-page-header ai-page-header-compact">
        <h1>每日复盘</h1>
      </header>
      <DailySummaryPanel />
    </div>
  )
}
