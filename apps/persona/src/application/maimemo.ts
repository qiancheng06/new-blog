import { checkCredential, privateText } from "./integrations.js"
import { z } from "zod"
import {
  createAuthorizedStudyFetcher,
  maimemoSecrets,
  oidcErrorMessage,
  refreshMaimemoOidc,
  remainingWords,
  resetMaimemoInMemoryState,
  saveSnapshot,
  settings,
} from "../domain/study/maimemo.js"
import { studyDay, StudyError } from "../domain/study/time.js"
import { unsafeDisplayText } from "../domain/event/visibility.js"
import { Maimemo, maimemoAccount, messages, normalizeMaimemoKey, oidcMessages, progressSchema } from "../infra/maimemo.js"
import { isMaimemoEncryptionEnabled, MaimemoEncryptionKeyError, protectMaimemoSecret } from "../infra/maimemo-oidc.js"
import { queryOne, run, withImmediateTransaction } from "../infra/db/pool.js"

export { getDiagnosis } from "../domain/study/maimemo.js"

let active: { identity: string; client: Maimemo } | undefined
function current() {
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
  const { row, configured, account, source, authMode, decryptionError } = settings()
  const lastStatus = row.account === account ? row.sync_status : null
  const lastSyncAt = lastStatus ? row.synced_at : null
  const failureMap = authMode === "oidc_refresh" ? oidcMessages : messages
  const syncError = lastStatus && Object.hasOwn(failureMap, lastStatus)
    ? failureMap[lastStatus as keyof typeof failureMap]
    : null
  const encryptionConfigured = isMaimemoEncryptionEnabled()
  const lastRefreshError = authMode === "oidc_refresh"
    ? (decryptionError
      ? (encryptionConfigured ? oidcMessages.decryption_failed : "缺少有效的 MAIMEMO_TOKEN_ENCRYPTION_KEY，无法解密已保存的墨墨 OIDC 凭据")
      : oidcErrorMessage(row.last_refresh_error))
    : null
  const errorMessage = lastRefreshError ?? syncError
  const today = configured ? queryOne(`SELECT finished,total,remaining,updated_at AS fetchedAt
    FROM maimemo_daily_snapshots WHERE account=? AND date=?`, [account, studyDay()]) : null
  const status = !configured
    ? "unconfigured"
    : errorMessage
      ? "error"
      : lastStatus === "ok" || (authMode === "oidc_refresh" && row.last_refresh_at && !lastRefreshError)
        ? "ok"
        : "configured"
  return {
    configured,
    source: configured ? source : "none",
    authMode,
    encryptionConfigured,
    maskedKey: authMode === "static_key" ? "********" : null,
    hasRefreshToken: authMode === "oidc_refresh",
    maskedRefreshToken: authMode === "oidc_refresh" ? "********" : null,
    refreshTokenExpiresAt: authMode === "oidc_refresh" ? row.refresh_token_expires_at : null,
    accessTokenExpiresAt: authMode === "oidc_refresh" ? row.access_token_expires_at : null,
    lastRefreshAt: authMode === "oidc_refresh" ? row.last_refresh_at : null,
    lastRefreshError,
    status,
    lastSyncAt,
    lastStatus,
    errorMessage,
    today,
    book: row.book && (privateText(row.book) || /https?:\/\//i.test(row.book)) ? null : row.book,
    dailyGoal: row.daily_goal,
    cacheSeconds: row.cache_seconds,
  }
}

const key = z.string().trim().transform(normalizeMaimemoKey).pipe(z.string().min(1).max(4096).regex(/^[!-~]+$/).refine(s => !s.includes("*")))
const rawSecret = z.string().trim().min(1).max(4096).regex(/^[!-~]+$/).refine(s => !s.includes("*"))
const isoDatetime = z.iso.datetime({ offset: true }).refine(s => Number.isFinite(Date.parse(s))).transform(s => new Date(s).toISOString())

const configSchema = z.strictObject({
  apiKey: z.union([z.string().trim().length(0), key]).optional(),
  clearApiKey: z.boolean().optional(),
  refreshToken: z.union([z.null(), z.string().trim().length(0), rawSecret]).optional(),
  clearRefreshToken: z.boolean().optional(),
  accessToken: z.union([z.null(), z.string().trim().length(0), key]).optional(),
  accessTokenExpiresAt: isoDatetime.nullish(),
  refreshTokenExpiresAt: isoDatetime.nullish(),
  book: z.string().trim().min(1).max(100).refine(v => !unsafeDisplayText(v)).nullish(),
  dailyGoal: z.int().min(1).max(100000).nullish(),
  cacheSeconds: z.int().min(15).max(86400).nullish(),
})

export function updateMaimemo(input: unknown) {
  const parsed = configSchema.safeParse(input)
  if (!parsed.success || !Object.keys(parsed.data).length) throw new StudyError("invalid_config")
  const data = parsed.data
  if (data.clearApiKey && data.apiKey) throw new StudyError("invalid_config")
  if (data.clearRefreshToken && typeof data.refreshToken === "string" && data.refreshToken.length > 0) {
    throw new StudyError("invalid_config")
  }
  const settingNewApiKey = typeof data.apiKey === "string" && data.apiKey.length > 0
  const settingNewRefresh = typeof data.refreshToken === "string" && data.refreshToken.length > 0
  const clearingRefresh = data.clearRefreshToken === true || data.refreshToken === null || data.refreshToken === ""
  if (settingNewApiKey && settingNewRefresh) throw new StudyError("invalid_config")

  try {
    return withImmediateTransaction(() => {
    const currentSettings = settings()
    const { row, token, refreshToken: currentRefresh, accessToken: currentAccess } = currentSettings
    checkCredential(data.apiKey, token)
    if (settingNewRefresh) checkCredential(data.refreshToken as string, currentRefresh)
    if (typeof data.accessToken === "string" && data.accessToken.length > 0) {
      checkCredential(data.accessToken, currentAccess)
    }

    const nextApiKey = data.clearApiKey || data.apiKey === ""
      ? null
      : data.apiKey ?? (normalizeMaimemoKey(row.api_key) || null)

    // Setting a new static apiKey explicitly switches out of oidc_refresh mode.
    const dropOidc = clearingRefresh || (settingNewApiKey && !settingNewRefresh)
    const resultingHasRefresh = !dropOidc && (settingNewRefresh || currentSettings.authMode === "oidc_refresh")

    const hasOidcCompanionFields =
      (typeof data.accessToken === "string" && data.accessToken.length > 0) ||
      (data.accessTokenExpiresAt !== undefined && data.accessTokenExpiresAt !== null) ||
      (data.refreshTokenExpiresAt !== undefined && data.refreshTokenExpiresAt !== null)
    if (!resultingHasRefresh && hasOidcCompanionFields) {
      throw new StudyError("invalid_config")
    }

    const book = data.book === undefined ? row.book : data.book
    const allSecrets = [
      ...maimemoSecrets(),
      token,
      nextApiKey,
      settingNewRefresh ? (data.refreshToken as string) : null,
      typeof data.accessToken === "string" && data.accessToken.length > 0 ? data.accessToken : null,
    ]
    if (allSecrets.some(k => k && book?.includes(k))) {
      throw new StudyError("invalid_config")
    }

    let nextRefreshStored: string | null = row.refresh_token
    let nextAccessStored: string | null = row.access_token
    let nextAccessExpiresAt: string | null = row.access_token_expires_at
    let nextRefreshExpiresAt: string | null = row.refresh_token_expires_at
    let nextOidcAccount: string | null = row.oidc_account
    let nextLastRefreshAt: string | null = row.last_refresh_at
    let nextLastRefreshError: string | null = row.last_refresh_error
    let bumpOidcRevision = false
    let clearSyncMeta = nextApiKey !== row.api_key

    if (dropOidc) {
      if (row.refresh_token || row.access_token || row.oidc_account || row.last_refresh_at || row.last_refresh_error) {
        bumpOidcRevision = true
        clearSyncMeta = true
      }
      nextRefreshStored = null
      nextAccessStored = null
      nextAccessExpiresAt = null
      nextRefreshExpiresAt = null
      nextOidcAccount = null
      nextLastRefreshAt = null
      nextLastRefreshError = null
    } else if (settingNewRefresh) {
      const incomingRefresh = data.refreshToken as string
      const refreshChanged = currentSettings.authMode !== "oidc_refresh" || currentSettings.decryptionError || incomingRefresh !== currentRefresh
      nextRefreshStored = protectMaimemoSecret(incomingRefresh, "refresh_token")
      if (refreshChanged) {
        nextOidcAccount = "oidc:" + maimemoAccount(incomingRefresh)
        nextAccessStored = typeof data.accessToken === "string" && data.accessToken.length > 0
          ? protectMaimemoSecret(data.accessToken, "access_token")
          : null
        nextAccessExpiresAt = data.accessTokenExpiresAt ?? null
        nextRefreshExpiresAt = data.refreshTokenExpiresAt ?? null
        nextLastRefreshAt = null
        nextLastRefreshError = null
        clearSyncMeta = true
      } else {
        if (data.accessToken !== undefined) {
          nextAccessStored = data.accessToken ? protectMaimemoSecret(data.accessToken, "access_token") : null
        }
        if (data.accessTokenExpiresAt !== undefined) nextAccessExpiresAt = data.accessTokenExpiresAt
        if (data.refreshTokenExpiresAt !== undefined) nextRefreshExpiresAt = data.refreshTokenExpiresAt
        nextLastRefreshError = null
      }
      bumpOidcRevision = true
    } else if (currentSettings.authMode === "oidc_refresh") {
      if (data.accessToken !== undefined) {
        nextAccessStored = data.accessToken ? protectMaimemoSecret(data.accessToken, "access_token") : null
        bumpOidcRevision = true
      }
      if (data.accessTokenExpiresAt !== undefined) {
        nextAccessExpiresAt = data.accessTokenExpiresAt
        bumpOidcRevision = true
      }
      if (data.refreshTokenExpiresAt !== undefined) {
        nextRefreshExpiresAt = data.refreshTokenExpiresAt
        bumpOidcRevision = true
      }
    }

    run(
      `UPDATE maimemo_config
         SET api_key=?, book=?, daily_goal=?, cache_seconds=?,
             refresh_token=?, access_token=?, access_token_expires_at=?, refresh_token_expires_at=?,
             oidc_account=?, last_refresh_at=?, last_refresh_error=?,
             oidc_revision=oidc_revision+?, revision=revision+1
       WHERE id=1`,
      [
        nextApiKey,
        book,
        data.dailyGoal === undefined ? row.daily_goal : data.dailyGoal,
        data.cacheSeconds === undefined ? row.cache_seconds : data.cacheSeconds,
        nextRefreshStored,
        nextAccessStored,
        nextAccessExpiresAt,
        nextRefreshExpiresAt,
        nextOidcAccount,
        nextLastRefreshAt,
        nextLastRefreshError,
        bumpOidcRevision ? 1 : 0,
      ],
    )
    if (clearSyncMeta) {
      run("UPDATE maimemo_config SET account=NULL,synced_at=NULL,sync_status=NULL WHERE id=1")
    }
    active = undefined
    resetMaimemoInMemoryState()
    return maimemoConfig()
  })
  } catch (err) {
    if (err instanceof MaimemoEncryptionKeyError) {
      throw new StudyError("oidc_encryption_key_required", 503)
    }
    throw err
  }
}

export async function refreshMaimemo(input: unknown = {}) {
  const parsed = z.strictObject({}).safeParse(input)
  if (!parsed.success) throw new StudyError("invalid_config")
  const outcome = await refreshMaimemoOidc({ force: true, timeoutMs: 8000 })
  if (!outcome.ok && outcome.status === "configuration_changed") {
    throw new StudyError("configuration_changed", 409)
  }
  return {
    ok: outcome.ok,
    status: outcome.status,
    accessTokenExpiresAt: outcome.accessTokenExpiresAt,
    lastRefreshAt: outcome.lastRefreshAt,
    errorMessage: outcome.errorMessage,
  }
}

let nextTest = 0
export async function testMaimemo(input: unknown) {
  const parsed = z.strictObject({ apiKey: key.optional() }).safeParse(input)
  if (!parsed.success) throw new StudyError("invalid_config")
  const currentSettings = settings()
  // Temporary apiKey tests must remain strictly isolated from stored accounts and OIDC sessions.
  if (parsed.data.apiKey) {
    checkCredential(parsed.data.apiKey, currentSettings.token)
    if (Date.now() < nextTest) throw new StudyError("rate_limited", 429)
    nextTest = Date.now() + 5000
    const { status, errorMessage } = await new Maimemo(studyDay, 5000, parsed.data.apiKey).get(true)
    return { ok: status === "ok", status, errorMessage }
  }
  if (!currentSettings.configured) throw new StudyError("unconfigured")
  if (Date.now() < nextTest) throw new StudyError("rate_limited", 429)
  nextTest = Date.now() + 5000
  if (currentSettings.authMode === "oidc_refresh") {
    const fetcher = createAuthorizedStudyFetcher(currentSettings.row.oidc_revision, 5000)
    try {
      const response = await fetcher("get_study_progress", AbortSignal.timeout(5000))
      if (response.ok) {
        progressSchema.parse(response.data)
        return { ok: true, status: "ok", errorMessage: null }
      }
      return { ok: false, status: response.failure, errorMessage: oidcMessages[response.failure] }
    } catch (err) {
      if (err instanceof StudyError && err.status === 409) throw err
      return { ok: false, status: "error", errorMessage: oidcMessages.error }
    }
  }
  const { status, errorMessage } = await new Maimemo(studyDay, 5000, currentSettings.token).get(true)
  return { ok: status === "ok", status, errorMessage }
}
