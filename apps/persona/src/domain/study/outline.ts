import { randomUUID } from "node:crypto"
import { z } from "zod"
import { query, queryOne, run } from "../../infra/db/pool.js"
import { StudyError } from "./time.js"
import { getEnglish1VocabAutoStats, isEnglish1Subject, type VocabAutoProgress } from "./vocab-plan.js"

export const activationState = z.enum(["active", "planned", "completed"])
export const nodeId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)
const title = z.string().trim().min(1).max(120).regex(/^[^\p{Cc}]+$/u)
const editable = z.strictObject({
  title, notes: z.string().trim().max(500).regex(/^[^\0]*$/).nullable(),
  sortOrder: z.int().min(0).max(1_000_000),
  lectureDone: z.boolean(), practiceDone: z.boolean(), reviewDone: z.boolean(), needsReview: z.boolean(),
})
const patch = editable.partial().refine(fields => Object.keys(fields).length > 0)
const entry = editable.partial().extend({ id: nodeId.optional(), parentId: nodeId.nullish() })
const create = entry.extend({ subjectId: nodeId, title })
const batch = z.strictObject({
  mode: z.enum(["merge", "replace"]), activationState: activationState.optional(),
  preserveProgress: z.boolean().default(true), nodes: z.array(entry).max(200),
})
const DEFAULT_VOCAB_NODE_TITLE = "词汇双轨（墨墨联动）"

type Node = z.infer<typeof editable> & {
  id: string; subjectId: string; parentId: string | null; source: "user" | "default" | "bot"
  sourceAuthor: string | null; createdAt: string; updatedAt: string
}
type EnrichedNode = Node & {
  autoTrackedBy: "maimemo" | null
  autoProgress: VocabAutoProgress | null
}

function isAutoTrackedVocabNode(subjectMeta: { key: string; name: string } | null, node: Pick<Node, "parentId" | "title">): boolean {
  return Boolean(subjectMeta && isEnglish1Subject(subjectMeta) && node.parentId === null && node.title === DEFAULT_VOCAB_NODE_TITLE)
}

function subjectMeta(subjectId: string) {
  return queryOne<{ key: string; name: string }>("SELECT key, name FROM study_subjects WHERE id=?", [subjectId])
}

function enrichNode(node: Node, meta: { key: string; name: string } | null, stats?: ReturnType<typeof getEnglish1VocabAutoStats>): EnrichedNode {
  if (!isAutoTrackedVocabNode(meta, node)) {
    return { ...node, autoTrackedBy: null, autoProgress: null }
  }
  const s = stats ?? getEnglish1VocabAutoStats()
  return {
    ...node,
    autoTrackedBy: "maimemo",
    autoProgress: {
      percent: s.percent,
      checkedInDays: s.checkedInDays,
      todayCheckedIn: s.todayCheckedIn,
      todayCompleted: s.todayCompleted,
      todayStudyMinutes: s.todayStudyMinutes,
      totalStudyMinutes: s.totalStudyMinutes,
      targetDays: s.targetDays,
      targetTotalWords: s.targetTotalWords,
    },
  }
}

function rows(subjectId: string): Node[] {
  return query<Node>(`SELECT id,subject_id AS subjectId,parent_id AS parentId,title,sort_order AS sortOrder,
    lecture_done AS lectureDone,practice_done AS practiceDone,review_done AS reviewDone,needs_review AS needsReview,
    notes,source,source_author AS sourceAuthor,created_at AS createdAt,updated_at AS updatedAt
    FROM study_outline_nodes WHERE subject_id=? ORDER BY sort_order,id`, [subjectId])
    .map(n => ({ ...n, lectureDone: !!n.lectureDone, practiceDone: !!n.practiceDone,
      reviewDone: !!n.reviewDone, needsReview: !!n.needsReview }))
}

