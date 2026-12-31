import { desktopApiRequest, desktopOpenKnowledgeArticle, desktopOpenVideoUrl } from "../../shared/desktop/desktopBridge"
import { parseVideoShare, parseVideoUrl } from "../life/videos/videoLink"

export interface Card {
  id: string
  revision: number
  url: string
  videoId: string | null
  source: "bilibili" | "douyin" | "web"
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

export interface Category { id: string; name: string; parentId: string | null }
export interface Answer {
  answer: string
  sources: { id: string; title: string; url: string; quote: string }[]
}
export type Catalog = { items: Card[]; categories: Category[] }
export type Filters = { q?: string; tag?: string; categoryId?: string; date?: string }
export type Edits = Partial<Pick<Card, "title" | "content" | "note" | "tags" | "categoryId">> & { extract?: true }
export const platforms = { bilibili: "B站", douyin: "抖音", web: "网页" }

export class KnowledgeError extends Error {
  constructor(readonly status: number) {
    super(status === 404 || status === 405 || status === 501
      ? "服务尚未支持知识库，或资料已移除。请刷新或升级服务。"
      : status === 400 || status === 422 ? "请检查链接、内容长度或分类设置。"
      : status === 409 ? "内容已变化或名称重复，请核对后重试。"
      : "请求未完成，请重试或刷新核对。")
  }
}

export function failure(error: unknown) {
  return error instanceof KnowledgeError ? error.message : new KnowledgeError(0).message
}

async function request<T>(method: string, path: string, body?: unknown, query?: Filters & { revision?: string }): Promise<T> {
  const response = await desktopApiRequest({ method, path: "/api/mobile/v1/knowledge/" + path, body, query })
  if (!response || response.status < 200 || response.status >= 300) throw new KnowledgeError(response?.status ?? 0)
  if (response.status === 204) return undefined as T
  if (path.endsWith("/markdown")) {
    if (!/^text\/markdown(?:;|$)/i.test(response.contentType)) throw new KnowledgeError(0)
    return response.bodyText as T
  }
  return JSON.parse(response.bodyText)
}

function segment(id: string) {
  if (!/^[A-Za-z0-9_:-]+$/.test(id)) throw new KnowledgeError(0)
  return encodeURIComponent(id)
}

export const knowledge = {
  list: (query: Filters) => request<Catalog>("GET", "items", undefined, query),
  get: (id: string) => request<{ item: Card }>("GET", "items/" + segment(id)),
  save: (input: Edits & ({ url: string } | { videoId: string })) =>
    request<{ item: Card; created: boolean }>("POST", "items", input),
  edit: ({ id, revision }: Card, patch: Edits) =>
    request<{ item: Card }>("PATCH", "items/" + segment(id), { revision, ...patch }),
  remove: ({ id, revision }: Card) =>
    request<void>("DELETE", "items/" + segment(id), undefined, { revision: String(revision) }),
  markdown: (id: string) => request<string>("GET", "items/" + segment(id) + "/markdown"),
  category: (id: string, name: string, parentId: string | null) =>
    request<{ category: Category }>(id ? "PATCH" : "POST", id ? "categories/" + segment(id) : "categories", { name, parentId }),
  removeCategory: (id: string) => request<void>("DELETE", "categories/" + segment(id)),
  ask: (question: string) => request<Answer>("POST", "ask", { question }),
}

function article(raw: string) {
  if (!/^https:\/\/[a-z0-9.-]+(?:[/?#]|$)/i.test(raw) || /[\s\\"<>\u0000-\u001f\u007f]/.test(raw)) return null
  try {
    const url = new URL(raw)
    const host = url.hostname
    if (!host.includes(".") || /(?:^|\.)(?:localhost|local|internal|lan|home|bilibili\.com|b23\.tv|douyin\.com|iesdouyin\.com)$/.test(host)
      || /\.\d+$/.test(host) || host.split(".").some(label => !label || label.startsWith("-") || label.endsWith("-"))) return null
    return url.href
  } catch { return null }
}

export function sharedUrl(text: string) {
  return parseVideoShare(text)?.url ?? article(text.trim())
}

export async function openSource(item: Card) {
  if (item.source === "web" && article(item.url)) return desktopOpenKnowledgeArticle(item.id, item.url)
  const video = parseVideoUrl(item.url)
  if (!video || video.platform !== item.source || video.url !== item.url) throw new Error()
  return desktopOpenVideoUrl(video.url)
}

export function topics(categories: Category[]) {
  const byId = new Map(categories.map(category => [category.id, category]))
  return categories.map(category => {
    const parents = new Set<string>()
    const path = [category.name]
    let id = category.parentId
    while (id && !parents.has(id)) {
      const parent = byId.get(id)
      if (!parent) break
      parents.add(id)
      path.unshift(parent.name)
      id = parent.parentId
    }
    return { ...category, parents, path: path.join(" / ") }
  }).sort((a, b) => a.path.localeCompare(b.path, "zh"))
}
