import { query } from "../../infra/db/pool.js"
import { insertBlock, occupied } from "./blocks.js"
import { listBlocks, subjects } from "./plan.js"
import { addDays, localInterval, StudyError } from "./time.js"

const first = "2026-12-24"
const last = "2027-02-28"
const foundation = "墨墨高中英语 3500 词乱序版"
const core = "考研词汇闪过高频/中频词 · 2×25min"
const slots = [
  ["10:00", "10:30", 30, "高中基础词新学（45 词）", foundation],
  ["14:30", "15:30", 60, "考研核心词新学（60–80 词）", core],
  ["19:30", "20:00", 25, "高中基础词抗遗忘复习（封顶 150 词）", foundation,
    "高中基础词抗遗忘复习（封顶 150 词 · 周日纯复习）"],
  ["21:30", "22:30", 60, "考研核心词复习（封顶 250 词）+ 遮中文快刷", core,
    "考研核心词复习（封顶 250 词）+ 遮中文快刷 · 周日纯复习"],
  ["00:30", "00:40", 10, "全天错词快刷（01:00 准时睡）", "次日收尾 · 09:30 起床"],
] as const

// Explicitly applied blocks are manual so replaceAuto cannot erase them.
// The immutable primary key survives edits to title, subject, date and times.
export function applyEnglishPreset(plan: { id: string; examYear: number }) {
  const english = subjects(plan.id).find(s => s.key === "english1" && !s.archived)
  if (plan.examYear !== 2028 || !english) throw new StudyError("active 2028 english1 required", 409)
  const prefix = "english1-2028-"
  const existing = new Set(query<{ id: string }>("SELECT id FROM study_blocks WHERE id GLOB ?", [prefix + "*"]).map(b => b.id))
  const through = addDays(last, 1)
  const { intervals } = occupied(first, through, listBlocks(plan.id, addDays(first, -1), through))
  let inserted = 0
  let preserved = 0
  const conflicts: string[] = []
  for (let date = first; date <= last; date = addDays(date, 1)) {
    const sunday = new Date(date).getUTCDay() === 0
    for (const [start, end, durationMinutes, title, notes, review] of sunday ? slots.slice(2) : slots) {
      const id = prefix + date + "-" + start.replace(":", "")
      if (existing.has(id)) {
        preserved++
        continue
      }
      const span = localInterval(start === "00:30" ? addDays(date, 1) : date, start, end)
      const a = Date.parse(span.startsAt)
      const b = Date.parse(span.endsAt)
      if (intervals.some(c => Date.parse(c.startsAt) < b && Date.parse(c.endsAt) > a)) {
        conflicts.push(id)
        continue
      }
      insertBlock({
        planId: plan.id, subjectId: english.id, date, ...span, durationMinutes, title: sunday && review ? review : title,
        notes, source: "manual", status: "scheduled", completedAt: null,
      }, id)
      inserted++
    }
  }
  return { inserted, preserved, conflicts }
}
