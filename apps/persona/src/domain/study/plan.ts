import { randomUUID } from "node:crypto"
import { z } from "zod"
import { query, queryOne, run } from "../../infra/db/pool.js"
import { seedSubject } from "../../infra/db/study-defaults.js"
import { activationState, outlineProgress } from "./outline.js"
import { colorField, dateField, nameField, studyDay, StudyError } from "./time.js"

const legacyStages = ["foundation", "reinforcement", "sprint"] as const
const stageId = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
const stagesField = z.array(z.strictObject({
  id: stageId, name: z.string().trim().min(1).max(24), startDate: dateField.optional(),
})).min(1).max(24).refine(rows => {
  let previous = ""
  for (const row of rows) {
    if (!row.startDate) continue
    if (row.startDate <= previous) return false
    previous = row.startDate
  }
  return new Set(rows.map(row => row.id)).size === rows.length
})
type Schedule = { stages: z.infer<typeof stagesField>; stageId: string; autoStage: boolean }

const planFields = z.strictObject({
  targetSchool: nameField.nullable(), targetMajor: nameField.nullable(), examDate: dateField,
  stage: z.enum(legacyStages), dailyTargetMinutes: z.int().min(0).max(1440),
})
const planPatch = planFields.extend({ stages: stagesField, stageId, autoStage: z.boolean() })
  .partial().refine(value => Object.keys(value).length > 0)

type Plan = z.infer<typeof planFields> & {
  id: string; title: string; examYear: number; createdAt: string; updatedAt: string
}

const subjectFields = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), name: nameField, color: colorField,
  weeklyTargetMinutes: z.int().min(0).max(10080), preferredSlot: z.enum(["morning", "afternoon", "evening"]),
  unitLabel: z.string().trim().min(1).max(16), totalUnits: z.int().min(1).max(1_000_000),
  completedUnits: z.int().min(0), currentFocus: z.string().trim().max(300), sortOrder: z.int().min(0).max(1_000_000),
  archived: z.boolean(), activationState,
})
const subjectPatch = subjectFields.partial().refine(value => Object.keys(value).length > 0)
type Subject = z.infer<typeof subjectFields> & { id: string; planId: string; updatedAt: string }

function legacyStage(stages: Schedule["stages"], selected: Schedule["stages"][number]) {
  return legacyStages.find(id => id === selected.id) ?? legacyStages[Math.min(stages.indexOf(selected), 2)]
}

export function findPlan() {
  const row = queryOne<Plan & { schedule: string | null }>(`SELECT stage_schedule AS schedule, id,title,exam_year AS examYear,exam_date AS examDate,target_school AS targetSchool,
    target_major AS targetMajor,stage,daily_target_minutes AS dailyTargetMinutes,created_at AS createdAt,
    updated_at AS updatedAt FROM study_plans ORDER BY created_at,id LIMIT 1`)
  if (!row) return null
  const { schedule, ...plan } = row
  const data: Schedule = schedule ? JSON.parse(schedule) : {
    stages: legacyStages.map((id, i) => ({ id, name: ["基础", "强化", "冲刺"][i] })),
    stageId: plan.stage, autoStage: false,
  }
  // Resolve against the current study day, never the day browsed in the calendar.
  const day = studyDay()
  const current = data.autoStage
    ? data.stages.filter(s => s.startDate && s.startDate <= day).at(-1) ?? data.stages[0]
    : data.stages.find(s => s.id === data.stageId) ?? data.stages[0]
  return { ...plan, ...data, stageId: current.id, stage: legacyStage(data.stages, current) }
}

export function requirePlan() {
  const plan = findPlan()
  if (!plan) throw new StudyError("open study overview first", 409)
  return plan
}

export function seedPlan() {
  const id = randomUUID()
  run("INSERT INTO study_plans(id) VALUES (?)", [id])
  const defaults = [
    ["math1", "数学一", "#4A6349", 900, "morning", "讲", 36],
    ["english1", "英语一", "#3F6F8C", 420, "afternoon", "单元", 30],
    ["politics", "政治", "#A25E44", 240, "evening", "章", 20],
    ["control_eng", "控制工程", "#6F5B8E", 720, "afternoon", "章", 12],
  ] as const
  defaults.forEach((values, index) => {
    const subjectId = randomUUID()
    run(`INSERT INTO study_subjects
    (id,plan_id,key,name,color,weekly_target_minutes,preferred_slot,unit_label,total_units,sort_order)
    VALUES (?,?,?,?,?,?,?,?,?,?)`, [subjectId, id, ...values, index])
    seedSubject(run, subjectId, values[0], values[1], true)
  })
  return requirePlan()
}

