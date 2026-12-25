import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:http"
import { mock } from "node:test"
import { diagnose, type Word } from "../domain/study/diagnosis.js"
import { query, run } from "../infra/db/pool.js"
import { maimemoAccount } from "../infra/maimemo.js"

const asOf = "2026-12-24T15:59:59Z"
const row = (id: number, next = "2026-12-24T16:00:00Z") => ({
  voc_id: String(id), add_date: asOf, next_study_date: next, tags: ["STICKING"],
})
const word = (id: number, first_response: Word["first_response"] = "VAGUE"): Word => ({
  voc_id: String(id), voc_spelling: id ? "generation" : "generate", first_response, is_finished: false, is_new: true,
})
function metrics() {
  const test = (words: Word[], records = words.map((_, i) => row(i))) =>
    diagnose(asOf, { finished: 0, total: words.length, study_time: 90000 }, words, records, 0)
  const blank = word(0, "STUDY_RESPONSE_UNSPECIFIED")
  const empty = test([blank])
  assert.equal(empty.summary.knownRate + empty.summary.trueNewDensity, 0)
  assert.equal(empty.batches[0].kind, "mixed")
  const sample = test([blank, word(1, "FORGET")])
  assert.deepEqual(sample.summary, { finished: 0, total: 2, studyMinutes: 2, newCount: 2, reviewCount: 0,
    unstartedCount: 1, inProgressCount: 1, trueNewCount: 1, knownRate: 0, trueNewDensity: 1 })
  assert.deepEqual(sample.cognateClusters, [["generate", "generation"]])
  const batch = (known: number, wf: number) => Array.from({ length: 20 }, (_, i) =>
    word(i, i < wf ? "WELL_FAMILIAR" : i < known ? "FAMILIAR" : "VAGUE"))
  assert.equal(test(batch(13, 0)).batches[0].kind, "screening")
  assert.equal(test(batch(7, 1)).batches[0].kind, "mixed")
  assert.equal(test(batch(7, 0)).batches[0].kind, "high_density")
  const mixed = [...batch(13, 0), ...batch(7, 0)].map((w, i) => ({ ...w, voc_id: String(i) }))
  assert.equal(test(mixed, mixed.map((_, i) => ({ ...row(i), add_date: i < 20 ? "2026-12-20" : asOf })).reverse()).forecast.riskLevel, "watch")
  const days = [asOf, "2026-12-24T16:00:00Z", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29",
    "2026-12-30", "2026-12-31", "2027-01-01", "2126-12-24"]
  const load = test([], days.map((date, i) => ({ ...row(i, date), last_response: "WELL_FAMILIAR" }))).forecast
  assert.deepEqual(load.next3Days.map(r => r.due), [1, 1, 1])
  assert.equal(load.next3dTotal, 3)
  assert.equal(load.next7dTotal, 7)
  for (const [n, level] of [[149, "safe"], [150, "watch"], [249, "watch"], [250, "avalanche_risk"]] as const) {
    for (const day of days.slice(1, 4)) assert.equal(test([], Array.from({ length: n }, (_, i) => row(i, day))).forecast.riskLevel, level)
  }
  assert.equal(test([], Array.from({ length: 250 }, (_, i) => row(i, days[7]))).forecast.riskLevel, "watch")
  const words = Array.from({ length: 250 }, (_, i) => word(i))
  assert.equal(test(words.slice(0, 100)).forecast.riskLevel, "safe")
  assert.equal(test(words.slice(0, 101)).forecast.riskLevel, "watch")
  const backlog = test(words.map(w => ({ ...w, is_new: false })), words.map((_, i) => row(i, asOf)))
  assert.equal(backlog.forecast.riskLevel, "avalanche_risk")
  assert.equal(backlog.recommendations[0].code, "pause")
}

