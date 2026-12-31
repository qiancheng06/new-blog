import { getPersonaJson, patchPersonaJson, postPersonaJson } from "../../shared/api/personaApi"
import { desktopOpenVideoUrl } from "../../shared/desktop/desktopBridge"
import type { VideoApi, VideoDraft, VideoItem, VideoPatch } from "./videos"

const path = "/api/mobile/v1/life/videos"

export const videoApi: VideoApi = {
  async list() {
    return (await getPersonaJson<{ items: VideoItem[] }>(path)).items
  },
  async save({ platform, url, title, purpose, remindAt }: VideoDraft) {
    return postPersonaJson<{ item: VideoItem; created: boolean }>(path,
      { platform, url, title, purpose, remindAt })
  },
  async update(id: string, revision: number, patch: VideoPatch) {
    const { item } = await patchPersonaJson<{ item: VideoItem }>(path + "/" + encodeURIComponent(id),
      { ...patch, revision })
    return item
  },
  openExternal: desktopOpenVideoUrl,
}
