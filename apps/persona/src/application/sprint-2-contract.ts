import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { insertEvent } from "../domain/event/store.js"
import { createWebCaptureEvent, createWorkspaceEvent } from "../domain/event/types.js"
import { createCoolingProfileProposals } from "../domain/memory-proposal/store.js"
import { buildTelegramEvent } from "../interface/telegram/events.js"
import { config } from "../infra/config/index.js"
import { queryOne, run } from "../infra/db/pool.js"
import { getPendingBackgroundTaskCount } from "./background-tasks.js"
import { deleteCalendarTag } from "./calendar.js"
import { generateDailySummary, getCurrentDailySummaryDate } from "./daily-summary.js"

function api(port: number) {
  return async (path: string, body?: unknown, status = 200, headers: Record<string, string> = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    })
    assert.equal(response.status, status, path)
    return await response.json() as any
  }
}

export function actionProviderFixture(text: string) {
  if (text.includes("破损")) return "invalid json with hidden analysis"
  return JSON.stringify({ critic: "private", actions: [
    null,
    { kind: "todo", draft: { title: "读书", dueDate: "2027-02-29" } },
    { kind: "todo", draft: { title: "读书", payload: "hidden" } },
    { kind: "todo", draft: { title: "读书" }, sourceEventId: "forged" },
    { kind: "todo", draft: { title: "not from this input" } },
    { kind: "todo", draft: { title: "读书", projectId: randomUUID() } },
    { kind: "profile", draft: { key: "x" } },
    { kind: "memoryProposal", draft: { key: "chat_id", proposedValue: "读书" } },
    { kind: "calendar", draft: { title: "读书", tagId: "missing", schedule: {
      kind: "allDay", startDate: "2027-01-01", endDate: "2027-01-02",
    } } },
    { kind: "todo", draft: { title: "读书" } },
    { kind: "todo", draft: { title: "读书" } },
    { kind: "calendar", draft: { title: "讨论", tagId: "meeting", schedule: {
      kind: "timed", startsAt: "2027-02-01T01:00:00Z", endsAt: "2027-02-01T02:00:00Z", timeZone: "Asia/Shanghai",
    } } },
  ] })
}

function count(table: string) {
  return queryOne(`SELECT count(*) AS n FROM ${table}`).n
}

