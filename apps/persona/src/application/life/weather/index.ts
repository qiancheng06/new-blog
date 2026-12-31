import { createAmap } from "../../../infra/life/amap.js"
import { listReminderStates, readReminderPreferences } from "../../../domain/reminders/store.js"
import { REMINDER_LOOKBACK_MS, type ReminderCandidate } from "../../../domain/reminders/types.js"
import { minute, studyDay, timestamp } from "../../../domain/study/time.js"
import { projectTimetableRange } from "../../../domain/study/timetable.js"
import { calendarChoices, localDate, preferences, type WeatherSettings } from "./settings.js"

export { getWeatherSettings, putWeatherSettings, type WeatherSettings } from "./settings.js"

type Weather = Awaited<ReturnType<ReturnType<typeof createAmap>["weather"]>>
type Trip = { key: string; title: string; start: number; place: WeatherSettings["places"][number] }

function trips(settings: WeatherSettings, now: number) {
  if (!settings.walkingEnabled) return []
  const prefs = readReminderPreferences()
  if (!prefs.enabled) return []
  const until = now + 48 * 60 * minute
  const items = new Map<string, Trip>()
  const states = listReminderStates()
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

export function createWeatherService(amap: ReturnType<typeof createAmap>) {
  // Once due, a weather refresh or route outage must not produce another deliveryKey.
  // Snooze, dismiss and mute remain owned by the normal state merge after this hook.
  const projected = new Map<string, { fire: number; start: number; adjusted: boolean }>()

  async function prepare(forCard = false) {
    const settings = preferences()
    const initial = amap.configured ? trips(settings, Date.now()) : []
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
    const active = new Map((unchanged && amap.configured ? trips(latest, now) : []).map(trip => [trip.key, trip]))
    for (const trip of active.values()) {
      const walk = minutes.get(trip.place.point)
      if (walk) plans.set(trip.key, departure(trip, walk, latest.bufferMinutes, data, now))
    }
    for (const [key, previous] of projected) {
      if (previous.start + REMINDER_LOOKBACK_MS <= now) projected.delete(key)
    }
    const adjust: AdjustReminder = candidate => {
      if (candidate.sourceKind !== "calendar" && candidate.sourceKind !== "timetable") return candidate
      const key = candidate.reminderKey
      const previous = projected.get(key)
      const start = Date.parse(candidate.scheduledAt)
      const plan = plans.get(key)
      if (previous && previous.fire <= now) {
        if (start <= now) return previous.adjusted ? null : candidate
        if (previous.fire !== (plan ? Date.parse(plan.departAt) : candidate.fireAtMs)) return null
      }
      if (!plan || start !== Date.parse(plan.startsAt)) {
        // A failed lookup can leave the native reminder in force. Avoid a second
        // notification if a later retry succeeds after that reminder fell due.
        if (active.has(key)) projected.set(key, { start, fire: candidate.fireAtMs, adjusted: false })
        else projected.delete(key)
        return candidate
      }
      const fireAtMs = Date.parse(plan.departAt)
      projected.set(key, { start, fire: fireAtMs, adjusted: true })
      return { ...candidate, fireAtMs, fireAt: plan.departAt, body: plan.body + " · " + candidate.body }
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
