import { studyContext, studyRecall } from "../domain/study/progress.js"
import assert from "node:assert/strict"
import { mock } from "node:test"
import { processMessage } from "../ai-runtime/operators/process-message.js"
import { buildPrompts } from "../ai-runtime/prompts/prompt-builder.js"
import { insertEvent } from "../domain/event/store.js"
import { createWorkspaceEvent } from "../domain/event/types.js"
import { type Block } from "../domain/study/plan.js"
import { queryOne, run } from "../infra/db/pool.js"
import { getCurrentDailySummaryDate } from "./daily-summary.js"

const first = "2027-03-01"
const second = "2027-03-02"
const at = (date: string, time: string) => `${date}T${time}:00+08:00`
const span = (date: string, start: string, end: string) => ({ date, startsAt: at(date, start), endsAt: at(date, end) })
const changes = () => queryOne("SELECT total_changes() AS n").n
export type Call = (path: string, method?: string, body?: unknown, expected?: number, headers?: Record<string, string>) => Promise<any>

export async function verifyStudy(port: number, token?: string) {
  const web = `http://127.0.0.1:${port}/api`
  const bearer: Record<string, string> = token ? { Authorization: "Bearer " + token } : {}
  const request = (prefix: string, auth: Record<string, string>): Call =>
    async (path, method = "GET", body, expected = 200, headers) => {
      const response = await fetch(prefix + path, {
        method, body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...auth, ...headers },
      })
      const result = await response.json() as any
      assert.equal(response.status, expected, `${method} ${path} ${result.error ?? ""}`)
      if (path.startsWith("/study/")) assert.equal(response.headers.get("cache-control"), "no-store")
      return result
    }
  const call = request(web + (token ? "/mobile/v1" : ""), bearer)
  const admin = request(web, {})
  const bad = { Origin: "https://untrusted.example" }
  for (const [path, method] of [["/study/timetable", "PUT"], ["/study/timetable/overrides", "POST"]]) {
    await admin(path, method, {}, 403, bad)
    if (token) {
      await admin(path, method, {}, 403, bearer)
      await call(path, method, {}, 403)
    }
  }
  for (const path of ["/study/timetable", "/study/blocks", "/mobile/v1/study/timetable"]) {
    const preflight = await fetch(web + path, { method: "OPTIONS", headers: { Origin: "http://127.0.0.1:5173" } })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get("access-control-allow-methods")!.includes("PUT"), path === "/study/timetable")
  }
  await call("/study/overview", "GET", undefined, 403, bad)
  await call("/study/overview?date=2027-02-29", "GET", undefined, 400)
  await call("/study/overview?weekStart=2027-03-02", "GET", undefined, 400)
  const before = changes()
  assert.equal((await call("/reviews/daily?date=" + first)).studySummary, undefined)
  assert.deepEqual(await call("/study/timetable"), { activeSemester: null, courses: [], overrides: [] })
  await call("/study/schedule/generate", "POST", { dryRun: true }, 409)
  assert.equal(studyRecall(), "")
  assert.doesNotMatch(buildPrompts({ conversationId: "personal:main" }).companionSystemPrompt, /28 考研进度/)
  assert.equal(changes(), before)
  const view = "/study/overview?date=" + first
  const [initial, again] = await Promise.all([call(view), call(view)])
  assert.deepEqual(initial, again)
  assert.equal(queryOne("SELECT count(*) AS n FROM study_plans").n, 1)
  assert.equal(queryOne("SELECT count(*) AS n FROM events WHERE type='study_initialized'").n, 1)
  assert.equal(initial.plan.autoStage, false)
  assert.equal(initial.plan.stageId, "foundation")
  const defaults = initial.plan.stages
  assert.deepEqual(defaults.map((s: any) => s.name), ["基础", "强化", "冲刺"])
  const custom = [{ ...defaults[0], name: "打底" }, { id: "extra", name: "精读", startDate: "2000-01-01" },
    { ...defaults[2], startDate: "2999-01-01" }]
  await call("/study/plan", "PATCH", { stages: custom, autoStage: true })
  const shared = (await admin(view)).plan
  assert.deepEqual(shared.stages, custom)
  assert.equal(shared.stageId, "extra")
  assert.equal(shared.stage, "reinforcement")
  const postponed = custom.map(row => row.id === "extra" ? { ...row, startDate: "2998-01-01" } : row)
  await admin("/study/plan", "PATCH", { stages: postponed })
  assert.equal((await call(view)).plan.stageId, "foundation")
  await admin("/study/plan", "PATCH", { stageId: "sprint" })
  assert.equal((await call(view)).plan.autoStage, false)
  assert.equal((await call(view)).plan.stageId, "sprint")
  await call("/study/plan", "PATCH", { stage: "foundation" })
  assert.equal((await admin(view)).plan.stageId, "foundation")
  await call("/study/plan", "PATCH", { stageId: "extra" })
  await admin("/study/plan", "PATCH", { stages: defaults })
  assert.equal((await call(view)).plan.stageId, "reinforcement")
  for (const invalid of [{ stages: [] }, { stages: custom.slice().reverse() }, { stageId: "gone" },
    { stages: [defaults[0], defaults[0]] }, { stages: [{ id: "x", name: "  " }] }]) {
    await call("/study/plan", "PATCH", invalid, 400)
  }
  await call("/study/plan", "PATCH", { stage: "foundation" })
  assert.equal(initial.plan.targetSchool, null)
  assert.equal(initial.plan.targetMajor, null)
  assert.equal(initial.plan.dailyTargetMinutes, 360)
  assert.equal(initial.plan.examDate, "2027-12-18")
  assert.equal(initial.daysUntilExam, 292)
  assert.equal(initial.activeSemester, null)
  assert.deepEqual(initial.todayCourses, [])
  assert.equal(initial.weekSummary.activeTargetMinutes, 420)
  assert.equal(initial.weekSummary.doneMinutes, 0)
  assert.deepEqual(initial.subjects.map((s: any) => [
    s.name, s.key, s.color, s.weeklyTargetMinutes, s.preferredSlot, s.unitLabel, s.totalUnits, s.completedUnits,
  ]), [
    ["数学一", "math1", "#4A6349", 900, "morning", "讲", 36, 0],
    ["英语一", "english1", "#3F6F8C", 420, "afternoon", "单元", 30, 0],
    ["政治", "politics", "#A25E44", 240, "evening", "章", 20, 0],
    ["控制工程", "control_eng", "#6F5B8E", 720, "afternoon", "章", 12, 0],
  ])
  const { verifyOutline } = await import("./study-outline-contract.js")
  await verifyOutline(call, admin, initial.subjects, web, token)
  // Exercise the original four-subject scheduler with all four explicitly active.
  for (const s of initial.subjects) await call("/study/subjects/" + s.id, "PATCH", { activationState: "active" })
  const patch = { targetSchool: "模拟院校", targetMajor: "模拟专业", examDate: "2027-12-19", stage: "sprint", dailyTargetMinutes: 300 }
  assert.deepEqual((await call("/study/plan", "PATCH", patch)).plan, (await call(view)).plan)
  assert.equal((await call(view)).plan.targetSchool, patch.targetSchool)
  await call("/study/plan", "PATCH", { dailyTargetMinutes: -1 }, 400)
  const extra = { key: "reading", name: "阅读", totalUnits: 2, weeklyTargetMinutes: 180 }
  const { subject } = await call("/study/subjects", "POST", extra, 201)
  await call("/study/subjects", "POST", extra, 409)
  await call("/study/subjects/" + subject.id, "PATCH", { completedUnits: 3 }, 400)
  const edited = await call("/study/subjects/" + subject.id, "PATCH", { archived: true, completedUnits: 1, weeklyTargetMinutes: 90 })
  assert.equal(edited.subject.archived, true)
  assert.equal(edited.subject.completedUnits, 1)
  assert.equal(edited.subject.weeklyTargetMinutes, 90)

  await verifyTimetable(admin, call)
  const math = initial.subjects[0].id
  await verifyBlocks(call, math, subject.id)
  await verifySchedule(call, math)
  const paths = ["/study/blocks/missing/carryover", "/study/carryover/reschedule"]
  for (const path of paths) {
    await admin(path, "POST", {}, 403, bad)
    if (token) {
      await admin(path, "POST", {}, 403, bearer)
      const anonymous = request(web + "/mobile/v1", {})
      await anonymous(path, "POST", {}, 401)
      await anonymous(path, "POST", {}, 401, { Authorization: "Bearer invalid" })
    }
  }
  mock.timers.enable({ apis: ["Date"], now: Date.parse(at("2026-12-24", "00:30")) })
  try {
    await verifyCarryover(call, math, token ? "/api/mobile/v1" : "/api")
  } finally {
    mock.timers.reset()
  }
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2029-01-01T01:00:00+08:00") })
  try {
    const path = "/study/blocks"
    const current = "2029-01-01", previous = "2028-12-31"
    const create = async (date: string, start: string, end: string, status = "scheduled") =>
      (await call(path, "POST", { subjectId: math, ...span(date, start, end), status }, 201)).block
    const older = await create("2028-12-30", "10:00", "10:30")
    const result = await call(path + "/" + older.id + "/carryover", "POST", { action: "reschedule" })
    assert.equal(result.replacement.date, previous)
    assert.equal(result.replacement.startsAt, at(current, "01:00"))
    const early = await create(current, "02:59", "03:00", "done")
    assert.equal(early.date, previous)
    assert.equal(early.dayOffset, 1)
    const later = await create(current, "03:00", "03:30", "done")
    assert.equal(later.date, current)
    const move = await create(current, "05:00", "06:00")
    const moved = await call(path + "/" + move.id, "PATCH", span(current, "02:00", "02:30"))
    assert.equal(moved.block.date, previous)
    mock.timers.tick(7199999)
    const before = await call("/study/overview")
    assert.equal(before.dayCutoffHour, 3)
    assert.equal(before.currentStudyDate, previous)
    assert.equal(before.streakDays, 1)
    assert.equal(before.weekSummary.weekStart, "2028-12-25")
    assert.equal(before.weekSummary.doneMinutes, 1)
    assert.equal(before.todayBlocks.length, 3)
    assert.equal((await call(path)).blocks.length, 3)
    mock.timers.tick(1)
    const after = await call("/study/overview")
    assert.equal(after.currentStudyDate, current)
    assert.equal(after.streakDays, 2)
    assert.equal(after.todayBlocks.length, 1)
    assert.equal(after.weekSummary.doneMinutes, 30)
    assert.equal(after.carryover.unfinishedCount, 2)
    const history = await call("/study/overview?date=" + previous)
    assert.equal(history.currentStudyDate, current)
    assert.deepEqual(history.todayBlocks, before.todayBlocks)
  } finally {
    mock.timers.reset()
  }
  if (!token) {
    // Server and UTC are both on the previous day. The configured local day is Monday.
    const previous = process.env.TZ
    process.env.TZ = "America/New_York"
    mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-05-02T19:30:00Z") })
    try {
      assert.equal(getCurrentDailySummaryDate(), "2027-05-03")
      assert.equal((await call("/study/overview")).weekSummary.weekStart, "2027-05-03")
      await verifyCompanion(call, math)
    } finally {
      mock.timers.reset()
      if (previous === undefined) delete process.env.TZ
      else process.env.TZ = previous
    }
  }
}

