import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { mock } from "node:test"
import { createAmap } from "../../../infra/life/amap.js"

const dir = process.env.PERSONA_DATA_DIR
assert(dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-") &&
  !existsSync(join(dir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock",
"Use apps/persona/scripts/run-contract.mjs")
process.env.AMAP_WEB_SERVICE_KEY = ""
const { initializeDb, queryOne } = await import("../../../infra/db/pool.js")
const { createWeatherService, putWeatherSettings, getWeatherSettings } = await import("./index.js")
const { saveOverride, replaceTimetable } = await import("../../../domain/study/timetable.js")
const { findLiveReminderCandidate } = await import("../../../domain/reminders/projection.js")
const { updateReminderPreferences, saveReminderStateAction } = await import("../../../domain/reminders/store.js")
const calendar = await import("../../calendar.js")
initializeDb()

const t0 = Date.parse("2027-01-04T00:01:00+08:00")
mock.timers.enable({ apis: ["Date"], now: t0 })
const requests: URL[] = []
const city = "310000"
const origin = "121.44,31.2"
const a = "121.45,31.21"
const b = "121.46,31.22"
let duration = "601"
let reporttime = "2027-01-03 23:58:00"
let fail = false
const request: typeof fetch = async (input, init) => {
  const url = new URL(String(input))
  requests.push(url)
  if (fail) throw new Error(url.href)
  const q = url.searchParams
  assert.equal(init?.redirect, "error")
  const report = { adcode: city, city: "上海市", reporttime }
  const result = q.has("destination")
    ? { count: "1", route: { paths: [{ distance: "900", cost: { duration: q.get("destination") === b ? "1200" : duration } }] } }
    : q.get("extensions") === "all"
      ? { forecasts: [{ ...report, casts: [
        { date: "2027-01-04", dayweather: "小雨", nightweather: "阴", daytemp: "9", nighttemp: "2" },
      ] }] } : { lives: [{ ...report, weather: "晴", temperature: "5" }] }
  return Response.json({ status: "1", infocode: "10000", ...result })
}
const service = createWeatherService(createAmap("synthetic", request))
const badRoute = createAmap("synthetic", async () => Response.json({
  status: "1", infocode: "10000", count: "1",
  route: { paths: [{ distance: "900", duration: "400", steps: [{ cost: { duration: "42" } }] }] },
}))
assert.equal(await badRoute.walkMinutes(origin, a), null, "never estimate using steps or a missing cost")
const initial = getWeatherSettings().settings
assert(!initial.walkingEnabled && !initial.weatherEnabled)
assert.equal((await service.summary()).current, null)
assert.equal(requests.length, 0)
const settings = { weatherEnabled: true, walkingEnabled: true, city, origin, bufferMinutes: 5,
  places: [{ name: "甲楼", point: a, calendarIds: [] as string[] }, { name: "乙楼", point: b, calendarIds: [] as string[] }] }
for (const bad of [{ city: "上海" }, { origin: "1.1234567,2" }, { origin: "181,0" },
  { origin: a }, { bufferMinutes: -1 }, { bufferMinutes: 1.5 }, { key: "reject" }]) {
  assert.throws(() => putWeatherSettings({ ...settings, ...bad }), /invalid_weather_settings/)
}
replaceTimetable({ semester: { name: "合成学期", startDate: "2027-01-04", totalWeeks: 1 },
  courses: [{ id: "demo", name: "私有课程", dayOfWeek: 1, startTime: "00:30", endTime: "01:30", location: "甲楼" }] })
const tag = calendar.createCalendarTag({ label: "合成", tone: "blue" })
const event = calendar.createCalendarEvent({ tagId: tag.id, title: "私人日程", notes: "不外发",
  schedule: { kind: "timed", startsAt: "2027-01-04T02:00:00+08:00", endsAt: "2027-01-04T02:30:00+08:00",
    timeZone: "Asia/Shanghai" }, reminder: { kind: "before", minutes: 5 } })
settings.places[0].calendarIds.push(event.id)
assert.equal(putWeatherSettings(settings).calendar[0].id, event.id)
assert.deepEqual(JSON.parse(queryOne("SELECT payload FROM events WHERE type='runtime_settings_updated'").payload),
  { scope: "life.weather" })
const missing = await createWeatherService(createAmap("", request)).summary()
assert(!missing.configured && !missing.current && !missing.next)
assert.equal(requests.length, 0)

const [summary, adjust] = await Promise.all([service.summary(), service.prepareReminders()])
assert.equal(requests.length, 3)
for (const url of requests) {
  assert.equal(url.origin, "https://restapi.amap.com")
  assert.equal(url.searchParams.get("key"), "synthetic")
  if (url.pathname === "/v5/direction/walking") {
    assert.deepEqual(Object.fromEntries(url.searchParams), { key: "synthetic", origin, destination: a, show_fields: "cost" })
  } else {
    assert.equal(url.pathname, "/v3/weather/weatherInfo")
    assert.deepEqual([...url.searchParams.keys()].sort(), ["city", "extensions", "key"])
    assert.equal(url.searchParams.get("city"), city)
  }
}
assert.equal(summary.current?.text, "晴 5°C")
assert.equal(summary.forecast?.text, "白天小雨 9°C · 夜间阴 2°C")
assert.equal(summary.next?.studyDate, "2027-01-03")
assert.equal(summary.next?.departAt, "2027-01-03T16:14:00.000Z")
assert.match(summary.next!.hint, /记得带伞/)
assert(!JSON.stringify(summary).includes("synthetic"))
const key = "timetable:demo:2027-01-04:00:30"
const native = findLiveReminderCandidate(key, Date.now())!
const adjusted = adjust(native)!
assert.equal(adjusted.reminderKey, native.reminderKey)
assert.equal(adjusted.fireAt, summary.next?.departAt)
assert.deepEqual((await service.prepareReminders())(native), adjusted)
assert.equal(requests.length, 3)

const moved = { courseId: "demo", date: "2027-01-04", action: "reschedule",
  newDate: "2027-01-04", newStartTime: "00:40", newEndTime: "01:30", newLocation: "乙楼" }
saveOverride(moved)
assert.equal(findLiveReminderCandidate(key, Date.now()), null)
assert.equal((await service.summary()).next?.departAt, "2027-01-03T16:15:00.000Z")
saveOverride({ ...moved, newLocation: "未知" })
const unmatched = findLiveReminderCandidate("timetable:demo:2027-01-04:00:40", Date.now())!
assert.deepEqual((await service.prepareReminders())(unmatched), unmatched)
assert.equal(queryOne("SELECT 1 FROM reminder_states WHERE reminder_key=?", [unmatched.reminderKey]), null)
assert.equal((await service.summary()).next?.title, event.title)
saveOverride(moved)
const pending = service.summary()
saveOverride({ courseId: "demo", date: moved.date, action: "cancel" })
assert.equal((await pending).next?.title, event.title)
const changed = calendar.updateCalendarEvent(event.id, { version: event.version,
  schedule: { kind: "timed", startsAt: "2027-01-04T01:30:00+08:00", endsAt: "2027-01-04T02:00:00+08:00",
    timeZone: "Asia/Shanghai" } })
assert.equal((await service.summary()).next?.departAt, "2027-01-03T17:14:00.000Z")
putWeatherSettings({ ...settings, bufferMinutes: 0 })
assert.equal((await service.summary()).next?.departAt, "2027-01-03T17:19:00.000Z")
assert.equal(requests.length, 4)
updateReminderPreferences({ enabled: false }, Date.now())
assert.equal((await service.summary()).next, null)
updateReminderPreferences({ enabled: true, calendarEnabled: false }, Date.now())
assert.equal((await service.summary()).next, null)
updateReminderPreferences({ calendarEnabled: true }, Date.now())

duration = "0"
reporttime = "2026-12-31 12:00:00"
const retry = createWeatherService(createAmap("synthetic", request))
const invalid = await retry.summary()
assert(!invalid.current && !invalid.forecast && !invalid.next && invalid.routeUnavailable)
const count = requests.length
await retry.summary()
assert.equal(requests.length, count)
mock.timers.setTime(t0 + 61_000)
fail = true
const outage = await retry.summary()
assert(!outage.current && !outage.next && !JSON.stringify(outage).includes("synthetic"))
assert.equal(requests.length, count + 3)
mock.timers.setTime(t0 + 122_000)
fail = false
reporttime = "2027-01-04 00:02:00"
duration = "600"
assert.equal((await retry.summary()).next?.walkMinutes, 10)
const cal = findLiveReminderCandidate("calendar:" + event.id + ":2027-01-04T01:30:00+08:00", Date.now())!
const projected = (await retry.prepareReminders())(cal)!
const noRoute = createWeatherService(badRoute)
assert.deepEqual((await noRoute.prepareReminders())(cal), cal)
assert.deepEqual((await retry.prepareReminders())(cal), projected, "route recovery before due must reschedule")
const later = service.summary()
putWeatherSettings(initial)
assert.equal((await later).next, null)
putWeatherSettings({ ...settings, bufferMinutes: 0 })
mock.timers.setTime(Date.parse(projected.fireAt))
putWeatherSettings(initial)
const disabled = (await retry.prepareReminders())(cal)!
assert.equal(disabled.fireAt, projected.fireAt, "retain the due key for actions, not a new native notification")
assert.equal(disabled.body, cal.body)
putWeatherSettings(settings)
saveReminderStateAction(projected, { action: "dismiss" }, Date.now())
assert.equal((await retry.summary()).next, null)
calendar.deleteCalendarEvent(changed.id, changed.version)
assert.equal(findLiveReminderCandidate(cal.reminderKey, Date.now()), null)
putWeatherSettings(initial)
assert.equal((await retry.summary()).current, null)
putWeatherSettings({ ...initial, weatherEnabled: true, city })
mock.timers.setTime(t0 + 6 * 3600_000)
const stale = await retry.summary()
assert.equal(stale.current, null)
assert(stale.forecast && !stale.next)
mock.timers.setTime(t0 + 25 * 3600_000)
assert.equal((await retry.summary()).forecast, null)
mock.timers.reset()
console.log("weather contract ok")
