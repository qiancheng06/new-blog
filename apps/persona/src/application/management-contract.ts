import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { basename, dirname } from "node:path"
import { tmpdir } from "node:os"

const dir = process.env.PERSONA_DATA_DIR
assert(dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-") &&
  process.env.LLM_PROVIDER === "mock", "use disposable contract runner")
const botKey = process.env.PROJECT_PROGRESS_BOT_TOKEN = randomUUID()
const { initializeDb, queryOne, query, run } = await import("../infra/db/pool.js")
const { insertEvent } = await import("../domain/event/store.js")
const { createApiServer } = await import("../interface/api/server.js")
initializeDb()
run("INSERT INTO projects(id,name) VALUES ('original','Legacy')")
run("ALTER TABLE projects DROP COLUMN allow_bot_auto_progress")
run("ALTER TABLE working_state DROP COLUMN pinned")
for (const queue of ["analysis","background","conversation"]) run("ALTER TABLE " + queue + "_jobs DROP COLUMN cleared_event_id")
initializeDb()
initializeDb()
const server = createApiServer()
server.listen(0, "127.0.0.1")
await once(server, "listening")
const addr = server.address()
assert(addr && typeof addr !== "string")
const root = "http://127.0.0.1:" + addr.port + "/api"
const mobile = "/mobile/v1"
async function call(path: string, data?: object, status = 200, method = data ? "POST" : "GET", token?: string) {
  const response = await fetch(root + path, { method, headers: { "Content-Type": "application/json",
    ...(token && { Authorization: "Bearer " + token }) }, body: JSON.stringify(data) })
  assert.equal(response.status, status, method + " " + path + " " + response.status)
  const raw = await response.text()
  assert(!raw.includes(botKey) && !raw.includes("hidden_marker"))
  return JSON.parse(raw)
}

