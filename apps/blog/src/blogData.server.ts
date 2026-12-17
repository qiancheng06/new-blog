import { existsSync } from "fs"
import { readFile } from "fs/promises"
import { join } from "path"

export interface BlogPostMeta {
  slug: string
  title: string
  date: string
  tags: string[]
}

export interface BlogPost extends BlogPostMeta {
  markdown: string
}

export type BlogManifestResult =
  | { status: "ready"; posts: BlogPostMeta[] }
  | { status: "missing" }
  | { status: "invalid" }
  | { status: "unreadable" }

export type BlogTagIndexResult =
  | { status: "ready"; tags: Array<{ name: string; posts: BlogPostMeta[] }>; postCount: number }
  | { status: "missing" | "invalid" | "unreadable" }

function dataRoot(): string {
  const candidates = [
    join(process.cwd(), "apps", "workspace", "public", "data"),
    join(process.cwd(), "..", "workspace", "public", "data"),
    join(process.cwd(), "public", "data"),
  ]
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]
}

export async function getBlogManifest(): Promise<BlogManifestResult> {
  let text: string
  try {
    text = await readFile(join(dataRoot(), "blog-posts.json"), "utf8")
  } catch (error) {
    return isMissingFile(error) ? { status: "missing" } : { status: "unreadable" }
  }

  return parseBlogManifest(text)
}

export function parseBlogManifest(text: string): BlogManifestResult {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { status: "invalid" }
  }

  if (!Array.isArray(value) || !value.every(isBlogPostMeta)) return { status: "invalid" }
  return { status: "ready", posts: value }
}

export async function getBlogPost(slug: string): Promise<BlogPost | null> {
  const manifest = await getBlogManifest()
  if (manifest.status !== "ready") return null

  const meta = manifest.posts.find((post) => post.slug === slug)
  if (!meta) return null

  try {
    const markdown = await readFile(join(dataRoot(), "blog", `${meta.slug}.md`), "utf8")
    return { ...meta, markdown }
  } catch (error) {
    if (isMissingFile(error)) return null
    throw new Error(`文章读取失败：${meta.title}`, { cause: error })
  }
}

export async function getBlogTags(): Promise<BlogTagIndexResult> {
  const manifest = await getBlogManifest()
  if (manifest.status !== "ready") return manifest

  const tagMap = new Map<string, BlogPostMeta[]>()
  for (const post of manifest.posts) {
    for (const tag of post.tags) tagMap.set(tag, [...(tagMap.get(tag) ?? []), post])
  }
  return {
    status: "ready",
    postCount: manifest.posts.length,
    tags: [...tagMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "zh-CN"))
      .map(([name, posts]) => ({ name, posts })),
  }
}

function isBlogPostMeta(value: unknown): value is BlogPostMeta {
  if (!value || typeof value !== "object") return false
  const post = value as Partial<BlogPostMeta>
  return typeof post.slug === "string"
    && post.slug.length > 0
    && typeof post.title === "string"
    && typeof post.date === "string"
    && Array.isArray(post.tags)
    && post.tags.every((tag) => typeof tag === "string")
}

function isMissingFile(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT")
}
