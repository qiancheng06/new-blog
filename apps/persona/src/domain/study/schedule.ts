import { z } from "zod"
import { run } from "../../infra/db/pool.js"
import { insertBlock, occupied, type NewBlock } from "./blocks.js"
import { findPlan, listBlocks, requirePlan, subjects, type Block } from "./plan.js"
import { addDays, instant, minute, monday, range, rangeFields, timestamp, studyDay, type Conflict } from "./time.js"

const buffer = 15 * minute
const rangeInput = z.strictObject(rangeFields)
export const generateInput = rangeInput.extend({
  dryRun: z.boolean().default(true), replaceAuto: z.boolean().default(false),
})

function freeSlots(window: ReturnType<typeof range>, conflicts: Conflict[]) {
  const busy = conflicts.map(c => {
    const padding = c.type === "block" ? buffer : 0
    return [Date.parse(c.startsAt) - padding, Date.parse(c.endsAt) + padding]
  })
  const slots: { date: string; startsAt: string; endsAt: string; durationMinutes: number }[] = []
  for (let date = window.startDate; date <= window.endDate; date = addDays(date, 1)) {
    let cursor = instant(date, window.dayStart)
    const limit = instant(date, window.dayEnd)
    const add = (end: number) => {
      if (cursor < end) slots.push({
        date, startsAt: timestamp(cursor), endsAt: timestamp(end), durationMinutes: (end - cursor) / minute,
      })
    }
    const intervals = busy.filter(([a, b]) => a < limit && b > cursor)
    intervals.push([instant(date, "12:00"), instant(date, "13:30")], [instant(date, "18:00"), instant(date, "19:00")])
    for (const [start, end] of intervals.sort(([a], [b]) => a - b)) {
      if (start >= limit) break
      add(Math.floor(start / minute) * minute)
      cursor = Math.max(cursor, Math.ceil(end / minute) * minute)
    }
    add(limit)
  }
  return slots
}

export function getStudyRange(input: unknown) {
  const window = range(rangeInput.parse(input))
  const { startDate, endDate } = window
  const plan = findPlan()
  const kept = plan ? listBlocks(plan.id, addDays(startDate, -1), addDays(endDate, 1)) : []
  const { intervals, courses } = occupied(startDate, endDate, kept)
  const blocks = kept.filter(b => b.date >= startDate && b.date <= endDate)
  return { blocks, courses, freeSlots: freeSlots(window, intervals) }
}

