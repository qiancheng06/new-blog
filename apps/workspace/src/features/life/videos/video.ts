import { parseVideoUrl, type VideoLink } from "./videoLink"

export interface VideoDraft {
  platform: VideoLink["platform"]
  url: string
  title: string
  purpose: "study" | "leisure"
  remindAt: string | null
}

export interface VideoItem extends VideoDraft {
  id: string
  videoKey: string
  status: "pending" | "done"
  revision: number
  completedAt: string | null
}

export type VideoPatch = Partial<Pick<VideoItem, "title" | "purpose" | "remindAt" | "status">>

export interface VideoApi {
  list(): Promise<VideoItem[]>
  save(draft: VideoDraft): Promise<{ item: VideoItem; created: boolean }>
  update(id: string, revision: number, patch: VideoPatch): Promise<VideoItem>
  openExternal?(url: string): Promise<void>
}

// Revalidate even a previously saved URL before displaying or opening it.
export function savedLink(item: VideoItem): VideoLink | null {
  const link = parseVideoUrl(item.url)
  return link?.platform === item.platform && link.key === item.videoKey ? link : null
}

const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
})

export function shanghaiTime(value: string | number): string {
  return clock.format(new Date(value)).replace(" ", "T")
}

export function reminderIso(value: string): string | null {
  if (!value) return null
  const ms = Date.parse(value + ":00+08:00")
  if (!Number.isFinite(ms) || shanghaiTime(ms) !== value) throw new Error("无效的上海时间")
  return new Date(ms).toISOString()
}

export function reviewDate(completedAt: string): string {
  return shanghaiTime(Date.parse(completedAt) - 3 * 3600_000).slice(0, 10)
}

export function videosOn(items: VideoItem[], date: string, review: boolean) {
  if (review) {
    return items.filter(item => item.status === "done" && item.completedAt && reviewDate(item.completedAt) === date)
  }
  return items.filter(item => item.status === "pending" && (!date || (item.remindAt && shanghaiTime(item.remindAt).startsWith(date))))
    .sort((a, b) => (a.remindAt ?? "9999").localeCompare(b.remindAt ?? "9999"))
}
