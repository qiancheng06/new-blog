import { createAmap } from "../../../infra/life/amap.js"
import { run } from "../../../infra/db/pool.js"
import { getReminderState, listReminderStates, readReminderPreferences } from "../../../domain/reminders/store.js"
import type { ReminderCandidate, ReminderStateRow } from "../../../domain/reminders/types.js"
import { minute, studyDay, timestamp } from "../../../domain/study/time.js"
import { projectTimetableRange } from "../../../domain/study/timetable.js"
import { calendarChoices, localDate, preferences, type WeatherSettings } from "./settings.js"

export { getWeatherSettings, putWeatherSettings, type WeatherSettings } from "./settings.js"

type Weather = Awaited<ReturnType<ReturnType<typeof createAmap>["weather"]>>
type Trip = { key: string; title: string; start: number; place: WeatherSettings["places"][number] }

function trips(settings: WeatherSettings, now: number, states = listReminderStates()) {
  if (!settings.walkingEnabled) return []
  const prefs = readReminderPreferences()
  if (!prefs.enabled) return []
  const until = now + 48 * 60 * minute
  const items = new Map<string, Trip>()
  function add(key: string, title: string, start: number, place?: Trip["place"]) {
    const state = states.get(key)
    if (!place || !(start > now && start <= until) || items.has(key) || state?.status === "dismissed" ||
      (state?.status === "muted" && Date.parse(state.muted_until ?? "") >= start)) return
    items.set(key, { key, title, start, place })
  }
  if (prefs.calendarEnabled && settings.places.some(p => p.calendarIds.length)) {
    for (const event of calendarChoices(now, 2)) {
      add("calendar:" + event.id + ":" + event.startsAt, event.title, Date.parse(event.startsAt),
        settings.places.find(p => p.calendarIds.includes(event.id)))
    }
  }
  if (prefs.timetableEnabled) {
    for (const course of projectTimetableRange(localDate(now), localDate(until))) {
      add(["timetable", course.courseId, course.date, course.startsAt.slice(11, 16)].join(":"),
        course.name, Date.parse(course.startsAt), settings.places.find(p => p.name === course.location.trim()))
    }
  }
  return [...items.values()]
}

function weatherView(data: Weather, date: string) {
  const day = data?.days?.casts.find(item => item.date === date)
  const now = data?.now
  const current = now ? { text: now.weather + " " + now.temperature + "°C", reportedAt: now.reporttime } : null
  const forecast = day && data?.days ? {
    date, reportedAt: data.days.reporttime,
    text: "白天" + day.dayweather + " " + day.daytemp + "°C · 夜间" + day.nightweather + " " + day.nighttemp + "°C",
  } : null
  return { city: now?.city ?? data?.days?.city ?? null, current, forecast }
}

function shanghai(ms: number) {
  return timestamp(Math.floor(ms / minute) * minute).slice(5, 16).replace("T", " ")
}

function departure(trip: Trip, walk: number, buffer: number, weather: Weather, now: number) {
  const fire = Math.floor(trip.start / minute - walk - buffer) * minute
  const date = localDate(fire)
  const { forecast, current } = weatherView(weather, date)
  const live = Math.abs(now - fire) < 60 * minute && current
    ? shanghai(Date.parse(current.reportedAt)).slice(6) + " 实况" + current.text : null
  const outlook = forecast && date.slice(5) + " " + forecast.text
  const rain = /雨|雪/.test([live, outlook].join("")) ? "记得带伞" : null
  return {
    title: trip.title, destination: trip.place.name, startsAt: new Date(trip.start).toISOString(),
    departAt: new Date(fire).toISOString(), studyDate: studyDay(fire), walkMinutes: walk, bufferMinutes: buffer,
    hint: [date === localDate(now) ? null : outlook, rain].filter(Boolean).join(" · "),
    body: [shanghai(fire) + " 建议出发", "步行约 " + walk + " 分钟，预留 " + buffer + " 分钟",
      live, outlook, rain].filter(Boolean).join(" · "),
  }
}

type Departure = ReturnType<typeof departure>
export type AdjustReminder = (candidate: ReminderCandidate) => ReminderCandidate | null