type Call = (route: string, body?: unknown, code?: number, token?: string, method?: string, origin?: string) => Promise<any>
export async function verifyDiagnosis(call: Call, bearer: string) {
  metrics()
  const web = "/study/maimemo/diagnosis", mobile = "/mobile/v1" + web
  const refresh = web + "?refresh=1"
  const put = (apiKey: string) => call("/integrations/maimemo/config", { apiKey }, 200, undefined, "PUT")
  delete process.env.MAIMEMO_API_TOKEN
  assert.equal((await call(web)).status, "unconfigured")
  const key = randomUUID()
  process.env.MAIMEMO_API_TOKEN = randomUUID()
  await put(key)
  let expected = key, mode = "normal", calls = 0, invalid = 0
  let start!: () => void, release!: () => void
  const started = new Promise<void>(resolve => { start = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  let startBurst!: () => void, releaseBurst!: () => void
  const burstStarted = new Promise<void>(resolve => { startBurst = resolve })
  const burstGate = new Promise<void>(resolve => { releaseBurst = resolve })
  const server = createServer(async (req, res) => {
    calls++
    if (req.method !== "GET" || req.headers.authorization !== "Bearer " + expected) invalid++
    const send = (value: unknown) => res.end(JSON.stringify(value))
    if (mode === "slow") { start(); await gate }
    if (mode === "burst" && req.url === "/study/progress") { startBurst(); await burstGate }
    if (mode === "timeout") return
    if (mode === "fail") return res.writeHead(500).end(key)
    const many = mode === "pages" || mode === "gap"
    const total = many ? 1001 : 2
    const offset = req.url?.endsWith("&offset=1000") ? 1000 : 0
    const ids = Array.from({ length: Math.min(1000, total - offset) }, (_, i) => i + offset)
    const suffix = "?limit=1000" + (offset ? "&offset=1000" : "")
    if (req.url === "/study/progress") return send({ progress: { finished: 0, total, study_time: 90000 } })
    if (req.url === "/study/today" + suffix) return send({ today_items: ids.map(i => word(i)), total })
    if (req.url === "/study/records" + suffix) return send({ total, records: ids.map(i => ({
      ...row(mode === "gap" && offset ? 0 : i, "2126-12-24"), tags: mode === "tags" ? undefined : [],
    })) })
    if (mode === "tags" && req.url === "/study/records?tag=STICKING&limit=1000") return send({ count: 1, records: [row(1)] })
    invalid++
    res.writeHead(400).end()
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const addr = server.address()
  assert(addr && typeof addr !== "string")
  process.env.MAIMEMO_API_BASE_URL = "http://127.0.0.1:" + addr.port
  try {
    await call(mobile, undefined, 401)
    await call(mobile, undefined, 401, "bad")
    await call(web, undefined, 403, bearer)
    await call(web, undefined, 403, undefined, "GET", "https://invalid.example")
    assert.equal(calls, 0)
    const first = await call(web)
    assert.equal(first.status, "ok")
    assert(!JSON.stringify(first).includes(key))
    assert.deepEqual(await call(mobile, undefined, 200, bearer), { ...first, cached: true })
    assert.equal(calls, 3)
    mode = "tags"
    assert.equal((await call(mobile + "?refresh=1", undefined, 200, bearer)).forecast.stickingCount, 1)
    assert.equal(calls, 7)
    mode = "fail"
    mock.timers.tick(90000)
    const stale = await call(web)
    assert(stale.stale && stale.cached && stale.status === "error" && !JSON.stringify(stale).includes(key))
    mode = "pages"
    assert.equal((await call(refresh)).summary.newCount, 1001)
    assert.equal(calls, 13)
    mode = "gap"
    const gap = await call(refresh)
    assert(gap.partial && gap.forecast.riskLevel === "watch")
    mode = "slow"
    const old = call(refresh, undefined, 409)
    await Promise.race([started, old.then(() => assert.fail("missing pending request"))])
    expected = randomUUID()
    await put(expected)
    mode = "fail"
    const changed = await call(web)
    assert(!changed.stale && !changed.summary)
    release()
    await old
    assert.equal(invalid, 0)
    expected = key
    await put(key)
    mock.timers.tick(60000)
    mode = "burst"
    const before = calls
    const burst = Promise.all(Array.from({ length: 20 }, () => call(refresh)))
    await Promise.race([burstStarted, burst])
    await Promise.race([new Promise(resolve => setTimeout(resolve, 150)), burst])
    releaseBurst()
    await burst
    mode = "normal"
    assert.equal(calls, before + 3)
    const account = maimemoAccount(key)
    const fill = (n: number, age: number) => run(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<?)
      INSERT INTO maimemo_requests SELECT ?,? FROM seq`, [n, account, Date.now() - age])
    fill(16, 0)
    assert.equal((await call("/study/maimemo?refresh=1")).status, "ok")
    assert.equal((await call(refresh)).status, "rate_limited")
    mock.timers.tick(10000)
    fill(20, 10000)
    assert.equal((await call(refresh)).status, "rate_limited")
    mock.timers.tick(60000)
    const used = query("SELECT * FROM maimemo_requests WHERE account=?", [account])
    fill(2000 - used.length, 60000)
    assert.equal((await call(refresh)).status, "rate_limited")
    assert.equal(calls, before + 4)
    mock.timers.tick(18_000_000)
    assert.equal((await call(refresh)).status, "ok")
    mode = "timeout"
    const timedOut = await call(refresh)
    assert(timedOut.stale && timedOut.status === "error" && !JSON.stringify(timedOut).includes(key))
    assert.equal(invalid, 0)
    run("UPDATE mobile_access_tokens SET expires_at='2001-01-01'")
    await call(mobile, undefined, 401, bearer)
    run("UPDATE mobile_access_tokens SET expires_at='2099-01-01'")
    run("UPDATE mobile_devices SET revoked_at=datetime('now')")
    await call(mobile, undefined, 401, bearer)
    assert(!JSON.stringify(query("SELECT * FROM maimemo_requests")).includes(key))
  } finally {
    release()
    releaseBurst()
    server.closeAllConnections()
    server.close()
  }
}
