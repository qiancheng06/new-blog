import { z } from "zod"
import { samePoint, validPoint } from "../../../infra/life/amap.js"
import { addDays, timestamp } from "../../../domain/study/time.js"
import { getCalendar } from "../../calendar.js"
import { persist, saved, SettingsError } from "../../runtime-settings.js"

const scope = "life.weather"
const point = z.string().trim().refine(validPoint)
const settings = z.strictObject({
  weatherEnabled: z.boolean(),
  walkingEnabled: z.boolean(),
  city: z.union([z.literal(""), z.string().regex(/^[1-9]\d{5}$/)]),
  origin: z.union([z.literal(""), point]),
  bufferMinutes: z.int().min(0).max(120),
  places: z.array(z.strictObject({
    name: z.string().trim().min(1).max(120),
    point,
    calendarIds: z.array(z.string().min(1).max(128)).max(100),
  })).max(12),
}).refine(s => {
  const ids = s.places.flatMap(place => place.calendarIds)
  return (!s.weatherEnabled || s.city !== "") &&
    (!s.walkingEnabled || (s.origin !== "" && s.places.length > 0)) &&
    new Set(ids).size === ids.length && new Set(s.places.map(p => p.name)).size === s.places.length &&
    s.places.every(p => !s.origin || !samePoint(s.origin, p.point))
})
export type WeatherSettings = z.infer<typeof settings>

const defaults: WeatherSettings = {
  weatherEnabled: false, walkingEnabled: false, city: "", origin: "", bufferMinutes: 5, places: [],
}

const stored = z.union([settings, z.strictObject({}).transform(() => defaults)])

export function preferences() {
  try {
    return saved(scope, stored)
  } catch (err) {
    if (!(err instanceof z.ZodError || err instanceof SyntaxError)) throw err
    return { ...defaults }
  }
}

export function localDate(ms: number) {
  return timestamp(Math.floor(ms / 60000) * 60000).slice(0, 10)
}

// The calendar has no location field. Never parse a title or notes as an address.
export function calendarChoices(now: number, days: number) {
  const date = localDate(now)
  return getCalendar({ from: addDays(date, -1), to: addDays(date, days) }).events.flatMap(event =>
    !event.completed && event.schedule.kind === "timed" && event.reminder.kind === "before" &&
    Date.parse(event.schedule.startsAt) > now && Date.parse(event.schedule.startsAt) <= now + days * 86_400_000
      ? [{ id: event.id, title: event.title, startsAt: event.schedule.startsAt }]
      : [])
}

export function getWeatherSettings() {
  return { settings: preferences(), calendar: calendarChoices(Date.now(), 14) }
}

export function putWeatherSettings(input: unknown) {
  const parsed = settings.safeParse(input)
  if (!parsed.success) throw new SettingsError("invalid_weather_settings")
  persist(scope, parsed.data)
  return getWeatherSettings()
}
