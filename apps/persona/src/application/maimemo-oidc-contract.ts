import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { existsSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { mock } from "node:test"

const dir = process.env.PERSONA_DATA_DIR
assert(dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-") &&
  !existsSync(join(dir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock", "Use run-contract.mjs")

delete process.env.MAIMEMO_API_TOKEN
delete process.env.MAIMEMO_OIDC_ISSUER
delete process.env.MAIMEMO_OIDC_CLIENT_ID
delete process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY
delete process.env.PERSONA_SECRET_KEY

const staticFallback = "static-" + randomUUID()
const rt1 = "rt1-" + randomUUID()
const rt2 = "rt2-" + randomUUID()
const rt3 = "rt3-" + randomUUID()
const at1 = "at1-" + randomUUID()
const at2 = "at2-" + randomUUID()
const at3 = "at3-" + randomUUID()
const at4 = "at4-" + randomUUID()
const tempTestKey = "temp-" + randomUUID()
const encKey = "enc-" + randomUUID() + "-high-entropy-key"
const altSecretKey = "persona-" + randomUUID() + "-master-key"
const allSecrets = [staticFallback, rt1, rt2, rt3, at1, at2, at3, at4, tempTestKey, encKey, altSecretKey]

function assertSafe(value: unknown, context = "output") {
  const raw = typeof value === "string" ? value : JSON.stringify(value)
  for (const s of allSecrets) {
    assert(!raw.includes(s), `plaintext secret leaked in ${context}`)
  }
}

// Local OIDC stub server
let discoveryCalls = 0
let tokenCalls = 0
let oidcMode:
  | "ok_rotate"
  | "ok_keep_refresh"
  | "ok_no_expires_in"
  | "invalid_grant"
  | "rate_limited"
  | "server_error"
  | "redirect_discovery"
  | "redirect_token"
  | "bad_issuer"
  | "cross_origin_endpoint"
  | "slow_rotate" = "ok_rotate"
let expectedRefreshToken = rt1
let nextAccessToken = at2
let nextRefreshToken: string | undefined = rt2
let nextExpiresIn: number | undefined = 3600
let nextRefreshExpiresIn: number | undefined = 90 * 86400
let slowStarted!: () => void
let slowRelease!: () => void
let slowWaiting = new Promise<void>(resolve => { slowStarted = resolve })
let slowGate = new Promise<void>(resolve => { slowRelease = resolve })

function resetSlowGate() {
  slowWaiting = new Promise<void>(resolve => { slowStarted = resolve })
  slowGate = new Promise<void>(resolve => { slowRelease = resolve })
}

let oidcBase = ""
const oidcServer = createServer(async (req, res) => {
  if (req.url === "/oidc/.well-known/openid-configuration" && req.method === "GET") {
    discoveryCalls++
    if (oidcMode === "redirect_discovery") {
      return res.writeHead(302, { Location: "/trap" }).end()
    }
    res.setHeader("Content-Type", "application/json")
    if (oidcMode === "bad_issuer") {
      return res.end(JSON.stringify({ issuer: "https://evil.example/oidc", token_endpoint: oidcBase + "/oidc/token" }))
    }
    if (oidcMode === "cross_origin_endpoint") {
      return res.end(JSON.stringify({ issuer: oidcBase + "/oidc", token_endpoint: "https://evil.example/token" }))
    }
    return res.end(JSON.stringify({ issuer: oidcBase + "/oidc", token_endpoint: oidcBase + "/oidc/token" }))
  }
  if (req.url === "/oidc/token" && req.method === "POST") {
    tokenCalls++
    let raw = ""
    for await (const chunk of req) raw += chunk
    assert.match(String(req.headers["content-type"] ?? ""), /^application\/x-www-form-urlencoded/i)
    const params = new URLSearchParams(raw)
    assert.equal(params.get("grant_type"), "refresh_token")
    assert.equal(params.get("client_id"), process.env.MAIMEMO_OIDC_CLIENT_ID || "6a2157c1fa31b7c875a8e4ba")
    if (oidcMode === "redirect_token") {
      return res.writeHead(307, { Location: "/trap" }).end()
    }
    if (oidcMode === "slow_rotate") {
      slowStarted()
      await slowGate
    }
    if (oidcMode === "invalid_grant" || params.get("refresh_token") !== expectedRefreshToken) {
      res.writeHead(400, { "Content-Type": "application/json" })
      return res.end(JSON.stringify({ error: "invalid_grant", error_description: expectedRefreshToken }))
    }
    if (oidcMode === "rate_limited") return res.writeHead(429).end()
    if (oidcMode === "server_error") return res.writeHead(500).end(expectedRefreshToken)
    res.writeHead(200, { "Content-Type": "application/json" })
    const body: Record<string, unknown> = { access_token: nextAccessToken }
    if (oidcMode !== "ok_no_expires_in" && nextExpiresIn !== undefined) body.expires_in = nextExpiresIn
    if (oidcMode === "ok_rotate" || oidcMode === "slow_rotate") {
      if (nextRefreshToken) body.refresh_token = nextRefreshToken
      if (nextRefreshExpiresIn !== undefined) body.refresh_token_expires_in = nextRefreshExpiresIn
    }
    return res.end(JSON.stringify(body))
  }
  res.writeHead(404).end()
})

// Local MaiMemo API stub server
let studyCalls = 0
let acceptedBearer = at2
let study401Remaining = 0
let studyScenario: "default" | "real_50_400" = "default"
const studyServer = createServer(async (req, res) => {
  if (req.method !== "POST") return res.writeHead(404).end()
  studyCalls++
  let body = ""
  for await (const chunk of req) body += chunk
  if (study401Remaining > 0) {
    study401Remaining--
    return res.writeHead(401).end(JSON.stringify({ error: "expired", token: acceptedBearer }))
  }
  if (req.headers.authorization !== "Bearer " + acceptedBearer) {
    return res.writeHead(401).end(JSON.stringify({ error: "unauthorized" }))
  }
  res.writeHead(200, { "Content-Type": "application/json" })
  if (studyScenario === "real_50_400") {
    if (req.url?.endsWith("/get_study_progress")) {
      return res.end(JSON.stringify({ data: { progress: { finished: 50, total: 400, study_time: 3900000 } } }))
    }
    if (req.url?.endsWith("/get_today_items")) {
      return res.end(JSON.stringify({
        data: {
          today_items: Array.from({ length: 77 }, (_, i) => ({
            voc_id: String(i + 1),
            voc_spelling: i < 13 ? `oidcn${i}` : `oidcr${i}`,
            is_new: i < 13,
            is_finished: i >= 13 && i < 63,
            first_response: i < 5 ? "VAGUE" : i < 13 ? "STUDY_RESPONSE_UNSPECIFIED" : i < 33 ? "FORGET" : "FAMILIAR",
          })),
        },
      }))
    }
    if (req.url?.endsWith("/query_study_records")) {
      return res.end(JSON.stringify({
        data: {
          count: 77,
          records: Array.from({ length: 77 }, (_, i) => ({
            voc_id: String(i + 1),
            add_date: "2026-12-26T01:00:00Z",
            next_study_date: "2026-12-28",
            tags: [],
          })),
        },
      }))
    }
  }
  if (req.url?.endsWith("/get_study_progress")) {
    return res.end(JSON.stringify({ data: { progress: { finished: 1, total: 2, study_time: 600000 } } }))
  }
  if (req.url?.endsWith("/get_today_items")) {
    return res.end(JSON.stringify({
      data: {
        today_items: [
          { voc_id: "1", voc_spelling: "apple", is_new: true, is_finished: true, first_response: "FAMILIAR" },
          { voc_id: "2", voc_spelling: "banana" + acceptedBearer, is_new: true, is_finished: false, first_response: "VAGUE" },
        ],
      },
    }))
  }
  if (req.url?.endsWith("/query_study_records")) {
    return res.end(JSON.stringify({
      data: {
        count: 2,
        records: [
          { voc_id: "1", add_date: "2026-12-24T01:00:00Z", next_study_date: "2026-12-26", tags: [] },
          { voc_id: "2", add_date: "2026-12-24T01:00:00Z", next_study_date: "2026-12-25", tags: ["STICKING"] },
        ],
      },
    }))
  }
  res.writeHead(404).end()
})

oidcServer.listen(0, "127.0.0.1")
studyServer.listen(0, "127.0.0.1")
await Promise.all([once(oidcServer, "listening"), once(studyServer, "listening")])
const oidcAddr = oidcServer.address()
const studyAddr = studyServer.address()
assert(oidcAddr && typeof oidcAddr !== "string" && studyAddr && typeof studyAddr !== "string")
oidcBase = `http://127.0.0.1:${oidcAddr.port}`
process.env.MAIMEMO_OIDC_ISSUER = oidcBase + "/oidc"
process.env.MAIMEMO_API_BASE_URL = `http://127.0.0.1:${studyAddr.port}/open`

const { initializeDb, query, queryOne, run } = await import("../infra/db/pool.js")
const { clearOidcDiscoveryCache, validateOidcEndpoint } = await import("../infra/maimemo-oidc.js")
const { startApiServer, stopApiServer } = await import("../interface/api/server.js")
const { startMaimemoKeepalive, stopMaimemoKeepalive } = await import("./maimemo-keepalive.js")
const { drainBackgroundTasks } = await import("./background-tasks.js")

// 1. Legacy DB migration idempotency check
initializeDb()
run("DROP TABLE maimemo_config")
run(`CREATE TABLE maimemo_config (
  id INTEGER PRIMARY KEY CHECK(id=1),
  api_key TEXT, book TEXT, daily_goal INTEGER, cache_seconds INTEGER,
  revision INTEGER NOT NULL DEFAULT 0,
  account TEXT, synced_at TEXT, sync_status TEXT
)`)
run("INSERT INTO maimemo_config(id, api_key, book, daily_goal) VALUES (1, ?, '旧词书', 80)", [staticFallback])
initializeDb()
initializeDb()
const migratedRow = queryOne("SELECT * FROM maimemo_config WHERE id=1")
assert.equal(migratedRow.api_key, staticFallback)
assert.equal(migratedRow.book, "旧词书")
assert.equal(migratedRow.daily_goal, 80)
assert.equal(migratedRow.oidc_revision, 0)

// Endpoint security checks: remote HTTP rejected, HTTPS accepted, loopback HTTP accepted
assert.equal(validateOidcEndpoint("http://accounts.maimemo.com/oidc").ok, false)
assert.equal(validateOidcEndpoint("https://user:pass@accounts.maimemo.com/oidc").ok, false)
assert.equal(validateOidcEndpoint("https://accounts.maimemo.com/oidc?x=1").ok, false)
assert.equal(validateOidcEndpoint("https://accounts.maimemo.com/oidc").ok, true)
assert.equal(validateOidcEndpoint(oidcBase + "/oidc").ok, true)

const server = startApiServer({ hostname: "127.0.0.1", port: 0 })
await once(server, "listening")
const apiAddr = server.address()
assert(apiAddr && typeof apiAddr !== "string")
const baseUrl = `http://127.0.0.1:${apiAddr.port}`
const root = baseUrl + "/api"
const m = "/mobile/v1"
const tauriOrigin = "http://tauri.localhost"

async function call(path: string, body?: unknown, expected = 200, method = body !== undefined ? "POST" : "GET", token?: string, origin?: string) {
  const res = await fetch(root + path, {
    method,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(token && { Authorization: "Bearer " + token }),
      ...(origin && { Origin: origin }),
    },
  })
  assert.equal(res.status, expected, `${method} ${path} expected ${expected} got ${res.status}`)
  const text = await res.text()
  assertSafe(text, `${method} ${path}`)
  return text ? JSON.parse(text) : null
}

async function pair(platform: "windows" | "android") {
  const { code } = await call("/mobile/pairing-code", {}, 201)
  return (await call(m + "/pair", { code, platform, name: platform }, 201)).accessToken as string
}

try {
  const winToken = await pair("windows")
  const androidToken = await pair("android")
  run("UPDATE mobile_access_tokens SET expires_at='2099-01-01T00:00:00.000Z'")
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.parse("2026-12-24T04:00:00.000Z") })
  const cfgPath = "/integrations/maimemo/config"
  const refPath = "/integrations/maimemo/refresh"
  const testPath = "/integrations/maimemo/test"

  // 2. Permissions & CORS/Tauri preflight
  await call(m + refPath, {}, 401)
  await call(m + refPath, {}, 403, "POST", androidToken)
  await call(refPath, {}, 403, "POST", winToken)
  await call(refPath, {}, 403, "POST", undefined, "https://untrusted.example")
  const preflight = await fetch(root + m + refPath, {
    method: "OPTIONS",
    headers: { Origin: tauriOrigin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type" },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get("access-control-allow-origin"), tauriOrigin)
  assert.match(preflight.headers.get("access-control-allow-headers")!, /Authorization/)

  // Static key mode preserved before OIDC import (no encryption key required for legacy static Key!)
  const initialCfg = await call(cfgPath)
  assert.equal(initialCfg.authMode, "static_key")
  assert.equal(initialCfg.encryptionConfigured, false)
  assert.equal(initialCfg.hasRefreshToken, false)
  assert.equal(initialCfg.maskedRefreshToken, null)
  assert.equal(initialCfg.maskedKey, "********")
  assert.equal(initialCfg.book, "旧词书")
  // Manual refresh in static_key mode -> 400 unconfigured
  await call(refPath, {}, 400)
  await call(m + refPath, {}, 400, "POST", winToken, tauriOrigin)

  // 3. Mandatory at-rest encryption: refuse OIDC writes when encryption key is missing or weak (NO silent plaintext!)
  const missingKeyErr = await call(cfgPath, { refreshToken: rt1, accessToken: at1 }, 503, "PUT")
  assert.equal(missingKeyErr.error, "oidc_encryption_key_required")
  assert.equal(queryOne("SELECT refresh_token FROM maimemo_config WHERE id=1").refresh_token, null)
  // Weak / placeholder keys also rejected
  for (const weakKey of ["too-short-key", "replace-with-a-placeholder-key-1234567890", "has space " + randomUUID()]) {
    process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY = weakKey
    assert.equal((await call(cfgPath)).encryptionConfigured, false)
    assert.equal((await call(cfgPath, { refreshToken: rt1 }, 503, "PUT")).error, "oidc_encryption_key_required")
  }
  delete process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY
  // Static apiKey & metadata partial updates remain unaffected without encryption key
  assert.equal((await call(cfgPath, { dailyGoal: 85 }, 200, "PUT")).dailyGoal, 85)

  // Verify PERSONA_SECRET_KEY fallback works for OIDC encryption
  process.env.PERSONA_SECRET_KEY = altSecretKey
  assert.equal((await call(cfgPath)).encryptionConfigured, true)
  await call(cfgPath, { refreshToken: rt1 }, 200, "PUT")
  assert(queryOne("SELECT refresh_token FROM maimemo_config WHERE id=1").refresh_token.startsWith("enc:v1:"))
  await call(cfgPath, { clearRefreshToken: true }, 200, "PUT")
  delete process.env.PERSONA_SECRET_KEY

  // Reject bad PUT inputs
  await call(cfgPath, { apiKey: staticFallback, refreshToken: rt1 }, 400, "PUT")
  await call(cfgPath, { refreshToken: rt1, clearRefreshToken: true }, 400, "PUT")
  await call(cfgPath, { accessToken: at1 }, 400, "PUT") // no refreshToken yet
  await call(cfgPath, { refreshToken: "has space" }, 400, "PUT")
  await call(cfgPath, { refreshToken: "********" }, 400, "PUT")

  // 4. Enable AES-256-GCM at-rest encryption via MAIMEMO_TOKEN_ENCRYPTION_KEY and import refreshToken via Windows M route
  process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY = encKey
  const initialRefreshExp = "2027-03-24T04:00:00.000Z"
  const initialAccessExp = "2026-12-24T04:04:00.000Z" // < 300s from now (240s) -> triggers proactive refresh!
  const imported = await call(m + cfgPath, {
    refreshToken: rt1,
    accessToken: at1,
    accessTokenExpiresAt: initialAccessExp,
    refreshTokenExpiresAt: initialRefreshExp,
  }, 200, "PUT", winToken, tauriOrigin)
  assert.equal(imported.authMode, "oidc_refresh")
  assert.equal(imported.encryptionConfigured, true)
  assert.equal(imported.hasRefreshToken, true)
  assert.equal(imported.maskedRefreshToken, "********")
  assert.equal(imported.maskedKey, null)
  assert.equal(imported.accessTokenExpiresAt, initialAccessExp)
  assert.equal(imported.refreshTokenExpiresAt, initialRefreshExp)
  assert.equal(imported.book, "旧词书") // partial update preserved!

  // Verify encrypted storage in SQLite (no plaintext refreshToken or accessToken)
  const dbRow = queryOne("SELECT refresh_token, access_token FROM maimemo_config WHERE id=1")
  assert(dbRow.refresh_token.startsWith("enc:v1:"))
  assert(dbRow.access_token.startsWith("enc:v1:"))
  assertSafe(dbRow, "sqlite maimemo_config row")

  // Verify missing key, wrong key, tampered unencrypted row, and restart recovery behavior
  const studyBeforeKeyTests = studyCalls
  const tokenBeforeKeyTests = tokenCalls
  delete process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY
  initializeDb() // simulated restart without key
  const missingKeyRestartCfg = await call(cfgPath)
  assert.equal(missingKeyRestartCfg.authMode, "oidc_refresh")
  assert.equal(missingKeyRestartCfg.encryptionConfigured, false)
  assert.equal(missingKeyRestartCfg.status, "error")
  assert.match(missingKeyRestartCfg.lastRefreshError, /MAIMEMO_TOKEN_ENCRYPTION_KEY/)
  assert.equal((await call(refPath, {}, 200)).ok, false)
  assert.equal((await call("/study/maimemo")).status, "error")
  assert.equal(studyCalls, studyBeforeKeyTests, "missing encryption key must never send ciphertext as Bearer")
  assert.equal(tokenCalls, tokenBeforeKeyTests, "missing encryption key must not call OIDC token endpoint")

  process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY = "wrong-" + randomUUID() + "-key-padding"
  initializeDb() // simulated restart with wrong key
  const badKeyCfg = await call(cfgPath)
  assert.equal(badKeyCfg.authMode, "oidc_refresh")
  assert.equal(badKeyCfg.encryptionConfigured, true)
  assert.equal(badKeyCfg.status, "error")
  assert(badKeyCfg.lastRefreshError)
  const badRef = await call(refPath, {}, 200)
  assert.equal(badRef.ok, false)
  assert.equal(studyCalls, studyBeforeKeyTests, "wrong encryption key must never send ciphertext as Bearer")

  // Restore valid key & simulated restart: decrypts cleanly!
  process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY = encKey
  initializeDb()
  // Also verify tampered unencrypted plaintext column in SQLite is refused (fail closed)
  const savedCipher = queryOne("SELECT refresh_token FROM maimemo_config WHERE id=1").refresh_token
  run("UPDATE maimemo_config SET refresh_token='tampered-plaintext-token' WHERE id=1")
  assert.equal((await call(cfgPath)).status, "error")
  assert.equal((await call(refPath, {}, 200)).ok, false)
  run("UPDATE maimemo_config SET refresh_token=?, last_refresh_error=NULL, last_refresh_at=NULL, sync_status=NULL, synced_at=NULL, account=NULL WHERE id=1", [savedCipher])
  assert.equal((await call(cfgPath)).status, "configured")

  // Verify topology.maimemo on W and Windows M, omitted on Android M
  const webStatus = await call("/status")
  const winStatus = await call(m + "/status", undefined, 200, "GET", winToken, tauriOrigin)
  const androidStatus = await call(m + "/status", undefined, 200, "GET", androidToken)
  assert.equal(webStatus.topology.maimemo.authMode, "oidc_refresh")
  assert.deepEqual(winStatus.topology.maimemo, webStatus.topology.maimemo)
  assert.equal(androidStatus.topology, undefined)

  // 5. Discovery security rejections (redirect, bad issuer, cross-origin token_endpoint)
  for (const badMode of ["redirect_discovery", "bad_issuer", "cross_origin_endpoint", "redirect_token"] as const) {
    clearOidcDiscoveryCache()
    oidcMode = badMode
    const failed = await call(refPath, {}, 200)
    assert.equal(failed.ok, false)
    assert.equal(failed.status, "error")
  }
  clearOidcDiscoveryCache()

  // 6. Proactive refresh (< 300s remaining) on GET /study/maimemo + atomic rotation (rt1 -> rt2, at1 -> at2)
  mock.timers.tick(16_000)
  oidcMode = "ok_rotate"
  expectedRefreshToken = rt1
  nextAccessToken = at2
  nextRefreshToken = rt2
  nextExpiresIn = 3600
  nextRefreshExpiresIn = 90 * 86400
  acceptedBearer = at2
  const beforeDisc = discoveryCalls
  const beforeTok = tokenCalls

  const prog1 = await call("/study/maimemo")
  assert.equal(prog1.status, "ok")
  assert.equal(prog1.progress.finished, 1)
  assert.equal(discoveryCalls, beforeDisc + 1)
  assert.equal(tokenCalls, beforeTok + 1)
  // Snapshot saved under stable oidc_account
  const snapAfterFirst = query("SELECT account, date, finished FROM maimemo_daily_snapshots")
  assert.equal(snapAfterFirst.length, 1)
  assert(snapAfterFirst[0].account.startsWith("oidc:"))

  // Partial config update does not wipe OIDC tokens
  const partialCfg = await call(cfgPath, { dailyGoal: 120 }, 200, "PUT")
  assert.equal(partialCfg.authMode, "oidc_refresh")
  assert.equal(partialCfg.dailyGoal, 120)
  assert.equal(partialCfg.hasRefreshToken, true)

  // 7. Manual refresh with server NOT returning refresh_token -> keeps rt2 AND does NOT reset refreshTokenExpiresAt!
  const beforeKeepCfg = await call(cfgPath)
  const savedRefreshExp = beforeKeepCfg.refreshTokenExpiresAt
  oidcMode = "ok_keep_refresh"
  expectedRefreshToken = rt2
  nextAccessToken = at3
  nextExpiresIn = 3600
  acceptedBearer = at3
  mock.timers.tick(20_000)
  const manualRef = await call(m + refPath, {}, 200, "POST", winToken, tauriOrigin)
  assert.equal(manualRef.ok, true)
  assert.equal(manualRef.status, "ok")
  assert(manualRef.accessTokenExpiresAt)
  assert(manualRef.lastRefreshAt)
  assert.equal(manualRef.errorMessage, null)
  assert.equal(discoveryCalls, beforeDisc + 1, "discovery endpoint should be cached in memory")
  const afterKeepCfg = await call(cfgPath)
  assert.equal(afterKeepCfg.refreshTokenExpiresAt, savedRefreshExp, "must not reset refreshTokenExpiresAt when server omits it")
  assert.equal(afterKeepCfg.today.finished, 1, "history snapshot preserved across token rotation!")

  // 8. Temporary apiKey test must NOT touch or misuse stored OIDC session
  const beforeTempTokens = tokenCalls
  acceptedBearer = tempTestKey
  mock.timers.tick(6000)
  const tempRes = await call(testPath, { apiKey: tempTestKey })
  assert.equal(tempRes.ok, true)
  assert.equal(tokenCalls, beforeTempTokens, "temporary apiKey test must not call OIDC refresh")
  acceptedBearer = at3

  // 9. Single 401 retry on business request (diagnosis + progress + test): force-refresh ONCE and retry ONCE
  oidcMode = "ok_rotate"
  expectedRefreshToken = rt2
  nextAccessToken = at4
  nextRefreshToken = rt3
  nextExpiresIn = 3600
  nextRefreshExpiresIn = undefined // omit refresh expiry -> preserve savedRefreshExp!
  acceptedBearer = at4
  study401Remaining = 1 // first call gets 401, retry with at4 succeeds!
  const tokBefore401 = tokenCalls
  const diag = await call("/study/maimemo/diagnosis?refresh=1")
  assert.equal(diag.status, "ok")
  assert.equal(tokenCalls, tokBefore401 + 1, "exactly one refresh on 401")
  assert.equal((await call(cfgPath)).refreshTokenExpiresAt, savedRefreshExp, "no baseless reset of refreshTokenExpiresAt")
  assert.equal((await call(cfgPath)).today.finished, 1, "history preserved after rt2 -> rt3 rotation")

  // 10. Persistent 401 after retry -> returns unauthorized + exact Chinese message, NO silent fallback to MAIMEMO_API_TOKEN!
  process.env.MAIMEMO_API_TOKEN = staticFallback
  study401Remaining = 5 // both initial and single retry get 401
  expectedRefreshToken = rt3
  nextAccessToken = at1
  oidcMode = "ok_keep_refresh"
  mock.timers.tick(16_000)
  const tokBeforeFail = tokenCalls
  const studyBeforeFail = studyCalls
  const failedProg = await call("/study/maimemo?refresh=1")
  assert.equal(failedProg.status, "unauthorized")
  assert.equal(failedProg.errorMessage, "墨墨授权已失效，请重新导入 refresh_token")
  assert.equal(tokenCalls, tokBeforeFail + 1, "only 1 forced refresh on 401")
  assert.equal(studyCalls, studyBeforeFail + 2, "initial attempt + exactly 1 retry")
  // Config / topology visibly reports error and stays in oidc_refresh (no silent account switch)
  const errCfg = await call(cfgPath)
  assert.equal(errCfg.authMode, "oidc_refresh")
  assert.equal(errCfg.status, "error")
  assert.equal(errCfg.lastRefreshError, "墨墨授权已失效，请重新导入 refresh_token")
  study401Remaining = 0

  // 11. Single-flight lock: concurrent manual refresh + business request + keepalive share ONE token call
  resetSlowGate()
  oidcMode = "slow_rotate"
  expectedRefreshToken = rt3
  nextAccessToken = at2
  nextRefreshToken = rt1
  nextExpiresIn = 3600
  acceptedBearer = at2
  const tokBeforeConcurrent = tokenCalls
  // Make access token expire soon so proactive refresh fires too
  await call(cfgPath, { accessTokenExpiresAt: new Date(Date.now() + 60_000).toISOString() }, 200, "PUT")
  mock.timers.tick(16_000)
  const p1 = call(refPath, {}, 200)
  const p2 = call(m + refPath, {}, 200, "POST", winToken, tauriOrigin)
  const p3 = call("/study/maimemo?refresh=1")
  await slowWaiting
  slowRelease()
  const [r1, r2, r3] = await Promise.all([p1, p2, p3])
  assert.equal(r1.ok, true)
  assert.equal(r2.ok, true)
  assert.equal(r3.status, "ok")
  assert.equal(tokenCalls, tokBeforeConcurrent + 1, "concurrent callers must share single-flight OIDC refresh")

  // 12. Clearing and re-importing credentials mid-flight discard stale OIDC responses (no resurrection/overwrite!)
  resetSlowGate()
  oidcMode = "slow_rotate"
  expectedRefreshToken = rt1
  nextAccessToken = at3
  nextRefreshToken = rt2
  const staleRefreshReq = call(refPath, {}, 409)
  await slowWaiting
  const cleared = await call(cfgPath, { clearRefreshToken: true }, 200, "PUT")
  assert.equal(cleared.authMode, "static_key") // falls back to DB api_key (staticFallback)
  assert.equal(cleared.hasRefreshToken, false)
  slowRelease()
  await staleRefreshReq
  // Verify DB refresh_token stayed NULL after stale in-flight refresh settled!
  const afterClearRow = queryOne("SELECT refresh_token, access_token FROM maimemo_config WHERE id=1")
  assert.equal(afterClearRow.refresh_token, null)
  assert.equal(afterClearRow.access_token, null)
  assert.equal((await call(cfgPath)).authMode, "static_key")

  // Re-importing a brand new refreshToken mid-flight must not be overwritten by the old slow refresh!
  await call(cfgPath, { refreshToken: rt1, accessToken: at1, accessTokenExpiresAt: new Date(Date.now() + 3600_000).toISOString() }, 200, "PUT")
  resetSlowGate()
  oidcMode = "slow_rotate"
  expectedRefreshToken = rt1
  nextAccessToken = at4
  nextRefreshToken = rt2
  const staleReimportReq = call(refPath, {}, 409)
  await slowWaiting
  await call(cfgPath, { refreshToken: rt3, accessToken: at3, accessTokenExpiresAt: new Date(Date.now() + 3600_000).toISOString() }, 200, "PUT")
  slowRelease()
  await staleReimportReq
  // Subsequent refresh must use rt3 (the newly imported token), NOT rt2 (from the stale in-flight response)!
  oidcMode = "ok_keep_refresh"
  expectedRefreshToken = rt3
  nextAccessToken = at2
  acceptedBearer = at2
  assert.equal((await call(refPath, {}, 200)).ok, true)

  // Concurrent 401 from progress + diagnosis must trigger ONLY 1 OIDC refresh (no concurrent 401 storm)
  study401Remaining = 2
  expectedRefreshToken = rt3
  nextAccessToken = at4
  acceptedBearer = at4
  const tokBeforeStorm = tokenCalls
  mock.timers.tick(16_000)
  const [stormProg, stormDiag] = await Promise.all([
    call("/study/maimemo?refresh=1"),
    call("/study/maimemo/diagnosis?refresh=1"),
  ])
  assert.equal(stormProg.status, "ok")
  assert.equal(stormDiag.status, "ok")
  assert.equal(tokenCalls, tokBeforeStorm + 1, "concurrent 401s must coalesce to a single OIDC refresh")
  study401Remaining = 0

  // 13. Background 30-minute keepalive lifecycle (start, proactive tick, stop)
  oidcMode = "ok_keep_refresh"
  expectedRefreshToken = rt1
  nextAccessToken = at4
  nextExpiresIn = 3600
  await call(cfgPath, {
    refreshToken: rt1,
    accessToken: at1,
    accessTokenExpiresAt: new Date(Date.now() + 20 * 60_000).toISOString(), // 20 min <= 35 min threshold
  }, 200, "PUT")
  const tokBeforeKeepalive = tokenCalls
  startMaimemoKeepalive()
  mock.timers.tick(30 * 60 * 1000)
  await drainBackgroundTasks()
  assert.equal(tokenCalls, tokBeforeKeepalive + 1, "30-min keepalive should proactively refresh expiring token")
  stopMaimemoKeepalive()
  mock.timers.tick(60 * 60 * 1000)
  await drainBackgroundTasks()
  assert.equal(tokenCalls, tokBeforeKeepalive + 1, "stopped keepalive must not fire again")

  // Clear via refreshToken: null
  const clearedViaNull = await call(cfgPath, { refreshToken: null }, 200, "PUT")
  assert.equal(clearedViaNull.authMode, "static_key")
  assert.equal(clearedViaNull.hasRefreshToken, false)

  // 14. One-shot local import script (sync-maimemo-oidc.mjs) with synthetic @maimemo/memo-api@1.3.1 flat & nested formats
  mock.timers.reset()
  const flatMemoApiConfigPath = join(dir, "synthetic-memo-api-v131.json")
  writeFileSync(flatMemoApiConfigPath, JSON.stringify({
    apiToken: at2,
    refreshToken: rt2,
    tokenExpiresAt: Date.parse("2027-01-01T01:00:00.000Z"),
    refreshExpiresAt: Date.parse("2027-04-01T01:00:00.000Z"),
  }))
  const syntheticConfigPath = join(dir, "synthetic-memo-api.json")
  writeFileSync(syntheticConfigPath, JSON.stringify({
    oidc: {
      refresh_token: rt2,
      access_token: at2,
      expires_at: Date.parse("2027-01-01T01:00:00.000Z"),
      refresh_token_expires_at: Date.parse("2027-04-01T01:00:00.000Z"),
    },
  }))
  const scriptPath = join(process.cwd(), "apps/persona/scripts/sync-maimemo-oidc.mjs")

  const runScript = (args: string[], extraEnv: Record<string, string> = {}) =>
    new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(process.execPath, [scriptPath, ...args], {
        env: { ...process.env, ...extraEnv },
        stdio: ["ignore", "pipe", "pipe"],
      })
      let stdout = ""
      let stderr = ""
      child.stdout.on("data", chunk => { stdout += String(chunk) })
      child.stderr.on("data", chunk => { stderr += String(chunk) })
      child.on("error", reject)
      child.on("close", status => resolve({ status, stdout, stderr }))
    })

  // Reject CLI token flags, missing --confirm, remote HTTP
  for (const badArgs of [
    ["--config", flatMemoApiConfigPath, "--target", baseUrl, "--confirm", "--token", "secret"],
    ["--config", flatMemoApiConfigPath, "--target", baseUrl],
    ["--config", flatMemoApiConfigPath, "--target", "http://today.example.com", "--confirm"],
  ]) {
    const bad = await runScript(badArgs)
    assert.notEqual(bad.status, 0, `expected failure for ${badArgs.join(" ")}`)
  }

  // Missing server encryption key -> clear 503 diagnostic from sync script with zero secret leak
  delete process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY
  const missingKeyImport = await runScript(
    ["--config", flatMemoApiConfigPath, "--target", baseUrl, "--confirm", "--mode", "windows"],
    { TODAY_WINDOWS_BEARER: winToken },
  )
  assert.notEqual(missingKeyImport.status, 0)
  assert.match(missingKeyImport.stderr, /oidc_encryption_key_required/)
  assertSafe(missingKeyImport.stderr, "sync script 503 stderr")
  process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY = encKey

  // Succeed with official @maimemo/memo-api@1.3.1 flat format (apiToken + refreshToken + tokenExpiresAt + refreshExpiresAt)
  const flatImport = await runScript(
    ["--config", flatMemoApiConfigPath, "--target", baseUrl, "--confirm", "--mode", "windows"],
    { TODAY_WINDOWS_BEARER: winToken },
  )
  assert.equal(flatImport.status, 0, flatImport.stderr)
  assertSafe(flatImport.stdout, "flat import stdout")
  const flatSummary = JSON.parse(flatImport.stdout)
  assert.equal(flatSummary.ok, true)
  assert.equal(flatSummary.authMode, "oidc_refresh")
  assert.equal(flatSummary.accessTokenExpiresAt, "2027-01-01T01:00:00.000Z")
  assert.equal(flatSummary.refreshTokenExpiresAt, "2027-04-01T01:00:00.000Z")
  assert(queryOne("SELECT refresh_token FROM maimemo_config WHERE id=1").refresh_token.startsWith("enc:v1:"))

  // Succeed with nested oidc format + paired Windows Bearer + --refresh
  oidcMode = "ok_keep_refresh"
  expectedRefreshToken = rt2
  nextAccessToken = at3
  const runImport = await runScript(
    ["--config", syntheticConfigPath, "--target", baseUrl, "--confirm", "--mode", "windows", "--refresh"],
    { TODAY_WINDOWS_BEARER: winToken },
  )
  assert.equal(runImport.status, 0, runImport.stderr)
  assertSafe(runImport.stdout, "sync script stdout")
  assertSafe(runImport.stderr, "sync script stderr")
  const importSummary = JSON.parse(runImport.stdout)
  assert.equal(importSummary.ok, true)
  assert.equal(importSummary.authMode, "oidc_refresh")
  assert.equal(importSummary.hasRefreshToken, true)
  assert.equal(importSummary.refresh.ok, true)

  // 15. OIDC mode + real loose-cap scenario (2026-12-27 00:54+08:00 -> study day 2026-12-26, 50/400, 65m, 77 items)
  // Verify diagnosis is healthy (partial=false), vocab-plan & overview match across Web & Windows M, and weekSummary=65m.
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-27T00:54:00+08:00") })
  acceptedBearer = at3
  studyScenario = "real_50_400"
  const oidcDiag = await call("/study/maimemo/diagnosis?refresh=1")
  assert.equal(oidcDiag.status, "ok")
  assert.equal(oidcDiag.partial, false)
  assert.equal(oidcDiag.summary.finished, 50)
  assert.equal(oidcDiag.summary.total, 400)
  assert.equal(oidcDiag.summary.studyMinutes, 65)
  assert.equal(oidcDiag.summary.newCount, 13)
  assert.equal(oidcDiag.summary.reviewCount, 64)
  const oidcVocabWeb = await call("/study/vocab-plan")
  const oidcVocabWin = await call(m + "/study/vocab-plan", undefined, 200, "GET", winToken, tauriOrigin)
  const oidcOverviewWeb = await call("/study/overview")
  const oidcOverviewWin = await call(m + "/study/overview", undefined, 200, "GET", winToken, tauriOrigin)
  assert.equal(oidcVocabWeb.todayPlan.dataStatus, "ok")
  assert.equal(oidcVocabWeb.todayPlan.partial, false)
  assert.equal(oidcVocabWeb.todayPlan.degraded, false)
  assert.deepEqual(oidcVocabWeb.todayPlan.autoCompletion, oidcVocabWin.todayPlan.autoCompletion)
  assert.deepEqual(oidcOverviewWeb.vocabPlan.autoCompletion, oidcVocabWeb.todayPlan.autoCompletion)
  assert.deepEqual(oidcOverviewWin.vocabPlan.autoCompletion, oidcVocabWeb.todayPlan.autoCompletion)
  assert.equal(oidcVocabWeb.todayPlan.autoCompletion.totalPlannedWords, 154)
  assert.equal(oidcVocabWeb.todayPlan.autoCompletion.remainingWords, 104)
  assert.equal(oidcVocabWeb.todayPlan.autoCompletion.estimatedRemainingMinutes, 58)
  assert.equal(oidcVocabWeb.todayPlan.autoCompletion.percent, 53)
  assert.equal(oidcVocabWeb.todayPlan.autoCompletion.maimemoTotalWords, 400)
  assert.equal(oidcVocabWeb.todayPlan.autoCompletion.maimemoFinishedWords, 50)
  assert.equal(oidcOverviewWeb.weekSummary.doneMinutes, 65)
  assert.equal(oidcOverviewWeb.weekSummary.activeTargetMinutes, 420)
  assert.deepEqual(oidcOverviewWin.weekSummary, oidcOverviewWeb.weekSummary)
  // Switching OIDC account isolates persisted snapshots with zero cross-account leakage.
  await call(cfgPath, { refreshToken: rt3 }, 200, "PUT")
  const switchedOidcOverview = await call("/study/overview")
  assert.equal(switchedOidcOverview.vocabPlan.dataStatus, "stale")
  assert.equal(switchedOidcOverview.vocabPlan.autoCompletion.finishedWords, 0)
  studyScenario = "default"

  // Final secret scan on events & snapshots
  assertSafe(query("SELECT payload, metadata FROM events"), "events table")
  assertSafe(query("SELECT * FROM maimemo_daily_snapshots"), "snapshots table")
  assertSafe(query("SELECT * FROM study_vocab_plan_snapshots"), "vocab plan snapshots table")
  assertSafe(query("SELECT * FROM maimemo_requests"), "requests table")

  console.log("Maimemo OIDC contract passed")
} finally {
  mock.timers.reset()
  stopMaimemoKeepalive()
  slowRelease?.()
  oidcServer.closeAllConnections()
  oidcServer.close()
  studyServer.closeAllConnections()
  studyServer.close()
  await stopApiServer(server)
}
