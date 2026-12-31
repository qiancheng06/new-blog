import { diagnose } from "./diagnosis.js"
import { classifyTodayItems, emptyLexiconBreakdown, LEXICON_STATS, type LexiconBreakdown } from "./lexicon.js"
import { getCumulativeMasteredCounts, recordHistoricalFamiliarWords, recordMasteredLexiconWords } from "./lexicon-store.js"
import { fetchDiagnosis, StudyUnavailable } from "../../infra/maimemo-diagnosis.js"
import { Maimemo, parseProgress, maimemoAccount, messages, normalizeMaimemoKey, oidcMessages, readStudy, type Failure, type StudyFetcher } from "../../infra/maimemo.js"
import { exchangeOidcRefreshToken, MaimemoEncryptionKeyError, protectMaimemoSecret, rawMaimemoEncryptionSecret, unprotectMaimemoSecret } from "../../infra/maimemo-oidc.js"
import { query, queryOne, run, withImmediateTransaction } from "../../infra/db/pool.js"
import { addDays, studyDay, StudyError } from "./time.js"

export const PROACTIVE_REFRESH_WINDOW_MS = 300_000

export type MaimemoAuthMode = "oidc_refresh" | "static_key" | "none"

export type MaimemoConfigRow = {
  id: number
  api_key: string | null
  book: string | null
  daily_goal: number | null
  cache_seconds: number | null
  revision: number
  account: string | null
  synced_at: string | null
  sync_status: string | null
  refresh_token: string | null
  access_token: string | null
  access_token_expires_at: string | null
  refresh_token_expires_at: string | null
  oidc_account: string | null
  oidc_revision: number
  last_refresh_at: string | null
  last_refresh_error: string | null
}

export function settings() {
  const row = queryOne<MaimemoConfigRow>("SELECT * FROM maimemo_config WHERE id=1")!
  const hasStoredRefresh = typeof row.refresh_token === "string" && row.refresh_token.trim().length > 0
  if (hasStoredRefresh) {
    const refreshDec = unprotectMaimemoSecret(row.refresh_token, "refresh_token")
    const accessDec = unprotectMaimemoSecret(row.access_token, "access_token")
    const refreshToken = refreshDec.ok ? refreshDec.value : ""
    const accessToken = accessDec.ok ? accessDec.value : ""
    const decryptionError = !refreshDec.ok
    const account = row.oidc_account || (refreshToken ? "oidc:" + maimemoAccount(refreshToken) : "oidc:unreadable:" + row.oidc_revision)
    return {
      row,
      authMode: "oidc_refresh" as const,
      configured: true,
      source: "db" as const,
      token: accessToken,
      refreshToken,
      accessToken,
      decryptionError,
      account,
      identity: `${account}:${row.revision}:${row.oidc_revision}`,
    }
  }
  const dbKey = normalizeMaimemoKey(row.api_key)
  const envKey = normalizeMaimemoKey(process.env.MAIMEMO_API_TOKEN)
  const token = dbKey || envKey
  const account = maimemoAccount(token)
  const source = dbKey ? "db" as const : envKey ? "env" as const : "none" as const
  const authMode: MaimemoAuthMode = token ? "static_key" : "none"
  return {
    row,
    authMode,
    configured: !!token,
    source,
    token,
    refreshToken: "",
    accessToken: "",
    decryptionError: false,
    account,
    identity: `${account}:${row.revision}:${row.oidc_revision}`,
  }
}

export function maimemoSecrets(): string[] {
  const row = queryOne<MaimemoConfigRow>("SELECT * FROM maimemo_config WHERE id=1")
  const values: string[] = []
  const envKey = normalizeMaimemoKey(process.env.MAIMEMO_API_TOKEN)
  if (envKey) values.push(envKey)
  const encSecret = rawMaimemoEncryptionSecret()
  if (encSecret) values.push(encSecret)
  if (row) {
    const dbKey = normalizeMaimemoKey(row.api_key)
    if (dbKey) values.push(dbKey)
    const rt = unprotectMaimemoSecret(row.refresh_token, "refresh_token")
    if (rt.ok && rt.value) values.push(rt.value)
    const at = unprotectMaimemoSecret(row.access_token, "access_token")
    if (at.ok && at.value) values.push(at.value)
  }
  return [...new Set(values)]
}

