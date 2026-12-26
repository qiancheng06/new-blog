import assert from "node:assert/strict"
import { once } from "node:events"
import { mkdirSync, readdirSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { mock } from "node:test"
import { randomUUID } from "node:crypto"
import { Bot } from "grammy"

const dir = process.env.PERSONA_DATA_DIR
assert(dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-") &&
  process.env.LLM_PROVIDER === "mock", "use run-contract.mjs")
const vault = join(dir, "vault")
mkdirSync(vault)
const origin = "http://tauri.localhost"
const sync = randomUUID(), oldSync = randomUUID(), old = randomUUID(), key = randomUUID(), memo = randomUUID()
const token = "123456:" + randomUUID(), chat = 123456789
const secrets = [sync, oldSync, old, key, memo, token, String(chat), vault]
const safe = (raw: string) => { for (const v of secrets) assert(!raw.includes(v), "private data in response or audit") }

const received: { url: string; auth?: string; body: any }[] = []
let redirect = false
const upstream = createServer(async (req, res) => {
  let body = ""
  for await (const chunk of req) body += chunk
  received.push({ url: req.url!, auth: req.headers.authorization, body: body ? JSON.parse(body) : null })
  if (redirect) return res.writeHead(307, { Location: "/trap" }).end(token)
  res.setHeader("Content-Type", "application/json")
  if (req.url === "/getMe") return res.end(JSON.stringify({ ok: true, result: { username: "offline_bot", id: chat } }))
  if (req.url?.endsWith("get_study_progress")) return res.end(JSON.stringify({ finished: 2, total: 3, study_time: 90 }))
  res.end(JSON.stringify({ choices: [{ message: { content: "OK" } }] }))
})
upstream.listen(0, "127.0.0.1")
await once(upstream, "listening")
const addr = upstream.address()
assert(addr && typeof addr !== "string")
const base = "http://127.0.0.1:" + addr.port
const url = base + "/v1/chat/completions"
Object.assign(process.env, {
  LLM_PROVIDER: "deepseek", OPENAI_API_KEY: old, PERSONA_COMPANION_ENDPOINT: base + "/original",
  PERSONA_LLM_ALLOWED_ENDPOINTS: url, MAIMEMO_API_BASE_URL: base,
  PERSONA_MAIN_AUTOSTART: "0", OBSIDIAN_VAULT_PATH: vault, PERSONA_DAILY_SUMMARY_ENABLED: "false",
  PERSONA_OBSIDIAN_SNAPSHOT_ENABLED: "false", ORCA_SYNC_TOKEN: oldSync,
})
let polling = 0, starts = 0
let finish: () => void
Bot.prototype.start = async function (options) {
  starts++
  polling++
  await options?.onStart?.({} as typeof this.botInfo)
  await new Promise<void>(resolve => { finish = resolve })
}
Bot.prototype.stop = async () => { polling--; finish() }
Bot.prototype.isRunning = () => polling > 0

const original = globalThis.fetch
globalThis.fetch = async (target, init) => {
  if (target === "https://api.telegram.org/bot" + token + "/getMe") {
    assert.equal(init?.redirect, "error")
    return original(base + "/getMe", init)
  }
  assert.equal(new URL(String(target)).hostname, "127.0.0.1")
  return original(target, init)
}
const { startPersonaRuntime } = await import("../main/index.js")
const { config } = await import("../infra/config/index.js")
const { callCompanion } = await import("../infra/llm/deepseek.js")
const { query, run } = await import("../infra/db/pool.js")
const { updateScheduler, schedulers, stopSchedulers } = await import("./schedulers.js")
const start = () => startPersonaRuntime({ api: { port: 0 } })
let runtime = start()
let root = ""
async function listen() {
  await once(runtime.apiServer, "listening")
  const address = runtime.apiServer.address()
  assert(address && typeof address !== "string")
  root = "http://127.0.0.1:" + address.port + "/api"
}
const m = "/mobile/v1"
async function call(path: string, method = "GET", body?: object, bearer?: string, expected = 200, site?: string) {
  const response = await fetch(root + path, { method, body: JSON.stringify(body), headers: {
    "Content-Type": "application/json", "User-Agent": "Windows", "X-Platform": "windows",
    ...(site && { Origin: site }), ...(bearer && { Authorization: "Bearer " + bearer }),
  } })
  assert.equal(response.status, expected, method + " " + path + " got " + response.status)
  if (site === origin && path.startsWith(m) && expected === 200) assert.equal(response.headers.get("access-control-allow-origin"), origin)
  const raw = await response.text()
  safe(raw)
  return JSON.parse(raw)
}
async function pair(platform: string) {
  const { code } = await call("/mobile/pairing-code", "POST", {}, undefined, 201)
  return (await call(m + "/pair", "POST", { code, platform }, undefined, 201, origin)).accessToken as string
}
try {
  await listen()
  const win = await pair("windows"), android = await pair("android")
  const desktop = (path: string, body?: object, method = body ? "PUT" : "GET", expected = 200) =>
    call(m + path, method, body, win, expected, origin)
  const orca = "/integrations/orca/config", llm = "/integrations/llm/config"
  const tg = "/integrations/telegram/config", mm = "/integrations/maimemo/config"
  const tasks = "/system/schedulers"
  for (const path of [mm, llm, tg, orca, tasks, "/system/queues/failures"]) {
    await call(m + path, "GET", undefined, undefined, 401, origin)
    await call(m + path, "GET", undefined, "bad", 401)
    await call(m + path, "GET", undefined, android, 403, origin)
    await call(m + path, "PUT", { platform: "windows" }, android, 403)
    await call(path, "GET", undefined, win, 403)
    await call(path, "GET", undefined, undefined, 403, origin)
    assert.deepEqual(await desktop(path), await call(path))
  }
  for (const path of [llm, tasks + "/daily_summary"]) {
    const response = await fetch(root + m + path, { method: "OPTIONS", headers: { Origin: origin,
      "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,content-type" } })
    assert.equal(response.status, 204)
    assert.match(response.headers.get("access-control-allow-headers")!, /Authorization/)
    assert.match(response.headers.get("access-control-allow-methods")!, /PUT/)
  }
  for (const path of [llm, "/mobile/devices", m + "/process/shutdown"]) {
    const pre = await fetch(root + path, { method: "OPTIONS", headers: { Origin: origin } })
    assert.equal(pre.status, 403)
    assert(!pre.headers.has("access-control-allow-origin"))
  }
  assert.equal((await call(m + "/status", "GET", undefined, android)).topology, undefined)
  assert.deepEqual((await desktop("/status")).topology, (await call("/status")).topology)
  assert.deepEqual(Object.keys((await desktop("/status")).topology).sort(),
    ["llm", "maimemo", "orca", "queues", "schedulers", "telegram"])
  await desktop(orca, { syncToken: win }, "PUT", 400)
  await desktop(orca, { enabled: true, syncToken: sync, staleAfterSeconds: 10 })
  const sample = { schemaVersion: 1, generatedAt: new Date().toISOString(), sourceHost: "pc", bots: [], items: [],
    summary: { botsTotal: 1, itemsOpen: 2, needsYou: 1, inProgress: 1, waiting: 0, planned: 0, activeWorkers: 1 } }
  await call("/orca/snapshot", "POST", sample, oldSync, 401)
  await call("/orca/snapshot", "POST", sample, sync)
  assert.equal((await desktop("/status")).topology.orca.needsYou, 1)
  await desktop(orca, { enabled: false })
  await call("/orca/snapshot", "POST", sample, sync, 503)
  await call(orca, "PUT", { staleAfterSeconds: 12 })
  assert.equal((await desktop(orca)).staleAfterSeconds, 12)
  await desktop(mm, { apiKey: memo })
  assert((await desktop("/integrations/maimemo/test", {}, "POST")).ok)
  assert.equal(received.at(-1)?.auth, "Bearer " + memo)

  await desktop(tg, { enabled: true, botToken: token, allowedChatIds: [chat] })
  assert.equal((await desktop(tg)).status, "running")
  await desktop(tg, { allowedChatIds: [-chat] })
  assert.deepEqual(config.telegramAllowedChatIds, [-chat])
  assert.equal(starts, 1)
  assert.equal((await desktop("/integrations/telegram/test", {}, "POST")).username, "offline_bot")
  await desktop(tg, { botToken: "98765:" + randomUUID() })
  assert.equal(starts, 2)
  assert.equal(polling, 1)
  await desktop(tg, { enabled: false, botToken: null, allowedChatIds: null })
  assert.equal(polling, 0)

  await desktop(llm, { apiKey: "********" }, "PUT", 400)
  await desktop(llm, { baseUrl: url }, "PUT", 400)
  await desktop(llm, { baseUrl: base + "/trap", apiKey: key }, "PUT", 400)
  await desktop(llm, { baseUrl: url, apiKey: key, model: "test-model" })
  assert((await desktop("/integrations/llm/test", {}, "POST")).ok)
  assert.deepEqual(received.at(-1)?.body.messages, [{ role: "user", content: "Reply OK" }])
  assert.equal(await callCompanion("fixture", "hi"), "OK")
  assert.equal(received.at(-1)?.url, "/v1/chat/completions")
  assert.equal(received.at(-1)?.auth, "Bearer " + key)
  assert.equal(received.at(-1)?.body.model, "test-model")
  await call(llm, "PUT", { model: "second-model" })
  assert.equal((await call("/integrations/llm/test", "POST", {})).model, "second-model")
  assert.equal(received.at(-1)?.body.model, "second-model")
  redirect = true
  assert(!(await desktop("/integrations/llm/test", {}, "POST")).ok)
  await assert.rejects(callCompanion("fixture", "hi"))
  assert(!received.some(r => r.url === "/trap"))
  redirect = false

  config.llmProvider = "mock"
  for (const id of ["daily_summary", "obsidian_snapshot"]) {
    const path = tasks + "/" + id
    const ran = await desktop(path + "/run", {}, "POST")
    assert(ran.ok && !ran.enabled && !ran.nextRunAt && ran.lastStatus === "succeeded")
    assert((await desktop(path, { enabled: true, scheduleTime: "10:20" })).nextRunAt)
    assert.equal((await desktop(path, { enabled: false })).nextRunAt, null)
  }
  assert(readdirSync(vault, { recursive: true }).filter(p => String(p).endsWith(".md")).length >= 2)
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.parse("2031-01-01T10:00:00+08:00") })
  const attempts = () => query("SELECT * FROM persona_snapshot_runs").length
  const n = attempts()
  updateScheduler("obsidian_snapshot", { enabled: true, scheduleTime: "10:01" })
  updateScheduler("obsidian_snapshot", { scheduleTime: "10:02" })
  mock.timers.tick(60000)
  assert.equal(attempts(), n)
  mock.timers.tick(60000)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(attempts(), n + 1)
  assert.equal(schedulers()[1].lastStatus, "succeeded")
  updateScheduler("obsidian_snapshot", { enabled: false })
  mock.timers.tick(86400000)
  assert.equal(attempts(), n + 1)
  stopSchedulers()
  mock.timers.reset()
  config.llmProvider = "deepseek"
  await runtime.stop()
  config.llmModel = "reset"
  config.orcaSyncToken = ""
  config.obsidianSnapshotTime = "00:00"
  runtime = start()
  await listen()
  assert.equal((await desktop(tasks)).schedulers[1].scheduleTime, "10:02")
  assert.equal((await desktop(orca)).enabled, false)
  assert.equal((await desktop(orca)).maskedToken, "********")
  assert.equal((await desktop(llm)).model, "second-model")
  assert.equal(await callCompanion("fixture", "hi"), "OK")
  assert.equal(received.at(-1)?.auth, "Bearer " + key)
  assert.equal((await desktop(llm, { apiKey: null })).configured, false)
  await runtime.stop()
  runtime = start()
  await listen()
  assert.equal((await desktop(llm)).configured, false)
  await assert.rejects(callCompanion("fixture", "hi"))
  assert.equal((await desktop(orca, { syncToken: null })).configured, false)
  safe(JSON.stringify(query("SELECT payload,metadata FROM events")))
  run("UPDATE mobile_access_tokens SET expires_at='2001-01-01'")
  await desktop(llm, undefined, "GET", 401)
  run("UPDATE mobile_access_tokens SET expires_at='2099-01-01'")
  await call(m + "/session/revoke", "POST", {}, win)
  await desktop(tg, undefined, "GET", 401)
  console.log("Topology contract passed")
} finally {
  mock.timers.reset()
  await runtime.stop()
  upstream.closeAllConnections()
  upstream.close()
  globalThis.fetch = original
}
