import { z } from "zod"
import { progressSchema, readStudy, type Failure, type StudyFetcher } from "./maimemo.js"

const count = z.int().nonnegative()
const id = z.union([count, z.string().trim().min(1)]).transform(String)
const date = z.union([z.iso.datetime({ offset: true }), z.iso.date()]).refine(s => Number.isFinite(Date.parse(s)))
const response = z.enum(["WELL_FAMILIAR", "FAMILIAR", "VAGUE", "FORGET", "CANCEL_WELL_FAMILIAR", "STUDY_RESPONSE_UNSPECIFIED"])
const word = z.object({ voc_id: id, voc_spelling: z.string().trim().min(1), order: count.optional(),
  is_new: z.boolean(), is_finished: z.boolean(), first_response: response.default("STUDY_RESPONSE_UNSPECIFIED") })
const record = z.object({ voc_id: id, voc_spelling: z.string().optional(), add_date: date.optional(),
  first_study_date: date.optional(), last_study_date: date.optional(), next_study_date: date.optional(),
  last_response: response.optional(), study_count: count.optional(), tags: z.union([z.array(z.string()), z.string().transform(tag => [tag])]).nullish() })
const page = z.object({ total: count.optional(), count: count.optional(), offset: count.optional(), next_offset: count.nullish(),
  today_items: z.array(z.unknown()).optional(), records: z.array(z.unknown()).optional() })

export class StudyUnavailable extends Error {
  constructor(readonly failure: Failure) { super(failure) }
}

export async function fetchDiagnosis(
  source: string | StudyFetcher,
  current: () => boolean,
  secretsToRedact: () => string[] = () => (typeof source === "string" ? [source] : []),
) {
  const signal = AbortSignal.timeout(8000)
  let remaining = 16
  const fetcher: StudyFetcher = typeof source === "string"
    ? (path, sig, body) => readStudy(source, path, sig, body)
    : source
  async function get(path: Parameters<typeof readStudy>[1], body?: object) {
    if (!current()) throw new StudyUnavailable("error")
    const result = await fetcher(path, signal, body)
    if (!result.ok) throw new StudyUnavailable(result.failure)
    return result.data
  }
  async function pages<T extends { voc_id: string }>(kind: "today" | "records",
    schema: z.ZodType<T>, expected?: number) {
    let partial = false
    let receivedCount = 0
    const rows = new Map<string, T>()
    for (let offset = 0; ;) {
      if (remaining-- <= 0) { partial = true; break }
      const filter = { voc_ids: [], spellings: [], limit: 1000, ...(offset && { offset }) }
      const data = page.parse(await (kind === "today" ? get("get_today_items", filter) :
        get("query_study_records", { ...filter, as_count: false })))
      const items = kind === "today" ? data.today_items : data.records
      if (!items && kind === "records" && data.count !== undefined) {
        if (data.count > 0) partial = true
        break
      }
      if (!items || items.length > 1000 || (data.offset !== undefined && data.offset !== offset)) {
        throw new StudyUnavailable("error")
      }
      // Some responses use count for page size, others for collection size.
      if (data.count && data.count < items.length) partial = true
      const total = data.total ?? (data.count !== undefined && data.count > items.length ? data.count : undefined)
      if (total !== undefined && expected !== undefined && total !== expected) partial = true
      if (total !== undefined) expected = Math.max(expected ?? 0, total)
      receivedCount += items.length
      const before = rows.size
      for (const item of items) {
        const parsed = schema.safeParse(item)
        if (!parsed.success) { partial = true; continue }
        // Deduplicate duplicate voc_id rows safely without fabricating fields or flagging partial by itself.
        if (rows.has(parsed.data.voc_id)) continue
        rows.set(parsed.data.voc_id, parsed.data)
      }
      // If today_items hits the request limit without confirmed pagination continuation, treat as suspected truncation.
      if (kind === "today" && data.next_offset == null && items.length >= 1000) {
        partial = true
        break
      }
      if (expected !== undefined && offset + items.length >= expected) break
      // The official SDK has only limit. Continue only when the server advertises pagination.
      if (data.next_offset == null && items.length < 1000) break
      const next = data.next_offset ?? (data.offset !== undefined ? offset + items.length : undefined)
      if (before === rows.size || next !== offset + items.length) { partial = true; break }
      offset = next
    }
    if (expected !== undefined && receivedCount < expected) partial = true
    return { rows: [...rows.values()], partial }
  }
  const { progress } = progressSchema.parse(await get("get_study_progress"))
  if (progress.finished > progress.total) throw new StudyUnavailable("error")
  // progress.total is the MaiMemo app's loose daily cap, not the exact length of get_today_items.
  const { rows: words, partial: incompleteWords } = await pages("today", word)
  // Only allow ordinary spellings into the derived output. Never forward echoes.
  const secrets = secretsToRedact().filter(Boolean).map(s => s.toLowerCase())
  const { rows: records, partial: incompleteRecords } = await pages("records", record)
  for (const w of [...words, ...records]) {
    const lower = w.voc_spelling?.toLowerCase()
    if (lower && secrets.some(secret => lower.includes(secret))) w.voc_spelling = ""
  }
  let stickingCount = records.filter(r => r.tags?.includes("STICKING")).length
  const needsCount = incompleteRecords || records.some(r => r.tags == null)
  if (needsCount && remaining > 0) {
    const result = page.parse(await get("query_study_records", {
      voc_ids: [], spellings: [], tags: ["STICKING"], as_count: true, limit: 1000,
    }))
    if (result.count === undefined) throw new StudyUnavailable("error")
    stickingCount = result.count
  }
  const partial = incompleteWords || incompleteRecords || (needsCount && remaining <= 0)
  return { progress, words, records, stickingCount, partial }
}