export function isAccessTokenExpiringSoon(expiresAt: string | null | undefined, windowMs = PROACTIVE_REFRESH_WINDOW_MS): boolean {
  if (!expiresAt) return true
  const parsed = Date.parse(expiresAt)
  if (!Number.isFinite(parsed)) return true
  return parsed - Date.now() <= windowMs
}

export function oidcErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null
  if (Object.hasOwn(oidcMessages, code)) return oidcMessages[code as keyof typeof oidcMessages]
  return oidcMessages.error
}

export type OidcRefreshOutcome =
  | {
    ok: true
    status: "ok"
    accessToken: string
    accessTokenExpiresAt: string
    lastRefreshAt: string
    errorMessage: null
  }
  | {
    ok: false
    status: Failure | "configuration_changed"
    accessTokenExpiresAt: string | null
    lastRefreshAt: string | null
    errorMessage: string
  }

type InFlightRefresh = {
  oidcRevision: number
  promise: Promise<OidcRefreshOutcome>
}

let inFlightRefresh: InFlightRefresh | undefined

export function resetMaimemoInMemoryState() {
  active = undefined
  session = undefined
}

export async function refreshMaimemoOidc(options: {
  force?: boolean
  expectedOidcRevision?: number
  failedAccessToken?: string
  timeoutMs?: number
} = {}): Promise<OidcRefreshOutcome> {
  const current = settings()
  if (options.expectedOidcRevision !== undefined && current.row.oidc_revision !== options.expectedOidcRevision) {
    return {
      ok: false,
      status: "configuration_changed",
      accessTokenExpiresAt: null,
      lastRefreshAt: null,
      errorMessage: "墨墨配置已变更，请重试",
    }
  }
  if (current.authMode !== "oidc_refresh") {
    throw new StudyError("unconfigured", 400)
  }
  const capturedOidcRevision = current.row.oidc_revision
  if (current.decryptionError || !current.refreshToken) {
    const nowIso = new Date().toISOString()
    withImmediateTransaction(() => {
      run(
        "UPDATE maimemo_config SET last_refresh_at=?, last_refresh_error='decryption_failed' WHERE id=1 AND oidc_revision=?",
        [nowIso, capturedOidcRevision],
      )
    })
    return {
      ok: false,
      status: "error",
      accessTokenExpiresAt: null,
      lastRefreshAt: nowIso,
      errorMessage: oidcMessages.decryption_failed,
    }
  }

  // Coalesce concurrent refresh requests for the same credential revision.
  if (inFlightRefresh && inFlightRefresh.oidcRevision === capturedOidcRevision) {
    return inFlightRefresh.promise
  }

  // Concurrent 401 dedup: another request already refreshed the failed access token.
  if (
    options.failedAccessToken &&
    current.accessToken &&
    current.accessToken !== options.failedAccessToken &&
    !isAccessTokenExpiringSoon(current.row.access_token_expires_at, PROACTIVE_REFRESH_WINDOW_MS)
  ) {
    return {
      ok: true,
      status: "ok",
      accessToken: current.accessToken,
      accessTokenExpiresAt: current.row.access_token_expires_at!,
      lastRefreshAt: current.row.last_refresh_at ?? new Date().toISOString(),
      errorMessage: null,
    }
  }

  // Non-forced proactive call can reuse a fresh cached access token.
  if (
    !options.force &&
    current.accessToken &&
    !isAccessTokenExpiringSoon(current.row.access_token_expires_at, PROACTIVE_REFRESH_WINDOW_MS)
  ) {
    return {
      ok: true,
      status: "ok",
      accessToken: current.accessToken,
      accessTokenExpiresAt: current.row.access_token_expires_at!,
      lastRefreshAt: current.row.last_refresh_at ?? new Date().toISOString(),
      errorMessage: null,
    }
  }

  const capturedRefreshToken = current.refreshToken
  const promise = (async (): Promise<OidcRefreshOutcome> => {
    const exchanged = await exchangeOidcRefreshToken(capturedRefreshToken, options.timeoutMs ?? 8000)
    const nowIso = new Date().toISOString()
    return withImmediateTransaction<OidcRefreshOutcome>(() => {
      const latest = queryOne<MaimemoConfigRow>("SELECT * FROM maimemo_config WHERE id=1")
      // Optimistic fence: discard stale in-flight refresh if config was cleared or re-imported.
      if (!latest || latest.oidc_revision !== capturedOidcRevision || !latest.refresh_token) {
        return {
          ok: false,
          status: "configuration_changed",
          accessTokenExpiresAt: null,
          lastRefreshAt: null,
          errorMessage: "墨墨配置已变更，请重试",
        }
      }
      if (exchanged.ok) {
        let storedRefresh: string | null
        let storedAccess: string | null
        try {
          storedRefresh = exchanged.refreshToken
            ? protectMaimemoSecret(exchanged.refreshToken, "refresh_token")
            : latest.refresh_token
          storedAccess = protectMaimemoSecret(exchanged.accessToken, "access_token")
        } catch (err) {
          if (err instanceof MaimemoEncryptionKeyError) {
            run(
              "UPDATE maimemo_config SET last_refresh_at=?, last_refresh_error='decryption_failed' WHERE id=1 AND oidc_revision=?",
              [nowIso, capturedOidcRevision],
            )
            return {
              ok: false,
              status: "error",
              accessTokenExpiresAt: null,
              lastRefreshAt: nowIso,
              errorMessage: oidcMessages.decryption_failed,
            }
          }
          throw err
        }
        // Never reset refresh_token_expires_at without server-provided expiry.
        const storedRefreshExpiresAt = exchanged.refreshTokenExpiresAt !== undefined
          ? exchanged.refreshTokenExpiresAt
          : latest.refresh_token_expires_at
        run(
          `UPDATE maimemo_config
             SET refresh_token=?, access_token=?, access_token_expires_at=?,
                 refresh_token_expires_at=?, last_refresh_at=?, last_refresh_error=NULL
           WHERE id=1 AND oidc_revision=?`,
          [
            storedRefresh,
            storedAccess,
            exchanged.accessTokenExpiresAt,
            storedRefreshExpiresAt,
            nowIso,
            capturedOidcRevision,
          ],
        )
        return {
          ok: true,
          status: "ok",
          accessToken: exchanged.accessToken,
          accessTokenExpiresAt: exchanged.accessTokenExpiresAt,
          lastRefreshAt: nowIso,
          errorMessage: null,
        }
      }
      if (exchanged.failure === "unauthorized") {
        run(
          `UPDATE maimemo_config
             SET access_token=NULL, access_token_expires_at=NULL,
                 last_refresh_at=?, last_refresh_error='unauthorized'
           WHERE id=1 AND oidc_revision=?`,
          [nowIso, capturedOidcRevision],
        )
        return {
          ok: false,
          status: "unauthorized",
          accessTokenExpiresAt: null,
          lastRefreshAt: nowIso,
          errorMessage: oidcMessages.unauthorized,
        }
      }
      run(
        `UPDATE maimemo_config
           SET last_refresh_at=?, last_refresh_error=?
         WHERE id=1 AND oidc_revision=?`,
        [nowIso, exchanged.failure, capturedOidcRevision],
      )
      return {
        ok: false,
        status: exchanged.failure,
        accessTokenExpiresAt: latest.access_token_expires_at,
        lastRefreshAt: nowIso,
        errorMessage: oidcMessages[exchanged.failure],
      }
    })
  })().finally(() => {
    if (inFlightRefresh?.promise === promise) inFlightRefresh = undefined
  })

  inFlightRefresh = { oidcRevision: capturedOidcRevision, promise }
  return promise
}

