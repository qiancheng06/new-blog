import { visibleMemory } from "./visibility.js"
import { query, queryOne } from "../../infra/db/pool.js"

import type { MemoryProjectionState } from "../event/types.js"

export type MemorySearchEntityType = "profile" | "topic" | "timeline" | "daily_note"

export interface MemorySearchResult {
  entityType: MemorySearchEntityType
  entityId: string
  title: string
  text: string
  sourceEventId: string | null
  date: string | null
  state: MemoryProjectionState
}

export interface MemorySearchOptions {
  limit?: number
  offset?: number
  state?: MemoryProjectionState | "all"
  allowDailyNote?: (date: string) => boolean
}

interface MemorySearchRow {
  entity_type: MemorySearchEntityType
  entity_id: string
  title: string
  body: string
  source_event_id: string | null
  memory_date: string | null
  state: MemoryProjectionState
}

const MAX_QUERY_LENGTH = 500
const MAX_RESULT_TEXT_LENGTH = 2_000

export function searchMemory(searchText: string, options: MemorySearchOptions = {}): MemorySearchResult[] {
  return searchMemoryPage(searchText, options).items
}

export function normalizeMemorySearchQuery(searchText: string): string {
  return normalizeSearchText(searchText)
}

const words = new Intl.Segmenter("zh", { granularity: "word" })
const filler = /帮我|请问|分析一下|今天|明天|为什么|能不能|一下|有没有|怎么样|关于|如何|最近|什么/gu
const stop = /^(?:我|你|他|它|的|了|吗|呢|啊|有|在|是|和|与|想|请|这|那|能|要|帮|说|看|上|下|一下|怎么|我的|之前|可以|一个|一下子)$/u

export function searchMemoryPage(searchText: string, options: MemorySearchOptions = {}) {
  const normalized = normalizeSearchText(searchText)
  const limit = normalizeLimit(options.limit ?? 10)
  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const cleaned = normalized.replace(filler, " ").trim() || normalized
  const state = options.state ?? "active"
  const grams = new Set<string>()
  const terms = new Set<string>()
  for (const { segment, isWordLike } of words.segment(cleaned)) {
    if (isWordLike && !stop.test(segment)) terms.add(segment)
  }
  for (const match of cleaned.matchAll(/\p{Script=Han}+/gu)) {
    const run = [...match[0]]
    for (let i = 0; i + 2 < run.length; i++) grams.add(run.slice(i, i + 3).join(""))
  }
  for (const word of terms) if (word.length >= 3) grams.add(word)
  // Include the tail even when a long question exceeds either cap.
  const bound = (values: Set<string>) => values.size > 96
    ? [...values].slice(0, 48).concat([...values].slice(-48)) : [...values]
  const expression = bound(grams).map(term => `"${term.replaceAll('"', '""')}"`).join(" OR ")
  const exact = bound(terms).filter(word => word.length < 3 || !/\p{Script=Han}/u.test(word))
  const hits = new Map<string, MemorySearchRow>()
  const append = (rows: MemorySearchRow[]) => {
    for (const row of rows) {
      const key = row.entity_type + ":" + row.entity_id
      if (!hits.has(key)) hits.set(key, row)
    }
  }
  const where = state === "all" ? "1" : "state = ?"
  const params = state === "all" ? [] : [state]
  if (expression) {
    append(query<MemorySearchRow>(`SELECT * FROM memory_search
      WHERE memory_search MATCH ? AND ${where}
      ORDER BY bm25(memory_search, 0, 0, 4, 1, 0, 0, 0), memory_date DESC, rowid DESC`, [expression, ...params]))
  }
  if (exact.length || cleaned) {
    const needles = [...new Set([cleaned, ...exact])].filter(Boolean)
    if (needles.length) append(query<MemorySearchRow>(`SELECT * FROM memory_search
      WHERE ${where} AND (${needles.map(() => "instr(lower(title),lower(?)) OR instr(lower(body),lower(?))").join(" OR ")})
      ORDER BY memory_date DESC, rowid DESC`, [...params, ...needles.flatMap(word => [word, word])]))
  }
  const needle = cleaned.toLowerCase()
  const score = (row: MemorySearchRow) => {
    const title = row.title.toLowerCase()
    if (title.includes(needle)) return 0
    if (row.body.toLowerCase().includes(needle)) return 1
    return exact.some(word => title.includes(word.toLowerCase())) ? 2 : 3
  }
  const visible = [...hits.values()].filter(row => {
    const table = { profile: "profile", topic: "topics", timeline: "timeline_events", daily_note: "daily_notes" }[row.entity_type]
    if (!table) return false
    if (row.entity_type === "daily_note" && options.allowDailyNote && !options.allowDailyNote(row.memory_date!)) return false
    const live = queryOne(`SELECT * FROM ${table} WHERE id=?`, [row.entity_id])
    return live && (live.state ?? "active") === row.state && visibleMemory(live)
  }).sort((a,b) => score(a) - score(b))
  return { items: visible.slice(offset, offset + limit).map(toSearchResult), total: visible.length, limit, offset }
}

function toSearchResult(row: MemorySearchRow): MemorySearchResult {
  return {
    entityType: row.entity_type,
    entityId: row.entity_id,
    title: row.title,
    text: row.body.slice(0, MAX_RESULT_TEXT_LENGTH),
    sourceEventId: row.source_event_id,
    date: row.memory_date,
    state: row.state,
  }
}

function normalizeSearchText(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").slice(0, MAX_QUERY_LENGTH)
}

function normalizeLimit(value: number): number {
  if (!Number.isFinite(value)) return 10
  return Math.min(50, Math.max(1, Math.floor(value)))
}
