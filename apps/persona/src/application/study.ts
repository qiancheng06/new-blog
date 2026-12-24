import { ZodError } from "zod"
import { insertEvent } from "../domain/event/store.js"
import { carryBlock, carryBatch } from "../domain/study/carryover.js"
import { remainingWords, saveSnapshot } from "../domain/study/maimemo.js"
import { deleteBlock, saveBlock } from "../domain/study/blocks.js"
import { findPlan, saveSubject, seedPlan, updatePlan } from "../domain/study/plan.js"
import { overview, overviewDates } from "../domain/study/progress.js"
import { generateInput, generateSchedule, getStudyRange } from "../domain/study/schedule.js"
import { readTimetable, replaceTimetable, saveOverride } from "../domain/study/timetable.js"
import { Maimemo } from "../infra/maimemo.js"
import { studyDay, StudyError } from "../domain/study/time.js"
import { withImmediateTransaction, withTransaction } from "../infra/db/pool.js"

export { StudyError }

const maimemo = new Maimemo(studyDay)
export async function getMaimemo(refresh: boolean) {
  const result = await maimemo.get(refresh)
  if (result.status === "ok" && !result.cached && result.progress && result.fetchedAt) {
    saveSnapshot(result.progress, result.fetchedAt)
  }
  return { ...result, carryover: remainingWords() }
}

export const cachedMaimemo = () => ({ ...maimemo.cached(), carryover: remainingWords() })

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

function audit(type: string, input: unknown, id?: string) {
  insertEvent({
    source: "web", type: "study_" + type, timestamp: new Date().toISOString(),
    payload: { id, input }, metadata: { purpose: "study_management", visibility: "private" },
  })
}

function change<T>(type: string, input: unknown, work: () => T, id?: string) {
  return validated(() => withImmediateTransaction(() => {
    audit(type, input, id)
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
