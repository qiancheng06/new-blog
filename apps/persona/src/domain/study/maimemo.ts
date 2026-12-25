import { diagnose, shanghai } from "./diagnosis.js"
import { fetchDiagnosis, StudyUnavailable } from "../../infra/maimemo-diagnosis.js"
import { maimemoAccount, messages, normalizeMaimemoKey } from "../../infra/maimemo.js"
import { query, queryOne, run, withImmediateTransaction } from "../../infra/db/pool.js"
import { addDays, studyDay, StudyError } from "./time.js"

export function settings() {
  const row = queryOne("SELECT * FROM maimemo_config WHERE id=1")
  const dbKey = normalizeMaimemoKey(row.api_key)
  const token = dbKey || normalizeMaimemoKey(process.env.MAIMEMO_API_TOKEN)
  const account = maimemoAccount(token)
  const source = dbKey ? "db" as const : "env" as const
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

type Diagnosis = ReturnType<typeof diagnose>
type Session = { identity: string; day: string; snapshot?: Diagnosis; pending?: ReturnType<typeof refreshDiagnosis> }
let session: Session | undefined

async function refreshDiagnosis(owner: Session, token: string) {
  const current = () => owner === session && settings().identity === owner.identity && shanghai(new Date().toISOString()) === owner.day
  try {
    const data = await fetchDiagnosis(token, current)
    if (!current()) throw new StudyError("configuration_changed", 409)
    const asOf = new Date().toISOString()
    const result = diagnose(asOf, data.progress, data.words, data.records, data.stickingCount, data.partial)
    const { total, finished, study_time: studyTimeMs } = data.progress
    withImmediateTransaction(() => {
      if (!current()) throw new StudyError("configuration_changed", 409)
      saveSnapshot({ total, finished, remaining: total - finished, studyTimeMs }, asOf)
    })
    owner.snapshot = result.partial ? undefined : result
    return { configured: true, status: result.partial ? "partial" : "ok", cached: false, stale: false,
      errorMessage: result.partial ? "墨墨数据不完整，仅供参考" : null, ...result }
  } catch (error) {
    if (!current()) throw new StudyError("configuration_changed", 409)
    const status = error instanceof StudyUnavailable ? error.failure : "error"
    const old = owner.snapshot
    return { configured: true, status, cached: !!old, stale: !!old, errorMessage: messages[status], ...old }
  }
}

export async function getDiagnosis(refresh = false) {
  const { identity, token } = settings()
  const day = shanghai(new Date().toISOString())
  if (session?.identity !== identity || session.day !== day) session = { identity, day }
  if (!token) return { configured: false, status: "unconfigured", cached: false, stale: false, errorMessage: "尚未配置墨墨凭据" }
  const owner = session
  if (owner.pending) return owner.pending
  const old = owner.snapshot
  if (!refresh && old && Date.now() - Date.parse(old.asOf) < 90000) {
    return { configured: true, status: "ok", cached: true, stale: false, errorMessage: null, ...old }
  }
  owner.pending = refreshDiagnosis(owner, token).finally(() => { owner.pending = undefined })
  return owner.pending
}