export function outlineProgress(subjectId: string) {
  const counts = queryOne<{ totalNodes: number; lectureDoneCount: number; practiceDoneCount: number;
    reviewDoneCount: number; needsReviewCount: number }>(`SELECT count(*) AS totalNodes,
    coalesce(sum(lecture_done),0) AS lectureDoneCount,coalesce(sum(practice_done),0) AS practiceDoneCount,
    coalesce(sum(review_done),0) AS reviewDoneCount,coalesce(sum(needs_review),0) AS needsReviewCount
    FROM study_outline_nodes WHERE subject_id=?`, [subjectId])!
  const done = counts.lectureDoneCount + counts.practiceDoneCount + counts.reviewDoneCount
  let weightedProgressPercent = counts.totalNodes ? Math.round(100 * done / (3 * counts.totalNodes)) : 0
  const meta = subjectMeta(subjectId)
  if (counts.totalNodes > 0 && meta && isEnglish1Subject(meta)) {
    const stats = getEnglish1VocabAutoStats()
    if (stats.enabled && stats.configured && stats.percent > 0) {
      const all = rows(subjectId)
      const hasAutoNode = all.some(n => isAutoTrackedVocabNode(meta, n))
      if (hasAutoNode) {
        let sumRatios = 0
        for (const n of all) {
          const manualRatio = (Number(n.lectureDone) + Number(n.practiceDone) + Number(n.reviewDone)) / 3
          sumRatios += isAutoTrackedVocabNode(meta, n) ? Math.max(manualRatio, stats.percent / 100) : manualRatio
        }
        weightedProgressPercent = Math.min(100, Math.max(1, Math.round(100 * sumRatios / all.length)))
      }
    }
  }
  return { ...counts, weightedProgressPercent }
}

function subject(planId: string, subjectId: string) {
  const s = queryOne<{ activationState: string; key: string; name: string }>(
    "SELECT activation_state AS activationState, key, name FROM study_subjects WHERE plan_id=? AND id=?", [planId, subjectId])
  if (!s) throw new StudyError("subject not found", 404)
  return s
}

export function outline(planId: string, input: unknown) {
  const { subjectId } = z.strictObject({ subjectId: nodeId }).parse(input)
  const meta = subject(planId, subjectId)
  const stats = isEnglish1Subject(meta) ? getEnglish1VocabAutoStats() : undefined
  const all = rows(subjectId).map(n => enrichNode(n, meta, stats))
  const nodes = all.filter(n => !n.parentId).map(n => ({ ...n, children: all.filter(c => c.parentId === n.id) }))
  return { subjectId, activationState: meta.activationState, nodes, progress: outlineProgress(subjectId), needsReview: all.filter(n => n.needsReview) }
}

function store(n: Node) {
  run(`INSERT INTO study_outline_nodes(id,subject_id,parent_id,title,sort_order,lecture_done,practice_done,
    review_done,needs_review,notes,source,source_author,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET parent_id=excluded.parent_id,title=excluded.title,sort_order=excluded.sort_order,
    lecture_done=excluded.lecture_done,practice_done=excluded.practice_done,review_done=excluded.review_done,
    needs_review=excluded.needs_review,notes=excluded.notes,source=excluded.source,source_author=excluded.source_author,
    updated_at=excluded.updated_at`, [n.id, n.subjectId, n.parentId, n.title, n.sortOrder, +n.lectureDone,
    +n.practiceDone, +n.reviewDone, +n.needsReview, n.notes, n.source, n.sourceAuthor, n.createdAt, n.updatedAt])
}

function detach(id: string, replacement: string | null) {
  run(`UPDATE study_blocks SET outline_node_id=?,outline_step=CASE WHEN ? IS NULL THEN NULL ELSE outline_step END,
    updated_at=? WHERE outline_node_id=?`, [replacement, replacement, new Date().toISOString(), id])
  run("DELETE FROM study_outline_nodes WHERE id=?", [id])
}

function lookup(planId: string, id: string) {
  const row = queryOne(`SELECT subject_id FROM study_outline_nodes n JOIN study_subjects s ON n.subject_id=s.id
    WHERE s.plan_id=? AND n.id=?`, [planId, nodeId.parse(id)])
  if (!row) throw new StudyError("node not found", 404)
  return rows(row.subject_id).find(n => n.id === id)!
}

export function patchNode(planId: string, id: string, input: unknown) {
  const node = lookup(planId, id)
  const fields = patch.parse(input)
  const updated = { ...node, ...fields, updatedAt: new Date().toISOString() }
  if (fields.title !== undefined || fields.notes !== undefined || fields.sortOrder !== undefined) {
    updated.source = "user"
    updated.sourceAuthor = null
  }
  store(updated)
  return { node: enrichNode(updated, subjectMeta(updated.subjectId)) }
}

