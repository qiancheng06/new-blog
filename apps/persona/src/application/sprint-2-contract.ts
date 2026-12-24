import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { insertEvent } from "../domain/event/store.js"
import { createWebCaptureEvent, createWorkspaceEvent } from "../domain/event/types.js"
import { createCoolingProfileProposals } from "../domain/memory-proposal/store.js"
import { buildTelegramEvent } from "../interface/telegram/events.js"
import { config } from "../infra/config/index.js"
import { initializeDb, queryOne, run } from "../infra/db/pool.js"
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

export interface ProviderRecord {
  body: Record<string, unknown>
  authorization?: string
  session?: string | string[]
  key?: string | string[]
  aborted?: boolean
}

export function actionProviderFixture(text: string) {
  if (text.includes("破损")) return { message: { content: "invalid json with hidden analysis" } }
  if (text.includes("skydev")) {
    const content = JSON.stringify({ actions: [
      ...["评估 skydev 接入可行性", "记个待办：更换门锁", "顺便安排火星旅行", "skydev 密码=private", "skydev " + "x".repeat(501)]
        .map(title => ({ kind: "todo", draft: { title } })),
      { kind: "calendar", draft: { title: "讨论 skydev 方案", tagId: "meeting",
        schedule: { kind: "allDay", startDate: "2027-04-01", endDate: "2027-04-02" } } },
    ] })
    const fence = "```" + (text.includes("无标签") ? "" : "json") + "\n" + content + "\n```"
    return { message: { content: text.includes("多余") ? "explanation " + fence : fence } }
  }
  const call = (name: string, draft: unknown) => ({
    type: "function", id: randomUUID(), function: { name, arguments: typeof draft === "string" ? draft : JSON.stringify(draft) },
  })
  const calls = [
    call("terminal", { title: "社团大会" }),
    call("create_todo", "not JSON"),
    call("create_todo", { title: "不相关" }),
    call("propose_memory", { key: "preference", proposedValue: "社团大会" }),
    call("create_calendar_event", { tagId: "meeting", title: "社团大会", schedule: {
      kind: "timed", timeZone: "Asia/Shanghai", startsAt: "2027-03-08T19:00:00+08:00", endsAt: "2027-03-08T21:00:00+08:00",
    } }),
  ]
  if (text.includes("先写结论")) calls.push(call("propose_memory", { key: "report_style", proposedValue: "周报结论优先" }))
  if (text.includes("记住")) calls.push(call("propose_memory", { key: "preference", proposedValue: "回复简短" }))
  if (text.includes("周报")) calls.push(call("create_todo", { title: "交周报", dueDate: "2027-03-02" }))
  if (!text.includes("读书")) return {
    finish_reason: "tool_calls", message: {
      content: null, tool_calls: text.includes("参数非法") ? [calls[1]] : calls,
      ...(text.includes("拒绝") ? { refusal: "provider-only" } : {}),
    },
  }
  return { message: { content: JSON.stringify({ critic: "private", actions: [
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
  ] }) } }
}

function count(table: string) {
  return queryOne(`SELECT count(*) AS n FROM ${table}`).n
}

