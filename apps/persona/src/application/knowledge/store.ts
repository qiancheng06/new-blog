import { randomUUID } from "node:crypto"
import { z } from "zod"
import { insertEvent } from "../../domain/event/store.js"
import { addDays, dateField, instant } from "../../domain/study/time.js"
import { query, queryOne, run, withImmediateTransaction } from "../../infra/db/pool.js"
import { category, KnowledgeError, parse, search, tag } from "./input.js"

export type Category = z.infer<typeof category> & { id: string }
export interface Card {
  id: string
  revision: number
  url: string
  videoId: string | null
  source: "web" | "bilibili" | "douyin"
  title: string
  content: string
  note: string
  summary: string
  points: string[]
  tags: string[]
  categoryId: string | null
  status: "link" | "ready" | "failed"
  createdAt: string
  updatedAt: string
}

// A video can be saved before or after the card. Neither writes the other's state.
const select = `SELECT k.id, k.revision, k.url, v.id AS videoId, k.source, k.title, k.content,
  k.note, k.summary, k.points, k.tags, k.category_id AS categoryId, k.status,
  k.created_at AS createdAt, k.updated_at AS updatedAt FROM knowledge_items k
  LEFT JOIN life_videos v ON v.video_key=k.source_key WHERE k.deleted_at IS NULL`
type Row = Omit<Card, "tags" | "points"> & { tags: string; points: string }
function card(row: Row): Card {
  return { ...row, tags: JSON.parse(row.tags), points: JSON.parse(row.points) }
}

export function bySource(key: string) {
  const row = queryOne<Row>(select + " AND k.source_key=?", [key])
  return row && card(row)
}

export function item(id: string, revision?: number) {
  const row = queryOne<Row>(select + " AND k.id=?", [id])
  if (!row) throw new KnowledgeError(404)
  if (revision !== undefined && revision !== row.revision) throw new KnowledgeError(409)
  return card(row)
}

export function categories() {
  return query<Category>("SELECT id, name, parent_id AS parentId FROM knowledge_categories ORDER BY name, id")
}

export function checkCategory(id: string | null | undefined) {
  if (id && !queryOne("SELECT 1 FROM knowledge_categories WHERE id=?", [id])) throw new KnowledgeError(404)
}

export function candidates(params: URLSearchParams, question?: string) {
  const values: string[] = []
  let sql = select
  const group = params.get("categoryId")
  const date = params.get("date")
  const label = params.get("tag")
  const q = question ?? (params.get("q")?.trim() ? parse(search, params.get("q")) : "")
  if (group === "null") sql += " AND k.category_id IS NULL"
  else if (group) {
    checkCategory(parse(z.uuid(), group))
    sql += ` AND k.category_id IN (WITH RECURSIVE tree(id) AS (
      SELECT ? UNION SELECT c.id FROM knowledge_categories c JOIN tree t ON c.parent_id=t.id
    ) SELECT id FROM tree)`
    values.push(group)
  }
  if (date) {
    parse(dateField, date)
    sql += " AND k.created_at >= ? AND k.created_at < ?"
    values.push(...[date, addDays(date, 1)].map(d => new Date(instant(d, "03:00")).toISOString()))
  }
  if (label) {
    sql += " AND EXISTS(SELECT 1 FROM json_each(k.tags) WHERE value=?)"
    values.push(parse(tag, label))
  }
  if (question) sql += " AND k.content<>''"
  // Prioritize exact phrases without dropping short Chinese terms or semantic matches from rank/ask.
  if (Array.from(q).length >= 3) {
    sql += " ORDER BY (k.id IN (SELECT id FROM knowledge_search WHERE knowledge_search MATCH ?)) DESC,"
    values.push('"' + q.replaceAll('"', '""') + '"')
  } else sql += " ORDER BY"
  return { q, items: query<Row>(sql + " k.created_at DESC, k.rowid DESC", values).map(card) }
}