export function deleteNode(planId: string, id: string) {
  lookup(planId, id)
  if (queryOne("SELECT 1 FROM study_outline_nodes WHERE parent_id=?", [id])) throw new StudyError("node has children", 409)
  detach(id, null)
  return { id, deleted: true }
}

export function addNode(planId: string, input: unknown) {
  const { subjectId, id = randomUUID(), ...fields } = create.parse(input)
  if (queryOne("SELECT 1 FROM study_outline_nodes WHERE id=?", [id])) throw new StudyError("duplicate node", 409)
  importOutline(planId, subjectId, { mode: "merge", nodes: [{ ...fields, id }] })
  const created = lookup(planId, id)
  return { node: enrichNode(created, subjectMeta(subjectId)) }
}

export function importOutline(planId: string, subjectId: string, input: unknown, author?: string) {
  subject(planId, subjectId)
  const { mode, nodes, preserveProgress, activationState } = batch.parse(input)
  if (author && !preserveProgress) throw new StudyError("bot must preserve progress")
  const old = rows(subjectId)
  const previous = new Map(old.map(n => [n.id, n]))
  const result = new Map(mode === "merge" ? previous : [])
  const reserved = new Set<string>()
  for (const { id } of nodes) {
    if (!id) continue
    if (reserved.has(id) || (!previous.has(id) && queryOne("SELECT 1 FROM study_outline_nodes WHERE id=?", [id]))) {
      throw new StudyError("duplicate or conflicting id", 409)
    }
    reserved.add(id)
  }
  const matched = new Map<string, Node>()
  const now = new Date().toISOString()
  // Resolve roots before children. Only an identified parent can establish a child title's scope.
  const entries = nodes.map(n => ({
    ...n, parentId: n.parentId === undefined ? (n.id && previous.get(n.id)?.parentId) || null : n.parentId,
  }))
  for (const item of entries.sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId))) {
    const { parentId } = item
    let prior = item.id ? previous.get(item.id) : undefined
    const name = item.title ?? prior?.title
    if (!name) throw new StudyError("title required")
    const oldParent = parentId ? matched.get(parentId)?.id ?? (mode === "merge" ? parentId : undefined) : null
    if (!prior && oldParent !== undefined && (mode === "merge" ? !item.id : preserveProgress)) {
      const candidates = old.filter(n => n.parentId === oldParent && n.title === name && !reserved.has(n.id))
      if (candidates.length > 1 || (candidates.length && entries.some(other =>
        other !== item && other.parentId === parentId && other.title === name && (!other.id || !previous.has(other.id))))) {
        throw new StudyError("ambiguous title, provide stable ids", 409)
      }
      prior = candidates[0]
    }
    const id = item.id ?? prior?.id ?? randomUUID()
    if (prior) matched.set(id, prior)
    const checks = mode === "merge" || preserveProgress ? prior : undefined
    const node: Node = {
      id, subjectId, parentId, title: name, sortOrder: item.sortOrder ?? prior?.sortOrder ?? result.size,
      notes: item.notes === undefined ? prior?.notes ?? null : item.notes,
      lectureDone: item.lectureDone ?? checks?.lectureDone ?? false,
      practiceDone: item.practiceDone ?? checks?.practiceDone ?? false,
      reviewDone: item.reviewDone ?? checks?.reviewDone ?? false,
      needsReview: item.needsReview ?? checks?.needsReview ?? false,
      source: author ? "bot" : "user", sourceAuthor: author ?? null, createdAt: prior?.createdAt ?? now, updatedAt: now,
    }
    if (preserveProgress && prior) {
      node.lectureDone ||= prior.lectureDone
      node.practiceDone ||= prior.practiceDone
      node.reviewDone ||= prior.reviewDone
      node.needsReview ||= prior.needsReview
    }
    result.set(id, node)
  }
  if (result.size > 200) throw new StudyError("outline exceeds 200 nodes")
  for (const n of result.values()) {
    if (n.parentId && result.get(n.parentId)?.parentId !== null) throw new StudyError("invalid outline parent")
  }
  for (const n of result.values()) if (n !== previous.get(n.id)) store(n)
  const replacements = new Map([...matched].map(([id, n]) => [n.id, id]))
  for (const n of old) if (!result.has(n.id)) detach(n.id, replacements.get(n.id) ?? null)
  if (activationState) run("UPDATE study_subjects SET activation_state=?,updated_at=? WHERE id=?", [activationState, now, subjectId])
  return { subjectId, updated: true }
}