// Android can deliver an upcoming alarm while Persona is stopped. Record the
// schedule, not a receipt. A due occurrence keeps its key even for clients
// that have not received it yet. User actions always win over a concurrent poll.
function scheduledFire(candidate: ReminderCandidate, state: ReminderStateRow | undefined, now: number) {
  if (state) {
    if (state.status !== "active" && state.status !== "muted") return candidate.fireAt
    if (Date.parse(state.effective_fire_at) <= now || state.effective_fire_at === candidate.fireAt) {
      return state.effective_fire_at
    }
    if (state.status === "muted" && Date.parse(state.muted_until ?? "") > now) return candidate.fireAt
  }
  const iso = new Date(now).toISOString()
  const result = run(
    `INSERT INTO reminder_states
       (reminder_key, source_kind, source_id, occurrence_key, effective_fire_at, status, updated_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?)
     ON CONFLICT(reminder_key) DO UPDATE SET
       effective_fire_at = excluded.effective_fire_at, updated_at = excluded.updated_at
     WHERE (status = 'active' OR (status = 'muted' AND muted_until <= excluded.updated_at))
       AND effective_fire_at > excluded.updated_at AND effective_fire_at <> excluded.effective_fire_at`,
    [candidate.reminderKey, candidate.sourceKind, candidate.sourceId, candidate.occurrenceKey, candidate.fireAt, iso],
  )
  if (result.changes) return candidate.fireAt
  return getReminderState(candidate.reminderKey)?.effective_fire_at ?? candidate.fireAt
}

export function createWeatherService(amap: ReturnType<typeof createAmap>) {
  async function prepare(forCard = false) {
    const settings = preferences()
    const initial = amap.configured && settings.walkingEnabled ? trips(settings, Date.now()) : []
    const destinations = new Set(initial.map(item => item.place.point))
    const [weather, walks] = await Promise.all([
      settings.weatherEnabled && (forCard || initial.length) ? amap.weather(settings.city) : null,
      Promise.all([...destinations].map(async point => [point, await amap.walkMinutes(settings.origin, point)] as const)),
    ])
    // Never publish or apply an obsolete result if the user changed settings or moved a class in flight.
    const now = Date.now()
    const latest = preferences()
    const unchanged = JSON.stringify(latest) === JSON.stringify(settings)
    const data = unchanged ? weather : null
    const minutes = new Map(walks)
    const plans = new Map<string, Departure>()
    const states = listReminderStates()
    const active = new Set<string>()
    for (const trip of trips(latest, now, states)) {
      active.add(trip.key)
      if (!unchanged) continue
      const walk = minutes.get(trip.place.point)
      if (walk) plans.set(trip.key, departure(trip, walk, latest.bufferMinutes, data, now))
    }
    const adjust: AdjustReminder = candidate => {
      if (candidate.sourceKind !== "calendar" && candidate.sourceKind !== "timetable") return candidate
      const key = candidate.reminderKey
      const state = states.get(key)
      // A mute keeps its status even after expiry. Do not revive the native
      // alarm when this occurrence leaves the travel window. Explicit snoozes
      // still use snoozed_until in the normal state merge, even after class starts.
      const unmuted = state?.status === "muted" && Date.parse(state.muted_until ?? "") <= now &&
        Date.parse(state.effective_fire_at) <= now
      if (!active.has(key) && state?.status !== "active" && !unmuted) return candidate
      const start = Date.parse(candidate.scheduledAt)
      if (start <= now) return state?.effective_fire_at === candidate.fireAt ? candidate : null
      const plan = plans.get(key)
      const revised = plan && start === Date.parse(plan.startsAt)
        ? { ...candidate, fireAt: plan.departAt, body: plan.body + " · " + candidate.body }
        : candidate
      const fireAt = scheduledFire(revised, state, now)
      return { ...revised, fireAt, fireAtMs: Date.parse(fireAt) }
    }
    const [first] = [...plans.values()].sort((a, b) => a.departAt.localeCompare(b.departAt))
    const { body: _, ...next } = first ?? {}
    return {
      adjust,
      summary: {
        configured: amap.configured, weatherEnabled: latest.weatherEnabled, walkingEnabled: latest.walkingEnabled,
        ...weatherView(data, localDate(now)), next: first ? next : null,
        routeUnavailable: active.size > plans.size,
      },
    }
  }

  return {
    async summary() { return (await prepare(true)).summary },
    async prepareReminders() { return (await prepare()).adjust },
  }
}

export const weatherService = createWeatherService(createAmap(process.env.AMAP_WEB_SERVICE_KEY ?? ""))
