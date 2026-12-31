import { randomUUID } from "node:crypto"
import { z } from "zod"
import { withTransaction } from "../../infra/db/pool.js"
import { syncKnowledgeArchive } from "./archive.js"
import { extractPublicSource } from "./extract/index.js"
import { ask, rank, summarize } from "./insight/index.js"
import {
  content, draft, KnowledgeError, parse, patch, question, resolveSource, safeText, tags, title,
} from "./input.js"
import { bySource, candidates, categories, checkCategory, item, save, type Card } from "./store.js"

type Doc = Pick<Card, "id" | "title" | "url" | "content" | "summary" | "tags" | "note">
type Source = Pick<Doc, "id" | "title" | "url"> & { quote: string }
export interface KnowledgeTools {
  extractPublicSource(url: string): Promise<{ title?: string; content: string; reason?: string }>
  summarize(doc: Pick<Doc, "title" | "url" | "content">): Promise<{
    summary: string; points: string[]; tags: string[]; suggestedCategory?: string
  }>
  rank(query: string, docs: Doc[]): Promise<string[]>
  ask(question: string, docs: Doc[]): Promise<{ answer: string; sources: Source[] }>
}

const defaults: KnowledgeTools = { extractPublicSource, summarize, rank, ask }
const unavailable = "未取得可用正文，请手动补充正文或字幕。"

function doc(c: Card): Doc {
  const { id, title, url, content, summary, note, tags } = c
  return { id, title, url, content, summary, note, tags: [...tags] }
}
const analysis = z.object({
  summary: z.string().trim().max(8000).refine(safeText),
  points: z.array(z.string().max(2000).refine(safeText)).max(30),
  tags,
})

async function analyze(next: Card, options: { extract: boolean; autoTitle: boolean; autoTags: boolean },
  tools: KnowledgeTools, guard: () => void) {
  const { extract, autoTitle, autoTags } = options
  if (extract) {
    guard()
    try {
      const result = await tools.extractPublicSource(next.url)
      const text = parse(content, result.content)
      if (!text) {
        next.status = "failed"
        const reason = result.reason?.trim()
        return reason && /^[\p{Script=Han}，。A-Z() ]{1,120}$/u.test(reason) && safeText(reason) ? reason : unavailable
      }
      next.content = text
      const suggested = title.safeParse(result.title)
      if (autoTitle && suggested.success) next.title = suggested.data
    } catch {
      next.status = "failed"
      return unavailable
    }
    guard()
  }
  next.summary = ""
  next.points = []
  next.status = "link"
  if (!next.content) return
  try {
    const result = parse(analysis, await tools.summarize({ title: next.title, url: next.url, content: next.content }))
    if (!result.summary) return
    next.summary = result.summary
    next.points = result.points
    if (autoTags) next.tags = result.tags
    next.status = "ready"
  } catch { next.status = "failed" }
}

export function knowledge(guard: () => void, tools: KnowledgeTools = defaults) {
  return {
    async create(input: unknown) {
      const data = parse(draft, input)
      const { key, url, source, videoTitle } = resolveSource(data)
      const existing = bySource(key)
      if (existing) return { created: false, item: existing }
      checkCategory(data.categoryId)
      const next: Card = {
        id: randomUUID(), url, source, videoId: null, revision: 1,
        title: data.title ?? videoTitle ?? new URL(url).hostname,
        content: data.content ?? "", note: data.note ?? "", tags: data.tags ?? [], categoryId: data.categoryId ?? null,
        status: "link", summary: "", points: [], createdAt: "", updatedAt: "",
      }
      const reason = await analyze(next, { extract: !!data.extract && !next.content, autoTitle: !data.title && !videoTitle,
        autoTags: !data.tags }, tools, guard)
      guard()
      next.createdAt = next.updatedAt = new Date().toISOString()
      const result = save(next, key)
      syncKnowledgeArchive()
      return reason && result.created ? { ...result, reason } : result
    },

    async update(id: string, input: unknown) {
      const { revision, extract, ...changes } = parse(patch, input)
      const old = item(id, revision)
      checkCategory(changes.categoryId)
      const next = { ...old, ...changes, revision: revision + 1 }
      // A retry fills a missing body. Existing text (including manual edits) stays authoritative.
      if (extract && old.content && !changes.content) next.content = old.content
      let reason
      if (next.content !== old.content || (extract && old.status !== "ready")) {
        reason = await analyze(next, { extract: !!extract && !next.content,
          autoTitle: !changes.title && old.title === new URL(old.url).hostname,
          autoTags: !changes.tags && !old.tags.length && !old.content }, tools, guard)
      }
      guard()
      next.updatedAt = new Date().toISOString()
      const result = save(next)
      syncKnowledgeArchive()
      return { item: result.item, reason }
    },

    async list(params: URLSearchParams) {
      const { items, q, groups } = withTransaction(() => ({ ...candidates(params), groups: categories() }))
      if (!q || !items.length) return { items, categories: groups }
      const rows = new Map(items.map(row => [row.id, row]))
      const ids = await tools.rank(q, items.map(doc)).catch(() => { throw new KnowledgeError(503) })
      guard()
      return { items: [...new Set(ids)].flatMap(id => rows.get(id) ?? []), categories: groups }
    },

    async ask(input: unknown) {
      const q = parse(question, input).question
      const { items } = candidates(new URLSearchParams(), q)
      const none = { answer: "知识库中没有匹配的依据。", sources: [] }
      if (!items.length) return none
      const docs = items.map(doc)
      const result = await tools.ask(q, docs).catch(() => { throw new KnowledgeError(503) })
      guard()
      if (!result.sources.length || !result.answer.trim() || !safeText(result.answer)) return none
      const known = new Map(items.map(row => [row.id, row]))
      const sources: Source[] = []
      for (const { id, quote } of result.sources) {
        const row = known.get(id)
        if (!row || !quote.trim() || !safeText(quote) || !row.content.includes(quote)) return none
        if (item(id).revision !== row.revision) throw new KnowledgeError(409)
        sources.push({ id, title: row.title, url: row.url, quote })
      }
      return { answer: result.answer, sources }
    },
  }
}
