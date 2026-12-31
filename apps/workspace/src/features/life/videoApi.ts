import { getPersonaJson, patchPersonaJson, postPersonaJson } from "../../shared/api/personaApi"
import { desktopOpenVideoUrl } from "../../shared/desktop/desktopBridge"
import { notifyRemindersChanged } from "../reminders/remindersApi"

type VideoDraft = {
  platform: "bilibili" | "douyin"
  url: string
  title: string
  purpose: "study" | "leisure"
  remindAt: string | null
}
type VideoItem = VideoDraft & {
  id: string
  videoKey: string
  revision: number
  status: "pending" | "done"
  completedAt: string | null
}
type VideoPatch = Partial<Pick<VideoItem, "title" | "purpose" | "remindAt" | "status">>

const path = "/api/mobile/v1/life/videos"

export const videoApi = {
  async list() {
    return (await getPersonaJson<{ items: VideoItem[] }>(path)).items
  },
  async save({ platform, url, title, purpose, remindAt }: VideoDraft) {
    const result = await postPersonaJson<{ item: VideoItem; created: boolean }>(path,
      { platform, url, title, purpose, remindAt })
    if (result.created) notifyRemindersChanged()
    return result
  },
  async update(id: string, revision: number, patch: VideoPatch) {
    const { item } = await patchPersonaJson<{ item: VideoItem }>(path + "/" + encodeURIComponent(id),
      { ...patch, revision })
    notifyRemindersChanged()
    return item
  },
  openExternal: desktopOpenVideoUrl,
}
