"use client"

import {
  formatOrcaItemStatus,
  shouldRenderHomeOrcaSection,
  sortOrcaItems,
  type OrcaSnapshotResponse,
} from "./orcaSnapshotApi"

interface TodayOrcaFollowUpSectionProps {
  data: OrcaSnapshotResponse | null
}

/**
 * Compact read-only Orca follow-up summary mounted inside TodayFollowUpCard's `extraSlot`.
 * Renders nothing when disabled, offline, unconfigured, or when no items/workers are active.
 */
export function TodayOrcaFollowUpSection({ data }: TodayOrcaFollowUpSectionProps) {
  if (!shouldRenderHomeOrcaSection(data) || !data?.snapshot) {
    return null
  }

  const { summary, items: rawItems } = data.snapshot
  const items = sortOrcaItems(rawItems)
  const activityParts: string[] = []
  if (summary.inProgress > 0) activityParts.push(`进行中 ${summary.inProgress}`)
  if (summary.activeWorkers > 0) activityParts.push(`运行中 ${summary.activeWorkers}`)

  return (
    <section className="today-orca-section" aria-label="Orca 只读摘要">
      <div className="today-followup-subhead today-orca-head">
        <div className="today-followup-subtitle today-orca-title-group">
          <span>Orca</span>
          {summary.needsYou > 0 ? (
            <span className="today-orca-pill needs">待确认 {summary.needsYou}</span>
          ) : null}
          {activityParts.length > 0 ? (
            <span className="today-orca-meta">{activityParts.join(" · ")}</span>
          ) : null}
          {data.stale ? (
            <span className="today-orca-pill stale">已过期</span>
          ) : null}
        </div>
      </div>

      {items.length > 0 ? (
        <ul className="today-followup-list today-orca-list">
          {items.slice(0, 12).map((item, idx) => {
            const statusBadge = formatOrcaItemStatus(item)
            const key = `${item.botName}-${item.number ?? idx}-${item.title}`
            return (
              <li key={key} className="today-orca-item">
                <div
                  className="today-orca-row"
                  title={`${item.botName} · ${item.title}（${statusBadge.label}）`}
                >
                  <span className="today-orca-bot">{item.botName}</span>
                  <span className="today-orca-sep" aria-hidden="true">·</span>
                  <span className="today-orca-item-title">{item.title}</span>
                  <span className={`today-orca-status tone-${statusBadge.tone}`}>
                    {statusBadge.label}
                  </span>
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="today-empty-inline">
          暂无开放事项 · 运行中 {summary.activeWorkers}
        </p>
      )}

      <p className="today-orca-hint">操作请前往 Orca</p>
    </section>
  )
}
