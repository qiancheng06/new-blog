import { createHash } from "node:crypto"
import { z } from "zod"

export function normalizeMaimemoKey(value?: string | null) {
  return (value ?? "").trim().replace(/^(?:Bearer(?:\s+|$))+/i, "")
}

export function maimemoAccount(value = process.env.MAIMEMO_API_TOKEN) {
  const token = normalizeMaimemoKey(value)
  return token ? createHash("sha256").update(token).digest("hex") : "none"
}

const count = z.int().nonnegative()
const progress = z.object({ finished: count, total: count, study_time: count })
export const progressSchema = z.union([z.object({ progress }), progress.transform(progress => ({ progress }))])
function parse(input: unknown) {
  const { progress: { finished, total, study_time: studyTimeMs } } = progressSchema.parse(input)
  return {
    finished, total, remaining: Math.max(0, total - finished),
    completionPercent: total ? Math.min(100, Math.round(100 * finished / total)) : 0,
    studyTimeMs, studyMinutes: Math.round(studyTimeMs / 60000),
  }
}

export const messages = {
  unauthorized: "墨墨 API Key 无效或已过期，请检查后重试",
  rate_limited: "墨墨请求过于频繁，请稍后重试",
  error: "墨墨进度暂时不可用，请稍后重试",
}
export const oidcMessages = {
  unauthorized: "墨墨授权已失效，请重新导入 refresh_token",
  rate_limited: messages.rate_limited,
  error: messages.error,
  decryption_failed: "墨墨加密凭据无法解密，请检查 MAIMEMO_TOKEN_ENCRYPTION_KEY 或重新导入 refresh_token",
}
export type Failure = keyof typeof messages
export type StudyReadResult =
  | { ok: true; data: unknown }
  | { ok: false; failure: Failure; httpStatus?: number }
export type StudyFetcher = (
  path: "get_study_progress" | "get_today_items" | "query_study_records",
  signal: AbortSignal,
  body?: object,
) => Promise<StudyReadResult>

type Result = {
  configured: boolean
  source: "env" | "db" | "none"
  status: "ok" | "unconfigured" | "stale" | Failure
  progress: ReturnType<typeof parse> | null
  fetchedAt: string | null
  cached: boolean
  stale: boolean
  errorMessage: string | null
}

function ttl() {
  const seconds = Number(process.env.MAIMEMO_CACHE_TTL_SECONDS)
  return Number.isFinite(seconds) && seconds > 0 ? Math.max(15, seconds) * 1000 : 90000
}

export class Maimemo {
  private result?: Result

  private day?: string
  lastAttempt: { at: string; status: "ok" | Failure } | undefined
  private retryAt = 0
  private pending?: Promise<Result>

  constructor(private today: () => string, private timeoutMs = 8000,
    private token = process.env.MAIMEMO_API_TOKEN, private source: "env" | "db" = "env",
    private cacheMs = ttl(),
    private customFetch?: StudyFetcher,
    private failureMessages: Record<Failure, string> = messages) { this.token = normalizeMaimemoKey(token) }

  // Overview never reads files or starts an upstream request.
  cached(): Result | undefined {
    const r = this.result
    if (!r) return
    const previous = this.day !== this.today()
    if (r.fetchedAt && (previous || (r.status === "ok" && Date.now() - Date.parse(r.fetchedAt) >= this.cacheMs))) {
      return {
        ...r, cached: true, stale: true, status: r.status === "ok" ? "stale" : r.status,
        errorMessage: previous ? "上次进度非今日数据。" + (r.errorMessage ?? "") : "进度已过期，请刷新",
      }
    }
    return { ...r, cached: true }
  }

  get(refresh: boolean) {
    return this.pending ??= this.load(refresh).finally(() => { this.pending = undefined })
  }

  private async load(refresh: boolean): Promise<Result> {
    const { source, token, customFetch, failureMessages } = this
    if (!token && !customFetch) {
      return this.result = {
        configured: false, source: "none", status: "unconfigured", progress: null, fetchedAt: null,
        cached: false, stale: false, errorMessage: null,
      }
    }
    const old = this.cached()
    if (old && (Date.now() < this.retryAt || (!refresh && old.status === "ok"))) return { ...old, source }

    const day = this.today()
    let failure: Failure = "error"
    try {
      const signal = AbortSignal.timeout(this.timeoutMs)
      const response = customFetch
        ? await customFetch("get_study_progress", signal)
        : await readStudy(token ?? "", "get_study_progress", signal)
      if (response.ok) {
        const progress = parse(response.data)
        this.lastAttempt = { at: new Date().toISOString(), status: "ok" }
        this.day = day
        this.result = {
          configured: true, status: "ok", source, progress, fetchedAt: this.lastAttempt.at,
          cached: false, stale: false, errorMessage: null,
        }
        return day === this.today() ? this.result : this.cached()!
      }
      failure = response.failure
    } catch {
      // Discard upstream bodies, transport details and validation errors.
    } finally {
      this.retryAt = Date.now() + 15000
    }
    this.lastAttempt = { at: new Date().toISOString(), status: failure }
    this.result = {
      configured: true, status: failure, source, progress: old?.progress ?? null, fetchedAt: old?.fetchedAt ?? null,
      cached: !!old?.progress, stale: !!old?.progress, errorMessage: failureMessages[failure],
    }
    return this.result.progress ? this.cached()! : this.result
  }
}

// Reserve before dispatch, including failed attempts. All processes sharing
// the database compete for the same credential's sliding windows.
export async function readStudy(credential: string, path: "get_study_progress" | "get_today_items" | "query_study_records",
  signal: AbortSignal, body: object = {}, accountOverride?: string): Promise<StudyReadResult> {
  const token = normalizeMaimemoKey(credential)
  if (!token) return { ok: false, failure: "unauthorized" }
  const { queryOne, run, withImmediateTransaction } = await import("./db/pool.js")
  const account = accountOverride || maimemoAccount(token)
  signal.throwIfAborted()
  const reserved = withImmediateTransaction(() => {
    const now = Date.now()
    run("DELETE FROM maimemo_requests WHERE at_ms<=?", [now - 18_000_000])
    const row = queryOne(`SELECT count(*) AS long, sum(at_ms>?) AS minute, sum(at_ms>?) AS short
      FROM maimemo_requests WHERE account=?`, [now - 60000, now - 10000, account])
    if (row.long >= 2000 || row.minute >= 40 || row.short >= 20) return false
    run("INSERT INTO maimemo_requests(account,at_ms) VALUES(?,?)", [account, now])
    return true
  })
  if (!reserved) return { ok: false, failure: "rate_limited" }
  const base = (process.env.MAIMEMO_API_BASE_URL?.trim() || "https://open.maimemo.com/open")
    .replace(/\/+$/, "").replace(/(?:\/api\/v1)+$/, "")
  const response = await fetch(base + "/api/v1/memo/study/" + path, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body), redirect: "error", signal,
  })
  if (!response.ok) {
    await response.body?.cancel()
    const unauthorized = response.status === 401 || response.status === 403
    return {
      ok: false,
      failure: unauthorized ? "unauthorized" : response.status === 429 ? "rate_limited" : "error",
      httpStatus: response.status,
    }
  }
  const json = await response.json()
  const errors = json?.errors
  if (json?.success === false || (typeof errors === "object" && errors !== null ? Object.keys(errors).length : errors)) {
    return { ok: false, failure: "error" }
  }
  return { ok: true, data: json?.data ?? json }
}
