import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { createHmac, randomBytes } from "node:crypto"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const dir = process.env.PERSONA_DATA_DIR
assert(dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-")
  && !existsSync(join(dir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock",
"Run node apps/persona/src/interface/weixin/check.mjs")

const { initializeDb, queryOne, run } = await import("../../infra/db/pool.js")
const { getTodos, createTodo, changeTodoStatus, deferLifeTodo } = await import("../../application/todos.js")
const { buildOpenTodoContextText } = await import("../../domain/todo/store.js")
const { getDailyReview } = await import("../../application/daily-review.js")
const { studyDay } = await import("../../domain/study/time.js")
const { getReminders, applyReminderAction, updatePreferences } = await import("../../application/reminders.js")
const { startWeixin } = await import("./index.js")
const { candidate } = await import("./candidate.js")
initializeDb()

const secret = randomBytes(32).toString("hex")
const env = {
  TODAY_WEIXIN_ENABLED: "1", TODAY_WEIXIN_SECRET: secret, TODAY_WEIXIN_PORT: "0",
  WEIXIN_ACCOUNT_ID: "demo@im.bot", WEIXIN_ALLOWED_USERS: "demo@im.wechat",
}
const t0 = Date.parse("2026-12-31T23:58:00+08:00")
let now = t0
const minute = 60_000
assert.equal(startWeixin({}), undefined)
assert.throws(() => startWeixin({ ...env, WEIXIN_ALLOWED_USERS: "a,b" }))
assert.throws(() => startWeixin({ ...env, TODAY_WEIXIN_SECRET: "" }))
assert.equal(candidate("明天凌晨两点半 取件", now, now)?.studyDate, "2026-12-31")
assert.equal(candidate("明天 03:00 取件", now, now)?.studyDate, "2027-01-01")
assert.equal(candidate("请提醒我明天下午三点半交报告。", now, now)?.time, "15:30")
assert.equal(candidate("明天上午十点十五分开会", now, now)?.time, "10:15")
assert.equal(candidate("开会 2027年1月2日 10:00", now, now)?.date, "2027-01-02")
assert.equal(candidate("今天 04:00 出门", t0 + 3 * minute, t0 + 3 * minute)?.date, "2027-01-01")
for (const text of ["今天 23:55 过期", "明天 24:00 取件", "明天 10:60 读书", "明天开会", "明天上午开会",
  "明天 08:00 和明天 09:00 开会", "明天 10:00 UTC 讨论", "2027-02-29 11:30 去看展", "明天 11:30 /approve",
  "明天 10:30 MEDIA:/etc/passwd", "明天 10:30 密码:abc", "明天 10:30", "明天 10:30:30 开会",
  "买菜 大后天 09:00", "明天 10:30 PM 开会", "明天十二点一刻去看展"]) {
  assert.equal(candidate(text, now, now), undefined, text)
}

let server = startWeixin(env, () => now)!
async function port() {
  if (!server.listening) await once(server, "listening")
  const address = server.address()
  assert(address && typeof address !== "string")
  assert.equal(address.address, "127.0.0.1")
  return address.port
}
async function stop() {
  const closed = once(server, "close")
  server.close()
  await closed
}
let serial = 0
function message(text: string, extra: Record<string, unknown> = {}) {
  return { account: env.WEIXIN_ACCOUNT_ID, sender: env.WEIXIN_ALLOWED_USERS, chat: env.WEIXIN_ALLOWED_USERS,
    message: String(++serial), kind: "text", sentAt: now, text, ...extra }
}
function signed(input: object, key = secret, stamp = now) {
  const body = JSON.stringify(input)
  const header = stamp + "." + randomBytes(16).toString("hex")
  const signature = createHmac("sha256", key).update("persona.weixin." + header + "." + body).digest("hex")
  return async (status = 200) => {
    const response = await fetch("http://127.0.0.1:" + await port() + "/weixin", {
      method: "POST", body,
      headers: { "Content-Type": "application/json", Authorization: "Weixin " + header + "." + signature },
    })
    const result = await response.text()
    assert.equal(response.status, status, result)
    return result
  }
}
function code(text: string) {
  const match = text.match(/确认 ([a-f0-9]{8})/)
  assert(match, text)
  return match[1]
}
const submit = (text: string) => signed(message(text))()
const count = () => getTodos().total
try {
  const raw = message("明天 01:15 校对报告")
  await signed(raw, "bad")(403)
  await signed(raw, secret, now - 2 * minute)(403)
  for (const extra of [{ sender: "other" }, { chat: "room" }, { account: "fake" }, { sentAt: now - 6 * minute },
    { sentAt: now + minute }, { room_id: "room" }, { action: "add" }, { media: "/tmp/file" }]) {
    await signed({ ...raw, ...extra })(403)
  }
  const packet = signed(raw)
  const preview = await packet()
  await packet(403)
  await signed({ ...raw, text: "明天 02:30 篡改" })(403)
  assert.match(preview, /2027-01-01 01:15（学习日 2026-12-31）/)
  const id = code(preview)
  assert.equal(code(await submit(raw.text)), id)
  const confirm = "确认 " + id
  for (const kind of ["voice", "image"]) assert.match(await signed(message(confirm, { kind }))(), /请发/)
  await signed(message(confirm, { chat: "other" }))(403)
  assert.match(await submit("确认"), /请发/)
  assert.equal(count(), 0)
  const cancelled = message("明天 21:05 看书")
  const cancelId = code(await signed(cancelled)())
  assert.match(await submit("取消 " + cancelId), /已取消/)
  assert.match(await signed(cancelled)(), /已取消/)
  assert.match(await submit("确认 " + cancelId), /已取消/)
  assert.equal(count(), 0)

  await stop()
  server = startWeixin({ ...env, WEIXIN_ALLOWED_USERS: "other" }, () => now)!
  assert.match(await signed(message(confirm, { sender: "other", chat: "other" }))(), /无效/)
  await stop()
  server = startWeixin(env, () => now)!
  now += 3 * minute
  assert.equal(code(await signed(raw)()), id)
  const confirmMsg = message(confirm)
  run("CREATE TEMP TRIGGER fail_once BEFORE INSERT ON todos BEGIN SELECT RAISE(ABORT, 'offline'); END")
  await signed(confirmMsg)(503)
  assert.equal(count(), 0)
  assert.equal(queryOne("SELECT count(*) AS n FROM events WHERE type='todo'").n, 0)
  run("DROP TRIGGER fail_once")
  const replies = await Promise.all([signed(confirmMsg)(), signed(confirmMsg)(), submit(confirm)])
  assert(replies.every(reply => reply.includes("已加入")))
  assert.equal(count(), 1)
  assert.match(await submit("今天 01:15 校对报告"), /不重复/)
  assert.equal(count(), 1)
  const todo = getTodos().items[0]
  assert.equal(todo.title, "校对报告")
  assert.equal(todo.life_kind, "message")
  assert.equal(todo.reminder_time, "01:15")
  assert(!buildOpenTodoContextText().includes(todo.title))
  assert.equal(todo.due_date, "2027-01-01")
  const event = queryOne("SELECT * FROM events WHERE id=?", [todo.source_event_id])
  assert.equal(event.type, "todo")
  assert.equal(JSON.parse(event.metadata).origin, "weixin")
  assert(!JSON.stringify(event).includes(env.WEIXIN_ALLOWED_USERS))

  const at = Date.parse("2027-01-01T01:15:00+08:00")
  const reminders = (time: number) => {
    const { due, upcoming } = getReminders({ now: new Date(time) })
    return { due: due.filter(r => r.sourceKind === "todo"), upcoming: upcoming.filter(r => r.sourceKind === "todo") }
  }
  const before = reminders(at - 1)
  assert.equal(before.upcoming.length, 1)
  assert.equal(before.upcoming[0].sourceId, todo.id)
  assert.equal(before.upcoming[0].fireAt, "2026-12-31T17:15:00.000Z")
  assert.equal(before.due.length, 0)
  const due = reminders(at).due[0]
  assert.equal(due.title, "微信待办")
  assert.equal(due.sourceKind, "todo")
  assert.equal(due.targetRoute, "/plan?tab=actions")
  const prefs = (input: object) => updatePreferences({ input, now: new Date(at) })
  prefs({ todoEnabled: false })
  assert.equal(reminders(at).due.length, 0)
  prefs({ todoEnabled: true, mutedUntil: new Date(at + minute).toISOString() })
  assert.equal(reminders(at).due[0].muted, true)
  assert.equal(reminders(at + minute).due[0].muted, false)
  applyReminderAction({ reminderKey: due.reminderKey, input: { action: "snooze", snoozeMinutes: 10 }, now: new Date(at) })
  assert.equal(reminders(at + minute).due.length, 0)
  assert.equal(reminders(at + 10 * minute).due[0].status, "snoozed")
  deferLifeTodo(todo.id, { from: todo.due_date, dueDate: "2027-01-02" })
  assert.equal(reminders(at + 10 * minute).upcoming[0].fireAt, "2027-01-01T17:15:00.000Z")
  const life = () => getDailyReview({ lifeDate: studyDay() }, true).life
  assert.equal(life()?.deferred, 1)
  changeTodoStatus({ id: todo.id, status: "done", reason: "已经提交报告" })
  assert.equal(life()?.completed, 1)
  assert.equal(reminders(at + 10 * minute).upcoming.length, 0)
  assert.equal(reminders(at + 10 * minute).due.length, 0)
  createTodo({ title: "普通待办", dueDate: todo.due_date })
  assert.equal(reminders(at).upcoming[0].fireAt, "2027-01-01T01:00:00.000Z")

  const gone = code(await submit("今天 12:00 等待过期"))
  now += 16 * minute
  assert.match(await submit("确认 " + gone), /过期/)
  const missed = code(await submit("今天 00:18 超时事项"))
  now += minute
  assert.match(await submit("确认 " + missed), /过期/)
  assert.equal(count(), 2)

  const output = await promisify(execFile)("python", [
    "-B", fileURLToPath(new URL("./test_bridge.py", import.meta.url)), String(await port()), String(now), secret,
    ...process.argv.slice(2),
  ], { windowsHide: true, timeout: 120_000, env: { ...process.env, PYTHONUTF8: "1" } })
  console.log(output.stdout)
  const titles = getTodos().items.map(row => row.title)
  assert(titles.includes("听讲座"))
  if (process.argv.includes("--ocr")) assert(titles.includes("取快递"))
  assert.equal(count(), process.argv.includes("--ocr") ? 4 : 3)
  console.log("Weixin → Today contract passed", preview.replaceAll(id, "********"), due.fireAt)
} finally {
  await stop()
}
