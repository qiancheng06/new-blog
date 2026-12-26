import { checkCredential, privateText } from "./integrations.js"
import { z } from "zod"
import { remainingWords, saveSnapshot, settings } from "../domain/study/maimemo.js"
import { studyDay, StudyError } from "../domain/study/time.js"
import { unsafeDisplayText } from "../domain/event/visibility.js"
import { Maimemo, messages, normalizeMaimemoKey } from "../infra/maimemo.js"
import { queryOne, run, withImmediateTransaction } from "../infra/db/pool.js"

export { getDiagnosis } from "../domain/study/maimemo.js"

let active: { identity: string; client: Maimemo } | undefined
function current() {
  const { identity, token, source, row } = settings()
  if (active?.identity !== identity) {
    active = { identity, client: new Maimemo(studyDay, 8000, token, source,
      row.cache_seconds ? row.cache_seconds * 1000 : undefined) }
  }
  return active
}

export async function getMaimemo(refresh: boolean) {
  const { identity, client } = current()
  const result = await client.get(refresh)
  return withImmediateTransaction(() => {
    const latest = settings()
    if (latest.identity !== identity) throw new StudyError("configuration_changed", 409)
    const attempt = client.lastAttempt
    if (attempt && (attempt.at !== latest.row.synced_at || attempt.status !== latest.row.sync_status)) {
      run("UPDATE maimemo_config SET account=?,synced_at=?,sync_status=? WHERE id=1",
        [latest.account, attempt.at, attempt.status])
    }
    if (result.status === "ok" && !result.cached && result.progress && result.fetchedAt) {
      saveSnapshot(result.progress, result.fetchedAt)
    }
    return { ...result, carryover: remainingWords() }
  })
}

export const cachedMaimemo = () => ({ ...current().client.cached(), carryover: remainingWords() })

export function maimemoConfig() {
  const { row, token, account, source } = settings()
  const lastStatus = row.account === account ? row.sync_status : null
  const lastSyncAt = lastStatus ? row.synced_at : null
  const errorMessage = Object.hasOwn(messages, lastStatus) ? messages[lastStatus as keyof typeof messages] : null
  const today = token ? queryOne(`SELECT finished,total,remaining,updated_at AS fetchedAt
    FROM maimemo_daily_snapshots WHERE account=? AND date=?`, [account, studyDay()]) : null
  return {
    configured: !!token, source: token ? source : "none", maskedKey: token ? "********" : null,
    status: !token ? "unconfigured" : errorMessage ? "error" : lastStatus === "ok" ? "ok" : "configured",
    lastSyncAt, lastStatus, errorMessage, today,
    book: row.book && (privateText(row.book) || /https?:\/\//i.test(row.book)) ? null : row.book,
    dailyGoal: row.daily_goal, cacheSeconds: row.cache_seconds,
  }
}

const key = z.string().trim().transform(normalizeMaimemoKey).pipe(z.string().min(1).max(4096).regex(/^[!-~]+$/).refine(s => !s.includes("*")))
const configSchema = z.strictObject({
  apiKey: z.union([z.string().trim().length(0), key]).optional(), clearApiKey: z.boolean().optional(),
  book: z.string().trim().min(1).max(100).refine(v => !unsafeDisplayText(v)).nullish(),
  dailyGoal: z.int().min(1).max(100000).nullish(), cacheSeconds: z.int().min(15).max(86400).nullish(),
})

export function updateMaimemo(input: unknown) {
  const parsed = configSchema.safeParse(input)
  if (!parsed.success || !Object.keys(parsed.data).length) throw new StudyError("invalid_config")
  const data = parsed.data
  if (data.clearApiKey && data.apiKey) throw new StudyError("invalid_config")
  return withImmediateTransaction(() => {
    const { row, token } = settings()
    checkCredential(data.apiKey, token)
    const next = data.clearApiKey || data.apiKey === "" ? null : data.apiKey ?? (normalizeMaimemoKey(row.api_key) || null)
    const book = data.book === undefined ? row.book : data.book
    if ([token, next, normalizeMaimemoKey(process.env.MAIMEMO_API_TOKEN)].some(k => k && book?.includes(k))) {
      throw new StudyError("invalid_config")
    }
    run(`UPDATE maimemo_config SET api_key=?, book=?, daily_goal=?, cache_seconds=?,
      revision=revision+1 WHERE id=1`, [next, book, data.dailyGoal === undefined ? row.daily_goal : data.dailyGoal,
      data.cacheSeconds === undefined ? row.cache_seconds : data.cacheSeconds])
    if (next !== row.api_key) run("UPDATE maimemo_config SET account=NULL,synced_at=NULL,sync_status=NULL")
    active = undefined
    return maimemoConfig()
  })
}

let nextTest = 0
export async function testMaimemo(input: unknown) {
  const parsed = z.strictObject({ apiKey: key.optional() }).safeParse(input)
  if (!parsed.success) throw new StudyError("invalid_config")
  checkCredential(parsed.data.apiKey, settings().token)
  const token = parsed.data.apiKey ?? settings().token
  if (!token) throw new StudyError("unconfigured")
  if (Date.now() < nextTest) throw new StudyError("rate_limited", 429)
  nextTest = Date.now() + 5000
  const { status, errorMessage } = await new Maimemo(studyDay, 5000, token).get(true)
  return { ok: status === "ok", status, errorMessage }
}