try {
  const { code } = await call("/mobile/pairing-code", {}, 201)
  const { accessToken } = await call(mobile + "/pair", { code, name: "offline", appVersion: "1" }, 201)
  const device = (path: string, body?: object, status = 200, method = body ? "POST" : "GET") =>
    call(mobile + path, body, status, method, accessToken)
  const project = "/projects/original"
  const path = project + "/progress"
  const bot = "/bot" + path
  const first = { summary: "first", stage: "start", progressPercent: 0, authorType: "bot" }
  assert.equal((await device(project)).project.allowBotAutoProgress, true)
  await call(mobile + path, undefined, 401)
  await call(mobile + path, first, 401, "POST", botKey)
  await call(bot, first, 403, "POST", accessToken)
  process.env.PROJECT_PROGRESS_BOT_TOKEN = accessToken
  await call(bot, first, 403, "POST", accessToken)
  process.env.PROJECT_PROGRESS_BOT_TOKEN = botKey
  await call(path, first, 403)
  await device(path, first, 403)
  await call(project, {}, 403, "PATCH", botKey)
  await call(project, { allowBotAutoProgress: false }, 200, "PATCH")
  initializeDb()
  assert.equal((await call(bot, first, 403, "POST", botKey)).error, "bot_auto_progress_disabled")
  assert.equal((await device(path)).total, 0)
  await device(project, { allowBotAutoProgress: true }, 200, "PATCH")
  const { entryId } = await call(bot, first, 201, "POST", botKey)
  const [entry] = (await device(path)).items
  assert.equal(entry.id, entryId)
  assert.equal(entry.authorType, "bot")
  assert.equal(entry.progressPercent, 0)
  assert.equal((await call("/projects")).items[0].latestProgress.id, entryId)
  const a = path + "/" + entryId
  await device(a, { authorName: "fake" }, 400, "PATCH")
  await call(a, { previousProjectSnapshot: {} }, 400, "PATCH")
  const other = (await call("/projects", { name: "Other" }, 201)).project.id
  await call(a.replace("original", other), { summary: "wrong" }, 404, "PATCH")
  await device(a, { summary: "edited", progressPercent: 20, nextStep: "test" }, 200, "PATCH")
  const b = (await device(path, { summary: "second", progressPercent: 100 }, 201)).entry
  assert.equal(b.previousProjectSnapshot.progressPercent, 20)
  assert.equal(b.authorType, "user")
  const c = (await call(path, { summary: "third", stage: "finish" }, 201)).entry
  await call(project, { allowBotAutoProgress: false }, 200, "PATCH")
  await call(a + "/revert", {})
  assert.equal((await device(a + "/revert", {})).eventId, null)
  await call(a, { summary: "illegal" }, 409, "PATCH")
  assert.equal((await call(project)).project.progressPercent, 100)
  await device(path + "/" + b.id + "/revert", {})
  assert.equal((await call(project)).project.progressPercent, null)
  await call(project, { stage: "manual" }, 200, "PATCH")
  await device(path + "/" + c.id, { stage: "changed" }, 200, "PATCH")
  assert.equal((await call(project)).project.stage, "manual")
  await call(path + "/" + c.id + "/revert", {})
  assert.equal((await device(project)).project.stage, "manual")
  assert.equal((await device(path + "?status=reverted")).total, 3)
  assert.equal((await call(path)).total, 0)

  const reason = "review"
  const timeline = "/memory/timeline"
  const work = "/memory/working-state"
  const counts = async () => (await device("/memory/overview")).counts
  assert.equal((await counts()).workingState, 0)
  await call("/memory/profile", { key: "writing", value: "brief" })
  await device("/memory/topics", { name: "plan", summary: "initial" })
  assert.deepEqual(await counts(), { profile: 1, topics: 1, timelineEvents: 0, pendingProposals: 0, workingState: 0 })
  const item = (await call(timeline, { date: "2026-12-24", summary: "one", type: "shift", pinned: true })).timeline
  const edited = await device(timeline + "/" + item.id, { summary: "two" }, 200, "PATCH")
  assert.equal(edited.timeline.pinned, 1)
  assert.equal(edited.timeline.id, item.id)
  assert.equal((await call(timeline + "/pin", { id: item.id, pinned: false })).timeline.pinned, 0)
  assert.equal((await counts()).timelineEvents, 1)
  await call(timeline + "/state", { id: item.id, state: "archived", reason })
  assert.equal((await counts()).timelineEvents, 0)
  const hidden = insertEvent({ type: "message", source: "telegram", timestamp: new Date().toISOString(),
    payload: { text: "hidden_marker" }, metadata: {} })
  run("INSERT INTO timeline_events(id,date,type,summary,source_event_id) VALUES ('hidden','2026-12-24','shift','example',?)", [hidden.id])
  await device(timeline + "/hidden", { summary: "bad" }, 404, "PATCH")
  await call(timeline + "/pin", { id: "hidden", pinned: true }, 404)
  assert.equal((await counts()).timelineEvents, 0)
  await call(work, { activeTopics: ["one"], currentProjectId: "original", reason })
  await device(work, { pinned: true, currentQuestions: ["next"], reason }, 200, "PATCH")
  assert.equal((await call(work)).items[0].pinned, 1)
  assert.equal((await counts()).workingState, 1)
  await call(work, { state: "suppressed", reason }, 200, "PATCH")
  assert.equal((await counts()).workingState, 0)
  assert.equal((await device(work + "?state=all&offset=1")).items.length, 0)
  await device(work, { state: "active", pinned: false, reason }, 200, "PATCH")
  await call(work, { reason }, 200, "DELETE")
  assert.equal((await device("/working-state")).workingState.current_project_id, null)
  assert.equal((await counts()).workingState, 0)
  run("UPDATE working_state SET state_event_id=?,active_topics='[\"hidden_marker\"]'", [hidden.id])
  assert.equal((await counts()).workingState, 0)
  await device(work, { reason, pinned: true }, 404, "PATCH")
  await verifyQueues(accessToken)
  assert.deepEqual(query("PRAGMA foreign_key_check"), [])
  console.log("Management contract passed")
} finally {
  server.close()
}

