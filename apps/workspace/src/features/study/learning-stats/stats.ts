import { getPersonaJson } from "../../../shared/api/personaApi"
import { enumerateDateKeys, shiftLocalDateKey } from "../../workspace/dateUtils"
import {
  fetchStudyBlocks,
  summarizeStudyBlocksDuration,
  type StudyBlock,
  type StudySubject,
} from "../studyApi"

export const periods = [7, 14, 30] as const
export type Period = typeof periods[number]

export class IncompleteHistory extends Error {}

export function isStudyDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && shiftLocalDateKey(value, 0) === value
}

// The schedule reader otherwise fills missing dates from local timestamps,
// missing duration with 60 and missing status with "scheduled".
async function readRange<T>(path: string): Promise<T> {
  const data = await getPersonaJson<T>(path)
  const blocks = (data as { blocks?: unknown } | null)?.blocks
  if (!Array.isArray(blocks) || blocks.some(row =>
    !row || !isStudyDate(row.date) ||
    ![row.id, row.subjectId, row.startsAt, row.endsAt].every(v => typeof v === "string" && v.trim()) ||
    !Number.isSafeInteger(row.durationMinutes) || row.durationMinutes <= 0 ||
    !["scheduled", "done", "skipped"].includes(row.status)
  )) throw new IncompleteHistory()
  return data
}

export async function loadHistory(endDate: string, subjects: readonly Pick<StudySubject, "id">[]) {
  const startDate = shiftLocalDateKey(endDate, 1 - Math.max(...periods))
  const { blocks } = await fetchStudyBlocks({ startDate, endDate }, { fetcher: readRange })
  const ids = new Set(subjects.map(subject => subject.id))
  const unique = new Map<string, StudyBlock>()
  for (const block of blocks) {
    if (block.date < startDate || block.date > endDate) continue
    if (!ids.has(block.subjectId)) throw new IncompleteHistory()
    const prev = unique.get(block.id)
    if (prev && (prev.date !== block.date || prev.subjectId !== block.subjectId ||
      prev.durationMinutes !== block.durationMinutes || prev.status !== block.status)) {
      throw new IncompleteHistory()
    }
    unique.set(block.id, block)
  }
  return [...unique.values()]
}

function summarize(blocks: readonly StudyBlock[]) {
  const summary = summarizeStudyBlocksDuration(blocks)
  const { doneBlocks, scheduledBlocks } = summary
  return {
    ...summary,
    completion: scheduledBlocks ? Math.round(100 * doneBlocks / scheduledBlocks) : null,
  }
}

export function learningStats(history: readonly StudyBlock[], endDate: string, period: Period, subjectId: string) {
  const startDate = shiftLocalDateKey(endDate, 1 - period)
  // The API's date already owns the entire block, including any time past midnight or 03:00.
  const selected = history.filter(block => block.date >= startDate && block.date <= endDate &&
    (!subjectId || block.subjectId === subjectId))
  const days = enumerateDateKeys(startDate, endDate).map(date => ({
    date,
    ...summarize(selected.filter(block => block.date === date)),
  }))
  const bySubject = new Map([...new Set(selected.map(block => block.subjectId))].map(id =>
    [id, summarize(selected.filter(block => block.subjectId === id))] as const
  ))
  return { startDate, days, bySubject, total: summarize(selected) }
}
