import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { mock } from "node:test"
import { createAmap } from "../../../infra/life/amap.js"
import { makeDeliveryKey } from "../../../domain/reminders/types.js"

const dir = process.env.PERSONA_DATA_DIR
const replay = process.argv[2] === "--replay"
assert(dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-") &&
  existsSync(join(dir, "persona-os.db")) === replay && process.env.LLM_PROVIDER === "mock",
"Use apps/persona/scripts/run-contract.mjs")
process.env.AMAP_WEB_SERVICE_KEY = ""
const { initializeDb, queryOne } = await import("../../../infra/db/pool.js")
const { createWeatherService, getWeatherSettings, putWeatherSettings } = await import("./index.js")
const { replaceTimetable, saveOverride } = await import("../../../domain/study/timetable.js")
const { findLiveReminderCandidate } = await import("../../../domain/reminders/projection.js")
const { getReminderState, saveReminderStateAction } = await import("../../../domain/reminders/store.js")
initializeDb()

const date = "2027-01-04"
const key = "timetable:demo:" + date + ":08:00"
const offline = "timetable:offline:" + date + ":08:00"
const fallback = "timetable:fallback:" + date + ":08:00"
const future = "timetable:future:" + date + ":09:00"
const due = Date.parse(date + "T07:40:00+08:00")
mock.timers.enable({ apis: ["Date"], now: replay ? due + 60_000 : due - 60_000 })
function provider(seconds: number, credential = "synthetic") {
  return createWeatherService(createAmap(credential, async () => Response.json({
    status: "1", infocode: "10000", count: "1", route: { paths: [{ distance: "800", cost: { duration: seconds } }] },
  })))
}
const service = provider(replay ? 1200 : 900)
async function item(id: string, source = service) {
  const candidate = findLiveReminderCandidate(id, Date.now())!
  assert(candidate)
  const result = (await source.prepareReminders())(candidate)!
  assert(result)
  assert.equal(result.fireAtMs, Date.parse(result.fireAt))
  return { ...result, deliveryKey: makeDeliveryKey(result.reminderKey, result.fireAt) }
}

if (!replay) {
  replaceTimetable({ semester: { name: "测试", startDate: date, totalWeeks: 2 },
    courses: ["demo", "offline", "fallback", "future"].map(id => ({
      id, name: "合成课", dayOfWeek: 1, location: "甲楼", startTime: id === "future" ? "09:00" : "08:00", endTime: "10:00",
    })) })
  putWeatherSettings({ ...getWeatherSettings().settings, walkingEnabled: true,
    origin: "121,31", bufferMinutes: 5, places: [{ name: "甲楼", point: "121.1,31.1", calendarIds: [] }] })
  // The offline Android case only receives upcoming; its alarm fires before the next server poll.
  assert.equal((await item(offline)).fireAtMs, due)
  const native = await item(fallback, provider(900, ""))
  assert.equal(native.fireAtMs, due + 5 * 60_000)
  assert(!native.body.includes("步行"))
  mock.timers.setTime(due)
  const delivered = await item(key)
  assert.equal(delivered.fireAtMs, due)
  assert.equal((await item(future)).fireAtMs, due + 3600_000)
  const child = spawnSync(process.execPath, ["--import", "tsx", process.argv[1], "--replay", delivered.deliveryKey], {
    stdio: "inherit", windowsHide: true,
  })
  assert.equal(child.status, 0)
  console.log("weather restart contract ok")
} else {
  const delivered = process.argv[3]
  assert.equal(getReminderState(key)?.status, "active")
  assert.equal((await item(key)).deliveryKey, delivered)
  assert.equal((await item(offline)).fireAtMs, due)
  const settings = getWeatherSettings().settings
  putWeatherSettings({ ...settings, bufferMinutes: 12 })
  assert.equal((await item(key)).deliveryKey, delivered)
  assert.equal((await item(future)).fireAtMs, due + 48 * 60_000, "future alarm must move")
  const writes = () => queryOne("SELECT total_changes() AS n").n
  const before = writes()
  for (const source of [provider(60), provider(0), provider(900, "")]) {
    const result = await item(key, source)
    assert.equal(result.deliveryKey, delivered)
    assert.equal(result.fireAtMs, due)
    if (!(await source.summary()).next) assert(!result.body.includes("步行"))
  }
  assert.equal(writes(), before, "no repeated writes for already due reminders")
  mock.timers.setTime(due + 5 * 60_000)
  assert.equal((await item(fallback)).fireAtMs, Date.now(), "route recovery must not replace a due native alarm")
  const snooze = saveReminderStateAction(await item(key), { action: "snooze", snoozeMinutes: 5 }, Date.now())
  assert.notEqual(snooze.deliveryKey, delivered)
  await item(key, provider(60))
  assert.equal(getReminderState(key)?.snoozed_until, snooze.snoozedUntil)
  saveReminderStateAction(await item(key), { action: "mute", muteHours: 1 }, Date.now())
  await item(key)
  assert.equal(getReminderState(key)?.status, "muted")
  saveReminderStateAction(await item(key), { action: "dismiss" }, Date.now())
  await item(key)
  assert.equal(getReminderState(key)?.status, "dismissed")
  saveOverride({ courseId: "demo", date, action: "reschedule", newDate: date, newStartTime: "08:10", newEndTime: "09:10" })
  assert(!findLiveReminderCandidate(key, Date.now()))
  const moved = "timetable:demo:" + date + ":08:10"
  assert.notEqual((await item(moved)).deliveryKey, delivered)
  saveOverride({ courseId: "demo", date, action: "cancel" })
  assert(!findLiveReminderCandidate(moved, Date.now()))
  const muted = saveReminderStateAction(await item(future), { action: "mute", muteHours: 1 }, Date.now())
  mock.timers.setTime(Date.parse(muted.mutedUntil!))
  assert.equal((await item(future, provider(60))).deliveryKey, muted.deliveryKey)
  mock.timers.setTime(Date.parse(date + "T09:01:00+08:00"))
  const started = findLiveReminderCandidate(future, Date.now())!
  assert.equal((await service.prepareReminders())(started), null, "an expired mute must not revive the native alarm")
  mock.timers.setTime(due + 7 * 86_400_000)
  const next = await item("timetable:demo:2027-01-11:08:00")
  assert.notEqual(next.deliveryKey, delivered)
  assert.equal(next.fireAtMs, Date.now() - 12 * 60_000)
}
mock.timers.reset()