export function createAuthorizedStudyFetcher(expectedOidcRevision?: number, timeoutMs = 8000): StudyFetcher {
  return async (path, signal, body = {}) => {
    const current = settings()
    if (expectedOidcRevision !== undefined && current.row.oidc_revision !== expectedOidcRevision) {
      throw new StudyError("configuration_changed", 409)
    }
    if (current.authMode === "none") return { ok: false, failure: "unauthorized" }
    if (current.authMode === "static_key") {
      return readStudy(current.token, path, signal, body, current.account)
    }

    // OIDC refresh mode: never silently fall back to static apiKey or env token.
    let accessToken = current.accessToken
    if (!accessToken || isAccessTokenExpiringSoon(current.row.access_token_expires_at, PROACTIVE_REFRESH_WINDOW_MS)) {
      const refreshed = await refreshMaimemoOidc({
        force: false,
        expectedOidcRevision: current.row.oidc_revision,
        timeoutMs,
      })
      if (!refreshed.ok) {
        if (refreshed.status === "configuration_changed") throw new StudyError("configuration_changed", 409)
        return { ok: false, failure: refreshed.status }
      }
      accessToken = refreshed.accessToken
    }

    const first = await readStudy(accessToken, path, signal, body, current.account)
    if (first.ok || first.httpStatus !== 401) return first

    // HTTP 401 with available refreshToken: force-refresh once and retry this request once.
    const retried = await refreshMaimemoOidc({
      force: true,
      expectedOidcRevision: current.row.oidc_revision,
      failedAccessToken: accessToken,
      timeoutMs,
    })
    if (!retried.ok) {
      if (retried.status === "configuration_changed") throw new StudyError("configuration_changed", 409)
      return { ok: false, failure: retried.status }
    }
    const second = await readStudy(retried.accessToken, path, signal, body, current.account)
    if (!second.ok && second.failure === "unauthorized") {
      const nowIso = new Date().toISOString()
      withImmediateTransaction(() => {
        run(
          `UPDATE maimemo_config
             SET last_refresh_at=coalesce(last_refresh_at, ?), last_refresh_error='unauthorized'
           WHERE id=1 AND oidc_revision=?`,
          [nowIso, current.row.oidc_revision],
        )
      })
    }
    return second
  }
}

