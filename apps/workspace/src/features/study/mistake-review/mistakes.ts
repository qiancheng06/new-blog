import * as z from "zod/mini"
import type { DesktopSessionStatus } from "@/shared/desktop/desktopBridge"
import type { StudySubject } from "../studyApi"

type Subject = Pick<StudySubject, "planId" | "id">

// Each single-user workspace creates its own study plan UUID. Desktop pairings
// additionally isolate local notes when the same app connects to another device session.
export function mistakeKey(
  subject: Subject | null,
  { isDesktop, session }: { isDesktop: boolean; session: Pick<DesktopSessionStatus, "paired" | "deviceId"> | null },
) {
  if (!subject?.id?.trim() || !subject.planId?.trim()) return null
  if (isDesktop && (!session?.paired || !session.deviceId?.trim())) return null
  return "persona.study.mistakes.v1:" + JSON.stringify([isDesktop ? session?.deviceId : null, subject.planId, subject.id])
}

const text = z.string().check(z.regex(/\S/))
const day = z.iso.date()
const mistake = z.strictObject({
  id: text,
  question: text,
  correction: text,
  nodeId: z.nullable(text),
  reviewDate: day,
  masteredOn: z.nullable(day),
})
const list = z.array(mistake)
export type Mistake = z.infer<typeof mistake>
export type ReviewFilter = "due" | "pending" | "mastered"

export function validDay(value: string) {
  return day.safeParse(value).success
}

export function matchesFilter(item: Mistake, filter: ReviewFilter, today: string) {
  if (item.masteredOn) return filter === "mastered"
  return filter === "pending" || (filter === "due" && item.reviewDate <= today)
}

type Store = Pick<Storage, "getItem" | "setItem">

export function readMistakes(store: Store, key: string): Mistake[] {
  const raw = store.getItem(key)
  if (raw === null) return []
  const items = list.parse(JSON.parse(raw))
  if (new Set(items.map(item => item.id)).size !== items.length) throw new Error("duplicate mistake id")
  return items
}

// Re-read under the panel's write lock. Never replace a changed/deleted record
// with a stale edit, or discard other records added while the editor was open.
export function writeMistake(store: Store, key: string, previous: Mistake | null, next: Mistake | null) {
  const items = readMistakes(store, key)
  const index = items.findIndex(item => item.id === (previous?.id ?? next?.id))
  if (JSON.stringify(items[index] ?? null) !== JSON.stringify(previous)) return null
  if (next) {
    const record = mistake.parse(next)
    if (index < 0) items.unshift(record)
    else items[index] = record
  } else if (index >= 0) {
    items.splice(index, 1)
  }
  store.setItem(key, JSON.stringify(items))
  return items
}
