import assert from "node:assert/strict"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { mock } from "node:test"

const dir = process.env.PERSONA_DATA_DIR
assert(
  dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-") &&
    !existsSync(join(dir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock",
  "Use apps/persona/scripts/run-contract.mjs",
)

delete process.env.MAIMEMO_API_TOKEN

// Controlled clock: 2026-12-27 09:50:00 +08:00 (2026-12-27T01:50:00.000Z)
const T0 = Date.parse("2026-12-27T01:50:00.000Z")

const { initializeDb, queryOne, run } = await import("../infra/db/pool.js")
const { startApiServer, stopApiServer } = await import("../interface/api/server.js")
const { createTodo, changeTodoStatus } = await import("./todos.js")
const { insertEvent } = await import("../domain/event/store.js")
const { settings: maimemoSettings } = await import("../domain/study/maimemo.js")

initializeDb()
const server = startApiServer({ hostname: "127.0.0.1", port: 0 })
await once(server, "listening")
const addr = server.address()
assert(addr && typeof addr !== "string")
const base = `http://127.0.0.1:${addr.port}`
const webApi = `${base}/api`
const mobileApi = `${base}/api/mobile/v1`
const trustedOrigin = "http://127.0.0.1:5173"
const tauriOrigin = "http://tauri.localhost"
const evilOrigin = "https://untrusted.example"

function setClock(iso: string) {
  mock.timers.setTime(Date.parse(iso))
}

async function req(
  url: string,
  options: {
    method?: string
    body?: unknown
    token?: string
    origin?: string
    expected?: number
    expectNoStore?: boolean
  } = {},
) {
  const method = options.method ?? (options.body !== undefined ? "POST" : "GET")
  const res = await fetch(url, {
    method,
    headers: {
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.origin ? { Origin: options.origin } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  const expected = options.expected ?? 200
  const text = await res.text()
  assert.equal(res.status, expected, `${method} ${url} expected ${expected} got ${res.status}: ${text}`)
  if (options.expectNoStore !== false && method !== "OPTIONS") {
    assert.equal(res.headers.get("cache-control"), "no-store", `${method} ${url} must set Cache-Control: no-store`)
  }
  const data = text ? JSON.parse(text) : null
  return { res, data }
}

async function pair(platform: "windows" | "android") {
  const { data: codeRes } = await req(`${webApi}/mobile/pairing-code`, { method: "POST", body: {}, expected: 201 })
  const { data: paired } = await req(`${mobileApi}/pair`, {
    method: "POST",
    body: { code: codeRes.code, platform, name: `test-${platform}` },
    expected: 201,
  })
  return paired as { deviceId: string; accessToken: string; refreshToken: string }
}

try {
  // Pair devices under real wall-clock time so SQLite julianday('now') token checks stay valid during clock jumps
  const win = await pair("windows")
  const android = await pair("android")
  const revoked = await pair("android")
  await req(`${mobileApi}/session/revoke`, { method: "POST", body: {}, token: revoked.accessToken })

  mock.timers.enable({ apis: ["Date"], now: T0 })

  // 1. Auth, Origin, Tauri & OPTIONS CORS boundaries
  await req(`${mobileApi}/reminders`, { expected: 401 })
  await req(`${mobileApi}/reminders`, { token: "invalid-token", expected: 401 })
  await req(`${mobileApi}/reminders`, { token: revoked.accessToken, expected: 401 })
  await req(`${mobileApi}/reminders/preferences`, { method: "PUT", body: { enabled: true }, expected: 401 })
  await req(`${mobileApi}/reminders/todo:1:2026-12-27/action`, { method: "POST", body: { action: "dismiss" }, expected: 401 })

  // Web rejects device tokens, untrusted origins, and tauri origin
  await req(`${webApi}/reminders`, { token: android.accessToken, expected: 403 })
  await req(`${webApi}/reminders`, { token: win.accessToken, expected: 403 })
  await req(`${webApi}/reminders`, { origin: evilOrigin, expected: 403 })
  await req(`${webApi}/reminders`, { origin: tauriOrigin, expected: 403 })
  await req(`${webApi}/reminders/preferences`, { method: "PUT", body: { enabled: true }, origin: evilOrigin, expected: 403 })
  await req(`${webApi}/reminders/preferences`, { method: "PUT", body: { enabled: true }, origin: tauriOrigin, expected: 403 })

  // Mobile rejects untrusted origins even with valid Bearer
  await req(`${mobileApi}/reminders`, { token: android.accessToken, origin: evilOrigin, expected: 403 })
  await req(`${mobileApi}/reminders`, { token: win.accessToken, origin: evilOrigin, expected: 403 })

  // Tauri OPTIONS CORS preflight (minimal allowed methods & paths)
  {
    const { res: optPrefs } = await req(`${mobileApi}/reminders/preferences`, {
      method: "OPTIONS",
      origin: tauriOrigin,
      expected: 204,
      expectNoStore: false,
    })
    assert.equal(optPrefs.headers.get("access-control-allow-origin"), tauriOrigin)
    assert.equal(optPrefs.headers.get("access-control-allow-methods"), "PUT, OPTIONS")
    assert(optPrefs.headers.get("access-control-allow-headers")?.includes("Authorization"))

    const { res: optList } = await req(`${mobileApi}/reminders`, {
      method: "OPTIONS",
      origin: tauriOrigin,
      expected: 204,
      expectNoStore: false,
    })
    assert.equal(optList.headers.get("access-control-allow-origin"), tauriOrigin)
    assert.equal(optList.headers.get("access-control-allow-methods"), "GET, OPTIONS")

    const { res: optAct } = await req(`${mobileApi}/reminders/calendar%3Aevt-1%3A2026-12-27T10%3A00%3A00%2B08%3A00/action`, {
      method: "OPTIONS",
      origin: tauriOrigin,
      expected: 204,
      expectNoStore: false,
    })
    assert.equal(optAct.headers.get("access-control-allow-origin"), tauriOrigin)
    assert.equal(optAct.headers.get("access-control-allow-methods"), "POST, OPTIONS")

    // Web trusted origin OPTIONS preflight for PUT preferences
    const { res: webOpt } = await req(`${webApi}/reminders/preferences`, {
      method: "OPTIONS",
      origin: trustedOrigin,
      expected: 204,
      expectNoStore: false,
    })
    assert.equal(webOpt.headers.get("access-control-allow-origin"), trustedOrigin)
    assert.equal(webOpt.headers.get("access-control-allow-methods"), "PUT, OPTIONS")

    // Untrusted OPTIONS rejected
    await req(`${webApi}/reminders/preferences`, { method: "OPTIONS", origin: evilOrigin, expected: 403, expectNoStore: false })
    await req(`${webApi}/reminders/preferences`, { method: "OPTIONS", origin: tauriOrigin, expected: 403, expectNoStore: false })
    await req(`${mobileApi}/reminders/unknown-subpath`, { method: "OPTIONS", origin: tauriOrigin, expected: 403, expectNoStore: false })
  }

  // 2. Seed all 7 source kinds + negative cases (completed/deleted/archived/invisible/cancelled/no-reminder)

  // 2a. Calendar events:
  // Exact spec example: calendar:evt-1:2026-12-27T10:00:00+08:00 -> scheduledAt 02:00Z, fireAt 01:45Z (due at 01:50Z)
  run(
    `INSERT INTO calendar_events (id, title, notes, tag_id, all_day, start_at, end_at, time_zone, completed, reminder)
     VALUES ('evt-1', '架构对齐会', '同步提醒契约', 'meeting', 0, '2026-12-27T10:00:00+08:00', '2026-12-27T11:00:00+08:00', 'Asia/Shanghai', 0, '{"kind":"before","minutes":15}')`,
  )
  // Slash in ID for URL encoding test (%2F)
  run(
    `INSERT INTO calendar_events (id, title, notes, tag_id, all_day, start_at, end_at, time_zone, completed, reminder)
     VALUES ('evt/slash', '带斜线日程', '', 'focus', 0, '2026-12-27T11:00:00+08:00', '2026-12-27T12:00:00+08:00', 'Asia/Shanghai', 0, '{"kind":"before","minutes":15}')`,
  )
  // All-day event with allDayAt 11:30 Shanghai (03:30Z -> upcoming at 01:50Z)
  run(
    `INSERT INTO calendar_events (id, title, notes, tag_id, all_day, start_date, end_date, completed, reminder)
     VALUES ('evt-allday', '全天考试报名', '', 'reminder', 1, '2026-12-27', '2026-12-28', 0, '{"kind":"allDayAt","time":"11:30"}')`,
  )
  // Excluded calendar events: completed, deleted, reminder=none
  run(
    `INSERT INTO calendar_events (id, title, notes, tag_id, all_day, start_at, end_at, time_zone, completed, reminder)
     VALUES ('evt-done', '已完成日程', '', 'focus', 0, '2026-12-27T10:00:00+08:00', '2026-12-27T11:00:00+08:00', 'Asia/Shanghai', 1, '{"kind":"before","minutes":15}')`,
  )
  run(
    `INSERT INTO calendar_events (id, title, notes, tag_id, all_day, start_at, end_at, time_zone, completed, reminder, deleted_at)
     VALUES ('evt-del', '已删日程', '', 'focus', 0, '2026-12-27T10:00:00+08:00', '2026-12-27T11:00:00+08:00', 'Asia/Shanghai', 0, '{"kind":"before","minutes":15}', '2026-12-27T01:00:00.000Z')`,
  )
  run(
    `INSERT INTO calendar_events (id, title, notes, tag_id, all_day, start_at, end_at, time_zone, completed, reminder)
     VALUES ('evt-none', '无提醒日程', '', 'focus', 0, '2026-12-27T10:00:00+08:00', '2026-12-27T11:00:00+08:00', 'Asia/Shanghai', 0, '{"kind":"none"}')`,
  )

  // 2b. Todos: open + waiting (visible), plus excluded: done, cancelled, no due_date, private visibility
  const todoOpen = createTodo({ title: "提交周报", dueDate: "2026-12-27" }).todo
  const todoWaiting = createTodo({ title: "等导师反馈", dueDate: "2026-12-28" }).todo
  changeTodoStatus({ id: todoWaiting.id, status: "waiting", reason: "等待回复" })
  const todoDone = createTodo({ title: "已完成待办", dueDate: "2026-12-27" }).todo
  changeTodoStatus({ id: todoDone.id, status: "done", reason: "做完了" })
  const todoCancelled = createTodo({ title: "已取消待办", dueDate: "2026-12-27" }).todo
  changeTodoStatus({ id: todoCancelled.id, status: "cancelled", reason: "不需要了" })
  createTodo({ title: "无截止日待办" })
  // Private/invisible todo directly linked to private event
  const privateEvent = insertEvent({
    source: "web",
    type: "todo",
    timestamp: "2026-12-27T00:00:00.000Z",
    payload: { text: "私密待办", due_date: "2026-12-27" },
    metadata: { visibility: "private" },
  })
  run(
    `INSERT INTO todos (id, source_event_id, title, due_date, status)
     VALUES ('todo-private', ?, '私密待办', '2026-12-27', 'open')`,
    [privateEvent.id],
  )

  // 2c. Study blocks + timetable (seed study plan first via overview)
  await req(`${webApi}/study/overview`, { expected: 200 })
  const plan = queryOne<{ id: string }>("SELECT id FROM study_plans LIMIT 1")!
  const mathSub = queryOne<{ id: string }>("SELECT id FROM study_subjects WHERE key = 'math1'")!
  const polSub = queryOne<{ id: string }>("SELECT id FROM study_subjects WHERE key = 'politics'")!
  // Archive politics subject to verify archived subject's scheduled block is excluded
  run("UPDATE study_subjects SET archived = 1 WHERE id = ?", [polSub.id])

  // Scheduled block: starts 2026-12-28 00:05+08:00 (study date 2026-12-27, lead 10m -> fires 2026-12-27 23:55+08:00 cross-day!)
  run(
    `INSERT INTO study_blocks (id, plan_id, subject_id, title, date, starts_at, ends_at, duration_minutes, status, source)
     VALUES ('blk-cross', ?, ?, '高数深夜复盘', '2026-12-27', '2026-12-28T00:05:00+08:00', '2026-12-28T00:50:00+08:00', 45, 'scheduled', 'manual')`,
    [plan.id, mathSub.id],
  )
  // Excluded blocks: done, skipped, archived subject
  run(
    `INSERT INTO study_blocks (id, plan_id, subject_id, title, date, starts_at, ends_at, duration_minutes, status, source, completed_at)
     VALUES ('blk-done', ?, ?, '已完成学习块', '2026-12-27', '2026-12-27T10:30:00+08:00', '2026-12-27T11:30:00+08:00', 60, 'done', 'manual', '2026-12-27T01:00:00.000Z')`,
    [plan.id, mathSub.id],
  )
  run(
    `INSERT INTO study_blocks (id, plan_id, subject_id, title, date, starts_at, ends_at, duration_minutes, status, source)
     VALUES ('blk-skip', ?, ?, '跳过学习块', '2026-12-27', '2026-12-27T12:00:00+08:00', '2026-12-27T13:00:00+08:00', 60, 'skipped', 'manual')`,
    [plan.id, mathSub.id],
  )
  run(
    `INSERT INTO study_blocks (id, plan_id, subject_id, title, date, starts_at, ends_at, duration_minutes, status, source)
     VALUES ('blk-archived-sub', ?, ?, '归档科目块', '2026-12-27', '2026-12-27T13:00:00+08:00', '2026-12-27T14:00:00+08:00', 60, 'scheduled', 'manual')`,
    [plan.id, polSub.id],
  )

  // 2d. Timetable: semester starts Monday 2026-12-21 (Week 1: Dec 21..27, Week 2: Dec 28..Jan 3)
  // 2026-12-27 is Sunday (dayOfWeek=7, Week 1 - odd)
  // 2026-12-28 is Monday (dayOfWeek=1, Week 2 - even)
  await req(`${webApi}/study/timetable`, {
    method: "PUT",
    body: {
      semester: { id: "sem-1", name: "2026秋", startDate: "2026-12-21", totalWeeks: 16, periodTimes: [] },
      courses: [
        // Course 1: odd weeks Sunday 14:00-15:30 -> occurs 2026-12-27 (Week 1)
        { id: "c-odd", name: "控制原理", location: "教1-201", teacher: "张老师", dayOfWeek: 7, startTime: "14:00", endTime: "15:30", startWeek: 1, endWeek: 16, weekParity: "odd" },
        // Course 2: even weeks Sunday 16:00-17:30 -> does NOT occur Week 1 (2026-12-27)
        { id: "c-even-skip", name: "双周实验", location: "实验楼", dayOfWeek: 7, startTime: "16:00", endTime: "17:30", startWeek: 1, endWeek: 16, weekParity: "even" },
        // Course 3: cancelled on 2026-12-27
        { id: "c-cancel", name: "已取消课", location: "教2", dayOfWeek: 7, startTime: "18:00", endTime: "19:30", startWeek: 1, endWeek: 16, weekParity: "all" },
        // Course 4: rescheduled from 2026-12-27 19:00 -> 2026-12-28 00:05 (cross-day lead!)
        { id: "c-move", name: "调课高数", location: "原教室", dayOfWeek: 7, startTime: "19:00", endTime: "20:30", startWeek: 1, endWeek: 16, weekParity: "all" },
      ],
    },
  })
  await req(`${webApi}/study/timetable/overrides`, {
    method: "POST",
    body: { courseId: "c-cancel", date: "2026-12-27", action: "cancel", reason: "停课" },
    expected: 201,
  })
  await req(`${webApi}/study/timetable/overrides`, {
    method: "POST",
    body: {
      courseId: "c-move",
      date: "2026-12-27",
      action: "reschedule",
      newDate: "2026-12-28",
      newStartTime: "00:05",
      newEndTime: "01:05",
      newLocation: "新教室301",
      reason: "调课测试",
    },
    expected: 201,
  })

  // 2e. Orca snapshot with needs_you (one with updatedAt, one without updatedAt falling back to generatedAt, one in_progress)
  run(
    `INSERT INTO orca_snapshot (id, payload_json, generated_at, received_at, source_host)
     VALUES (1, ?, '2026-12-27T01:20:00.000Z', '2026-12-27T01:21:00.000Z', 'local-pc')`,
    [JSON.stringify({
      schemaVersion: 1,
      generatedAt: "2026-12-27T01:20:00.000Z",
      sourceHost: "local-pc",
      summary: { botsTotal: 1, itemsOpen: 3, needsYou: 2, inProgress: 1, waiting: 0, planned: 0, activeWorkers: 1 },
      bots: [{ name: "architect" }],
      items: [
        { number: 151, botName: "architect", title: "确认统一提醒契约", status: "needs_you", askQuestion: "是否批准 v1.7.0 方案？", updatedAt: "2026-12-27T01:30:00+00:00" },
        { number: 152, botName: "architect", title: "无更新时间待确认", status: "needs_you" },
        { number: 153, botName: "architect", title: "进行中事项", status: "in_progress", updatedAt: "2026-12-27T01:30:00.000Z" },
      ],
    })],
  )

  // 2f. Ghost row in reminder_states for nonexistent/deleted sources MUST NOT appear
  run(
    `INSERT INTO reminder_states
     (reminder_key, source_kind, source_id, occurrence_key, effective_fire_at, status, snoozed_until, updated_at)
     VALUES
     ('calendar:ghost:2026-12-27T10:00:00+08:00', 'calendar', 'ghost', '2026-12-27T10:00:00+08:00', '2026-12-27T01:40:00.000Z', 'snoozed', '2026-12-27T01:40:00.000Z', '2026-12-27T01:00:00.000Z'),
     ('calendar:evt-del:2026-12-27T10:00:00+08:00', 'calendar', 'evt-del', '2026-12-27T10:00:00+08:00', '2026-12-27T01:40:00.000Z', 'active', NULL, '2026-12-27T01:00:00.000Z')`,
  )

  // 3. Read GET /reminders from Web, Windows (with Tauri origin), and Android — verify all 7 sourceKinds & identical payload!
  const { data: webList } = await req(`${webApi}/reminders`, { origin: trustedOrigin })
  const { data: winList } = await req(`${mobileApi}/reminders`, { token: win.accessToken, origin: tauriOrigin })
  const { data: androidList } = await req(`${mobileApi}/reminders`, { token: android.accessToken })
  assert.deepEqual(winList, webList, "Windows M must match Web W")
  assert.deepEqual(androidList, webList, "Android M must match Web W")

  assert.equal(webList.now, "2026-12-27T01:50:00.000Z")
  assert.equal(webList.windowHours, 48)
  assert.equal(webList.muted, false)
  assert.equal(webList.mutedUntil, null)
  assert.equal(webList.unreadCount, webList.due.length)

  const allItems = [...webList.due, ...webList.upcoming]
  const byKey = new Map<string, any>(allItems.map((i: any) => [i.reminderKey, i]))

  // Verify exact calendar example from spec
  const cal1 = byKey.get("calendar:evt-1:2026-12-27T10:00:00+08:00")
  assert(cal1, "calendar evt-1 must exist")
  assert.equal(cal1.scheduledAt, "2026-12-27T02:00:00.000Z")
  assert.equal(cal1.fireAt, "2026-12-27T01:45:00.000Z")
  assert.equal(cal1.effectiveFireAt, "2026-12-27T01:45:00.000Z")
  assert.equal(cal1.deliveryKey, "calendar:evt-1:2026-12-27T10:00:00+08:00@2026-12-27T01:45:00.000Z")
  assert.equal(cal1.targetRoute, "/calendar")
  assert.equal(cal1.severity, "normal")
  assert.equal(cal1.status, "active")
  assert.equal(cal1.muted, false)
  assert(webList.due.some((i: any) => i.reminderKey === cal1.reminderKey), "evt-1 is due at 01:50Z")

  // All-day calendar event at 11:30 Shanghai = 03:30Z -> upcoming
  const calAllDay = byKey.get("calendar:evt-allday:2026-12-27")
  assert(calAllDay, "all-day calendar event must exist")
  assert.equal(calAllDay.fireAt, "2026-12-27T03:30:00.000Z")
  assert(webList.upcoming.some((i: any) => i.reminderKey === calAllDay.reminderKey))

  // Todos: open (due 09:00 Shanghai = 01:00Z -> due) & waiting (2026-12-28 09:00 Shanghai -> upcoming)
  const todo1 = byKey.get(`todo:${todoOpen.id}:2026-12-27`)
  assert(todo1 && todo1.targetRoute === "/plan?tab=actions" && todo1.fireAt === "2026-12-27T01:00:00.000Z")
  assert(webList.due.some((i: any) => i.reminderKey === todo1.reminderKey))
  const todo2 = byKey.get(`todo:${todoWaiting.id}:2026-12-28`)
  assert(todo2 && webList.upcoming.some((i: any) => i.reminderKey === todo2.reminderKey))

  // Study block cross-day lead: starts 2026-12-28 00:05+08:00 (16:05Z), lead 10m -> fires 2026-12-27 23:55+08:00 (15:55Z)
  const blk = byKey.get("study_block:blk-cross:2026-12-27")
  assert(blk, "cross-day study_block must exist")
  assert.equal(blk.scheduledAt, "2026-12-27T16:05:00.000Z")
  assert.equal(blk.fireAt, "2026-12-27T15:55:00.000Z")
  assert.equal(blk.targetRoute, "/study")

  // Timetable: odd week Sunday occurs, rescheduled moved-in occurs at 2026-12-28 00:05 (lead 15m -> fires 2026-12-27 23:50+08:00 = 15:50Z)
  const ttOdd = byKey.get("timetable:c-odd:2026-12-27:14:00")
  assert(ttOdd && ttOdd.fireAt === "2026-12-27T05:45:00.000Z" && ttOdd.targetRoute === "/study")
  const ttMoved = byKey.get("timetable:c-move:2026-12-28:00:05")
  assert(ttMoved, "rescheduled moved-in timetable class must exist")
  assert.equal(ttMoved.scheduledAt, "2026-12-27T16:05:00.000Z")
  assert.equal(ttMoved.fireAt, "2026-12-27T15:50:00.000Z")
  assert(ttMoved.body.includes("新教室301"))
  // Verify moved-out, cancelled, even-week skipped are NOT present
  assert(!byKey.has("timetable:c-move:2026-12-27:19:00"), "moved-out slot must disappear")
  assert(!byKey.has("timetable:c-cancel:2026-12-27:18:00"), "cancelled class must disappear")
  assert(!byKey.has("timetable:c-even-skip:2026-12-27:16:00"), "even-week class must not occur in Week 1")

  // Vocab checkin & sleep cutoff
  const vocabItem = byKey.get("vocab_checkin:2026-12-27")
  assert(vocabItem, "vocab_checkin must exist")
  assert.equal(vocabItem.title, "墨墨今日还未打卡")
  assert.equal(vocabItem.fireAt, "2026-12-27T14:00:00.000Z") // 22:00+08:00
  assert.equal(vocabItem.targetRoute, "/study")

  const sleepItem = byKey.get("sleep_cutoff:2026-12-27")
  assert(sleepItem, "sleep_cutoff must exist")
  assert.equal(sleepItem.title, "到达停笔就寝时间，收尾薄弱词准备休息")
  assert.equal(sleepItem.fireAt, "2026-12-27T17:00:00.000Z") // 2026-12-28 01:00+08:00
  assert.equal(sleepItem.targetRoute, "/study")

  // Orca needs_you (explicit updatedAt + stable fallback to generatedAt)
  const orca151 = byKey.get("orca_needs_you:151:2026-12-27T01:30:00+00:00")
  assert(orca151 && orca151.fireAt === "2026-12-27T01:30:00.000Z" && orca151.targetRoute === "/plan?tab=projects")
  const orca152 = byKey.get("orca_needs_you:152:2026-12-27T01:20:00.000Z")
  assert(orca152 && orca152.fireAt === "2026-12-27T01:20:00.000Z", "missing item.updatedAt must fall back stably to snapshot.generatedAt")

  // Verify excluded / ghost items are completely absent
  for (const forbidden of [
    "calendar:evt-done:2026-12-27T10:00:00+08:00",
    "calendar:evt-del:2026-12-27T10:00:00+08:00",
    "calendar:evt-none:2026-12-27T10:00:00+08:00",
    `todo:${todoDone.id}:2026-12-27`,
    `todo:${todoCancelled.id}:2026-12-27`,
    "todo:todo-private:2026-12-27",
    "study_block:blk-done:2026-12-27",
    "study_block:blk-skip:2026-12-27",
    "study_block:blk-archived-sub:2026-12-27",
    "calendar:ghost:2026-12-27T10:00:00+08:00",
  ]) {
    assert(!byKey.has(forbidden), `excluded/ghost reminder must not appear: ${forbidden}`)
  }
  assert(!allItems.some((i: any) => i.sourceKind === "orca_needs_you" && i.sourceId === "153"), "in_progress orca item must not appear")

  // Verify stability of Orca fallback key when clock advances
  setClock("2026-12-27T01:55:00.000Z")
  const { data: laterList } = await req(`${webApi}/reminders`)
  const orca152Later = laterList.due.find((i: any) => i.sourceKind === "orca_needs_you" && i.sourceId === "152")
  assert.equal(orca152Later.reminderKey, orca152.reminderKey, "fallback reminderKey must stay stable across polls")
  assert.equal(orca152Later.deliveryKey, orca152.deliveryKey, "fallback deliveryKey must stay stable across polls")

  // 4. URL encoding & POST /reminders/:key/action (dismiss, snooze, mute, forged keys, invalid encoding)
  setClock("2026-12-27T01:50:00.000Z")
  // Invalid percent encoding -> 400
  await req(`${webApi}/reminders/calendar%ZZ/action`, { method: "POST", body: { action: "dismiss" }, expected: 400 })
  await req(`${mobileApi}/reminders/calendar%2/action`, { method: "POST", body: { action: "dismiss" }, token: android.accessToken, expected: 400 })
  // Double-encoded key -> decoded ONCE so does not match -> 404
  await req(
    `${webApi}/reminders/${encodeURIComponent(encodeURIComponent(cal1.reminderKey))}/action`,
    { method: "POST", body: { action: "dismiss" }, expected: 404 },
  )
  // Forged / nonexistent / private / completed / deleted keys -> 404 and MUST NOT create or mutate reminder_states
  for (const forged of [
    "calendar:forged:2026-12-27T10:00:00+08:00",
    "calendar:evt-done:2026-12-27T10:00:00+08:00",
    "todo:todo-private:2026-12-27",
    "study_block:blk-archived-sub:2026-12-27",
    "timetable:c-cancel:2026-12-27:18:00",
    "unknown:foo:bar",
  ]) {
    await req(`${webApi}/reminders/${encodeURIComponent(forged)}/action`, {
      method: "POST",
      body: { action: "dismiss" },
      expected: 404,
    })
    assert(!queryOne("SELECT 1 FROM reminder_states WHERE reminder_key = ?", [forged]), `forged key must not persist: ${forged}`)
  }
  // Deleted event with historical row must also 404 and keep historical row untouched
  await req(`${webApi}/reminders/${encodeURIComponent("calendar:evt-del:2026-12-27T10:00:00+08:00")}/action`, {
    method: "POST",
    body: { action: "dismiss" },
    expected: 404,
  })
  assert.equal(
    queryOne<{ status: string }>("SELECT status FROM reminder_states WHERE reminder_key = ?", ["calendar:evt-del:2026-12-27T10:00:00+08:00"])?.status,
    "active",
    "historical row for deleted event must not be mutated",
  )

  // Invalid action payloads -> 400
  for (const badAction of [
    {},
    { action: "unknown" },
    { action: "dismiss", snoozeMinutes: 15 },
    { action: "snooze", snoozeMinutes: 0 },
    { action: "snooze", snoozeMinutes: 1441 },
    { action: "snooze", snoozeMinutes: 15.5 },
    { action: "snooze", snoozeMinutes: "15" },
    { action: "mute", muteHours: 0 },
    { action: "mute", muteHours: 169 },
    { action: "mute", muteHours: 2.5 },
    { action: "mute", extra: true },
  ]) {
    await req(`${webApi}/reminders/${encodeURIComponent(cal1.reminderKey)}/action`, {
      method: "POST",
      body: badAction,
      expected: 400,
    })
  }

  // Encoded slash (%2F) + encoded colons + %2B08%3A00 works via Android M!
  const slashKey = "calendar:evt/slash:2026-12-27T11:00:00+08:00"
  const { data: slashDismiss } = await req(`${mobileApi}/reminders/${encodeURIComponent(slashKey)}/action`, {
    method: "POST",
    body: { action: "dismiss" },
    token: android.accessToken,
  })
  assert.equal(slashDismiss.ok, true)
  assert.equal(slashDismiss.state.reminderKey, slashKey)
  assert.equal(slashDismiss.state.status, "dismissed")
  assert.equal(slashDismiss.state.dismissedAt, "2026-12-27T01:50:00.000Z")
  // Immediately invisible on Web & Windows (cross-device sync)
  const { data: afterSlashDismiss } = await req(`${webApi}/reminders`)
  assert(![...afterSlashDismiss.due, ...afterSlashDismiss.upcoming].some((i: any) => i.reminderKey === slashKey))

  // Literal colons + literal +08:00 in path works too: snooze cal1 by default 15 min (01:50Z -> 02:05Z)
  const { data: snoozed } = await req(`${mobileApi}/reminders/${cal1.reminderKey}/action`, {
    method: "POST",
    body: { action: "snooze" },
    token: win.accessToken,
    origin: tauriOrigin,
  })
  assert.equal(snoozed.ok, true)
  assert.equal(snoozed.state.status, "snoozed")
  assert.equal(snoozed.state.snoozedUntil, "2026-12-27T02:05:00.000Z")
  assert.equal(snoozed.state.effectiveFireAt, "2026-12-27T02:05:00.000Z")
  assert.equal(snoozed.state.deliveryKey, `${cal1.reminderKey}@2026-12-27T02:05:00.000Z`)
  assert.notEqual(snoozed.state.deliveryKey, cal1.deliveryKey, "snooze must generate a new deliveryKey")

  // At 01:50Z, cal1 moved from due to upcoming with new deliveryKey
  const { data: listAfterSnooze } = await req(`${mobileApi}/reminders`, { token: android.accessToken })
  assert(!listAfterSnooze.due.some((i: any) => i.reminderKey === cal1.reminderKey))
  const cal1Upcoming = listAfterSnooze.upcoming.find((i: any) => i.reminderKey === cal1.reminderKey)
  assert(cal1Upcoming && cal1Upcoming.status === "snoozed" && cal1Upcoming.deliveryKey === snoozed.state.deliveryKey)

  // Advance clock to 02:05Z -> snoozed cal1 becomes due with new deliveryKey!
  setClock("2026-12-27T02:05:00.000Z")
  const { data: listSnoozeDue } = await req(`${webApi}/reminders`)
  const cal1DueAgain = listSnoozeDue.due.find((i: any) => i.reminderKey === cal1.reminderKey)
  assert(cal1DueAgain && cal1DueAgain.status === "snoozed" && cal1DueAgain.deliveryKey === snoozed.state.deliveryKey)

  // Snooze whose original fireAt is OUTSIDE lookback window (>24h old) still shows up by effectiveFireAt!
  run(
    `INSERT INTO calendar_events (id, title, notes, tag_id, all_day, start_at, end_at, time_zone, completed, reminder)
     VALUES ('evt-old', '旧事件稍后提醒', '', 'focus', 0, '2026-12-24T10:00:00+08:00', '2026-12-24T11:00:00+08:00', 'Asia/Shanghai', 0, '{"kind":"before","minutes":15}')`,
  )
  const oldKey = "calendar:evt-old:2026-12-24T10:00:00+08:00"
  await req(`${webApi}/reminders/${encodeURIComponent(oldKey)}/action`, {
    method: "POST",
    body: { action: "snooze", snoozeMinutes: 20 },
  })
  const { data: oldSnoozeList } = await req(`${webApi}/reminders?windowHours=1`)
  const oldSnoozedItem = oldSnoozeList.upcoming.find((i: any) => i.reminderKey === oldKey)
  assert(oldSnoozedItem && oldSnoozedItem.effectiveFireAt === "2026-12-27T02:25:00.000Z", "snoozed item with out-of-window original fireAt must appear by effectiveFireAt")

  // Mute todo1 for 2 hours (02:05Z -> 04:05Z), hidden while muted, recovers after expiry!
  const { data: mutedTodo } = await req(`${webApi}/reminders/${encodeURIComponent(todo1.reminderKey)}/action`, {
    method: "POST",
    body: { action: "mute", muteHours: 2 },
  })
  assert.equal(mutedTodo.state.status, "muted")
  assert.equal(mutedTodo.state.mutedUntil, "2026-12-27T04:05:00.000Z")
  const { data: whileMuted } = await req(`${mobileApi}/reminders`, { token: android.accessToken })
  assert(![...whileMuted.due, ...whileMuted.upcoming].some((i: any) => i.reminderKey === todo1.reminderKey))

  setClock("2026-12-27T04:06:00.000Z")
  const { data: afterMuteExpired } = await req(`${webApi}/reminders`)
  const todoRecovered = afterMuteExpired.due.find((i: any) => i.reminderKey === todo1.reminderKey)
  assert(todoRecovered && todoRecovered.status === "active", "muted reminder must recover once mutedUntil expires")

  // 5. Vocab check-in disappearance + sleep_cutoff cross-midnight & 03:00 study day rollover
  // Configure Maimemo static key locally (NO network calls!) and mark checked in for 2026-12-27
  await req(`${webApi}/integrations/maimemo/config`, { method: "PUT", body: { apiKey: "test-local-maimemo-key-123456" } })
  const acct = maimemoSettings().account
  run(
    `INSERT INTO study_vocab_daily_checkins (account, date, completed, finished_words, total_planned_words, true_new_count, study_time_ms, updated_at)
     VALUES (?, '2026-12-27', 0, 30, 100, 10, 900000, '2026-12-27T04:00:00.000Z')`,
    [acct],
  )
  const { data: afterCheckin } = await req(`${webApi}/reminders`)
  assert(![...afterCheckin.due, ...afterCheckin.upcoming].some((i: any) => i.sourceKind === "vocab_checkin"), "vocab_checkin must disappear immediately after valid check-in")
  assert(afterCheckin.upcoming.some((i: any) => i.reminderKey === "sleep_cutoff:2026-12-27"), "sleep_cutoff still present after vocab check-in")

  // Cross-midnight 2026-12-28 00:30+08:00 (2026-12-27T16:30:00.000Z): study day is STILL 2026-12-27!
  setClock("2026-12-27T16:30:00.000Z")
  const { data: preCutoff } = await req(`${webApi}/reminders`)
  assert(preCutoff.upcoming.some((i: any) => i.reminderKey === "sleep_cutoff:2026-12-27" && i.fireAt === "2026-12-27T17:00:00.000Z"))
  assert(!preCutoff.upcoming.some((i: any) => i.reminderKey === "sleep_cutoff:2026-12-28"))

  // 2026-12-28 01:05+08:00 (2026-12-27T17:05:00.000Z): sleep_cutoff:2026-12-27 is now DUE!
  setClock("2026-12-27T17:05:00.000Z")
  const { data: atCutoff } = await req(`${webApi}/reminders`)
  assert(atCutoff.due.some((i: any) => i.reminderKey === "sleep_cutoff:2026-12-27"))

  // 2026-12-28 03:00+08:00 (2026-12-27T19:00:00.000Z): study day rolls over to 2026-12-28!
  setClock("2026-12-27T19:00:00.000Z")
  const { data: newStudyDay } = await req(`${webApi}/reminders`)
  assert(![...newStudyDay.due, ...newStudyDay.upcoming].some((i: any) => i.reminderKey === "sleep_cutoff:2026-12-27"), "previous study day sleep_cutoff must disappear at 03:00")
  assert(newStudyDay.upcoming.some((i: any) => i.reminderKey === "sleep_cutoff:2026-12-28" && i.fireAt === "2026-12-28T17:00:00.000Z"))
  assert(newStudyDay.upcoming.some((i: any) => i.reminderKey === "vocab_checkin:2026-12-28" && i.fireAt === "2026-12-28T14:00:00.000Z"))

  // Disabling study_vocab_plan hides both vocab_checkin and sleep_cutoff
  await req(`${webApi}/study/vocab-plan`, { method: "PUT", body: { enabled: false } })
  const { data: vocabDisabled } = await req(`${webApi}/reminders`)
  assert(![...vocabDisabled.due, ...vocabDisabled.upcoming].some((i: any) => i.sourceKind === "vocab_checkin" || i.sourceKind === "sleep_cutoff"))
  await req(`${webApi}/study/vocab-plan`, { method: "PUT", body: { enabled: true } })

  // 6. Orca realtime update: dismiss old key -> update snapshot with new updatedAt & resolve #152
  await req(`${webApi}/reminders/${encodeURIComponent(orca151.reminderKey)}/action`, { method: "POST", body: { action: "dismiss" } })
  setClock("2026-12-27T19:05:00.000Z")
  run(
    `UPDATE orca_snapshot SET payload_json = ?, generated_at = '2026-12-27T19:05:00.000Z' WHERE id = 1`,
    [JSON.stringify({
      schemaVersion: 1,
      generatedAt: "2026-12-27T19:05:00.000Z",
      sourceHost: "local-pc",
      summary: { botsTotal: 1, itemsOpen: 2, needsYou: 1, inProgress: 1, waiting: 0, planned: 0, activeWorkers: 1 },
      bots: [{ name: "architect" }],
      items: [
        { number: 151, botName: "architect", title: "确认统一提醒契约", status: "needs_you", askQuestion: "新追问", updatedAt: "2026-12-27T19:04:00.000Z" },
        { number: 152, botName: "architect", title: "已解决事项", status: "in_progress", updatedAt: "2026-12-27T19:04:00.000Z" },
      ],
    })],
  )
  const { data: afterOrcaUpdate } = await req(`${webApi}/reminders`)
  assert(afterOrcaUpdate.due.some((i: any) => i.reminderKey === "orca_needs_you:151:2026-12-27T19:04:00.000Z"), "updated Orca needs_you must re-surface under new reminderKey")
  assert(![...afterOrcaUpdate.due, ...afterOrcaUpdate.upcoming].some((i: any) => i.sourceKind === "orca_needs_you" && i.sourceId === "152"), "resolved Orca item must disappear immediately")

  // 7. PUT /reminders/preferences validation, partial update, global DND mute, switches, Android & Windows write access
  for (const badPref of [
    {},
    { unknownField: true },
    { enabled: "yes" },
    { mutedUntil: "2026-02-30T10:00:00Z" },
    { mutedUntil: "2026-12-27" },
    { mutedUntil: "not-a-date" },
    { todoReminderTime: "24:00" },
    { vocabCheckinTime: "9:00" },
    { studyBlockLeadMinutes: -1 },
    { studyBlockLeadMinutes: 1441 },
    { timetableLeadMinutes: 15.5 },
  ]) {
    await req(`${webApi}/reminders/preferences`, { method: "PUT", body: badPref, expected: 400 })
  }

  // Android updates global muteUntil (with +08:00 offset -> normalized to ISO UTC!)
  const { data: dndOn } = await req(`${mobileApi}/reminders/preferences`, {
    method: "PUT",
    body: { mutedUntil: "2026-12-28T05:00:00+08:00", todoReminderTime: "08:30" },
    token: android.accessToken,
  })
  assert.equal(dndOn.ok, true)
  assert.equal(dndOn.muted, true)
  assert.equal(dndOn.mutedUntil, "2026-12-27T21:00:00.000Z")
  assert.equal(dndOn.preferences.mutedUntil, "2026-12-27T21:00:00.000Z")
  assert.equal(dndOn.preferences.todoReminderTime, "08:30")
  assert.equal(dndOn.preferences.vocabCheckinTime, "22:00", "partial update must preserve unspecified fields")

  // While mutedUntil > now, global muted=true & every item muted=true, bell items STILL visible & counted!
  const { data: mutedList } = await req(`${mobileApi}/reminders`, { token: win.accessToken, origin: tauriOrigin })
  assert.equal(mutedList.muted, true)
  assert.equal(mutedList.mutedUntil, "2026-12-27T21:00:00.000Z")
  assert(mutedList.due.length > 0 && mutedList.unreadCount === mutedList.due.length)
  assert([...mutedList.due, ...mutedList.upcoming].every((i: any) => i.muted === true))

  // Advance clock past mutedUntil (21:01Z) -> global mute expires automatically without clearing preference
  setClock("2026-12-27T21:01:00.000Z")
  const { data: unmutedByTime } = await req(`${webApi}/reminders`)
  assert.equal(unmutedByTime.muted, false)
  assert.equal(unmutedByTime.mutedUntil, null)
  assert([...unmutedByTime.due, ...unmutedByTime.upcoming].every((i: any) => i.muted === false))
  setClock("2026-12-27T19:05:00.000Z")

  // Clear global mute via null
  const { data: dndOff } = await req(`${webApi}/reminders/preferences`, {
    method: "PUT",
    body: { mutedUntil: null },
  })
  assert.equal(dndOff.muted, false)
  assert.equal(dndOff.mutedUntil, null)
  assert.equal(dndOff.preferences.mutedUntil, null)

  // Verify persistence in SQLite runtime_settings(scope='reminders') and reminder_states
  const savedPrefsRow = queryOne<{ overrides: string }>("SELECT overrides FROM runtime_settings WHERE scope = 'reminders'")
  assert(savedPrefsRow && JSON.parse(savedPrefsRow.overrides).todoReminderTime === "08:30")
  assert(queryOne("SELECT 1 FROM reminder_states WHERE reminder_key = ? AND status = 'dismissed'", [slashKey]))

  // Disable single sources (orcaNeedsYouEnabled, calendarEnabled, todoEnabled, vocabCheckinEnabled, sleepCutoffEnabled) then master switch
  await req(`${mobileApi}/reminders/preferences`, {
    method: "PUT",
    body: { orcaNeedsYouEnabled: false, calendarEnabled: false, todoEnabled: false, studyBlockEnabled: false, timetableEnabled: false, vocabCheckinEnabled: false, sleepCutoffEnabled: false },
    token: win.accessToken,
    origin: tauriOrigin,
  })
  const { data: allSourcesOff } = await req(`${webApi}/reminders`)
  assert.deepEqual(allSourcesOff.due, [])
  assert.deepEqual(allSourcesOff.upcoming, [])
  assert.equal(allSourcesOff.unreadCount, 0)

  await req(`${webApi}/reminders/preferences`, {
    method: "PUT",
    body: { calendarEnabled: true, todoEnabled: true, studyBlockEnabled: true, timetableEnabled: true, vocabCheckinEnabled: true, sleepCutoffEnabled: true, orcaNeedsYouEnabled: true },
  })

  await req(`${webApi}/reminders/preferences`, { method: "PUT", body: { enabled: false } })
  const { data: allOff } = await req(`${webApi}/reminders`)
  assert.deepEqual(allOff.due, [])
  assert.deepEqual(allOff.upcoming, [])
  assert.equal(allOff.unreadCount, 0)

  // Re-enable for window & 100-cap tests
  await req(`${webApi}/reminders/preferences`, { method: "PUT", body: { enabled: true } })

  // 8. windowHours validation & 100-item cap + deterministic sort
  for (const badQuery of ["?windowHours=0", "?windowHours=169", "?windowHours=1.5", "?windowHours=abc", "?windowHours=", "?windowHours=10&windowHours=20"]) {
    await req(`${webApi}/reminders${badQuery}`, { expected: 400 })
  }

  // Insert 105 due todos and 105 upcoming calendar events to verify exact 100 cap and unreadCount === due.length
  setClock("2026-12-27T19:00:00.000Z")
  for (let i = 0; i < 105; i++) {
    const idx = String(i).padStart(3, "0")
    const ev = insertEvent({
      source: "web",
      type: "todo",
      timestamp: "2026-12-27T00:00:00.000Z",
      payload: { text: `批量到期待办 ${idx}`, due_date: "2026-12-26" },
      metadata: {},
    })
    run(
      `INSERT INTO todos (id, source_event_id, title, due_date, status) VALUES (?, ?, ?, '2026-12-26', 'open')`,
      [`bulk-due-${idx}`, ev.id, `批量到期待办 ${idx}`],
    )
    run(
      `INSERT INTO calendar_events (id, title, notes, tag_id, all_day, start_at, end_at, time_zone, completed, reminder)
       VALUES (?, ?, '', 'focus', 0, '2026-12-28T10:00:00+08:00', '2026-12-28T11:00:00+08:00', 'Asia/Shanghai', 0, '{"kind":"before","minutes":15}')`,
      [`bulk-up-${idx}`, `批量即将到来 ${idx}`],
    )
  }

  const { data: capped } = await req(`${webApi}/reminders?windowHours=24`)
  assert.equal(capped.windowHours, 24)
  assert.equal(capped.due.length, 100, "due must be capped at 100")
  assert.equal(capped.upcoming.length, 100, "upcoming must be capped at 100")
  assert.equal(capped.unreadCount, 100, "unreadCount must equal due.length")

  // Verify deterministic sorting: due is effectiveFireAt DESC then reminderKey ASC; upcoming is effectiveFireAt ASC then reminderKey ASC
  for (let i = 1; i < capped.due.length; i++) {
    const prev = capped.due[i - 1]
    const curr = capped.due[i]
    const cmp = Date.parse(curr.effectiveFireAt) - Date.parse(prev.effectiveFireAt) || prev.reminderKey.localeCompare(curr.reminderKey)
    assert(cmp <= 0, `due sort invariant violated at ${i}`)
  }
  for (let i = 1; i < capped.upcoming.length; i++) {
    const prev = capped.upcoming[i - 1]
    const curr = capped.upcoming[i]
    const cmp = Date.parse(prev.effectiveFireAt) - Date.parse(curr.effectiveFireAt) || prev.reminderKey.localeCompare(curr.reminderKey)
    assert(cmp <= 0, `upcoming sort invariant violated at ${i}`)
  }

  // Verify audit events were recorded without mutating historical events
  const reminderAuditCount = queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE type = 'reminder_state_updated'")!.n
  const settingsAuditCount = queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE type = 'runtime_settings_updated' AND json_extract(payload, '$.scope') = 'reminders'")!.n
  assert(reminderAuditCount >= 5, "reminder actions must write private audit events")
  assert(settingsAuditCount >= 4, "reminder preference updates must write private audit events")

  console.log("unified reminders contract ok")
} finally {
  mock.timers.reset()
  await stopApiServer(server)
}