export async function verifyChatActions(port: number, providerPort: number, requests: ProviderRecord[]) {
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
    assert(queryOne("SELECT 1 FROM background_jobs WHERE source_event_id=?", [result.eventId]))
    assert.doesNotMatch(JSON.stringify(result), /hidden|112233/)
  }

  const deadline = Date.now() + 5000
  while (getPendingBackgroundTaskCount() && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.equal(getPendingBackgroundTaskCount(), 0)
  const counts = () => ["todos", "calendar_events", "memory_proposals", "profile", "timeline_events"].map(count)
  await verifySpokenActions(request)
  await verifyTodoDelivery(request)
  const before = counts()
  const messages = ["记一下：提交周报 @2027-03-01", "安排日程：2027-03-02 项目复盘", "记住偏好：回复简短"]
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
    assert.equal(queryOne("SELECT COUNT(*) AS n FROM background_jobs WHERE source_event_id = ?", [result.eventId]).n,
      action.kind === "memoryProposal" ? 0 : 1)
    actions.push(action)
  }
  for (let i = 0; i < 200 && getPendingBackgroundTaskCount(); i++) await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(counts()[4], before[4] + 2)
  before[4] += 2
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
  await request("chat/actions/" + todo.actionId + "/undo", { requestId: "pending-undo" }, 409)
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
  await request(reviewPath, { decision: "accept", proposedValue: "" }, 400)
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
    const [action] = (await chat("记一下：测试冲突")).actions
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
    const [changed] = (await chat("记一下：买菜")).actions
    run("UPDATE chat_actions SET source_event_id = ? WHERE id = ?", [insertEvent(source).id, changed.actionId])
    await confirm(changed.actionId, { requestId: randomUUID() }, 404)
  }
  assert.equal(count("todos"), before[0] + 1)
  for (const card of [calendar, memory]) {
    await request("chat/actions/" + card.actionId + "/undo", { requestId: randomUUID() }, 409)
  }
  const manual = "chat/actions/" + todo.actionId + "/undo"
  await request(manual, key, 409)
  const undone = await request(manual, { requestId: "manual-undo" })
  assert.equal(undone.targetId, first.targetId)
  assert.equal(undone.undone, true)
  await confirm(todo.actionId, key, 409)

  const initialConfig = { ...config }
  config.llmProvider = "deepseek"
  config.analysisEndpoint = `http://127.0.0.1:${providerPort}/v1/chat/completions`
  try {
    const ai = { endpoint: `http://127.0.0.1:${providerPort}/v1/chat/completions`,
      model: "local-fixture", backgroundAnalysis: false }
    const text = "加待办：读书，安排日程：讨论"
    const mixed = await request("chat", { text, ai })
    assert.equal(mixed.reply, `custom provider reply: ${text}`)
    assert.deepEqual(mixed.actions.map((item: { kind: string }) => item.kind), ["todo", "calendar"])
    assert.equal(mixed.actions[0].autoApplied, true)
    assert.equal(queryOne("SELECT status FROM chat_actions WHERE id=?", [mixed.actions[1].actionId]).status, "pending")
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
    for (const suffix of ["", "（无标签）", "（多余）"]) {
      const text = "后续我想把开源skydev也接这个里面，你先看看可行性，顺便记个待办" + suffix
      const answer = await request("chat", { text, ai })
      if (suffix.includes("多余")) assert.deepEqual(answer.actions, [])
      else {
        assert.deepEqual(answer.actions.map((a: any) => a.draft.title), ["评估 skydev 接入可行性", "讨论 skydev 方案"])
        if (!suffix) assert.equal(answer.actions[0].autoApplied, true)
        assert.equal(answer.actions[1].autoApplied, undefined)
      }
    }
    await verifyActionProtocol(port, request, ai, requests)
  } finally {
    Object.assign(config, initialConfig)
  }
}