async function verifyTimetable(admin: Call, call: Call) {
  const path = "/study/timetable"
  const periodTimes = [
    { period: 1, startTime: "09:00", endTime: "09:45" },
    { period: 2, startTime: "09:55", endTime: "10:40" },
  ]
  const semester = { name: "模拟学期", startDate: first, totalWeeks: 4, periodTimes }
  const odd = { id: "odd", name: "单周", dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weekParity: "odd", location: "原地点" }
  const even = { id: "even", name: "双周", dayOfWeek: 7, startTime: "13:30", endTime: "15:00", weekParity: "even" }
  const explicit = { ...even, id: "explicit", name: "指定", dayOfWeek: 2, startWeek: 2, endWeek: 2, weeks: [1, 4] }
  const table = await admin(path, "PUT", { semester, courses: [odd, even, explicit] })
  assert.deepEqual(await call(path), table)
  const term = "/study/blocks?startDate=2027-02-28&endDate=2027-03-29"
  const all = (await call(term)).courses
  assert.deepEqual(all.map((c: any) => [c.courseId, c.date, c.weekNumber, c.overridden]), [
    ["odd", first, 1, false], ["explicit", second, 1, false], ["even", "2027-03-14", 2, false],
    ["odd", "2027-03-15", 3, false], ["explicit", "2027-03-23", 4, false], ["even", "2027-03-28", 4, false],
  ])
  assert.equal(all[0].endsAt, at(first, "10:40"))
  assert.deepEqual((await call("/study/overview?date=" + first)).todayCourses, all.slice(0, 1))
  const cancel = { courseId: "odd", date: "2027-03-15", action: "cancel" }
  const move = { courseId: "explicit", date: second, action: "reschedule", newDate: "2027-04-02",
    newStartTime: "08:00", newEndTime: "09:00", newLocation: "新地点" }
  const override = path + "/overrides"
  await admin(override, "POST", cancel, 201)
  const saved = await admin(override, "POST", move, 201)
  assert.deepEqual(await admin(override, "POST", move, 201), saved)
  assert.equal((await call(term)).courses.length, 4)
  const moved = (await call("/study/blocks?startDate=2027-04-02")).courses
  assert.deepEqual(moved, [{ ...all[1], ...span("2027-04-02", "08:00", "09:00"), location: "新地点", overridden: true }])
  assert.equal((await call("/study/blocks?startDate=" + second)).courses.length, 0)
  for (const invalid of [{ ...move, date: "2027-03-09" }, { ...cancel, date: "2027-03-16" }, { ...move, newDate: "2027-02-29" },
    { ...move, newEndTime: "08:00" }, { ...cancel, newLocation: "invalid" }, { ...cancel, date: "2027-03-08" }]) {
    await admin(override, "POST", invalid, 400)
  }
  await admin(override, "POST", { ...cancel, courseId: "unknown" }, 404)
  const savedTable = await call(path)
  for (const invalid of [
    { semester: { ...semester, startDate: second }, courses: [] },
    { semester: { ...semester, periodTimes: [periodTimes[0], periodTimes[0]] }, courses: [] },
    { semester, courses: [odd, odd] }, { semester, courses: [{ ...odd, endPeriod: 3 }] },
    { semester, courses: [{ ...odd, startTime: "08:00", endTime: "10:40" }] },
    { semester, courses: [{ ...even, endTime: "11:00" }] }, { semester, courses: [{ ...even, dayOfWeek: 0 }] },
    { semester, courses: [{ ...explicit, weeks: [1, 5] }] }, { semester, courses: [{ ...explicit, weeks: [1, 1] }] },
    { semester, courses: [{ ...even, endWeek: 5 }] },
  ]) await admin(path, "PUT", invalid, 400)
  assert.deepEqual(await call(path), savedTable)
}