let active: { identity: string; client: Maimemo } | undefined
function progressClient() {
  const { identity, token, source, row, authMode } = settings()
  if (active?.identity !== identity) {
    const cacheMs = row.cache_seconds ? row.cache_seconds * 1000 : undefined
    const client = authMode === "oidc_refresh"
      ? new Maimemo(
        studyDay,
        8000,
        "",
        "db",
        cacheMs,
        createAuthorizedStudyFetcher(row.oidc_revision, 8000),
        oidcMessages,
      )
      : new Maimemo(studyDay, 8000, token, source === "none" ? "env" : source, cacheMs)
    active = { identity, client }
  }
  return active
}

function recordSyncAttempt(account: string, day: string, at: string, status: "ok" | Failure) {
  // Fence persisted results as well as this process's same-millisecond requests.
  if (queryOne(`SELECT 1 FROM maimemo_daily_snapshots WHERE account=? AND date=? AND updated_at>?
                UNION ALL SELECT 1 FROM study_vocab_plan_snapshots WHERE account=? AND date=? AND updated_at>?`,
  [account, day, at, account, day, at])) {
    resetMaimemoInMemoryState()
    throw new StudyError("configuration_changed", 409)
  }
  run("UPDATE maimemo_config SET account=?,synced_at=?,sync_status=? WHERE id=1", [account, at, status])
}

export async function getMaimemo(refresh: boolean) {
  const { identity, client } = progressClient()
  const day = studyDay()
  const previous = client.lastAttempt
  const result = await client.get(refresh)
  return withImmediateTransaction(() => {
    const latest = settings()
    if (latest.identity !== identity || day !== studyDay()) throw new StudyError("configuration_changed", 409)
    const attempt = client.lastAttempt
    if (attempt && attempt !== previous && client.canPublish(attempt)) {
      const { account } = latest
      recordSyncAttempt(account, day, attempt.at, attempt.status)
      if (attempt.status === "ok" && result.progress) {
        const { finished, total, studyTimeMs } = result.progress
        saveSnapshot(result.progress, attempt.at)
        run(`UPDATE study_vocab_plan_snapshots SET data_status='stale',updated_at=?
             WHERE account=? AND date=? AND data_status='ok' AND updated_at<=?
               AND (maimemo_finished<>? OR maimemo_total<>? OR study_time_ms<>?)`,
        [attempt.at, account, day, attempt.at, finished, total, studyTimeMs])
      } else if (attempt.status !== "ok") {
        markDiagnosisFailure(account, day, attempt.at, attempt.status)
      }
    }
    return { ...result, carryover: remainingWords() }
  })
}

export const cachedMaimemo = () => ({ ...progressClient().client.cached(), carryover: remainingWords() })

type Snapshot = { finished: number; total: number; remaining: number }