async function verifyTodoDelivery(request: ReturnType<typeof api>) {
  const chat = (text: string, requestId = randomUUID()) =>
    request("chat", { text, requestId, ai: { backgroundAnalysis: false } })
  const delta = (seq: number) => request("chat/sync?afterSeq=" + seq)
  const before = count("todos")
  for (const text of ["不要加待办：买菜", "不用提醒我买菜", "别记个待办买菜", "别忘了买菜吗？", "待办有哪些",
    "帮我列一下待办", "我的待办太多了", "今天的待办清单", "提醒我有哪些待办", "加个待办可以吗",
    "请解释‘记个待办’", "“待办：买菜”", "他说，提醒我买菜", "例如，提醒我买菜", "TODO list 是什么", "TODO list",
    "明天买菜", "记一下买菜", "安排日程：明天买菜", "提醒我设置闹钟", "待办：买菜？", "加待办：密码=abcd"]) {
    const result = await chat(text)
    assert(!result.actions.some((a: any) => a.autoApplied), text)
    assert.equal(count("todos"), before, text)
  }
  const commands = ["待办：", "记个待办：", "加个待办：", "加待办：", "建待办：", "提醒我", "别忘了", "TODO ",
    "请加个待办，明天", "别忘了，", "请提醒我，", "今天有空吗？顺便加个待办："]
  for (const cue of commands) {
    const [action] = (await chat(cue + "买菜")).actions
    assert.equal(action.status, "confirmed", cue)
    assert.equal(action.autoApplied, true)
    assert.equal(action.canUndo, true)
    assert.equal(action.draft.title, "买菜")
  }
  assert.equal(count("todos"), before + commands.length)
  const events = count("events")
  run("CREATE TEMP TRIGGER fail_auto BEFORE INSERT ON chat_actions WHEN NEW.status='confirmed' BEGIN SELECT RAISE(ABORT,'rollback'); END")
  try {
    const reply = await chat("提醒我买水果")
    assert.equal(reply.reply, "[mock companion] 提醒我买水果")
    assert.deepEqual(reply.actions, [])
    assert.equal(count("todos"), before + commands.length)
    assert.equal(count("events"), events + 2)
  } finally { run("DROP TRIGGER fail_auto") }

  const key = randomUUID()
  const send = () => chat("记个待办：交周报", key)
  const pair = await Promise.all([send(), send()])
  const receipt = pair.find(r => !r.duplicate)
  assert(receipt)
  assert.deepEqual(pair.find(r => r.duplicate), { ...receipt, duplicate: true })
  assert.equal(count("todos"), before + commands.length + 1)
  const [card] = receipt.actions
  const { actionId, result: { targetId } } = card
  const initial = (await delta(receipt.syncSeq - 1)).turns[0]
  assert.deepEqual(initial.actions, [card])
  assert.deepEqual(card, {
    actionId, sourceEventId: receipt.sourceEventId, kind: "todo", draft: { title: "交周报" },
    status: "confirmed", autoApplied: true, canUndo: true, canConfirm: false, canDismiss: false,
    confirmedAt: card.confirmedAt, expiresAt: card.expiresAt, result: { kind: "todo", targetId, autoApplied: true },
  })
  const path = "chat/actions/" + actionId
  const undo = path + "/undo"
  const body = { requestId: "undo-web" }
  const row = () => queryOne("SELECT * FROM chat_actions WHERE id=?", [actionId])
  const todo = () => queryOne("SELECT * FROM todos WHERE id=?", [targetId])
  const audit = (id: string) => JSON.parse(queryOne("SELECT payload FROM events WHERE id=?", [id]).payload)
  const saved = row()
  assert.equal(audit(saved.confirmation_event_id).auto_applied, true)
  assert.equal(audit(saved.confirmation_event_id).target_id, targetId)
  assert.equal(todo().status, "open")
  for (const bad of [{}, { requestId: 1 }, { requestId: " " }, { ...body, directApply: false }, { ...body, targetId }]) {
    await request(undo, bad, 400)
  }
  await request(undo, body, 400, { "Idempotency-Key": "different" })
  await request(undo, body, 403, { Origin: "https://blocked.invalid" })
  await request("chat/actions/unknown/undo", body, 404)
  const prior = count("events")
  run("CREATE TEMP TRIGGER fail_undo BEFORE UPDATE ON chat_turn_sync BEGIN SELECT RAISE(ABORT,'rollback'); END")
  try {
    await request(undo, body, 500)
    assert.equal(count("events"), prior)
    assert.deepEqual(row(), saved)
    assert.equal(todo().status, "open")
    assert.deepEqual((await delta(receipt.syncSeq)).turns, [])
  } finally { run("DROP TRIGGER fail_undo") }
  const first = await request(undo, body)
  assert.deepEqual(first, { eventId: first.eventId, kind: "todo", targetId, duplicate: false, undone: true })
  assert.equal(todo().status, "cancelled")
  assert(todo().state_reason)
  assert.equal(audit(first.eventId).confirmation_event_id, saved.confirmation_event_id)
  assert.equal(row().confirmation_event_id, saved.confirmation_event_id)
  const change = await delta(receipt.syncSeq)
  assert.equal(change.turns.length, 1)
  const [after] = change.turns[0].actions
  assert.deepEqual(after, { ...card, status: "dismissed", undone: true, canUndo: false, dismissedAt: after.dismissedAt })
  assert.deepEqual((await send()).actions, [after])
  initializeDb()
  const replay = await request(undo, body)
  assert.deepEqual(replay, { ...first, duplicate: true })
  await request(undo, { requestId: "other" }, 409)
  for (const op of ["confirm", "dismiss"]) await request(path + "/" + op, body, 409)
  assert.deepEqual((await delta(change.latestSyncSeq)).turns, [])
  assert.equal(count("events"), prior + 2)
  for (const status of ["done", "cancelled"] as const) {
    const receipt = await chat("添加待办：提交报告")
    const [action] = receipt.actions
    const undoPath = "chat/actions/" + action.actionId + "/undo"
    await request(undoPath, body, 409)
    await request("todos/" + action.result.targetId + "/state", { status, reason: "手动处理" })
    if (status === "done") {
      assert.equal((await delta(receipt.syncSeq)).turns[0].actions[0].canUndo, false)
      await request(undoPath, { requestId: randomUUID() }, 409)
    } else {
      assert.equal((await request(undoPath, { requestId: randomUUID() })).undone, true)
      assert.equal(queryOne("SELECT state_reason FROM todos WHERE id=?", [action.result.targetId]).state_reason, "手动处理")
    }
  }
}