export function updatePlan(input: unknown) {
  const previous = requirePlan()
  const patch = planPatch.parse(input)
  const p = { ...previous, ...patch }
  const { stages } = p
  if ((patch.stage && patch.stageId) || (patch.autoStage && (patch.stage || patch.stageId))) {
    throw new StudyError("ambiguous stage selection")
  }
  const requested = patch.stageId ?? patch.stage
  let selected = stages.find(s => s.id === (requested ?? previous.stageId))
  if (!selected && patch.stageId) throw new StudyError("unknown stage")
  // A legacy client may still select a default that has since been removed.
  const fallback = patch.stage ? legacyStages.indexOf(patch.stage)
    : previous.stages.findIndex(s => s.id === previous.stageId)
  selected ??= stages[Math.min(fallback, stages.length - 1)]
  const autoStage = !requested && p.autoStage && stages.some(s => s.startDate)
  const schedule: Schedule = { stages, stageId: selected.id, autoStage }
  const stage = legacyStage(stages, selected)
  run(`UPDATE study_plans SET target_school=?,target_major=?,exam_date=?,stage=?,stage_schedule=?,daily_target_minutes=?,
    updated_at=? WHERE id=?`, [p.targetSchool, p.targetMajor, p.examDate, stage, JSON.stringify(schedule), p.dailyTargetMinutes,
    new Date().toISOString(), p.id])
  return requirePlan()
}

export function subjects(planId: string) {
  return query<Omit<Subject, "archived"> & { archived: number }>(`SELECT id,plan_id AS planId,key,name,color,
    weekly_target_minutes AS weeklyTargetMinutes,preferred_slot AS preferredSlot,unit_label AS unitLabel,
    total_units AS totalUnits,completed_units AS completedUnits,current_focus AS currentFocus,sort_order AS sortOrder,
    archived,activation_state AS activationState,updated_at AS updatedAt FROM study_subjects WHERE plan_id=? ORDER BY sort_order,rowid`, [planId])
    .map(row => ({ ...row, archived: Boolean(row.archived) }))
}

export function saveSubject(input: unknown, id?: string) {
  const planId = requirePlan().id
  const rows = subjects(planId)
  const existing = rows.find(row => row.id === id)
  if (id && !existing) throw new StudyError("subject not found", 404)
  const s = subjectFields.parse({
    color: "#4A6349", weeklyTargetMinutes: 0, preferredSlot: "morning", unitLabel: "章",
    totalUnits: 1, completedUnits: 0, currentFocus: "", sortOrder: rows.length, archived: false, activationState: "active",
    ...(existing && subjectFields.strip().parse(existing)), ...subjectPatch.parse(input),
  })
  if (s.completedUnits > s.totalUnits) throw new StudyError("completedUnits exceeds totalUnits")
  if (rows.some(row => row.id !== id && row.key === s.key)) throw new StudyError("duplicate subject key", 409)
  const subjectId = id ?? randomUUID()
  const fields = [s.key, s.name, s.color, s.weeklyTargetMinutes, s.preferredSlot, s.unitLabel, s.totalUnits,
    s.completedUnits, s.currentFocus, s.sortOrder, Number(s.archived), s.activationState, new Date().toISOString(), subjectId, planId]
  if (existing) {
    run(`UPDATE study_subjects SET key=?,name=?,color=?,weekly_target_minutes=?,preferred_slot=?,unit_label=?,
      total_units=?,completed_units=?,current_focus=?,sort_order=?,archived=?,activation_state=?,updated_at=? WHERE id=? AND plan_id=?`, fields)
  } else {
    run(`INSERT INTO study_subjects (key,name,color,weekly_target_minutes,preferred_slot,unit_label,total_units,
      completed_units,current_focus,sort_order,archived,activation_state,updated_at,id,plan_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, fields)
  }
  return { ...subjects(planId).find(row => row.id === subjectId)!, ...outlineProgress(subjectId) }
}

export type Block = {
  id: string; planId: string; subjectId: string; title: string; date: string; startsAt: string; endsAt: string
  durationMinutes: number; status: "scheduled" | "done" | "skipped"; notes: string; source: "auto" | "manual"
  outlineNodeId: string | null; outlineStep: "lecture" | "practice" | "review" | null
  dayOffset: number; completedAt: string | null; createdAt: string; updatedAt: string
}

const blockColumns = `SELECT id,plan_id AS planId,subject_id AS subjectId,title,date,starts_at AS startsAt,
  CAST(julianday(substr(starts_at,1,10))-julianday(date) AS INTEGER) AS dayOffset,
  outline_node_id AS outlineNodeId,outline_step AS outlineStep,ends_at AS endsAt,duration_minutes AS durationMinutes,status,notes,source,completed_at AS completedAt,
  created_at AS createdAt,updated_at AS updatedAt FROM study_blocks WHERE plan_id=?`

export function listBlocks(planId: string, startDate: string, endDate: string) {
  return query<Block>(blockColumns + " AND date BETWEEN ? AND ? ORDER BY date,julianday(starts_at),id",
    [planId, startDate, endDate])
}

export function requireBlock(planId: string, id: string) {
  const block = queryOne<Block>(blockColumns + " AND id=?", [planId, id])
  if (!block) throw new StudyError("block not found", 404)
  return block
}
