import { z } from "zod"
import { withTransaction } from "../../infra/db/pool.js"
import { instantField, saveBlock } from "./blocks.js"
import { type Block, findPlan, listBlocks, requireBlock, subjects } from "./plan.js"
import { getStudyRange } from "./schedule.js"
import { addDays, dateField, minute, StudyError, timestamp, studyDay, today } from "./time.js"

const windowDays = 7
const single = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("complete") }),
  z.strictObject({ action: z.literal("dismiss") }),
  z.strictObject({ action: z.literal("reschedule"), targetDate: dateField.optional(),
    startsAt: instantField.optional(), endsAt: instantField.optional() }),
])
const batch = z.strictObject({ targetDate: dateField.optional(), blockIds: z.array(z.string().trim().min(1)).optional() })

function pending(planId: string, date: string) {
  return listBlocks(planId, addDays(date, -windowDays), addDays(date, -1))
    .filter(b => b.status === "scheduled").sort((a, b) => b.date.localeCompare(a.date))
}

export function carryover(planId: string, date: string) {
  const names = new Map(subjects(planId).map(s => [s.id, s.name]))
  const groups = new Map<string, { subjectId: string; subjectName: string; unfinishedCount: number; unfinishedMinutes: number }>()
  let unfinishedMinutes = 0
  const blocks = pending(planId, date).map(({ id, date, subjectId, title, startsAt, endsAt, dayOffset, durationMinutes, status, outlineNodeId, outlineStep, notes }) => {
    const subjectName = names.get(subjectId)!
    const group = groups.get(subjectId) ?? { subjectId, subjectName, unfinishedCount: 0, unfinishedMinutes: 0 }
    group.unfinishedCount++
    group.unfinishedMinutes += durationMinutes
    groups.set(subjectId, group)
    unfinishedMinutes += durationMinutes
    return { id, date, subjectId, subjectName, title, startsAt, endsAt, dayOffset, durationMinutes, status, outlineNodeId, outlineStep, notes: notes || null }
  })
  return { windowDays, unfinishedCount: blocks.length, unfinishedMinutes, blocks, bySubject: [...groups.values()] }
}

function expired(id: string, date: string) {
  const plan = findPlan()
  if (!plan) throw new StudyError("找不到学习块", 404)
  const block = requireBlock(plan.id, id)
  if (block.status !== "scheduled" || block.date >= date || Date.parse(block.endsAt) > Date.now()) {
    throw new StudyError("只能处理已过期且未完成的学习块", 409)
  }
  return block
}

function skip(block: Block, reason: string) {
  return saveBlock({ status: "skipped" }, block.id, { previous: block.notes, reason })
}

function reschedule(block: Block, date: string, startsAt?: string, endsAt?: string) {
  const { subjectId, title, durationMinutes, outlineNodeId, outlineStep } = block
  const now = Date.now()
  if (!startsAt || !endsAt) {
    const { freeSlots } = getStudyRange(date < today()
      ? { startDate: addDays(date, 1), dayStart: "00:00", dayEnd: "03:00" }
      : { startDate: date, dayStart: "09:30", dayEnd: "23:30" })
    const earliest = Math.ceil(now / minute) * minute
    for (const slot of freeSlots) {
      const start = Math.max(earliest, Date.parse(slot.startsAt))
      const end = start + durationMinutes * minute
      if (end > Date.parse(slot.endsAt)) continue
      startsAt = timestamp(start)
      endsAt = timestamp(end)
      break
    }
    if (!startsAt || !endsAt) throw new StudyError("目标日可用空档不足，请改选日期或手动调整时间", 409)
  }
  if (Date.parse(startsAt) < now) throw new StudyError("顺延时间不能早于当前时间")
  const replacement = saveBlock({ subjectId, title, date, startsAt, endsAt, durationMinutes, outlineNodeId, outlineStep },
    undefined, { previous: block.notes, reason: "顺延自 " + block.date })
  return { block: skip(block, "已顺延至 " + replacement.date), replacement }
}

export function carryBlock(id: string, input: unknown) {
  const options = single.parse(input)
  const date = studyDay()
  const block = expired(id, date)
  if (options.action === "complete") return { block: saveBlock({ status: "done" }, id) }
  if (options.action === "dismiss") return { block: skip(block, "已弹性跳过") }
  const { startsAt, endsAt, targetDate = startsAt ? studyDay(Date.parse(startsAt)) : date } = options
  if (targetDate < date || !!startsAt !== !!endsAt) throw new StudyError("请指定有效目标日期和成对起止时间")
  return reschedule(block, targetDate, startsAt, endsAt)
}

export function carryBatch(input: unknown) {
  const date = studyDay()
  const { targetDate = date, blockIds } = batch.parse(input)
  if (targetDate < date) throw new StudyError("目标日期不能早于今天")
  const plan = findPlan()
  const ids = blockIds ?? (plan ? pending(plan.id, date).map(b => b.id) : [])
  const rescheduled = []
  const unplaced = []
  for (const id of new Set(ids)) {
    try {
      rescheduled.push(withTransaction(() => reschedule(expired(id, date), targetDate)))
    } catch (error) {
      if (!(error instanceof StudyError)) throw error
      unplaced.push({ id, reason: error.message })
    }
  }
  return { targetDate, rescheduledCount: rescheduled.length, unplacedCount: unplaced.length, rescheduled, unplaced }
}