async function verifySpokenActions(request: ReturnType<typeof api>) {
  const zone = config.timeZone
  config.timeZone = "Asia/Shanghai"
  const chat = (text: string) => request("chat", { text, ai: { backgroundAnalysis: false } })
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-02-28T16:05:00Z") })
  try {
    for (const [text, title, start, end] of [
      ["帮我记录下周一晚上有社团大会", "社团大会", "03-08T11:00", "03-08T13:00"],
      ["明天下午3点开组会", "开组会", "03-02T07:00", "03-02T08:00"],
      ["后天早上9点去医院", "去医院", "03-03T01:00", "03-03T02:00"],
      ["周三晚7点健身", "健身", "03-03T11:00", "03-03T12:00"],
      ["帮我安排本周日晚上聚餐", "聚餐", "03-07T11:00", "03-07T13:00"],
      ["下星期一上午10点半面试", "面试", "03-08T02:30", "03-08T03:30"],
    ]) {
      const result = await chat(text)
      assert.equal(result.actions.length, 1, text)
      const [action] = result.actions
      assert.equal(action.kind, "calendar")
      assert.deepEqual(action.draft, { title, tagId: "personal", schedule: {
        kind: "timed", timeZone: config.timeZone, startsAt: "2027-" + start + ":00.000Z", endsAt: "2027-" + end + ":00.000Z",
      } })
      const detail = await request("conversations/" + result.conversationJobId)
      assert.deepEqual(detail.conversation.actions, result.actions)
    }
    for (const [text, title, dueDate] of [
      ["周五前别忘了交报告", "交报告", "2027-03-05"],
      ["记一下周六买菜", "买菜", "2027-03-06"],
      ["提醒我明天交周报", "交周报", "2027-03-02"],
    ]) {
      const [action] = (await chat(text)).actions
      assert.equal(action.kind, "todo")
      assert.deepEqual(action.draft, { title, dueDate })
      assert.equal(action.autoApplied, text.startsWith("记一下") ? undefined : true)
    }
    const pref = await chat("请帮我记住我喜欢简短回复")
    assert.equal(pref.actions[0].kind, "memoryProposal")
    assert.equal(pref.actions[0].draft.proposedValue, "我喜欢简短回复")
    for (const text of ["周三晚上感觉好累", "明天天气怎么样", "周五晚7点有空吗？", "不用提醒我明天交周报",
      "请不要记录下周一晚上有社团大会", "记住偏好：验证码123456", "明天上午25点开会"]) {
      assert.deepEqual((await chat(text)).actions, [], text)
    }
    config.timeZone = "America/New_York"
    mock.timers.setTime(Date.parse("2027-03-14T04:30:00Z")) // Saturday night, before the DST change
    const sunday = await chat("明天早上9点去医院")
    assert.deepEqual(sunday.actions[0].draft.schedule, {
      kind: "timed", startsAt: "2027-03-14T13:00:00.000Z", endsAt: "2027-03-14T14:00:00.000Z", timeZone: config.timeZone,
    })
    assert.equal((await chat("提醒我周五交报告")).actions[0].draft.dueDate, "2027-03-19")
  } finally {
    mock.timers.reset()
    config.timeZone = zone
  }
}

