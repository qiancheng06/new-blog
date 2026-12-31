"use client"

import { useEffect, useState } from "react"
import { formatStudyCutoffBadge, formatStudyMinutes, resolveEffectiveStudyDate, type StudyBlock, type StudyOverviewResponse } from "../studyApi"
import { IncompleteHistory, isStudyDate, learningStats, loadHistory, periods, type Period } from "./stats"
import styles from "./stats.module.css"

type Props = {
  overview: StudyOverviewResponse | null
  loading?: boolean
  unavailable?: boolean
}

type HistoryResult = {
  source: StudyOverviewResponse
  data: StudyBlock[] | "missing" | "failed"
}

export function StudyLearningStatsPanel({ overview, loading, unavailable }: Props) {
  const [period, setPeriod] = useState<Period>(7)
  const [filter, setFilter] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<HistoryResult | null>(null)
  const endDate = resolveEffectiveStudyDate(overview, "")
  const source = !loading && !unavailable && isStudyDate(endDate) ? overview : null
  const subjects = overview?.subjects ?? []
  const subjectId = subjects.some(subject => subject.id === filter) ? filter : ""

  useEffect(() => {
    if (!source) return
    let current = true
    loadHistory(endDate, source.subjects).then(
      data => { if (current) setResult({ source, data }) },
      error => { if (current) setResult({ source, data: error instanceof IncompleteHistory ? "missing" : "failed" }) },
    )
    return () => { current = false }
  }, [source, endDate, attempt])

  const data = result?.source === source ? result.data : null
  const stats = Array.isArray(data) ? learningStats(data, endDate, period, subjectId) : null

  return (
    <section className={`study-outline-panel tabular-nums ${styles.panel}`} aria-label="学习统计">
      <header className="study-outline-head">
        <div className="study-outline-head-left">
          <h2>学习统计</h2>
          {stats && <span>{stats.startDate} 至 {endDate} · 上海 {formatStudyCutoffBadge(source?.dayCutoffHour)}</span>}
        </div>
        <div className={styles.filters}>
          <select aria-label="统计科目" value={subjectId} onChange={event => setFilter(event.target.value)}>
            <option value="">全部科目</option>
            {subjects.map(subject => (
              <option key={subject.id} value={subject.id}>{subject.name}{subject.archived ? "（已归档）" : ""}</option>
            ))}
          </select>
          <div role="group" aria-label="统计时段" className="study-activation-pills">
            {periods.map(n => (
              <button key={n} type="button" aria-pressed={period === n} onClick={() => setPeriod(n)}
                className={`study-activation-pill${period === n ? " active" : ""}`}>
                近 {n} 天
              </button>
            ))}
          </div>
        </div>
      </header>

      {loading || (source && !data) ? (
        <div role="status">正在加载学习统计…</div>
      ) : !source ? (
        <div role="status">{unavailable ? "考研计划加载失败" : "缺少当前学习日"}，请刷新考研计划。</div>
      ) : data === "missing" || data === "failed" ? (
        <div role="alert" className={styles.filters}>
          {data === "missing" ? "学习块数据缺失或不一致，无法统计。" : "学习记录加载失败。"}
          <button type="button" className="study-btn-quiet" onClick={() => {
            setResult(null)
            setAttempt(previous => previous + 1)
          }}>重试</button>
        </div>
      ) : !stats || stats.total.completion === null ? (
        <div role="status" className={styles.empty}>所选科目在这段时间内无可统计计划</div>
      ) : (
        <>
          <div className={styles.summary} aria-live="polite">
            <span>已完成块的计划时长 <strong>{formatStudyMinutes(stats.total.doneMinutes)}</strong></span>
            <span>总计划时长 <strong>{formatStudyMinutes(stats.total.plannedMinutes)}</strong></span>
            <span>计划完成率 <strong>{stats.total.completion}%</strong>（{stats.total.doneBlocks}/{stats.total.scheduledBlocks} 块）</span>
          </div>
          <DailyTrend days={stats.days} />
          {!subjectId && (
            <table className={styles.table} aria-label="各科时间块统计">
              <thead>
                <tr><th>科目</th><th>已完成块的计划时长</th><th>总计划时长</th><th>已完成 / 计划块数</th><th>完成率</th></tr>
              </thead>
              <tbody>
                {subjects.map(subject => {
                  const summary = stats.bySubject.get(subject.id)
                  if (!summary || summary.completion === null) return null
                  return (
                    <tr key={subject.id}>
                      <th scope="row"><span className="study-color-dot" style={{ backgroundColor: subject.color }} /> {subject.name}</th>
                      <td>{formatStudyMinutes(summary.doneMinutes)}</td>
                      <td>{formatStudyMinutes(summary.plannedMinutes)}</td>
                      <td>{summary.doneBlocks} / {summary.scheduledBlocks}</td>
                      <td>{summary.completion}%</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </>
      )}
      <span>时间块没有实测时长。完成率按块数计算，排除已跳过的块，不含墨墨自动打卡。</span>
    </section>
  )
}

function DailyTrend({ days }: { days: ReturnType<typeof learningStats>["days"] }) {
  const max = Math.max(...days.map(day => day.plannedMinutes))
  return (
    <figure className={styles.trend}>
      <figcaption>
        每日趋势（分钟）
        <span>已完成块的计划时长</span>
        <span>总计划时长</span>
        <small>单日最高计划 {max} 分钟</small>
      </figcaption>
      <ol data-days={days.length}>
        {days.map(({ date, plannedMinutes, doneMinutes }, index) => {
          const detail = plannedMinutes ? `已完成块的计划时长 ${doneMinutes} 分钟，计划共 ${plannedMinutes} 分钟` : "无可统计计划"
          const label = `${date} · ${detail}`
          return (
            <li key={date} title={label} aria-label={label}>
              <b aria-hidden="true">{plannedMinutes ? doneMinutes : "–"}</b>
              <div aria-hidden="true">
                <i style={{ height: `${100 * plannedMinutes / max}%` }} />
                <i style={{ height: `${100 * doneMinutes / max}%` }} />
              </div>
              <time dateTime={date}>{days.length <= 14 || index % 5 === 0 || index === days.length - 1 ? date.slice(5).replace("-", "/") : ""}</time>
            </li>
          )
        })}
      </ol>
    </figure>
  )
}
