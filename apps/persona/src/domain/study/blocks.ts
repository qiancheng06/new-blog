import { randomUUID } from "node:crypto"
import { z } from "zod"
import { query, queryOne, run } from "../../infra/db/pool.js"
import { nodeId } from "./outline.js"
import { type Block, listBlocks, requireBlock, requirePlan, subjects } from "./plan.js"
import { projectTimetableRange } from "./timetable.js"
import { addDays, dateField, instant, minute, nameField, StudyError, studyDay, timestamp, type Conflict } from "./time.js"

export function occupied(startDate: string, endDate: string, blocks: Block[]) {
  const courses = projectTimetableRange(startDate, endDate)
  const calendar = query<{ id: string; startsAt: string; endsAt: string }>(
    `SELECT id,start_at AS startsAt,end_at AS endsAt FROM calendar_events
      WHERE deleted_at IS NULL AND all_day=0 AND julianday(start_at)<julianday(?) AND julianday(end_at)>julianday(?)`,
    [timestamp(instant(addDays(endDate, 1), "00:00")), timestamp(instant(startDate, "00:00"))])
  // A conflict never carries a note, title, location, teacher or calendar payload.
  const intervals: Conflict[] = [
    ...courses.map(({ occurrenceId: id, startsAt, endsAt }) => ({ type: "course" as const, id, startsAt, endsAt })),
    ...calendar.map(row => ({ type: "calendar" as const, ...row })),
    ...blocks.filter(b => b.status !== "skipped")
      .map(({ id, startsAt, endsAt }) => ({ type: "block" as const, id, startsAt, endsAt })),
  ]
  return { courses, intervals }
}

