import { randomUUID } from "node:crypto"
import { z } from "zod"
import { insertEvent } from "../domain/event/store.js"
import { isReviewableText, unsafeDisplayText } from "../domain/event/visibility.js"
import { query, queryOne, run, withImmediateTransaction } from "../infra/db/pool.js"

const editable = {
  title: z.string().trim().min(1).max(200).refine(s => !/https?:|[\x00-\x1f]/i.test(s)),
  purpose: z.enum(["study", "leisure"]),
  remindAt: z.iso.datetime().nullable().transform(value => value && new Date(value).toISOString()),
}
const draft = z.strictObject({ ...editable, platform: z.enum(["bilibili", "douyin"]), url: z.string().max(2048) })
const change = z.strictObject({ ...editable, status: z.enum(["pending", "done"]) }).partial()
  .extend({ revision: z.number().int().positive() }).refine(value => Object.keys(value).length > 1)

export class VideoError extends Error {
  constructor(readonly status = 400) {
    super(status === 409 ? "video_version_conflict" : status === 404 ? "video_not_found" : "invalid_video")
  }
}

export function identifyVideo({ platform, url }: Pick<VideoItem, "platform" | "url">) {
  // Validate the authority and raw path before URL normalization can resolve dot segments.
  const parts = /^https:\/\/([a-z0-9.]+)(\/[^?#\s\\]*)(?:\?([^#]*))?(?:#.*)?$/i.exec(url)
  if (!parts) throw new VideoError()
  const host = parts[1].toLowerCase()
  const path = parts[2].replace(/\/$/, "")
  if (host === (platform === "bilibili" ? "b23.tv" : "v.douyin.com") && /^\/[a-zA-Z0-9_-]{1,80}$/.test(path)) {
    const canonical = "https://" + host + path
    return { url: canonical, videoKey: "short:" + canonical }
  }
  const base = "https://" + host + path
  if (platform === "douyin" && host === "www.douyin.com" && /^\/video\/[1-9]\d{0,19}$/.test(path)) {
    return { url: base, videoKey: "douyin:" + path.slice(7) }
  }
  const bv = /^\/video\/(BV[a-zA-Z0-9]{10})$/.exec(path)?.[1]
  if (platform !== "bilibili" || host !== "www.bilibili.com" || !bv) throw new VideoError()
  const params = new URLSearchParams(parts[3])
  const keep = new URLSearchParams()
  for (const key of ["p", "t"]) {
    const values = params.getAll(key)
    if (!values.length) continue
    if (values.length !== 1 || !/^[1-9]\d{0,8}$/.test(values[0])) throw new VideoError()
    if (key !== "p" || values[0] !== "1") keep.set(key, values[0])
  }
  return { url: base + (keep.size ? "?" + keep : ""), videoKey: "bilibili:" + bv + ":p" + (keep.get("p") ?? "1") }
}

export type VideoItem = z.infer<typeof draft> & {
  id: string; videoKey: string; revision: number; status: "pending" | "done"; completedAt: string | null
}
const select = `SELECT id, video_key AS videoKey, platform, url, title, purpose, remind_at AS remindAt,
  completed_at AS completedAt, CASE WHEN completed_at IS NULL THEN 'pending' ELSE 'done' END AS status,
  revision FROM life_videos`

export function listVideos() {
  return query<VideoItem>(select + " ORDER BY rowid DESC")
}

// Keep titles, URLs, and viewing preferences out of feeds, recall, and daily notes.
function audit(id: string, revision: number) {
  return insertEvent({ source: "web", type: revision === 1 ? "video_saved" : "video_updated",
    payload: { id, revision }, timestamp: new Date().toISOString(),
    metadata: { purpose: "life_video", visibility: "private" } }).id
}

function validateTitle(title: string, videoKey: string) {
  // The default Douyin label contains the canonical public video ID, often 19 digits.
  if (videoKey.startsWith("douyin:") && title === "抖音 · " + videoKey.slice(7)) return
  if (!isReviewableText(title)) throw new VideoError()
}

export function saveVideo(input: unknown) {
  const parsed = draft.safeParse(input)
  if (!parsed.success) throw new VideoError()
  const { platform, title, purpose, remindAt } = parsed.data
  const { url, videoKey } = identifyVideo(parsed.data)
  if (unsafeDisplayText(url)) throw new VideoError()
  validateTitle(title, videoKey)
  return withImmediateTransaction(() => {
    const existing = queryOne<VideoItem>(select + " WHERE video_key = ?", [videoKey])
    if (existing) return { item: existing, created: false }
    const id = randomUUID()
    run(`INSERT INTO life_videos (id, video_key, platform, url, title, purpose, remind_at, event_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [id, videoKey, platform, url, title, purpose, remindAt, audit(id, 1)])
    return { item: queryOne<VideoItem>(select + " WHERE id = ?", [id])!, created: true }
  })
}

export function updateVideo(id: string, input: unknown) {
  const parsed = change.safeParse(input)
  if (!parsed.success) throw new VideoError()
  const patch = parsed.data
  return withImmediateTransaction(() => {
    const item = queryOne<VideoItem>(select + " WHERE id = ?", [id])
    if (!item) throw new VideoError(404)
    if (patch.revision !== item.revision) throw new VideoError(409)
    const next = { ...item, ...patch }
    validateTitle(next.title, item.videoKey)
    const reschedule = next.remindAt !== item.remindAt || next.status !== item.status
    if (!reschedule && next.title === item.title && next.purpose === item.purpose) return item
    const completedAt = next.status === "done" ? item.completedAt ?? new Date().toISOString() : null
    run(`UPDATE life_videos SET title=?, purpose=?, remind_at=?, completed_at=?, revision=revision+1,
      reminder_revision=reminder_revision+?, event_id=? WHERE id=?`,
      [next.title, next.purpose, next.remindAt, completedAt, Number(reschedule), audit(id, item.revision + 1), id])
    return queryOne<VideoItem>(select + " WHERE id = ?", [id])!
  })
}
