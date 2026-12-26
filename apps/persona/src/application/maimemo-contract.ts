import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { homedir, tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { mock } from "node:test"
import { Maimemo } from "../infra/maimemo.js"

const dir = process.env.PERSONA_DATA_DIR
assert(dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-") &&
  !existsSync(join(dir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock", "Use run-contract.mjs")
process.env.HOME = process.env.USERPROFILE = dir
assert.equal(homedir(), dir)
delete process.env.MAIMEMO_API_TOKEN
delete process.env.MAIMEMO_CONFIG_PATH
delete process.env.MAIMEMO_CACHE_TTL_SECONDS
const file = join(dir, ".config", "memo-api.json")
const secret = randomUUID()
const fallback = randomUUID()
let expected = fallback
let calls = 0
let invalid = 0
let mode: number | "business" | "rejected" | "direct" | "timeout" | "disconnect" | "slow" = 200
let release!: () => void
let started!: () => void
const slow = new Promise<void>(resolve => { release = resolve })
const waiting = new Promise<void>(resolve => { started = resolve })
const upstream = createServer(async (req, res) => {
  if (req.method !== "POST") return res.writeHead(404).end()
  calls++
  let body = ""
  for await (const chunk of req) body += chunk
  if (req.url !== "/open/api/v1/memo/study/get_study_progress" || req.headers["content-type"] !== "application/json" ||
      req.headers.authorization !== "Bearer " + expected || body !== "{}") invalid++
  if (mode === "timeout") return
  if (mode === "disconnect") return res.destroy()
  if (mode === "slow") {
    started()
    await slow
  }
  res.statusCode = typeof mode === "number" ? mode : 200
  const progress = { finished: 41, total: 100, study_time: 386109 }
  res.end(JSON.stringify(mode === "direct" ? progress : { data: { progress }, private: secret,
    success: mode !== "rejected", errors: mode === "business" ? [{ message: secret }] : [] }))
})
upstream.listen(0, "127.0.0.1")
await once(upstream, "listening")
const addr = upstream.address()
assert(addr && typeof addr !== "string")
const base = "http://127.0.0.1:" + addr.port + "/open"
assert.equal((await fetch(base + "/api/v1/study/progress")).status, 404)
process.env.MAIMEMO_API_BASE_URL = base + "/api/v1/"
const { initializeDb, queryOne, run, query } = await import("../infra/db/pool.js")
const { startApiServer, stopApiServer } = await import("../interface/api/server.js")
initializeDb()
run("DROP TABLE maimemo_daily_snapshots")
run("DROP TABLE maimemo_config")
run("CREATE TABLE maimemo_daily_snapshots(date TEXT PRIMARY KEY,finished INTEGER,total INTEGER,remaining INTEGER,study_time_ms INTEGER,updated_at TEXT)")
run("INSERT INTO maimemo_daily_snapshots VALUES ('2000-01-01',0,1,1,0,'legacy')")
initializeDb()
assert.equal(queryOne("SELECT updated_at FROM maimemo_daily_snapshots").updated_at, "legacy")
run("DELETE FROM maimemo_daily_snapshots")
initializeDb()
assert.deepEqual(query("PRAGMA table_info(maimemo_daily_snapshots)").map(row => row.name),
  ["account", "date", "finished", "total", "remaining", "study_time_ms", "updated_at"])
const server = startApiServer({ hostname: "127.0.0.1", port: 0 })
await once(server, "listening")
const address = server.address()
assert(address && typeof address !== "string")
const root = "http://127.0.0.1:" + address.port + "/api"
const mobile = "/mobile/v1"
const path = "/study/maimemo"
const view = "/study/overview?date=2026-12-24"
const preset = "/study/schedule/english1-2028"
const confirm = { confirm: "english1-2028" }
const progress = { finished: 41, total: 100, remaining: 59, completionPercent: 41, studyTimeMs: 386109, studyMinutes: 6 }
function safe(value: unknown) {
  const data = JSON.stringify(value)
  assert(![secret, fallback, "memo-api.json", "private"].some(s => data.includes(s)), "sensitive output")
}
async function call(route: string, body?: unknown, code = 200, token?: string, method = body ? "POST" : "GET", origin?: string) {
  const res = await fetch(root + route, {
    method, body: JSON.stringify(body), headers: {
      "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }), ...(origin && { Origin: origin }),
    },
  })
  assert.equal(res.status, code, method + " " + route + " " + res.status)
  const result = await res.json() as any
  safe(result)
  return result
}

try {
  const { code } = await call("/mobile/pairing-code", {}, 201)
  const { accessToken: token } = await call(mobile + "/pair", { code, name: "offline", appVersion: "test" }, 201)
  const device = (route: string) => call(mobile + route, undefined, 200, token)
  await call(mobile + path, undefined, 401)
  await call(mobile + path, undefined, 401, "invalid")
  await call(path, undefined, 403, token)
  await call(path, undefined, 403, undefined, "GET", "https://invalid.example")
  await call(mobile + preset, confirm, 404, token)
  await call(preset, confirm, 404)
  assert.equal(queryOne("SELECT count(*) n FROM study_plans").n, 0)
  const empty = { yesterdayDate: null, yesterdayFinished: 0, yesterdayTotal: 0, yesterdayRemaining: 0,
    recentUnfinishedDays: 0, recentRemainingTotal: 0 }
  const web = await call(view)
  assert.deepEqual(web.maimemo.carryover, empty)
  assert.deepEqual((await device(path)).carryover, empty)
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-24T00:30:00+08:00") })
  assert.equal((await call(path)).configured, false)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, "{")
  assert.equal((await device(path)).source, "none")
  writeFileSync(file, JSON.stringify({ apiToken: fallback }))
  assert.equal((await call(path)).source, "none")
  process.env.MAIMEMO_CONFIG_PATH = dir
  assert.equal((await call(path)).configured, false)
  process.env.MAIMEMO_CONFIG_PATH = file
  process.env.MAIMEMO_API_TOKEN = " Bearer Bearer "
  assert.equal((await call(path)).configured, false)
  expected = secret
  process.env.MAIMEMO_API_TOKEN = " bEaReR Bearer  " + secret + " "
  mode = "slow"
  const cfg = "/integrations/maimemo/config"
  const test = "/integrations/maimemo/test"
  const put = (body: unknown) => call(cfg, body, 200, undefined, "PUT")
  await call(cfg, undefined, 403, token)
  await call(cfg, {}, 403, token, "PUT")
  await call(test, {}, 403, token)
  await call(cfg, {}, 403, undefined, "PUT", "https://invalid.example")
  const cors = await fetch(root + cfg, { method: "OPTIONS", headers: { Origin: "http://127.0.0.1:5173" } })
  assert.match(cors.headers.get("access-control-allow-methods")!, /PUT/)
  run("UPDATE maimemo_config SET api_key=' Bearer '")
  assert.equal((await call(cfg)).source, "env")
  expected = fallback
  await call(cfg, { apiKey: " Bearer " }, 400, undefined, "PUT")
  await call(test, { apiKey: "Bearer Bearer" }, 400)
  assert.equal((await put({ apiKey: " Bearer Bearer " + fallback + " " })).source, "db")
  assert(queryOne("SELECT api_key FROM maimemo_config").api_key === fallback)
  run("UPDATE maimemo_config SET api_key=?", [" bearer " + fallback + " "])
  const staleRequest = call(path, undefined, 409)
  await Promise.race([waiting, staleRequest.then(() => assert.fail("expected slow upstream"))])
  expected = secret
  assert.equal((await put({ clearApiKey: true })).source, "env")
  const request = call(path + "?refresh=1")
  for (let i = 0; calls < 2 && i < 400; i++) await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(calls, 2)
  const concurrent = device(path)
  await Promise.all([call(view), device(view)])
  assert.equal(calls, 2)
  release()
  await staleRequest
  const first = await request
  assert.equal(first.cached, false)
  assert.equal(first.source, "env")
  assert.deepEqual(first.progress, progress)
  assert.deepEqual((await concurrent).progress, progress)
  const second = await device(path + "?refresh=1")
  assert.equal(second.cached, true)
  assert.equal(calls, 2)
  const overview = await call(view)
  assert.deepEqual(overview, await device(view))
  assert.deepEqual(overview.maimemo, second)
  const snapshots = () => query("SELECT date,finished,total,remaining,study_time_ms,updated_at FROM maimemo_daily_snapshots ORDER BY date")
  assert.deepEqual(snapshots(), [{ date: "2026-12-23", finished: 41, total: 100, remaining: 59,
    study_time_ms: 386109, updated_at: first.fetchedAt }])
  safe(snapshots())
  initializeDb()
  for (const [date, left] of [["15", 50], ["17", 5], ["18", 0]] as const) {
    run("INSERT INTO maimemo_daily_snapshots VALUES ((SELECT account FROM maimemo_config), ?, ?, 100, ?, 0, ?)", ["2026-12-" + date, 100 - left, left, first.fetchedAt])
  }
  const { studyDay } = await import("../domain/study/time.js")
  assert.equal(studyDay(Date.parse("2026-12-24T02:59:59.999+08:00")), "2026-12-23")
  assert.equal(studyDay(Date.parse("2026-12-24T03:00:00+08:00")), "2026-12-24")
  mock.timers.tick(8990000)
  mode = 200
  await call(path)
  const before = snapshots()
  assert.equal(before.at(-1).updated_at, new Date().toISOString())
  mock.timers.tick(10000)
  const carryover = { yesterdayDate: "2026-12-23", yesterdayFinished: 41, yesterdayTotal: 100, yesterdayRemaining: 59,
    recentUnfinishedDays: 2, recentRemainingTotal: 64 }
  const stale = await device(path)
  assert.equal(stale.status, "stale")
  assert.deepEqual(stale.carryover, carryover)
  assert.deepEqual(snapshots(), before)
  mock.timers.tick(5000)
  mode = 500
  assert.equal((await call(path)).status, "error")
  assert.deepEqual(snapshots(), before)
  mock.timers.tick(15000)
  mode = 200
  const live = await call(path)
  const cached = await device(path)
  assert.equal(snapshots().at(-1).date, "2026-12-24")
  assert.equal(snapshots().length, 5)
  for (const r of [live, cached, (await call(view)).maimemo, (await device(view)).maimemo]) assert.deepEqual(r.carryover, carryover)
  const review = (await call("/reviews/daily?date=2026-12-24")).studySummary.carryover
  assert.equal(review.yesterdayRemaining, 59)
  const { studyRecall } = await import("../domain/study/progress.js")
  assert.match(studyRecall(), /墨墨昨日余词59/)
  console.log(JSON.stringify({ web: live, mobile: cached, review, tool: studyRecall() }))
  assert.equal((await call("/status")).topology.maimemo.today.finished, 41)
  assert.equal((await device("/status")).topology, undefined)
  const saved = await call(cfg)
  expected = fallback
  process.env.MAIMEMO_API_BASE_URL = base
  for (mode of [403, 401]) {
    mock.timers.tick(5000)
    assert.deepEqual(await call(test, { apiKey: " Bearer bearer " + fallback + " " }), {
      ok: false, status: "unauthorized", errorMessage: "墨墨 API Key 无效或已过期，请检查后重试",
    })
  }
  await call(test, {}, 429)
  assert.deepEqual(await call(cfg), saved)
  assert.equal((await put({ apiKey: fallback, dailyGoal: 30 })).today, null)
  assert.equal((await put({ book: "English" })).source, "db")
  assert.deepEqual((await call(view)).maimemo.carryover, empty)
  assert.equal((await call(path)).status, "unauthorized")
  assert.equal((await call("/status")).topology.maimemo.status, "error")
  assert.equal((await put({ apiKey: "x" })).maskedKey, "********")
  initializeDb()
  assert.equal((await call(cfg)).source, "db")
  assert.equal((await call(cfg)).errorMessage, null)
  const restored = await put({ apiKey: "" })
  assert.equal(restored.source, "env")
  assert.equal(restored.today.finished, 41)
  expected = secret
  mock.timers.tick(5100)
  mode = "direct"
  process.env.MAIMEMO_API_BASE_URL = base + "/api/v1"
  assert.equal((await call(test, {})).ok, true)
  for (mode of ["business", "rejected"] as const) {
    mock.timers.tick(5000)
    assert.equal((await call(test, {})).status, "error")
  }
  assert.deepEqual(await call(cfg), restored)
  safe(query("SELECT payload FROM events"))
  safe(query("SELECT * FROM maimemo_daily_snapshots"))
  safe(query("SELECT * FROM maimemo_requests"))
  const baseline = calls
  mode = 200
  const client = new Maimemo(() => "today")
  await Promise.all(Array.from({ length: 12 }, () => client.get(false)))
  mock.timers.tick(16000)
  assert.equal((await client.get(false)).cached, true)
  assert.equal(calls, baseline + 1)
  await client.get(true)
  mock.timers.tick(91000)
  await client.get(false)
  assert.equal(calls, baseline + 3)
  for (const failure of [401, 429, 500, "disconnect", "timeout"] as const) {
    for (const snapshot of [false, true]) {
      let day = "today"
      const reader = new Maimemo(() => day, 250)
      if (snapshot) {
        mode = 200
        assert.equal((await reader.get(false)).status, "ok")
        mock.timers.tick(16000)
        day = "tomorrow"
        assert.equal(reader.cached()?.status, "stale")
      }
      mode = failure
      const before: number = calls
      const r = await reader.get(false)
      safe(r)
      assert.equal(r.status, failure === 401 ? "unauthorized" : failure === 429 ? "rate_limited" : "error")
      assert.equal(r.stale, snapshot)
      assert.deepEqual(r.progress, snapshot ? progress : null)
      assert(r.errorMessage && (!snapshot || r.errorMessage.includes("非今日")))
      await reader.get(true)
      assert.equal(calls, before + 1)
    }
  }
  mode = 200
  let localDay = "today"
  const rollover = new Maimemo(() => localDay)
  await rollover.get(false)
  localDay = "next"
  assert.equal((await rollover.get(true)).stale, true)
  mock.timers.tick(16000)
  assert.equal((await rollover.get(false)).cached, false)
  delete process.env.MAIMEMO_API_BASE_URL
  const original = globalThis.fetch
  let target = ""
  try {
    globalThis.fetch = async (url, init) => {
      target = String(url)
      return original(base + "/api/v1/memo/study/get_study_progress", init)
    }
    assert.equal((await new Maimemo(() => "today").get(true)).status, "ok")
    assert.equal(target, "https://open.maimemo.com/open/api/v1/memo/study/get_study_progress")
  } finally {
    globalThis.fetch = original
  }
  assert.equal(invalid, 0)
  await (await import("./diagnosis-contract.js")).verifyDiagnosis(call, token)
  console.log("Maimemo contract passed")
} finally {
  mock.timers.reset()
  release?.()
  upstream.closeAllConnections()
  upstream.close()
  await stopApiServer(server)
}