function audit(type: string, id: string, revision?: number) {
  insertEvent({ source: "web", type: "knowledge_" + type, payload: { id, revision },
    timestamp: new Date().toISOString(), metadata: { purpose: "knowledge", visibility: "private" } })
}

// All async work happens before taking the writer lock. Check identity and version again here.
export function save(next: Card, key?: string) {
  return withImmediateTransaction(() => {
    if (key) {
      const existing = bySource(key)
      if (existing) return { item: existing, created: false }
    } else item(next.id, next.revision - 1)
    checkCategory(next.categoryId)
    const fields = [next.title, next.content, next.note, next.summary, JSON.stringify(next.points),
      JSON.stringify(next.tags), next.categoryId, next.status, next.updatedAt]
    audit(key ? "saved" : "updated", next.id, next.revision)
    if (key) {
      run(`INSERT INTO knowledge_items(id,source_key,source,url,revision,created_at,
        title,content,note,summary,points,tags,category_id,status,updated_at)
        VALUES(?,?,?,?,1,?,?,?,?,?,?,?,?,?,?)`, [next.id, key, next.source, next.url, next.createdAt, ...fields])
    } else {
      run(`UPDATE knowledge_items SET title=?,content=?,note=?,summary=?,points=?,tags=?,category_id=?,
        status=?,updated_at=?,revision=revision+1,archive_pending=1 WHERE id=?`, [...fields, next.id])
    }
    return { item: item(next.id), created: !!key }
  })
}

export function remove(id: string, revision: number) {
  withImmediateTransaction(() => {
    item(id, revision)
    audit("deleted", id, revision + 1)
    const now = new Date().toISOString()
    run(`UPDATE knowledge_items SET deleted_at=?,updated_at=?,revision=revision+1,
      category_id=NULL,archive_pending=1 WHERE id=?`, [now, now, id])
  })
}

export function writeCategory(input: unknown, id?: string): Category {
  return withImmediateTransaction(() => {
    const tree = new Map(categories().map(row => [row.id, row]))
    const old = id ? tree.get(id) : undefined
    if (id && !old) throw new KnowledgeError(404)
    const changes = parse(category.partial(), input)
    if (!Object.keys(changes).length) throw new KnowledgeError()
    const next = { ...parse(category, { parentId: null, ...old, ...changes }), id: id ?? randomUUID() }
    checkCategory(next.parentId)
    for (let parent = next.parentId; parent; parent = tree.get(parent)!.parentId) {
      if (parent === id) throw new KnowledgeError()
    }
    audit(id ? "category_updated" : "category_created", next.id)
    if (id) {
      run("UPDATE knowledge_categories SET name=?,parent_id=? WHERE id=?", [next.name, next.parentId, id])
      markSubtree(id)
    } else run("INSERT INTO knowledge_categories(id,name,parent_id) VALUES(?,?,?)", [next.id, next.name, next.parentId])
    return next
  })
}

function markSubtree(id: string) {
  run(`WITH RECURSIVE tree(id) AS (
    SELECT ? UNION SELECT c.id FROM knowledge_categories c JOIN tree t ON c.parent_id=t.id
  ) UPDATE knowledge_items SET archive_pending=1 WHERE category_id IN tree`, [id])
}

export function removeCategory(id: string) {
  withImmediateTransaction(() => {
    const current = queryOne<{parent_id: string | null}>("SELECT parent_id FROM knowledge_categories WHERE id=?", [id])
    if (!current) throw new KnowledgeError(404)
    audit("category_deleted", id)
    markSubtree(id)
    run("UPDATE knowledge_categories SET parent_id=? WHERE parent_id=?", [current.parent_id, id])
    run(`UPDATE knowledge_items SET category_id=NULL,revision=revision+1,updated_at=?
      WHERE category_id=?`, [new Date().toISOString(), id])
    run("DELETE FROM knowledge_categories WHERE id=?", [id])
  })
}
