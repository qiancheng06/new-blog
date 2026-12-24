import { z } from "zod"
import { config } from "../../infra/config/index.js"

export type Interval = { startsAt: string; endsAt: string }
export type Conflict = Interval & { type: "course" | "calendar" | "block"; id: string }

export class StudyError extends Error {
  constructor(message: string, readonly status = 400, readonly conflicts?: Conflict[]) {
    super(message)
  }
}

export const dateField = z.iso.date().min(10).refine(value => value >= "1900" && value < "9999")
export const timeField = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const colorField = z.string().regex(/^#[0-9a-fA-F]{6}$/)
export const nameField = z.string().trim().min(1).max(80)
export const minute = 60_000

export function daysBetween(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
}

export function monday(date: string) {
  return addDays(date, -((new Date(date).getUTCDay() + 6) % 7))
}

const localClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: config.timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
})

export function studyDay(ms = Date.now()) {
  const local = localClock.format(ms)
  const date = local.slice(0, 10)
  return local.slice(11, 13) === "00" ? addDays(date, -1) : date
}

export function today() {
  return localClock.format(new Date()).slice(0, 10)
}

// Format exact minute instants with the offset in force at that instant.
export function timestamp(ms: number) {
  const local = localClock.format(ms).replace(" ", "T") + ":00"
  const offset = (Date.parse(local + "Z") - ms) / minute
  const absolute = Math.abs(offset)
  const pad = (n: number) => String(n).padStart(2, "0")
  return local + (offset < 0 ? "-" : "+") + pad(Math.floor(absolute / 60)) + ":" + pad(absolute % 60)
}

export function instant(date: string, time: string) {
  const target = date + "T" + time
  const wall = Date.parse(target + ":00Z")
  let ms = wall
  for (let i = 0; i < 4; i++) {
    const actual = localClock.format(ms).replace(" ", "T")
    if (actual === target) return ms
    ms += wall - Date.parse(actual + ":00Z")
  }
  throw new StudyError("local time does not exist in the configured time zone")
}

export function localInterval(date: string, start: string, end: string) {
  const a = instant(date, start)
  const b = instant(date, end)
  if (b <= a) throw new StudyError("end must follow start")
  return { startsAt: timestamp(a), endsAt: timestamp(b) }
}

export const rangeFields = {
  startDate: dateField.optional(), endDate: dateField.optional(),
  dayStart: timeField.optional(), dayEnd: timeField.optional(),
}

export function range(input: Partial<Record<keyof typeof rangeFields, string>>) {
  const { startDate = today(), endDate = startDate, dayStart = "08:00", dayEnd = "22:30" } = input
  if (endDate < startDate || daysBetween(startDate, endDate) >= 400 || dayStart >= dayEnd) {
    throw new StudyError("expected 1 to 400 days and dayStart before dayEnd")
  }
  return { startDate, endDate, dayStart, dayEnd }
}
