import { containsBotCredential } from "./bot-credentials.js"
import { ZodError } from "zod"
import { insertEvent } from "../domain/event/store.js"
import { carryBlock, carryBatch } from "../domain/study/carryover.js"
import { deleteBlock, saveBlock } from "../domain/study/blocks.js"
import { addNode, patchNode, deleteNode, outline, importOutline } from "../domain/study/outline.js"
import { requireBlock, requirePlan, findPlan, saveSubject, seedPlan, updatePlan } from "../domain/study/plan.js"
import { overview, overviewDates } from "../domain/study/progress.js"
import { generateInput, generateSchedule, getStudyRange } from "../domain/study/schedule.js"
import { readTimetable, replaceTimetable, saveOverride } from "../domain/study/timetable.js"
import { getVocabPlan as loadVocabPlan, writeVocabPlanConfig } from "../domain/study/vocab-plan.js"
export * from "./maimemo.js"
import { studyDay, StudyError } from "../domain/study/time.js"
import { withImmediateTransaction, withTransaction } from "../infra/db/pool.js"

export { StudyError }

function validated<T>(work: () => T) {
  try {
    return work()
  } catch (error) {
    if (error instanceof ZodError) {
      const field = error.issues[0]?.path.join(".")
      throw new StudyError(field ? "invalid " + field : "invalid study request")
    }
    throw error
  }
}

function audit(type: string, input: unknown, id?: string, bot = false) {
  if (containsBotCredential({ id, input })) throw new StudyError("invalid study request")
  insertEvent({
    source: bot ? "system" : "web", type: "study_" + type, timestamp: new Date().toISOString(),
    payload: { id, input }, metadata: { purpose: "study_management", visibility: "private" },
  })
}

function change<T>(type: string, input: unknown, work: () => T, id?: string, bot = false) {
  return validated(() => withImmediateTransaction(() => {
    audit(type, input, id, bot)
    return work()
  }))
}

export function getStudyOverview(input: unknown) {
  const dates = validated(() => overviewDates(input))
  return withImmediateTransaction(() => {
    if (!findPlan()) {
      audit("initialized", {})
      seedPlan()
    }
    return overview(dates)
  })
}

export const getStudyBlock = (id: string) => withTransaction(() => ({ block: requireBlock(requirePlan().id, id) }))
export const getOutline = (input: unknown) => validated(() => withTransaction(() => outline(requirePlan().id, input)))
export const createOutlineNode = (input: unknown) =>
  change("node_created", input, () => addNode(requirePlan().id, input))
export const updateOutlineNode = (id: string, input: unknown) =>
  change("node_updated", input, () => patchNode(requirePlan().id, id, input), id)
export const deleteOutlineNode = (id: string) =>
  change("node_deleted", {}, () => deleteNode(requirePlan().id, id), id)
export const putOutline = (id: string, input: unknown, author?: string) =>
  change("outline_updated", { input, author }, () => {
    const planId = requirePlan().id
    const result = importOutline(planId, id, input, author)
    return author ? result : outline(planId, { subjectId: id })
  }, id, !!author)

export const getStudyBlocks = (input: unknown) => validated(() => withTransaction(() => getStudyRange(input)))
export const getTimetable = () => withTransaction(readTimetable)
export const patchStudyPlan = (input: unknown) => change("plan_updated", input, () => updatePlan(input))
export const writeStudySubject = (input: unknown, id?: string) =>
  change(id ? "subject_updated" : "subject_created", input, () => saveSubject(input, id), id)
export const writeStudyBlock = (input: unknown, id?: string) =>
  change(id ? "block_updated" : "block_created", input, () => saveBlock(input, id), id)
export const deleteStudyBlock = (id: string) => change("block_deleted", {}, () => deleteBlock(id), id)
export const putTimetable = (input: unknown) => change("timetable_replaced", input, () => replaceTimetable(input))
export const postOverride = (input: unknown) => change("timetable_override", input, () => saveOverride(input))

export const carryStudyBlock = (id: string, input: unknown) =>
  change("block_carryover", input, () => carryBlock(id, input), id)
export const carryStudyBatch = (input: unknown) =>
  change("blocks_rescheduled", input, () => carryBatch(input))

export function generateStudySchedule(input: unknown) {
  const options = validated(() => generateInput.parse(input))
  const work = () => generateSchedule(options)
  return options.dryRun ? withTransaction(work) : change("schedule_generated", options, work)
}

export const getStudyVocabPlan = (refresh = false) => loadVocabPlan(refresh)

export async function putStudyVocabPlan(input: unknown) {
  change("vocab_plan_updated", input, () => writeVocabPlanConfig(input))
  return loadVocabPlan(false)
}