export async function verifyChatActions(port: number, providerPort: number) {
  const request = api(port)
  const chat = (text: string, requestId = randomUUID()) => request("chat", { text, requestId })
  const confirm = (id: string, body: unknown, status = 200, headers = {}) =>
    request(`chat/actions/${id}/confirm`, body, status, headers)
  const ordinary = await chat("今天过得怎么样")
  assert.equal(ordinary.reply, "[mock companion] 今天过得怎么样")
  assert.deepEqual(ordinary.actions, [])
  assert(queryOne("SELECT 1 FROM background_jobs WHERE source_event_id = ?", [ordinary.eventId]))
  for (const text of ["加待办", "安排日程：", "记住偏好 ！", "加待办：密码=hidden", "加待办：chat_id=112233"]) {
    const result = await chat(text)
    assert.deepEqual(result.actions, [])
    assert.doesNotMatch(JSON.stringify(result), /hidden|112233/)
  }

  const deadline = Date.now() + 5000
  while (getPendingBackgroundTaskCount() && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.equal(getPendingBackgroundTaskCount(), 0)
  const counts = () => ["todos", "calendar_events", "memory_proposals", "profile", "timeline_events"].map(count)
  const before = counts()
  const messages = ["加待办：提交周报 @2027-03-01", "安排日程：2027-03-02 项目复盘", "记住偏好：回复简短"]
  const drafts = [
    { kind: "todo", draft: { title: "提交周报", dueDate: "2027-03-01" } },
    { kind: "calendar", draft: { title: "项目复盘", tagId: "personal", schedule: {
      kind: "allDay", startDate: "2027-03-02", endDate: "2027-03-03",
    } } },
    { kind: "memoryProposal", draft: { key: "preference", proposedValue: "回复简短" } },
  ]
  const actions = []
  for (const [i, text] of messages.entries()) {
    const requestId = randomUUID()
    const result = await chat(text, requestId)
    const [action] = result.actions
    assert.match(action.actionId, /^[\da-f-]{36}$/)
    assert.deepEqual(result.actions, [{ actionId: action.actionId, sourceEventId: result.eventId, ...drafts[i] }])
    assert.equal(result.reply, `[mock companion] ${text}`)
    assert.deepEqual((await chat(text, requestId)).actions, result.actions)
    assert.equal(queryOne("SELECT reply_event_id FROM chat_actions WHERE id = ?", [action.actionId]).reply_event_id,
      result.replyEventId)
    assert(!queryOne("SELECT 1 FROM analysis_jobs WHERE source_event_id = ?", [result.eventId]))
    assert(!queryOne("SELECT 1 FROM background_jobs WHERE source_event_id = ?", [result.eventId]))
    actions.push(action)
  }
  assert.deepEqual(counts(), before)
  const [todo, calendar, memory] = actions
  const key = { requestId: "confirm-todo" }
  for (const body of [{}, { requestId: " " }, { requestId: 42 }, { ...key, kind: "todo" },
    { ...key, sourceEventId: todo.sourceEventId }, { ...key, targetId: "x" }, { ...key, draft: todo.draft }]) {
    await confirm(todo.actionId, body, 400)
  }
  await confirm(todo.actionId, key, 400, { "Idempotency-Key": "other" })
  await confirm(todo.actionId, key, 403, { Origin: "https://blocked.invalid" })
  await confirm(todo.actionId, key, 415, { "Content-Type": "text/plain" })
  await confirm(todo.actionId, { requestId: "我".repeat(22000) }, 413)
  await confirm(randomUUID(), key, 404)
  assert.deepEqual(counts(), before)

  const events = count("events")
  run(`CREATE TEMP TRIGGER fail_result BEFORE UPDATE ON chat_actions
       BEGIN SELECT RAISE(ABORT, 'injected result failure'); END`)
  try {
    await confirm(todo.actionId, key, 500)
    assert.deepEqual(counts(), before)
    assert.equal(count("events"), events)
    assert.equal(queryOne("SELECT status FROM chat_actions WHERE id = ?", [todo.actionId]).status, "pending")
  } finally {
    run("DROP TRIGGER fail_result")
  }
  const concurrent = await Promise.all([confirm(todo.actionId, key), confirm(todo.actionId, key)])
  const first = concurrent.find(item => item.duplicate === false)
  assert(first)
  const duplicate = { ...first, duplicate: true }
  assert.deepEqual(concurrent.find(item => item.duplicate === true), duplicate)
  assert.deepEqual(await confirm(todo.actionId, { requestId: "new-key" }), duplicate)
  await confirm(calendar.actionId, key, 409)
  assert.deepEqual(queryOne("SELECT title, due_date, status FROM todos WHERE id = ?", [first.targetId]),
    { title: "提交周报", due_date: "2027-03-01", status: "open" })
  const second = await confirm(calendar.actionId, { requestId: "calendar" })
  assert.deepEqual(queryOne("SELECT title, start_date, end_date, tag_id FROM calendar_events WHERE id = ?", [second.targetId]),
    { title: "项目复盘", start_date: "2027-03-02", end_date: "2027-03-03", tag_id: "personal" })
  const third = await confirm(memory.actionId, { requestId: "memory" })
  assert.deepEqual(queryOne("SELECT source_event_id, status, proposed_value FROM memory_proposals WHERE id = ?", [third.targetId]),
    { source_event_id: memory.sourceEventId, status: "pending", proposed_value: '"回复简短"' })
  for (const [i, result] of [first, second, third].entries()) {
    assert.deepEqual(result, { eventId: result.eventId, kind: drafts[i].kind, targetId: result.targetId, duplicate: false })
    const audit = queryOne("SELECT type, payload FROM events WHERE id = ?", [result.eventId])
    assert.equal(audit.type, "chat_action_confirmed")
    assert.equal(JSON.parse(audit.payload).source_event_id, actions[i].sourceEventId)
  }
  const reviewPath = `memory/proposals/${third.targetId}/review`
  await request(reviewPath, { decision: "accept" }, 400)
  assert.deepEqual(counts(), before.map((n, i) => i < 3 ? n + 1 : n))
  assert(!queryOne("SELECT 1 FROM profile WHERE key = 'preference'"))
  const pending = await request(`memory/proposals?sourceEventId=${memory.sourceEventId}`)
  assert.equal(pending.items[0].status, "pending")
  assert.equal(pending.items[0].source_text, messages[2])
  const today = await request("reviews/daily")
  assert.equal(today.date, getCurrentDailySummaryDate())
  assert.equal(today.captures.limit, 20)
  assert.equal(today.pendingProposals.limit, 20)
  assert(today.pendingProposals.items.some((item: { id: string; sourceEventId: string }) =>
    item.id === third.targetId && item.sourceEventId === memory.sourceEventId))
  const reviewed = await request(reviewPath, { decision: "reject", reason: "偏好仍需观察" })
  assert.equal(reviewed.profile, null)
  assert.deepEqual(await confirm(memory.actionId, { requestId: "memory" }), { ...third, duplicate: true })
  assert.equal((await request("reviews/daily")).pendingProposals.total, today.pendingProposals.total - 1)

  for (const update of ["expires_at = '2000-01-01T00:00:00Z'", "version = 2",
    `reply_event_id = '${ordinary.replyEventId}'`, `draft_json = '{"title":"forged"}'`]) {
    const [action] = (await chat("加待办：测试冲突")).actions
    run(`UPDATE chat_actions SET ${update} WHERE id = ?`, [action.actionId])
    await confirm(action.actionId, { requestId: randomUUID() }, 409)
  }
  assert.equal(count("todos"), before[0] + 1)
  const [stale] = (await chat("安排日程：明天 写总结")).actions
  deleteCalendarTag({ id: stale.draft.tagId, version: 1, fallbackTagId: "focus" })
  await confirm(stale.actionId, { requestId: randomUUID() }, 409)
  assert.equal(count("calendar_events"), before[1] + 1)
  for (const source of [
    { ...createWorkspaceEvent({ text: "加待办：买菜" }), metadata: { visibility: "private" } },
    createWorkspaceEvent({ text: "加待办：买菜" }, { mobileDeviceId: randomUUID() }),
    buildTelegramEvent({ chatId: -123456, userId: 67890, messageId: 65432, text: "加待办：买菜" }).event,
  ]) {
    const [changed] = (await chat("加待办：买菜")).actions
    run("UPDATE chat_actions SET source_event_id = ? WHERE id = ?", [insertEvent(source).id, changed.actionId])
    await confirm(changed.actionId, { requestId: randomUUID() }, 404)
  }
  assert.equal(count("todos"), before[0] + 1)

  config.llmProvider = "deepseek"
  try {
    const ai = { endpoint: `http://127.0.0.1:${providerPort}/v1/chat/completions`,
      model: "local-fixture", backgroundAnalysis: false }
    const text = "加待办：读书，安排日程：讨论"
    const mixed = await request("chat", { text, ai })
    assert.equal(mixed.reply, `custom provider reply: ${text}`)
    assert.deepEqual(mixed.actions.map((item: { kind: string }) => item.kind), ["todo", "calendar"])
    assert.doesNotMatch(JSON.stringify(mixed), /private|forged|hidden|critic|payload/)
    const timed = mixed.actions[1]
    const calendarResult = await confirm(timed.actionId, { requestId: randomUUID() })
    assert.equal(queryOne("SELECT time_zone FROM calendar_events WHERE id = ?", [calendarResult.targetId]).time_zone, "Asia/Shanghai")
    const broken = await request("chat", { text: "加待办：破损", ai })
    assert.equal(broken.reply, "custom provider reply: 加待办：破损")
    assert.deepEqual(broken.actions, [])
    const structured = await request("chat", { text: "加待办：结构泄漏", ai })
    assert.equal(structured.reply, "嗯，我在的。")
    assert.doesNotMatch(JSON.stringify(structured), /provider-only/)
  } finally {
    config.llmProvider = "mock"
  }
}

export async function verifyDailyReview(port: number) {
  const request = api(port)
  const initialZone = config.timeZone
  const date = "2031-03-09" // US spring transition, 23 hours
  config.timeZone = "America/New_York"
  const url = `reviews/daily?date=${date}`
  const start = "2031-03-09T05:00:00.000Z"
  const end = "2031-03-10T04:00:00.000Z"
  const proposal = (id: string, value: unknown, key = "preference") => createCoolingProfileProposals([{
    key, value, confidence: 0.5, cooling_required: true,
  }], id)[0]
  try {
    await request(url, undefined, 403, { Origin: "https://blocked.invalid" })
    for (const invalid of ["2031-02-29", "", "2031-3-09", "today", "2031-03-09T00:00:00Z"]) {
      await request(`reviews/daily?date=${invalid}`, undefined, 400)
    }
    const telegram = buildTelegramEvent({
      chatId: -887766554, userId: 11223344, messageId: 778899, text: "/i 新点子",
    })
    assert(!telegram.shouldReply)
    const idea = insertEvent({ ...telegram.event, timestamp: start })
    const note = insertEvent({ ...createWebCaptureEvent("note", { text: "早间笔记" }), timestamp: start })
    const journal = insertEvent({
      ...createWebCaptureEvent("journal", { text: "睡前日记" }), timestamp: "2031-03-10T03:59:59.999Z",
    })
    const outside = insertEvent({ ...createWebCaptureEvent("journal", { text: "次日" }), timestamp: end })
    insertEvent({ ...createWebCaptureEvent("note", { text: "前夜" }), timestamp: "2031-03-09T04:59:59.999Z" })
    const message = insertEvent({ ...createWorkspaceEvent({ text: "普通聊天" }), timestamp: "2031-03-09T11:00:00Z" })
    const first = proposal(idea.id, { color: "绿色" })
    const last = proposal(message.id, "简单")
    run("UPDATE memory_proposals SET created_at = '2031-03-11 12:00:00' WHERE id = ?", [last.id])
    assert.equal(queryOne("SELECT created_at FROM memory_proposals WHERE id = ?", [last.id]).created_at.slice(0, 10),
      "2031-03-11")
    proposal(outside.id, "次日提案")
    proposal(idea.id, { details: ["转述 11223344"] })
    proposal(note.id, "778899")
    proposal(note.id, "隐私字段", "chat_id")

    const changes = () => queryOne("SELECT total_changes() AS n").n
    const before = changes()
    const result = await request(url)
    assert.equal(result.date, date)
    assert.equal(result.timeZone, config.timeZone)
    const sorted = [idea.id, note.id].sort().concat(journal.id)
    assert.deepEqual(result.captures.items.map((item: { id: string }) => item.id), sorted)
    assert.deepEqual(result.captures.items.find((item: { id: string }) => item.id === idea.id), {
      id: idea.id, source: "telegram", type: "idea", text: "新点子", timestamp: start,
    })
    assert.equal(result.dailySummary, null)
    assert.equal(result.captures.total, 3)
    assert.deepEqual(result.pendingProposals.items, [
      { id: first.id, sourceEventId: idea.id, key: "preference", proposedValue: { color: "绿色" }, createdAt: first.created_at },
      { id: last.id, sourceEventId: message.id, key: "preference", proposedValue: "简单", createdAt: "2031-03-11 12:00:00" },
    ])
    const paged = await request(`${url}&limit=1&captureOffset=2&proposalOffset=1`)
    assert.deepEqual(paged.captures, { items: [result.captures.items[2]], total: 3, limit: 1, offset: 2 })
    assert.deepEqual(paged.pendingProposals, { items: [result.pendingProposals.items[1]], total: 2, limit: 1, offset: 1 })
    const empty = await request(`${url}&limit=101&proposalOffset=99`)
    assert.deepEqual(empty.pendingProposals, { items: [], total: 2, limit: 100, offset: 99 })
    assert.equal(empty.captures.items.length, 3)
    assert.doesNotMatch(JSON.stringify(result), /887766554|11223344|778899|chat_id|payload|metadata|次日|前夜|普通聊天/)
    assert.equal(changes(), before, "reading an absent summary must not write anything")

    const { note: summary } = await generateDailySummary({ date })
    const after = changes()
    const withSummary = await request(url)
    assert.equal(withSummary.dailySummary.summary, summary.summary)
    assert.deepEqual(withSummary.dailySummary.highlights, summary.highlights)
    assert.equal(withSummary.dailySummary.sourceEventId, summary.sourceEventId)
    assert(!("archivePath" in withSummary.dailySummary))
    assert.equal(changes(), after, "reading an existing summary must not refresh or archive")
    run("UPDATE daily_notes SET highlights = ? WHERE date = ?", ['["887766554"]', date])
    assert.equal((await request(url)).dailySummary, null)
    const privateEvent = insertEvent({
      ...createWebCaptureEvent("note", { text: "私有原文" }),
      metadata: { visibility: "private" }, timestamp: "2031-03-09T08:00:00Z",
    })
    proposal(privateEvent.id, "衍生结论")
    proposal(note.id, "转述私有原文")
    const legacy = await generateDailySummary({ date })
    assert(legacy.note.highlights.includes("私有原文"), "old summary fixture must include hidden text")
    const protectedResult = await request(url)
    assert.deepEqual(protectedResult, result, "private sources, derived fields and counts must stay hidden")
    config.timeZone = "Asia/Shanghai"
    const shanghai = await request(url)
    assert.equal(shanghai.timeZone, "Asia/Shanghai")
    assert(!shanghai.captures.items.some((item: { id: string }) => item.id === journal.id))
    assert(shanghai.captures.items.some((item: { text: string }) => item.text === "前夜"))
  } finally {
    config.timeZone = initialZone
  }
}
