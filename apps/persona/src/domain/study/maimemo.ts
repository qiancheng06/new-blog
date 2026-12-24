import { query, run } from "../../infra/db/pool.js"
import { addDays, studyDay } from "./time.js"

type Snapshot = { finished: number; total: number; remaining: number }

export function saveSnapshot(progress: Snapshot & { studyTimeMs: number }, fetchedAt: string) {
  run(`INSERT INTO maimemo_daily_snapshots(date,finished,total,remaining,study_time_ms,updated_at)
       VALUES (?,?,?,?,?,?) ON CONFLICT(date) DO UPDATE SET finished=excluded.finished,
       total=excluded.total,remaining=excluded.remaining,study_time_ms=excluded.study_time_ms,
       updated_at=excluded.updated_at WHERE excluded.updated_at > maimemo_daily_snapshots.updated_at`,
  [studyDay(Date.parse(fetchedAt)), progress.finished, progress.total, progress.remaining, progress.studyTimeMs, fetchedAt])
}

export function remainingWords(date = studyDay()) {
  const rows = query<Snapshot & { date: string }>(
    "SELECT date,finished,total,remaining FROM maimemo_daily_snapshots WHERE date>=? AND date<?",
    [addDays(date, -7), date])
  const yesterday = rows.find(row => row.date === addDays(date, -1))
  const unfinished = rows.filter(row => row.remaining > 0)
  return {
    yesterdayDate: yesterday?.date ?? null, yesterdayFinished: yesterday?.finished ?? 0,
    yesterdayTotal: yesterday?.total ?? 0, yesterdayRemaining: yesterday?.remaining ?? 0,
    recentUnfinishedDays: unfinished.length,
    recentRemainingTotal: unfinished.reduce((sum, row) => sum + row.remaining, 0),
  }
}