async function verifyBlocks(call: Call, subjectId: string, archived: string) {
  const path = "/study/blocks"
  const tagId = queryOne("SELECT id FROM calendar_tags WHERE deleted_at IS NULL LIMIT 1").id
  const event = async (startsAt: string, endsAt: string) => (await call("/calendar/events", "POST", {
    title: "隐私活动", notes: "秘密内容", tagId, schedule: { kind: "timed", startsAt, endsAt, timeZone: "Asia/Shanghai" },
  }, 201)).event
  const previous = await event("2027-02-28T15:00:00Z", "2027-03-01T00:30:00Z")
  await event(at(first, "08:20"), at(first, "08:50"))
  await event(at(first, "08:50"), at(first, "09:00"))
  await call("/calendar/events", "POST", { title: "全天", tagId, schedule: { kind: "allDay", startDate: first, endDate: second } }, 201)
  const initial = await call(path + "?startDate=" + first)
  assert.deepEqual(initial.freeSlots, [
    { ...span(first, "10:40", "12:00"), durationMinutes: 80 },
    { ...span(first, "13:30", "18:00"), durationMinutes: 270 },
    { ...span(first, "19:00", "22:30"), durationMinutes: 210 },
  ])
  const overlap = { subjectId, ...span(first, "08:00", "09:30") }
  const conflict = await call(path, "POST", overlap, 409)
  assert.equal(conflict.conflicts.length, 4)
  assert.deepEqual(conflict.conflicts.find((c: any) => c.type === "course"), {
    type: "course", id: "odd:" + first, startsAt: at(first, "09:00"), endsAt: at(first, "10:40"),
  })
  assert(conflict.conflicts.some((c: any) => c.type === "calendar" && c.id === previous.id))
  assert.doesNotMatch(JSON.stringify(conflict), /隐私活动|秘密内容|原地点|单周/)
  await call(path, "POST", { ...overlap, allowOverlap: "true" }, 400)
  const allowed = await call(path, "POST", { ...overlap, allowOverlap: true }, 201)
  const item = path + "/" + allowed.block.id
  assert.equal((await call(item, "PATCH", { title: "仅改标题" })).block.title, "仅改标题")
  await call(item, "PATCH", { startsAt: at(first, "08:15") }, 409)
  await call(item, "PATCH", { startsAt: at(first, "08:15"), allowOverlap: true })
  assert.deepEqual(await call(item, "DELETE"), { id: allowed.block.id, deleted: true })
  await call(item, "DELETE", undefined, 404)
  const manual = { subjectId, ...span(first, "11:00", "12:00") }
  for (const bad of [{ subjectId: "missing" }, { subjectId: archived }, { date: second }, { durationMinutes: 61 },
    { startsAt: first + "T11:00:00" }, { startsAt: first + "T11:00:01+08:00" }, { endsAt: at(second, "01:00") },
    { startsAt: at(first, "13:00") }, { source: "auto" }]) {
    await call(path, "POST", { ...manual, ...bad }, 400)
  }
  const { block } = await call(path, "POST", manual, 201)
  const blockPath = path + "/" + block.id
  assert.equal(block.source, "manual")
  assert.deepEqual((await call(path, "POST", manual, 409)).conflicts,
    [{ type: "block", id: block.id, startsAt: block.startsAt, endsAt: block.endsAt }])
  await call(blockPath, "PATCH", { startsAt: at(first, "10:59") })
  await call(blockPath, "PATCH", { startsAt: manual.startsAt })
  const check = (incrementUnits: number, expected = 200) => call(blockPath, "PATCH", { status: "done", incrementUnits }, expected)
  const audits = () => queryOne("SELECT count(*) n FROM events WHERE type='study_block_updated'").n
  const before = audits()
  for (const invalid of [0, 1.5, 37, 101]) await check(invalid, 400)
  assert.equal(audits(), before)
  const overview = () => call("/study/overview?date=" + first)
  const afterFailure = await overview()
  assert.equal(afterFailure.todayBlocks[0].status, "scheduled")
  assert.equal(afterFailure.subjects[0].completedUnits, 0)
  const [done, duplicate] = await Promise.all([check(2), check(2)])
  assert(done.block.completedAt)
  assert.equal(duplicate.block.completedAt, done.block.completedAt)
  assert.equal((await overview()).subjects[0].completedUnits, 2)
  assert.equal((await call(blockPath, "PATCH", { status: "scheduled" })).block.completedAt, null)
  await check(2)
  await call(path, "POST", { subjectId, ...span(first, "13:30", "14:30"), status: "skipped" }, 201)
  const result = await overview()
  assert.equal(result.streakDays, 1)
  assert.equal(result.subjects[0].completedUnits, 2)
  assert.equal(result.subjects[0].weekDoneMinutes, 60)
  assert.equal(result.subjects[0].totalDoneMinutes, 60)
  assert.equal(result.subjects[0].weekScheduledMinutes, 60)
  assert.deepEqual(result.weekSummary, {
    weekStart: first, weekEnd: "2027-03-07", scheduledBlocks: 1, doneBlocks: 1, scheduledMinutes: 60, doneMinutes: 60, activeTargetMinutes: 2280,
  })
  const englishId = result.subjects.find((s: any) => s.key === "english1").id
  const engBlock = (await call(path, "POST", { subjectId: englishId, ...span(first, "15:00", "15:30"), status: "done" }, 201)).block
  await call("/study/subjects/" + englishId, "PATCH", { activationState: "completed" })
  const multi = await overview()
  assert.equal(multi.weekSummary.doneMinutes, multi.subjects.reduce((sum: number, s: any) => sum + s.weekDoneMinutes, 0))
  assert.equal(multi.weekSummary.doneMinutes, 90)
  assert.equal(multi.weekSummary.activeTargetMinutes, 1860)
  await call("/study/subjects/" + englishId, "PATCH", { activationState: "active" })
  await call(path + "/" + engBlock.id, "DELETE")
  const count = changes()
  assert.deepEqual((await call("/reviews/daily?date=" + first)).studySummary, {
    daysUntilExam: 293, stage: "sprint", carryover: { unfinishedCount: 0, unfinishedMinutes: 0, yesterdayRemaining: 0 }, scheduledBlocks: 1, doneBlocks: 1, doneMinutes: 60, targetMinutes: 300,
    bySubject: [{ subjectId, name: "数学一", scheduledBlocks: 1, doneBlocks: 1, scheduledMinutes: 60, doneMinutes: 60 }],
  })
  assert.equal((await call("/reviews/daily?date=" + second)).studySummary.doneMinutes, 0)
  assert.equal(changes(), count)
  await call(blockPath, "DELETE")
  assert.equal((await overview()).subjects[0].completedUnits, 2)
  await call(path, "POST", manual, 201)
}