function saveSnapshot(progress: Snapshot & { studyTimeMs: number }, fetchedAt: string) {
  run(`INSERT INTO maimemo_daily_snapshots(account,date,finished,total,remaining,study_time_ms,updated_at)
       VALUES (?,?,?,?,?,?,?) ON CONFLICT(account,date) DO UPDATE SET finished=excluded.finished,
       total=excluded.total,remaining=excluded.remaining,study_time_ms=excluded.study_time_ms,
       updated_at=excluded.updated_at WHERE excluded.updated_at >= maimemo_daily_snapshots.updated_at`,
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

export type Diagnosis = ReturnType<typeof diagnose>
export type WordBreakdown = {
  newTotal: number
  newFinished: number
  newStarted: number
  reviewTotal: number
  reviewFinished: number
  reviewUnfinished: number
  screeningDone: boolean
}
type DiagnosisSession = {
  identity: string
  day: string
  snapshot?: Diagnosis
  pending?: ReturnType<typeof refreshDiagnosis>
}
let session: DiagnosisSession | undefined

function markDiagnosisFailure(account: string, day: string, at: string, status: Failure) {
  // Keep the last sample's timestamp and contents, even across process restarts.
  run(`INSERT INTO study_vocab_plan_snapshots(account,date,data_status,updated_at)
       VALUES(?,?,?,?) ON CONFLICT(account,date) DO UPDATE SET
       data_status=excluded.data_status, updated_at=excluded.updated_at
       WHERE excluded.updated_at >= study_vocab_plan_snapshots.updated_at`, [account, day, status, at])
}

function saveVocabPlanSnapshot(entry: {
  account: string
  date: string
  dataStatus: string
  partial: boolean
  asOf: string
  maimemoFinished: number
  maimemoTotal: number
  studyTimeMs: number
  diagnosis: Diagnosis
  wordBreakdown: WordBreakdown
}) {
  run(
    `INSERT INTO study_vocab_plan_snapshots(
       account, date, data_status, partial, as_of,
       maimemo_finished, maimemo_total, study_time_ms,
       diagnosis_json, word_breakdown_json, updated_at
     ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(account, date) DO UPDATE SET
       data_status=excluded.data_status,
       partial=excluded.partial,
       as_of=excluded.as_of,
       maimemo_finished=excluded.maimemo_finished,
       maimemo_total=excluded.maimemo_total,
       study_time_ms=excluded.study_time_ms,
       diagnosis_json=excluded.diagnosis_json,
       word_breakdown_json=excluded.word_breakdown_json,
       updated_at=excluded.updated_at
     WHERE excluded.updated_at >= study_vocab_plan_snapshots.updated_at`,
    [
      entry.account,
      entry.date,
      entry.dataStatus,
      entry.partial ? 1 : 0,
      entry.asOf,
      Math.max(0, Math.round(entry.maimemoFinished)),
      Math.max(0, Math.round(entry.maimemoTotal)),
      Math.max(0, Math.round(entry.studyTimeMs)),
      JSON.stringify(entry.diagnosis),
      JSON.stringify(entry.wordBreakdown),
      entry.asOf,
    ],
  )
}

export const DIAGNOSIS_TTL_MS = 90_000

function withLiveCumulative(account: string, breakdown?: LexiconBreakdown): LexiconBreakdown {
  const cumulative = getCumulativeMasteredCounts(account)
  if (!breakdown) return emptyLexiconBreakdown(cumulative)
  return {
    highschool3500: {
      ...breakdown.highschool3500,
      lexiconTotal: LEXICON_STATS.highschoolTotal,
      cumulativeMastered: cumulative.highschool3500,
    },
    kaoyanCore: {
      ...breakdown.kaoyanCore,
      lexiconTotal: LEXICON_STATS.kaoyanCoreTotal,
      cumulativeMastered: cumulative.kaoyanCore,
    },
    extended: {
      todayTotal: breakdown.extended.todayTotal,
      todayFinished: breakdown.extended.todayFinished,
    },
  }
}

async function refreshDiagnosis(owner: DiagnosisSession, authMode: MaimemoAuthMode, expectedOidcRevision: number) {
  const { client } = progressClient()
  const sample = client.beginSample()
  const current = () => client.canPublish(sample) && owner === session && settings().identity === owner.identity && studyDay() === owner.day
  const failureMessages = authMode === "oidc_refresh" ? oidcMessages : messages
  try {
    const fetcher = createAuthorizedStudyFetcher(expectedOidcRevision, 8000)
    const data = await fetchDiagnosis(fetcher, current, maimemoSecrets)
    if (!current()) throw new StudyError("configuration_changed", 409)
    const asOf = sample.at
    const baseResult = diagnose(asOf, data.progress, data.words, data.records, data.stickingCount, data.partial)
    const { masteredEntries } = classifyTodayItems(data.words)
    const { total, finished, study_time: studyTimeMs } = data.progress
    const newWords = data.words.filter(w => w.is_new)
    const reviewWords = data.words.filter(w => !w.is_new)
    const details: WordBreakdown = {
      newTotal: newWords.length,
      newFinished: newWords.filter(w => w.is_finished).length,
      newStarted: newWords.filter(w => w.first_response !== "STUDY_RESPONSE_UNSPECIFIED").length,
      reviewTotal: reviewWords.length,
      reviewFinished: reviewWords.filter(w => w.is_finished).length,
      reviewUnfinished: reviewWords.filter(w => !w.is_finished).length,
      screeningDone: baseResult.batches.some(b => b.kind === "screening") &&
        baseResult.batches.filter(b => b.kind === "screening").every(b => b.finished >= b.total && b.total > 0),
    }
    const result = withImmediateTransaction(() => {
      if (!current()) throw new StudyError("configuration_changed", 409)
      const account = settings().account
      const date = owner.day
      recordSyncAttempt(account, date, asOf, "ok")
      saveSnapshot({ total, finished, remaining: total - finished, studyTimeMs }, asOf)
      recordHistoricalFamiliarWords(account, data.records, asOf)
      recordMasteredLexiconWords(account, date, masteredEntries, asOf)
      const enriched: Diagnosis = {
        ...baseResult,
        lexiconBreakdown: withLiveCumulative(account, baseResult.lexiconBreakdown),
      }
      saveVocabPlanSnapshot({
        account,
        date,
        dataStatus: enriched.partial ? "partial" : "ok",
        partial: enriched.partial,
        asOf,
        maimemoFinished: finished,
        maimemoTotal: total,
        studyTimeMs,
        diagnosis: enriched,
        wordBreakdown: details,
      })
      return enriched
    })
    owner.snapshot = result.partial ? undefined : result
    client.publish(sample, parseProgress(data.progress))
    return { configured: true, status: result.partial ? "partial" : "ok", cached: false, stale: false,
      errorMessage: result.partial ? "墨墨数据不完整，仅供参考" : null, ...result }
  } catch (error) {
    if (error instanceof StudyError && error.status === 409) throw error
    if (!current()) throw new StudyError("configuration_changed", 409)
    const status = error instanceof StudyUnavailable ? error.failure : "error"
    withImmediateTransaction(() => {
      if (!current()) throw new StudyError("configuration_changed", 409)
      const { account } = settings()
      recordSyncAttempt(account, owner.day, sample.at, status)
      markDiagnosisFailure(account, owner.day, sample.at, status)
    })
    client.publish(sample, status)
    const old = owner.snapshot
    const oldEnriched = old ? { ...old, lexiconBreakdown: withLiveCumulative(settings().account, old.lexiconBreakdown) } : undefined
    return { configured: true, status, cached: !!oldEnriched, stale: !!oldEnriched, errorMessage: failureMessages[status], ...oldEnriched }
  }
}

export async function getDiagnosis(refresh = false) {
  const { identity, configured, authMode, row, account } = settings()
  const day = studyDay()
  if (session?.identity !== identity || session.day !== day) session = { identity, day }
  if (!configured) return { configured: false, status: "unconfigured", cached: false, stale: false, errorMessage: "尚未配置墨墨凭据" }
  const owner = session
  if (owner.pending) return owner.pending
  const old = owner.snapshot
  if (!refresh && old && Date.now() - Date.parse(old.asOf) < DIAGNOSIS_TTL_MS &&
    queryOne(`SELECT 1 FROM study_vocab_plan_snapshots
              WHERE account=? AND date=? AND as_of=? AND data_status='ok' AND partial=0`, [account, day, old.asOf])) {
    return {
      configured: true,
      status: "ok",
      cached: true,
      stale: false,
      errorMessage: null,
      ...old,
      lexiconBreakdown: withLiveCumulative(account, old.lexiconBreakdown),
    }
  }
  owner.pending = refreshDiagnosis(owner, authMode, row.oidc_revision).finally(() => { owner.pending = undefined })
  return owner.pending
}
