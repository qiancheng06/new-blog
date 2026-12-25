import { z } from "zod"
import { progressSchema, readStudy, type Failure } from "./maimemo.js"

const count = z.int().nonnegative()
const id = z.union([count, z.string().trim().min(1)]).transform(String)
const date = z.union([z.iso.datetime({ offset: true }), z.iso.date()]).refine(s => Number.isFinite(Date.parse(s)))
const response = z.enum(["WELL_FAMILIAR", "FAMILIAR", "VAGUE", "FORGET", "STUDY_RESPONSE_UNSPECIFIED"])
const word = z.object({ voc_id: id, voc_spelling: z.string().trim().min(1), order: count.optional(),
  is_new: z.boolean(), is_finished: z.boolean(), first_response: response })
const record = z.object({ voc_id: id, add_date: date, next_study_date: date,
  last_response: response.optional(), study_count: count.optional(), tags: z.array(z.string()).nullish() })
const page = z.object({ total: count.optional(), count: count.optional(), offset: count.optional(),
  today_items: z.array(z.unknown()).optional(), records: z.array(z.unknown()).optional() })

export class StudyUnavailable extends Error {
  constructor(readonly failure: Failure) { super(failure) }
}

export async function fetchDiagnosis(token: string, current: () => boolean) {
  const signal = AbortSignal.timeout(8000)
  let partial = false
  let remaining = 16
  async function get(path: Parameters<typeof readStudy>[1]) {
    if (!current()) throw new StudyUnavailable("error")
    const result = await readStudy(token, path, signal)
    if (!result.ok) throw new StudyUnavailable(result.failure)
    return result.data
  }
  async function pages<T extends { voc_id: string }>(kind: "today" | "records" | "sticking",
    schema: z.ZodType<T>, expected?: number) {
    const rows = new Map<string, T>()
    for (let offset = 0; ; offset += 1000) {
      if (remaining-- <= 0) { partial = true; break }
      const query = "limit=1000" + (offset ? "&offset=" + offset : "")
      const data = page.parse(await get(kind === "today" ? `today?${query}` :
        `records?${kind === "sticking" ? "tag=STICKING&" : ""}${query}`))
      const items = kind === "today" ? data.today_items : data.records
      if (!items || items.length > 1000 || (data.offset !== undefined && data.offset !== offset)) {
        throw new StudyUnavailable("error")
      }
      // Some responses use count for page size, others for collection size.
      if (data.count !== undefined && data.count < items.length) partial = true
      const total = data.total ?? (data.count !== undefined && data.count > items.length ? data.count : undefined)
      if (total !== undefined && expected !== undefined && total !== expected) partial = true
      if (total !== undefined) expected = Math.max(expected ?? 0, total)
      const before = rows.size
      for (const item of items) {
        const parsed = schema.safeParse(item)
        if (!parsed.success || rows.has(parsed.data.voc_id)) { partial = true; continue }
        rows.set(parsed.data.voc_id, parsed.data)
      }
      if (items.length < 1000 || (expected !== undefined && offset + items.length >= expected)) break
      if (before === rows.size) { partial = true; break }
    }
    if (expected !== undefined && rows.size !== expected) partial = true
    return [...rows.values()]
  }
  const { progress } = progressSchema.parse(await get("progress"))
  if (progress.finished > progress.total) throw new StudyUnavailable("error")
  const words = await pages("today", word, progress.total)
  // Only allow ordinary spellings into the derived output. Never forward echoes.
  for (const w of words) {
    if (w.voc_spelling.toLowerCase().includes(token.toLowerCase())) w.voc_spelling = ""
  }
  const records = await pages("records", record)
  const stickingCount = records.every(r => r.tags != null) ? records.filter(r => r.tags!.includes("STICKING")).length :
    (await pages("sticking", z.object({ voc_id: id }))).length
  return { progress, words, records, stickingCount, partial }
}