export function generateSchedule(input: z.infer<typeof generateInput>) {
  const plan = requirePlan()
  const window = range(input)
  const { startDate, endDate } = window
  const first = monday(studyDay(instant(startDate, window.dayStart)))
  const last = monday(endDate)
  const active = subjects(plan.id).filter(s => !s.archived && s.activationState === "active")
  const retained: Block[] = []
  const replacedIds: string[] = []
  // Count the whole week even for a partial request. Include neighboring
  // dates in the occupancy query for the buffer at midnight.
  for (const b of listBlocks(plan.id, addDays(first, -1), addDays(last, 7))) {
    if (input.replaceAuto && b.startsAt.slice(0, 10) >= startDate && b.startsAt.slice(0, 10) <= endDate && !b.outlineNodeId && b.source === "auto" && b.status === "scheduled") {
      replacedIds.push(b.id)
    } else if (b.status !== "skipped") retained.push(b)
  }
  const { intervals } = occupied(startDate, endDate, retained)
  const slots = freeSlots(window, intervals)
  const days = new Map<string, number>()
  const weeks = new Map<string, { subjectId: string; remainingMinutes: number }[]>()
  for (let week = first; week <= last; week = addDays(week, 7)) {
    weeks.set(week, active.map(s => ({ subjectId: s.id, remainingMinutes: s.weeklyTargetMinutes })))
  }
  for (const b of retained) {
    days.set(b.date, (days.get(b.date) ?? 0) + b.durationMinutes)
    const quota = weeks.get(monday(b.date))?.find(row => row.subjectId === b.subjectId)
    if (quota) quota.remainingMinutes = Math.max(0, quota.remainingMinutes - b.durationMinutes)
  }

  const proposed: NewBlock[] = []
  let next = -Infinity
  // Split windows at the learning boundary before charging daily and weekly quotas.
  const windowsByDay = slots.flatMap(slot => {
    const start = Date.parse(slot.startsAt)
    const end = Date.parse(slot.endsAt)
    const cutoff = instant(slot.date, "03:00")
    const part = (a: number, b: number) => ({ date: studyDay(a), startsAt: timestamp(a), endsAt: timestamp(b) })
    return start < cutoff && end > cutoff ? [part(start, cutoff), part(cutoff, end)] : [part(start, end)]
  })
  for (const date of new Set(windowsByDay.map(slot => slot.date))) {
    const quotas = weeks.get(monday(date))!
    let daily = plan.dailyTargetMinutes - (days.get(date) ?? 0)
    const windows = windowsByDay.filter(s => s.date === date).map(s => {
      const hour = Number(s.startsAt.slice(11, 13))
      const period = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"
      return { period, cursor: Math.max(next, Date.parse(s.startsAt)), end: Date.parse(s.endsAt) }
    })
    // Consider the whole day before filling an early gap with an evening subject.
    const used = new Set<string>()
    while (daily >= 60) {
      const available = windows.filter(w => w.end - w.cursor >= 60 * minute)
      if (!available.length) break
      const [choice] = active.map((subject, i) => {
        const match = available.find(w => w.period === subject.preferredSlot)
        const rank = match ? (used.has(match.period) ? 1 : 2) : 0
        return { subject, quota: quotas[i], window: match ?? available[0], rank }
      }).filter(({ quota }) => quota.remainingMinutes >= 60)
        .sort((a, b) => b.rank - a.rank || b.quota.remainingMinutes - a.quota.remainingMinutes)
      if (!choice) break
      const { subject, quota, window: { cursor, end, period } } = choice
      const target = Math.min(daily, quota.remainingMinutes)
      let durationMinutes = Math.min(120, (end - cursor) / minute, target)
      // Leave room for another full block instead of stranding 1–59 minutes.
      if (target > durationMinutes && target - durationMinutes < 60 && target >= 120) durationMinutes = target - 60
      const finish = cursor + durationMinutes * minute
      proposed.push({
        planId: plan.id, subjectId: subject.id, title: subject.name, date, startsAt: timestamp(cursor),
        endsAt: timestamp(finish), durationMinutes, source: "auto", status: "scheduled", notes: "", completedAt: null, outlineNodeId: null, outlineStep: null,
      })
      daily -= durationMinutes
      quota.remainingMinutes -= durationMinutes
      used.add(period)
      // Disjoint windows may be separated by a calendar item shorter than the buffer.
      for (const w of windows) {
        if (w.end <= cursor) w.end = Math.min(w.end, cursor - buffer)
        else w.cursor = Math.max(w.cursor, finish + buffer)
      }
      next = Math.max(next, finish + buffer)
    }
  }
  proposed.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))

  if (!input.dryRun) {
    for (const id of replacedIds) run("DELETE FROM study_blocks WHERE id=? AND source='auto' AND status='scheduled'", [id])
  }
  return {
    dryRun: input.dryRun, replaceAuto: input.replaceAuto, ...window, replacedIds,
    blocks: input.dryRun ? proposed.map(b => ({ ...b, dayOffset: b.date === b.startsAt.slice(0, 10) ? 0 : 1, id: null, createdAt: null, updatedAt: null })) : proposed.map(b => insertBlock(b)),
    generatedMinutes: proposed.reduce((sum, b) => sum + b.durationMinutes, 0),
    weeks: Array.from(weeks, ([weekStart, bySubject]) => ({ weekStart, bySubject })),
  }
}
