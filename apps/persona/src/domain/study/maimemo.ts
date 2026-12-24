import { maimemoAccount } from "../../infra/maimemo.js"
import { query, queryOne, run } from "../../infra/db/pool.js"
import { addDays, studyDay } from "./time.js"

export function settings() {
  const row = queryOne("SELECT * FROM maimemo_config WHERE id=1")
  const token: string | undefined = row.api_key || process.env.MAIMEMO_API_TOKEN?.trim()
  const account = maimemoAccount(token)
  const source = row.api_key ? "db" as const : "env" as const
  return { row, token, account, source, identity: account + ":" + row.revision }
}

type Snapshot = { finished: number; total: number; remaining: number }

export function saveSnapshot(progress: Snapshot & { studyTimeMs: number }, fetchedAt: string) {
  run(`INSERT INTO maimemo_daily_snapshots(account,date,finished,total,remaining,study_time_ms,updated_at)
       VALUES (?,?,?,?,?,?,?) ON CONFLICT(account,date) DO UPDATE SET finished=excluded.finished,
       total=excluded.total,remaining=excluded.remaining,study_time_ms=excluded.study_time_ms,
       updated_at=excluded.updated_at WHERE excluded.updated_at > maimemo_daily_snapshots.updated_at`,
  [settings().account, studyDay(Date.parse(fetchedAt)), progress.finished, progress.total, progress.remaining, progress.studyTimeMs, fetchedAt])
}

export function remainingWords(date = studyDay()) {
  const rows = query<Snapshot & { date: string }>(
    "SELECT date,finished,total,remaining FROM maimemo_daily_snapshots WHERE account=? AND date>=? AND date<?",
    [settings().account, addDays(date, -7), date])
  const yesterday = rows.find(row => row.date === addDays(date, -1))
  const unfinished = rows.filter(row => row.remaining > 0)
  return {
    yesterdayDate: yesterday?.date ?? null, yesterdayFinished: yesterday?.finished ?? 0,
    yesterdayTotal: yesterday?.total ?? 0, yesterdayRemaining: yesterday?.remaining ?? 0,
    recentUnfinishedDays: unfinished.length,
    recentRemainingTotal: unfinished.reduce((sum, row) => sum + row.remaining, 0),
  }
}
