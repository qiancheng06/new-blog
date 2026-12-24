import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { homedir, tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { mock } from "node:test"
import { Maimemo } from "../infra/maimemo.js"
import type { Block } from "../domain/study/plan.js"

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
let mode: number | "timeout" | "disconnect" | "slow" = 200
let release!: () => void
let started!: () => void
const slow = new Promise<void>(resolve => { release = resolve })
const waiting = new Promise<void>(resolve => { started = resolve })
const upstream = createServer(async (req, res) => {
  calls++
  let body = ""
  for await (const chunk of req) body += chunk
  if (req.method !== "POST" || req.url !== "/open/api/v1/study/get_study_progress" ||
      req.headers.authorization !== "Bearer " + expected || body !== "{}") invalid++
  if (mode === "timeout") return
  if (mode === "disconnect") return res.destroy()
  if (mode === "slow") {
    started()
    await slow
  }
  res.statusCode = typeof mode === "number" ? mode : 200
  res.end(JSON.stringify({ progress: { finished: 41, total: 100, study_time: 386109 }, private: secret }))
})
upstream.listen(0, "127.0.0.1")
await once(upstream, "listening")
const addr = upstream.address()
assert(addr && typeof addr !== "string")
process.env.MAIMEMO_API_BASE_URL = "http://127.0.0.1:" + addr.port + "/open/api/v1/"
const { initializeDb, queryOne } = await import("../infra/db/pool.js")
const { startApiServer, stopApiServer } = await import("../interface/api/server.js")
initializeDb()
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
  await call(mobile + preset, confirm, 403, token)
  await call(preset, confirm, 403, undefined, "POST", "https://invalid.example")
  await call(preset, {}, 400)
  assert.equal(queryOne("SELECT count(*) n FROM study_plans").n, 0)
  const apply = () => call(preset, confirm)
  const results = await Promise.all([apply(), apply()])
  const repeated = { inserted: 0, preserved: 315, conflicts: [] }
  assert.deepEqual(results.sort((a, b) => a.inserted - b.inserted), [repeated, { inserted: 315, preserved: 0, conflicts: [] }])
  const { blocks } = await call("/study/blocks?startDate=2026-12-24&endDate=2027-02-28") as { blocks: Block[] }
  const web = await call(view)
  assert.equal(web.subjects.length, 4)
  assert.equal(web.maimemo, undefined)
  const subjectId = web.subjects.find((s: any) => s.key === "english1").id
  assert.equal(blocks.length, 315)
  let sundays = 0
  for (let i = 0; i < 67; i++) {
    const date = new Date(Date.UTC(2026, 11, 24 + i))
    const key = date.toISOString().slice(0, 10)
    const sunday = date.getUTCDay() === 0
    if (sunday) sundays++
    const day = blocks.filter(b => b.date === key)
    assert.deepEqual(day.map(b => [b.startsAt.slice(11, 16), b.endsAt.slice(11, 16), b.durationMinutes, b.dayOffset]), [
      ["10:00", "10:30", 30, 0], ["14:30", "15:30", 60, 0], ["19:30", "20:00", 25, 0],
      ["21:30", "22:30", 60, 0], ["00:30", "00:40", 10, 1],
    ].slice(sunday ? 2 : 0))
    assert.equal(day.reduce((n, b) => n + b.durationMinutes, 0), sunday ? 95 : 185)
    assert(day.every(b => b.subjectId === subjectId && b.startsAt.endsWith("+08:00")))
    assert.equal(day.filter(b => b.title.includes("周日纯复习")).length, sunday ? 2 : 0)
  }
  assert.equal(sundays, 10)
  assert.equal(blocks.at(-1)!.endsAt, "2027-03-01T00:40:00+08:00")
  const patch = (b: Block, status: string) => call(mobile + "/study/blocks/" + b.id, { status }, 200, token, "PATCH")
  for (const b of [blocks[2], blocks[4], blocks.at(-1)!]) {
    assert.equal((await patch(b, "done")).block.durationMinutes, b.durationMinutes)
  }
  initializeDb()
  assert.deepEqual(await apply(), repeated)
  assert.equal((await device("/reviews/daily?date=2026-12-24")).studySummary.doneMinutes, 35)
  const date = "2027-03-01"
  const add = (start: string, end: string, status: number) => call("/study/blocks", {
    subjectId, date, startsAt: date + "T" + start + ":00+08:00", endsAt: end,
  }, status)
  await add("00:35", date + "T00:45:00+08:00", 409)
  await add("00:00", date + "T00:30:00+08:00", 201)
  await add("10:00", date + "T10:30:00+08:00", 201)
  await add("23:00", "2027-03-02T00:00:00+08:00", 201)
  await call("/study/blocks/" + blocks.at(-1)!.id, undefined, 200, undefined, "DELETE")
  await add("00:30", date + "T00:40:00+08:00", 201)
  assert.deepEqual(await apply(), { inserted: 0, preserved: 314, conflicts: [blocks.at(-1)!.id] })

  assert.equal((await call(path)).configured, false)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, "{")
  assert.equal((await device(path)).source, "none")
  writeFileSync(file, JSON.stringify({ apiToken: fallback }))
  assert.equal((await call(path)).source, "config_file")
  process.env.MAIMEMO_CONFIG_PATH = dir
  assert.equal((await call(path)).configured, false)
  process.env.MAIMEMO_CONFIG_PATH = file
  expected = process.env.MAIMEMO_API_TOKEN = secret
  mode = "slow"
  const request = call(path + "?refresh=1")
  await Promise.race([waiting, request.then(() => assert.fail("expected slow upstream"))])
  const concurrent = device(path)
  await Promise.all([call(view), device(view)])
  assert.equal(calls, 2)
  release()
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
  console.log(JSON.stringify({ results, web: first, mobile: second, overview: { todayBlocks: overview.todayBlocks, maimemo: overview.maimemo } }))
  mode = 200
  mock.timers.enable({ apis: ["Date"], now: Date.now() })
  const client = new Maimemo(() => "today")
  await Promise.all(Array.from({ length: 12 }, () => client.get(false)))
  mock.timers.tick(16000)
  assert.equal((await client.get(false)).cached, true)
  assert.equal(calls, 3)
  await client.get(true)
  mock.timers.tick(91000)
  await client.get(false)
  assert.equal(calls, 5)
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
  assert.equal(invalid, 0)
  console.log("English preset and Maimemo contract passed")
} finally {
  mock.timers.reset()
  release?.()
  upstream.closeAllConnections()
  upstream.close()
  await stopApiServer(server)
}