async function verifyActionProtocol(port: number, request: ReturnType<typeof api>, ai: { endpoint: string }, records: ProviderRecord[]) {
  const custom = (text: string, status = 200) => request("chat", { text, ai: { ...ai, backgroundAnalysis: true }, requestId: randomUUID() }, status)
  for (const text of ["加待办：异常", "加待办：参数非法", "提醒我交周报被拒绝"]) {
    const empty = await custom(text)
    assert.equal(empty.reply, "custom provider reply: " + text)
    assert.equal(empty.conversationJobStatus, "succeeded")
    assert.deepEqual(empty.actions, [])
    assert(queryOne("SELECT 1 FROM background_jobs WHERE source_event_id=?", [empty.eventId]))
  }
  const failed = await custom("加待办：主回复失败", 500)
  assert.deepEqual(queryOne("SELECT status, error_code FROM conversation_jobs WHERE id = ?", [failed.conversationJobId]),
    { status: "failed", error_code: "companion_error" })
  assert(!queryOne("SELECT 1 FROM chat_actions WHERE source_event_id = ?", [failed.eventId]))
  const start = performance.now()
  const slow = await custom("加待办：工具超时")
  const elapsed = performance.now() - start
  assert(elapsed >= 14_000 && elapsed < 20_000, "tool deadline must be independent and bounded")
  assert.equal(slow.reply, "custom provider reply: 加待办：工具超时")
  assert.deepEqual(slow.actions, [])
  assert(queryOne("SELECT 1 FROM background_jobs WHERE source_event_id=?", [slow.eventId]))
  await new Promise(resolve => setTimeout(resolve, 1_200))
  for (const phrase of ["主回复失败", "工具超时"]) {
    const calls = records.filter(record => record.body.tools && JSON.stringify(record.body.messages).includes(phrase))
    assert.equal(calls.length, 1)
    assert(calls[0].aborted, "the pending provider transport must close")
  }
  assert(!queryOne("SELECT 1 FROM chat_actions WHERE source_event_id = ?", [slow.eventId]))

  const text = "帮我记录下周一晚上有社团大会"
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-02-28T16:05:00Z") })
  try {
    const real = await custom(text)
    assert.deepEqual(real.actions.map((item: { kind: string }) => item.kind), ["calendar"])
    assert.equal(real.actions[0].draft.title, "社团大会")
    const from = records.length
    Object.assign(config, {
      llmProvider: "hermes", hermesApiEndpoint: ai.endpoint, hermesApiKey: "hermes-local-fixture-12345",
      analysisEndpoint: "", analysisModel: "contract-hermes",
    })
    // The first Workspace reader can claim older unscoped messages.
    await request("conversations?source=web&conversationId=workspace:" + randomUUID())
    const { conversation: { conversationId } } = await request("chat/conversations", {}, 201)
    const input = { text, conversationId, requestId: randomUUID() }
    const [first, second] = await Promise.all([
      request("chat", input),
      request("chat", { text: "提醒我明天交周报", conversationId, requestId: randomUUID() }),
    ])
    assert.deepEqual(first.actions[0].draft, real.actions[0].draft)
    assert.deepEqual(second.actions[0].draft, { title: "交周报", dueDate: "2027-03-02" })
    assert.deepEqual((await request("chat", input)).actions, first.actions)
    assert.equal((await request("chat/sync?conversationId=" + conversationId)).turns.length, 2)
    assert.deepEqual((await request("conversations/" + first.jobId)).conversation.actions, first.actions)
    const pref = await request("chat", { text: "记住偏好：回复简短", conversationId })
    assert.equal(pref.actions[0].kind, "memoryProposal")
    const undoPath = "chat/actions/" + second.actions[0].actionId + "/undo"
    const dismissPath = "chat/actions/" + pref.actions[0].actionId + "/dismiss"
    const confirmPath = "chat/actions/" + first.actions[0].actionId + "/confirm"
    const undoKey = { requestId: randomUUID() }
    await request(undoPath, undoKey)
    const archive = await fetch(`http://127.0.0.1:${port}/api/chat/conversations/${conversationId}`, { method: "DELETE" })
    assert.equal(archive.status, 200)
    const before = queryOne("SELECT total_changes() AS n").n
    for (const route of [undoPath, dismissPath, confirmPath]) {
      assert.deepEqual(await request(route, route === undoPath ? undoKey : { requestId: randomUUID() }, 409),
        { error: "conversation_archived" })
    }
    assert.equal(queryOne("SELECT total_changes() AS n").n, before)
    const calls = records.slice(from).filter(record => !record.body.response_format || record.body.tools)
    assert.equal(calls.length, 6)
    for (const record of calls) {
      assert.equal(record.authorization, "Bearer " + config.hermesApiKey)
      if (!record.body.tools) {
        assert(record.session && record.key)
        assert.equal(record.body.response_format, undefined)
        continue
      }
      assert(!record.session && !record.key)
      assert.equal(record.body.tool_choice, "auto")
      assert.equal(record.body.temperature, 0)
      assert.equal(record.body.model, "contract-hermes")
      const tools = record.body.tools as Array<{ type: string; function: { name: string; parameters: { additionalProperties: boolean } } }>
      assert.deepEqual(tools.map(tool => tool.function.name), ["create_calendar_event", "create_todo", "propose_memory"])
      assert(tools.every(tool => tool.type === "function" && tool.function.parameters.additionalProperties === false))
      const messages = record.body.messages as Array<{ role: string; content: string }>
      assert.deepEqual(messages.map(message => message.role), ["system", "user"])
      assert.match(messages[0].content, /2027-03-01.*星期一.*Asia\/Shanghai/)
      assert(!JSON.stringify(messages).includes(conversationId))
      assert.doesNotMatch(messages[0].content, /memory_patch|private|working_state/)
      if (messages[1].content === text) assert.match(messages[0].content, /下周一 = 2027-03-08/)
    }
  } finally {
    mock.timers.reset()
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
      { id: first.id, sourceEventId: idea.id, key: "preference", confidence: 0.5, sourceText: "新点子", proposedValue: { color: "绿色" }, createdAt: first.created_at },
      { id: last.id, sourceEventId: message.id, key: "preference", confidence: 0.5, sourceText: "普通聊天", proposedValue: "简单", createdAt: "2031-03-11 12:00:00" },
    ])
    const paged = await request(`${url}&limit=1&captureOffset=2&proposalOffset=1`)
    assert.deepEqual(paged.captures, { items: [result.captures.items[2]], total: 3, limit: 1, offset: 2 })
    assert.deepEqual(paged.pendingProposals, { items: [result.pendingProposals.items[1]], total: 2, limit: 1, offset: 1 })
    const empty = await request(`${url}&limit=101&proposalOffset=99`)
    assert.deepEqual(empty.pendingProposals, { items: [], total: 2, limit: 100, offset: 99 })
    assert.equal(empty.captures.items.length, 3)
    assert.doesNotMatch(JSON.stringify(result), /887766554|11223344|778899|chat_id|payload|metadata|次日|前夜/)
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
