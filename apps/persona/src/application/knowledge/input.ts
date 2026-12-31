import { z } from "zod"
import { unsafeDisplayText } from "../../domain/event/visibility.js"
import { queryOne } from "../../infra/db/pool.js"
import { identifyVideo } from "../life-videos.js"

export class KnowledgeError extends Error {
  constructor(readonly status = 400) {
    super(status === 409 ? "knowledge_version_conflict" : status === 404 ? "knowledge_not_found"
      : status === 401 ? "valid mobile bearer token is required" : status === 503 ? "knowledge_unavailable" : "invalid_knowledge")
  }
}

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new KnowledgeError()
  return result.data
}

export function safeText(value: string) {
  return !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value) &&
    !unsafeDisplayText(value) && !/\b(?:cookie|session(?:id)?|access[_-]?key)\s*[:=]\s*\S/i.test(value)
}

const line = (max: number) => z.string().trim().min(1).max(max).refine(s => !/[\r\n]/.test(s) && safeText(s))
export const title = line(200)
export const content = z.string().max(100_000).trim().refine(safeText)
export const tags = z.array(line(40)).max(20).transform(values => [...new Set(values)])
export const category = z.object({ name: line(80), parentId: z.uuid().nullable() })
export const revision = z.number().int().positive()
const fields = z.object({
  title, content, tags, note: z.string().max(10_000).trim().refine(safeText),
  categoryId: z.uuid().nullable(), extract: z.boolean(),
}).partial()
export const draft = fields.extend({ url: z.string().max(2048).optional(), videoId: z.uuid().optional() })
export const patch = fields.extend({ revision }).refine(p => Object.keys(p).length > 1)
export const question = z.object({ question: z.string().trim().min(1).max(512).refine(safeText) })
export const search = line(200)
export const tag = line(40)

const sensitiveParam = /(?:token|secret|passw(?:or)?d|session|cookie|signature|credential|authorization|api[-_]?key|access[-_]?key|^(?:auth|key|sig|jwt|ticket|code|sid))$/i
const tracking = /^(?:utm_.+|fbclid|gclid|msclkid|spm|spm_id_from)$/i

// Accept the same mobile/share aliases as the life client, then use the
// existing server validator and identity (including p, independent of t).
function videoSource(url: URL, raw: string) {
  const { hostname, pathname, searchParams } = url
  const bili = ["www.bilibili.com", "bilibili.com", "m.bilibili.com"].includes(hostname)
  const douyin = ["www.douyin.com", "douyin.com", "m.douyin.com", "www.iesdouyin.com"].includes(hostname)
  const short = hostname === "b23.tv" || hostname === "v.douyin.com"
  const modal = searchParams.getAll("modal_id")
  const popup = douyin && hostname !== "www.iesdouyin.com" && modal.length > 0 &&
    /^\/(?:discover|jingxuan|user\/[a-zA-Z0-9_-]+)?\/?$/.test(pathname)
  if (!short && !(bili && /^\/video(?:\/|$)/i.test(pathname)) &&
      !(douyin && /^\/(?:share\/)?video(?:\/|$)/i.test(pathname)) && !popup) return
  if (!/^https:\/\/[a-z0-9.]+\//i.test(raw)) throw new KnowledgeError()
  const platform = bili || hostname === "b23.tv" ? "bilibili" : "douyin"
  if (bili) {
    url.hostname = "www.bilibili.com"
    for (const name of ["p", "t"]) {
      const values = searchParams.getAll(name)
      if (!values.length) continue
      if (values.length !== 1 || !/^\d{1,9}$/.test(values[0])) throw new KnowledgeError()
      const number = Number(values[0])
      if (!number && name === "t") searchParams.delete(name)
      else searchParams.set(name, String(number))
    }
  } else if (douyin) {
    url.hostname = "www.douyin.com"
    if (popup && (modal.length !== 1 || !/^[1-9]\d{0,19}$/.test(modal[0]))) throw new KnowledgeError()
    url.pathname = popup ? "/video/" + modal[0] : pathname.replace(/^\/share\//, "/")
  }
  const video = identifyVideo({ platform, url: url.href })
  return { source: platform, key: video.videoKey, url: video.url } as const
}

function sourceFor(raw: string) {
  // Inspect before URL normalizes whitespace, dot segments, credentials or numeric hosts.
  const parts = /^https?:\/\/([a-z0-9.-]+)(?::(80|443))?([/?#].*)?$/i.exec(raw)
  if (!parts || /[\s\\<>"\x00-\x1f\x7f]/.test(raw) || /%(?![a-f0-9]{2})/i.test(raw)) throw new KnowledgeError()
  let url: URL
  let decoded: string
  try {
    url = new URL(raw)
    decoded = decodeURIComponent(raw)
  } catch { throw new KnowledgeError() }
  const host = url.hostname
  if (host !== parts[1].toLowerCase() || url.port || host.length > 253 ||
      !/^[a-z][a-z0-9-]+$/i.test(host.split(".").at(-1)!) || !host.includes(".") ||
      host.split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) ||
      /\.(?:localhost|local|internal|home|lan|onion|arpa|corp)$/i.test(host) ||
      !safeText(raw) || !safeText(decoded) || /[\x00-\x1f\\]|%[0-9a-f]{2}|\/\.{1,2}(?:\/|[?#]|$)/i.test(decoded) ||
      /[?&#](?:[^?&#=]*(?:token|secret|password|signature|credential)|auth|sid|sig|key|code|ticket|jwt)=/i.test(decoded)) {
    throw new KnowledgeError()
  }
  for (const name of url.searchParams.keys()) {
    if (sensitiveParam.test(name.trim())) throw new KnowledgeError()
  }
  const video = videoSource(url, raw)
  if (video) return video
  // Keep meaningful and repeated article parameters. Sorting only the identity preserves the shared link.
  if (!/^#!?\//.test(url.hash)) url.hash = ""
  for (const name of [...url.searchParams.keys()]) if (tracking.test(name)) url.searchParams.delete(name)
  const link = url.href
  if (link.length > 2048 || !safeText(link)) throw new KnowledgeError()
  url.searchParams.sort()
  return { source: "web", key: "web:" + url.href, url: link } as const
}

export function resolveSource(input: z.infer<typeof draft>) {
  const video = input.videoId && queryOne<{url: string; title: string; video_key: string}>(
    "SELECT url, title, video_key FROM life_videos WHERE id=?", [input.videoId])
  if (input.videoId && !video) throw new KnowledgeError(404)
  if (!input.url && !video) throw new KnowledgeError()
  const source = sourceFor(input.url ?? (video ? video.url : ""))
  if (video && video.video_key !== source.key) throw new KnowledgeError()
  return { ...source, videoTitle: video ? video.title : undefined }
}