async function verifySchedule(call: Call, math: string) {
  const generate = "/study/schedule/generate"
  const options = { startDate: first, endDate: second }
  for (const bad of [{ dayStart: "22:30" }, { startDate: "2027-03-03" }, { endDate: "2029-05-01" }, { dryRun: "false" }]) {
    await call(generate, "POST", { ...options, ...bad }, 400)
  }
  const calendarCount = () => queryOne("SELECT count(*) n FROM calendar_events").n
  const calendarBefore = calendarCount()
  const before = changes()
  const dry = await call(generate, "POST", options)
  assert.equal(dry.dryRun, true)
  assert(dry.blocks.length > 2)
  assert.equal(dry.blocks[0].startsAt, at(first, "13:30"))
  assert(dry.blocks.some((b: Block) => b.title === "政治" && b.startsAt === at(first, "19:00")))
  assert.equal(dry.blocks.find((b: Block) => b.date === second).subjectId, math)
  assert.equal(changes(), before)
  const saved = await call(generate, "POST", { ...options, dryRun: false })
  const stable = ({ id, createdAt, updatedAt, ...b }: Block) => b
  assert.deepEqual(saved.blocks.map(stable), dry.blocks.map(stable))
  let previous = Date.parse(at(first, "12:00"))
  const totals: Record<string, number> = { [first]: 60, [second]: 0 }
  for (const b of saved.blocks as Block[]) {
    assert(b.id && b.source === "auto" && b.durationMinutes >= 60 && b.durationMinutes <= 120)
    const start = Date.parse(b.startsAt)
    const end = Date.parse(b.endsAt)
    assert.equal(end - start, b.durationMinutes * 60_000)
    assert(start >= previous + 15 * 60_000)
    for (const [a, z] of [["12:00", "13:30"], ["18:00", "19:00"]]) {
      assert(start >= Date.parse(at(b.date, z)) || end <= Date.parse(at(b.date, a)))
    }
    previous = end
    totals[b.date] += b.durationMinutes
    assert(totals[b.date] <= 300)
  }
  assert.equal((await call(generate, "POST", { ...options, dryRun: false })).blocks.length, 0)
  const done = saved.blocks[0]
  await call("/study/blocks/" + done.id, "PATCH", { status: "done" })
  const list = async () => (await call("/study/blocks?startDate=" + first + "&endDate=" + second)).blocks as Block[]
  const kept = (await list()).filter(b => b.date === second || b.source === "manual" || b.status === "done")
  const replace = { startDate: first, dayStart: "16:00", dayEnd: "16:30", replaceAuto: true }
  const prior = changes()
  const preview = await call(generate, "POST", { ...replace, dryRun: true })
  assert.equal(changes(), prior)
  assert(preview.replacedIds.length > 0)
  assert.deepEqual(preview.blocks, [])
  const commit = await call(generate, "POST", { ...replace, dryRun: false })
  assert.deepEqual(commit.replacedIds, preview.replacedIds)
  assert.deepEqual(await list(), kept)
  assert.equal(calendarCount(), calendarBefore)
  const narrow = { startDate: "2027-03-09", dayStart: "08:00", dayEnd: "11:15" }
  const spaced = await call(generate, "POST", narrow)
  assert.deepEqual(spaced.blocks.map((b: Block) => [b.startsAt, b.endsAt]), [
    [at(narrow.startDate, "08:00"), at(narrow.startDate, "10:00")],
    [at(narrow.startDate, "10:15"), at(narrow.startDate, "11:15")],
  ])
  await call("/study/blocks", "POST", { subjectId: math, ...span(narrow.startDate, "07:30", "08:30") }, 201)
  const buffered = await call(generate, "POST", narrow)
  assert.equal(buffered.blocks[0].startsAt, at(narrow.startDate, "08:45"))
  const view = await call("/study/overview?date=" + second)
  for (const s of view.subjects.filter((s: any) => !s.archived)) {
    await call("/study/subjects/" + s.id, "PATCH", { weeklyTargetMinutes: s.id === math ? s.weekScheduledMinutes : 0 })
  }
  const split = await call(generate, "POST", { startDate: "2027-03-07", endDate: "2027-03-08", dayStart: "09:00", dayEnd: "10:00" })
  assert.equal(split.weeks.length, 2)
  assert.equal(split.weeks[0].bySubject[0].remainingMinutes, 0)
  assert.deepEqual(split.blocks.map((b: Block) => b.date), ["2027-03-08"])
  assert.equal(split.blocks[0].subjectId, math)
  assert.equal(split.generatedMinutes, 60)
}