export const instantField = z.iso.datetime({ offset: true }).refine(value =>
  Number.isFinite(Date.parse(value)) && /T\d\d:\d\d(?::00(?:\.0{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(value))
const blockInput = z.strictObject({
  subjectId: z.string().min(1), title: nameField, date: dateField, startsAt: instantField, endsAt: instantField,
  dayOffset: z.union([z.literal(0), z.literal(1)]), durationMinutes: z.int().positive(), notes: z.string().trim().max(1000),
  outlineNodeId: nodeId.nullable(), outlineStep: z.enum(["lecture", "practice", "review"]).nullable(),
  status: z.enum(["scheduled", "done", "skipped", "completed"]).transform(s => s === "completed" ? "done" as const : s), allowOverlap: z.boolean(), incrementUnits: z.int().min(1).max(100),
}).partial().refine(value => Object.keys(value).some(key => key !== "allowOverlap"))

export type NewBlock = Omit<Block, "dayOffset" | "id" | "createdAt" | "updatedAt">

export function insertBlock(b: NewBlock, id: string = randomUUID()) {
  run(`INSERT INTO study_blocks(id,plan_id,subject_id,title,date,starts_at,ends_at,duration_minutes,status,notes,source,completed_at,outline_node_id,outline_step)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, b.planId, b.subjectId, b.title, b.date, b.startsAt, b.endsAt,
    b.durationMinutes, b.status, b.notes, b.source, b.completedAt, b.outlineNodeId, b.outlineStep])
  return requireBlock(b.planId, id)
}

export function saveBlock(input: unknown, id?: string, annotation?: { previous: string; reason: string }) {
  const patch = blockInput.parse(input)
  const planId = requirePlan().id
  const old = id ? requireBlock(planId, id) : null
  const { subjectId, startsAt, endsAt, title, notes = "", status = "scheduled" } = { ...old, ...patch }
  if (!subjectId || !startsAt || !endsAt) throw new StudyError("subjectId, startsAt and endsAt required")
  const subject = subjects(planId).find(s => s.id === subjectId)
  if (!subject || (subject.archived && old?.subjectId !== subjectId)) throw new StudyError("invalid subject")
  const { outlineNodeId = null, outlineStep = null } = { ...old, ...patch }
  if (!!outlineNodeId !== !!outlineStep || (outlineNodeId && !queryOne(
    "SELECT 1 FROM study_outline_nodes WHERE id=? AND subject_id=?", [outlineNodeId, subjectId]))) {
    throw new StudyError("invalid outline binding")
  }
  const start = Date.parse(startsAt)
  const end = Date.parse(endsAt)
  const physicalDate = timestamp(start).slice(0, 10)
  const moved = !old || Date.parse(old.startsAt) !== start
  const changed = moved || Date.parse(old.endsAt) !== end
  const date = moved ? dateField.parse(studyDay(start)) : old.date
  if (patch.date && patch.date !== date && patch.date !== physicalDate) throw new StudyError("invalid local date")
  // Metadata and check-ins preserve the original shorter planned effort and overnight ownership.
  const durationMinutes = changed ? (end - start) / minute : old.durationMinutes
  const offset = date === physicalDate ? 0 : 1
  if (physicalDate !== addDays(date, offset) || (patch.dayOffset === 1 && !offset) ||
      (changed && timestamp(end).slice(0, 10) !== physicalDate && end !== instant(addDays(physicalDate, 1), "00:00")) ||
      durationMinutes <= 0 || durationMinutes > 1500 || !Number.isInteger(durationMinutes) ||
      (patch.durationMinutes !== undefined && patch.durationMinutes !== durationMinutes)) {
    throw new StudyError("invalid local date or duration")
  }
  if (patch.incrementUnits !== undefined && patch.status !== "done") throw new StudyError("incrementUnits requires done")
  const credited = old ? queryOne<{ units: number }>("SELECT credited_units AS units FROM study_blocks WHERE id=?", [old.id])!.units : 0
  if (credited && old?.subjectId !== subjectId) throw new StudyError("credited subject cannot change", 409)
  if (!patch.allowOverlap && (changed || (old?.status === "skipped" && status !== "skipped"))) {
    const { intervals } = occupied(physicalDate, physicalDate, listBlocks(planId, addDays(physicalDate, -1), physicalDate).filter(b => b.id !== id))
    const conflicts = intervals.filter(c => Date.parse(c.startsAt) < end && Date.parse(c.endsAt) > start)
    if (conflicts.length) throw new StudyError("study block overlaps existing time", 409, conflicts)
  }
  const now = new Date().toISOString()
  const block: NewBlock = {
    planId, subjectId, outlineNodeId, outlineStep, date, title: title ?? subject.name,
    notes: annotation ? [annotation.previous, annotation.reason].filter(Boolean).join("\n") : notes, startsAt: timestamp(start), endsAt: timestamp(end),
    durationMinutes, source: old?.source ?? "manual", status, completedAt: status === "done" ? old?.completedAt ?? now : null,
  }
  let blockId: string
  if (old) {
    blockId = old.id
    run(`UPDATE study_blocks SET subject_id=?,title=?,date=?,starts_at=?,ends_at=?,duration_minutes=?,
      status=?,notes=?,completed_at=?,outline_node_id=?,outline_step=?,updated_at=? WHERE id=?`,
    [subjectId, block.title, date, block.startsAt, block.endsAt, durationMinutes, status, block.notes, block.completedAt, outlineNodeId, outlineStep, now, blockId])
  } else {
    blockId = insertBlock(block).id
  }
  if (status === "done" && old?.status !== "done" && outlineNodeId && outlineStep) {
    const column = { lecture: "lecture_done", practice: "practice_done", review: "review_done" }[outlineStep]
    run(`UPDATE study_outline_nodes SET ${column}=1,updated_at=? WHERE id=? AND subject_id=? AND ${column}=0`,
      [now, outlineNodeId, subjectId])
  }
  if (patch.incrementUnits && old?.status !== "done" && !credited) {
    const units = patch.incrementUnits
    const updated = run(`UPDATE study_subjects SET completed_units=completed_units+?,updated_at=?
      WHERE plan_id=? AND id=? AND completed_units+?<=total_units`, [units, now, planId, subjectId, units])
    if (!updated.changes) throw new StudyError("completedUnits would exceed totalUnits")
    run("UPDATE study_blocks SET credited_units=? WHERE id=?", [units, blockId])
  }
  return requireBlock(planId, blockId)
}

export function deleteBlock(id: string) {
  const planId = requirePlan().id
  requireBlock(planId, id)
  run("DELETE FROM study_blocks WHERE plan_id=? AND id=?", [planId, id])
  return { id, deleted: true }
}
