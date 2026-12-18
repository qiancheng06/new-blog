import type { CalendarApiEvent } from "@/features/calendar/calendarApi"

/** Formats a Date into a local YYYY-MM-DD key without UTC conversion. */
export function toLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

/** Parses a YYYY-MM-DD (or YYYY-MM-DDTHH:mm) string into local midnight. */
export function parseLocalDateKey(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number)
  return new Date(year, month - 1, day)
}

/** Shifts a YYYY-MM-DD key by deltaDays in local calendar time. */
export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const date = parseLocalDateKey(dateKey)
  date.setDate(date.getDate() + deltaDays)
  return toLocalDateKey(date)
}

/**
 * Returns milliseconds until 00:00:01 of the next local calendar day.
 * Adding a 1-second buffer prevents timer jitter from firing at 23:59:59.999.
 */
export function msUntilNextLocalMidnight(now: Date): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    1,
    0,
  )
  return Math.max(1000, nextMidnight.getTime() - now.getTime())
}

/**
 * Persona Calendar stores all-day `endDate` as exclusive (e.g. 2026-12-17..2026-12-18
 * represents a single-day event on 2026-12-17). This converts it to the true
 * inclusive last date while defending against legacy rows where endDate <= startDate.
 */
export function getInclusiveAllDayEndDate(startDate: string, endDate: string): string {
  if (!endDate || endDate <= startDate) return startDate
  return shiftLocalDateKey(endDate, -1)
}

/**
 * Checks whether a calendar event is still active or upcoming relative to local `now`.
 * Avoids both exclusive-endDate off-by-one and local-vs-UTC string comparisons.
 */
export function isCalendarEventUpcoming(event: CalendarApiEvent, now: Date): boolean {
  if (event.completed) return false
  if (event.schedule.kind === "timed") {
    const endsAtMs = new Date(event.schedule.endsAt).getTime()
    return !Number.isNaN(endsAtMs) && endsAtMs >= now.getTime()
  }
  const todayKey = toLocalDateKey(now)
  const inclusiveEnd = getInclusiveAllDayEndDate(event.schedule.startDate, event.schedule.endDate)
  return inclusiveEnd >= todayKey
}

/** Checks whether a calendar event occurs on the given local YYYY-MM-DD date. */
export function isCalendarEventOnLocalDate(event: CalendarApiEvent, targetDateKey: string): boolean {
  if (event.schedule.kind === "allDay") {
    const inclusiveEnd = getInclusiveAllDayEndDate(event.schedule.startDate, event.schedule.endDate)
    return targetDateKey >= event.schedule.startDate && targetDateKey <= inclusiveEnd
  }
  const startDate = new Date(event.schedule.startsAt)
  const endDate = new Date(event.schedule.endsAt)
  if (Number.isNaN(startDate.getTime())) return false
  const startKey = toLocalDateKey(startDate)
  if (Number.isNaN(endDate.getTime()) || endDate.getTime() <= startDate.getTime()) {
    return startKey === targetDateKey
  }
  const effectiveEnd = new Date(endDate.getTime() - 1)
  const endKey = toLocalDateKey(effectiveEnd)
  return targetDateKey >= startKey && targetDateKey <= endKey
}

/** Expands a calendar event into all local YYYY-MM-DD dates it spans (inclusive). */
export function getCalendarEventLocalDateKeys(event: CalendarApiEvent, maxSpanDays = 62): string[] {
  if (event.schedule.kind === "allDay") {
    return enumerateDateKeys(
      event.schedule.startDate,
      getInclusiveAllDayEndDate(event.schedule.startDate, event.schedule.endDate),
      maxSpanDays,
    )
  }
  const startDate = new Date(event.schedule.startsAt)
  if (Number.isNaN(startDate.getTime())) return []
  const startKey = toLocalDateKey(startDate)
  const endDate = new Date(event.schedule.endsAt)
  if (Number.isNaN(endDate.getTime()) || endDate.getTime() <= startDate.getTime()) {
    return [startKey]
  }
  const endKey = toLocalDateKey(new Date(endDate.getTime() - 1))
  return enumerateDateKeys(startKey, endKey, maxSpanDays)
}

export function enumerateDateKeys(startKey: string, inclusiveEndKey: string, maxSpanDays = 62): string[] {
  if (!startKey) return []
  if (!inclusiveEndKey || inclusiveEndKey < startKey) return [startKey]
  const keys: string[] = []
  let current = parseLocalDateKey(startKey)
  const end = parseLocalDateKey(inclusiveEndKey)
  while (current <= end && keys.length < maxSpanDays) {
    keys.push(toLocalDateKey(current))
    current = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1)
  }
  return keys
}

export function compareCalendarApiEvents(left: CalendarApiEvent, right: CalendarApiEvent): number {
  const leftMs = eventStartTimestamp(left)
  const rightMs = eventStartTimestamp(right)
  if (leftMs !== rightMs) return leftMs - rightMs
  const leftAllDay = left.schedule.kind === "allDay" ? 0 : 1
  const rightAllDay = right.schedule.kind === "allDay" ? 0 : 1
  if (leftAllDay !== rightAllDay) return leftAllDay - rightAllDay
  return left.title.localeCompare(right.title, "zh-CN")
}

function eventStartTimestamp(event: CalendarApiEvent): number {
  if (event.schedule.kind === "timed") {
    const parsed = new Date(event.schedule.startsAt).getTime()
    return Number.isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed
  }
  return parseLocalDateKey(event.schedule.startDate).getTime()
}