async function verifyCarryover(call: Call, subjectId: string, prefix: string) {
  const date = "2026-12-24"
  const yesterday = "2026-12-23"
  const view = "/study/overview?date=" + date
  const batch = "/study/carryover/reschedule"
  const add = async (date: string, start: string, end: string, options = {}) =>
    (await call("/study/blocks", "POST", { subjectId, ...span(date, start, end), ...options }, 201)).block
  const path = (id: string) => "/study/blocks/" + id + "/carryover"
  const post = (id: string, action: string, status = 200, options = {}) => call(path(id), "POST", { action, ...options }, status)
  const empty = { windowDays: 7, unfinishedCount: 0, unfinishedMinutes: 0, blocks: [], bySubject: [] }
  await add("2026-12-16", "08:00", "09:00")
  await add(yesterday, "07:00", "08:00", { status: "done" })
  await add(yesterday, "08:00", "09:00", { status: "skipped" })
  const current = await add(date, "09:30", "10:00")
  assert.deepEqual((await call(view)).carryover, empty)
  const tail = await add(date, "00:30", "00:40", { date: yesterday, dayOffset: 1 })
  assert.equal(tail.dayOffset, 1)
  await call("/study/blocks", "POST", { subjectId, ...span(date, "00:35", "00:45") }, 409)
  await post(tail.id, "complete", 409)
  await post(current.id, "dismiss", 409)
  await post("missing", "complete", 404)
  mock.timers.tick(7.5 * 3600000)
  const older = await add("2026-12-17", "08:00", "08:30")
  const outlineNodeId = (await call("/study/outline?subjectId=" + subjectId)).nodes[0].id
  const move = await add(yesterday, "14:00", "15:00", { outlineNodeId, outlineStep: "review", title: "高数极限强化", notes: "复习" })
  const overview = (await call(view)).carryover
  assert.deepEqual(overview.blocks.map((b: Block) => b.id), [move.id, tail.id, older.id])
  assert.equal(overview.unfinishedMinutes, 100)
  assert.deepEqual(overview.bySubject, [{ subjectId, subjectName: "数学一", unfinishedCount: 3, unfinishedMinutes: 100 }])
  const review = (await call("/reviews/daily?date=" + date)).studySummary.carryover
  assert.deepEqual(review, { unfinishedCount: 3, unfinishedMinutes: 100, yesterdayRemaining: 0 })
  const tool = studyRecall()
  assert.match(tool, /待补学3块共100分钟/)
  assert.doesNotMatch(tool, /高数极限强化/)
  await post(move.id, "invalid", 400)
  await post(move.id, "reschedule", 400, { startsAt: at(date, "12:00") })
  await post(move.id, "reschedule", 400, { targetDate: yesterday })
  await post(move.id, "reschedule", 409, { startsAt: at(date, "09:30"), endsAt: at(date, "10:30") })
  for (const [start, end, type] of [["09:00", "10:00", "course"], ["08:00", "09:00", "calendar"]]) {
    const conflict = await post(move.id, "reschedule", 409, { targetDate: first, startsAt: at(first, start), endsAt: at(first, end) })
    assert(conflict.conflicts.some((row: any) => row.type === type))
  }
  const count = () => queryOne("SELECT count(*) n FROM study_blocks").n
  const before = count()
  run("CREATE TEMP TRIGGER fail_skip BEFORE UPDATE OF status ON study_blocks BEGIN SELECT RAISE(ABORT, 'test'); END")
  await post(move.id, "reschedule", 500)
  run("DROP TRIGGER fail_skip")
  assert.equal(count(), before)
  assert.deepEqual((await call(view)).carryover, overview)
  const moved = await post(move.id, "reschedule")
  assert.equal(moved.replacement.outlineNodeId, outlineNodeId)
  assert.equal(moved.replacement.outlineStep, "review")
  assert.equal(moved.block.status, "skipped")
  assert.equal(moved.block.notes, "复习\n已顺延至 " + date)
  assert.equal(moved.replacement.startsAt, at(date, "10:15"))
  assert.equal(moved.replacement.durationMinutes, 60)
  assert.match(moved.replacement.notes, /复习.*\n顺延自 2026-12-23/)
  await post(move.id, "reschedule", 409)
  assert.equal(count(), before + 1)
  const complete = await post(tail.id, "complete")
  assert.equal(complete.block.status, "done")
  assert(complete.block.completedAt)
  assert.equal(complete.block.dayOffset, 1)
  assert.equal((await call("/reviews/daily?date=" + yesterday)).studySummary.doneMinutes, 70)
  await post(tail.id, "complete", 409)
  const dismiss = await post(older.id, "dismiss")
  assert.equal(dismiss.block.status, "skipped")
  assert.equal(dismiss.block.notes, "已弹性跳过")
  assert.deepEqual((await call(view)).carryover, empty)
  const targetDate = "2026-12-25"
  await add(targetDate, "10:45", "23:30")
  const a = await add(yesterday, "15:00", "16:00")
  const b = await add(yesterday, "16:00", "17:00")
  const partial = await call(batch, "POST", { targetDate })
  assert.equal(partial.rescheduledCount, 1)
  assert.equal(partial.rescheduled[0].block.id, a.id)
  assert.equal(partial.unplacedCount, 1)
  assert.equal(partial.unplaced[0].id, b.id)
  assert.match(partial.unplaced[0].reason, /空档不足/)
  await post(b.id, "reschedule", 409, { targetDate })
  assert.equal((await call(view)).carryover.blocks[0].id, b.id)
  const manual = await add(yesterday, "17:00", "18:00")
  const specified = await post(manual.id, "reschedule", 200, { startsAt: at(date, "19:00"), endsAt: at(date, "20:00") })
  assert.equal(specified.replacement.startsAt, at(date, "19:00"))
  const concurrent = () => call(batch, "POST", { blockIds: [b.id, b.id] })
  const results = await Promise.all([concurrent(), concurrent()])
  assert.equal(results[0].rescheduledCount + results[1].rescheduledCount, 1)
  assert.deepEqual((await call(view)).carryover, empty)
  if (process.env.STUDY_CONTRACT_OUTPUT === "1") {
    process.stdout.write(JSON.stringify({ prefix, view, overview, review, tool, moved, complete, dismiss, batch, partial }) + "\n")
  }
}