async function verifyQueues(token: string) {
  const root = "/system/queues/"
  const list = root + "failures"
  await call(list, undefined, 403, "GET", token)
  await call(list + "?queue=bad", undefined, 400)
  await call(root + "conversation/retry", { all: true, jobId: "x" }, 400)
  await call(root + "analysis/clear-failed", { all: false }, 400)
  const queues = ["background", "analysis", "conversation"]
  for (const queue of queues) {
    for (const suffix of ["clear","retry","keep"]) {
      const event = insertEvent({ type: queue === "analysis" ? "note" : "message", source: "web",
        timestamp: new Date().toISOString(), payload: { text: "test" },
        metadata: suffix === "clear" && queue === "conversation" ? { conversation_id: "mobile:restricted" } : {} })
      const status = suffix === "keep" ? "running" : "failed"
      const id = queue + suffix
      if (queue === "background") {
        run(`INSERT INTO background_jobs(id,type,source_event_id,idempotency_key,status,last_error)
          VALUES (?,'memory_analysis',?,?,?,'Bearer hidden_marker')`, [id, event.id, id, status])
      } else run("INSERT INTO " + queue + "_jobs(id,source_event_id,status) VALUES (?,?,?)", [id, event.id, status])
    }
  }
  assert.equal((await call(list)).items.length, 6)
  assert.equal((await call("/background-jobs?status=failed")).items[0].lastError, "analysis_error")
  const archived = "personal:" + randomUUID()
  run("INSERT INTO chat_conversations VALUES (?,'example','manual','2026-01-01','2026-01-01','2026-01-02',1)", [archived])
  const event = insertEvent({ type: "message", source: "web", timestamp: new Date().toISOString(),
    payload: { text: "test" }, metadata: { chat_scope: archived, conversation_id: archived } })
  run("INSERT INTO conversation_jobs(id,source_event_id,status) VALUES ('archived',?,'failed')", [event.id])
  const restricted = (await call(list + "?queue=conversation")).items.find((v: { id: string }) => v.id === "archived")
  assert.equal(restricted.retryable, false)
  assert.equal((await call(root + "conversation/retry", { jobId: "archived" })).skipped, 1)
  assert.equal((await call(root + "conversation/clear-failed", { jobId: "archived" })).succeeded, 1)
  const cursor = () => queryOne("SELECT * FROM chat_turn_sync WHERE job_id='conversationclear'")
  const saved = cursor()
  assert(saved)
  for (const queue of queues) {
    const retry = root + queue + "/retry"
    const clear = root + queue + "/clear-failed"
    await call(clear, { all: true }, 403, "POST", token)
    assert.equal((await call("/status")).queues[queue].failed, 2)
    const jobId = queue + "retry"
    const results = await Promise.all([call(retry, { jobId }), call(retry, { jobId })])
    assert.equal(results[0].succeeded + results[1].succeeded, 1)
    if (queue === "conversation") assert.equal((await call(retry, { all: true })).reasons.restricted, 1)
    assert.equal((await call(clear, { all: true })).succeeded, 1)
    assert.equal((await call(clear, { jobId })).skipped, 1)
    const status = await call("/status")
    assert.equal(status.queues[queue].failed, 0)
    assert.equal(status[queue === "background" ? "background_tasks" : queue + "_jobs"].failed, 0)
    assert.equal(queryOne("SELECT status FROM " + queue + "_jobs WHERE id=?", [queue + "keep"]).status, "running")
    assert.equal((await call("/" + queue + "-jobs?status=failed")).items.length, 0)
  }
  assert.deepEqual(cursor(), saved)
  assert.equal((await call(list)).items.length, 0)
  initializeDb()
  assert.deepEqual(cursor(), saved)
}