async function verifyCompanion(call: Call, subjectId: string) {
  const date = getCurrentDailySummaryDate()
  await call("/study/blocks", "POST", {
    ...span(date, "06:00", "07:00"), subjectId, status: "done", notes: "私密备注", allowOverlap: true,
  }, 201)
  const context = { conversationId: "personal:main", recentEvents: [] }
  const before = changes()
  const baseline = buildPrompts({ ...context, memoryContextMaxChars: 0 }).companionSystemPrompt
  const prompts = buildPrompts({ ...context, memoryContextMaxChars: 600 })
  assert(prompts.companionSystemPrompt.length - baseline.length <= 600)
  assert.doesNotMatch(prompts.companionSystemPrompt, /28 考研进度/)
  assert.match(studyContext(), /28 考研进度.*距初试.*冲刺.*今日时间盒1\/1.*数学一60分.*英语一0分\*/)
  assert(studyContext().length <= 300)
  assert.doesNotMatch(prompts.companionSystemPrompt, /私密备注|模拟院校|模拟专业/)
  assert.doesNotMatch(prompts.historyText, /28 考研进度/)
  for (const params of [{ conversationId: "telegram:1" }, { conversationId: undefined },
    { conversationId: "workspace:00000000-0000-4000-8000-000000000001" }, { memoryContextMaxChars: 100 }, { memoryEnabled: false }]) {
    assert.doesNotMatch(buildPrompts({ ...context, ...params }).companionSystemPrompt, /28 考研进度/)
  }
  assert.equal(changes(), before)
  const event = insertEvent(createWorkspaceEvent({ text: "你好" }, { chatScope: "personal:main" }))
  let sent = ""
  const callCompanion = async (prompt: string) => { sent = prompt; return "你好" }
  const result = await processMessage(event, { callCompanion })
  assert.doesNotMatch(sent, /28 考研进度/)
  assert.equal(result.companionReply, "你好")
  await processMessage(event, { callCompanion, endpoint: "http://127.0.0.1:1" })
  assert.doesNotMatch(sent, /28 考研进度/)
}
