import { NextRequest, NextResponse } from "next/server"
import {
  BlogPublishingError,
  changeBlogSourceStatus,
  getBlogSourcePost,
  updateBlogSourcePost,
} from "@/server/blogPublishing.js"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function GET(request: NextRequest, context: RouteContext) {
  const blocked = localRequestError(request, false)
  if (blocked) return blocked
  try {
    const { id } = await context.params
    return NextResponse.json({ post: await getBlogSourcePost(id) })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const blocked = localRequestError(request, true)
  if (blocked) return blocked
  try {
    const { id } = await context.params
    const input = await readJson(request)
    return NextResponse.json({ post: await updateBlogSourcePost(id, input) })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const blocked = localRequestError(request, true)
  if (blocked) return blocked
  try {
    const { id } = await context.params
    const input = await readJson(request)
    if (input.status !== "published" && input.status !== "draft" && input.status !== "archived") {
      throw new BlogPublishingError("文章状态无效。")
    }
    return NextResponse.json({ post: await changeBlogSourceStatus(id, input.status, input.revision) })
  } catch (error) {
    return errorResponse(error)
  }
}

async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase()
  const contentLength = Number(request.headers.get("content-length") ?? 0)
  if (contentType !== "application/json") throw new BlogPublishingError("请求必须使用 JSON 格式。", 415)
  if (contentLength > 1_100_000) throw new BlogPublishingError("请求内容过大。", 413)
  let text: string
  try { text = await request.text() } catch { throw new BlogPublishingError("请求内容无法读取。", 400) }
  if (Buffer.byteLength(text, "utf8") > 1_100_000) throw new BlogPublishingError("请求内容过大。", 413)
  let value: unknown
  try { value = JSON.parse(text) } catch { throw new BlogPublishingError("请求内容不是有效 JSON。", 400) }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BlogPublishingError("请求内容格式无效。", 400)
  return value as Record<string, unknown>
}

function localRequestError(request: NextRequest, mutation: boolean) {
  const host = request.headers.get("host")?.toLowerCase() ?? ""
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)) {
    return NextResponse.json({ error: "博客本机管理接口仅允许 loopback 访问。" }, { status: 403 })
  }
  const fetchSite = request.headers.get("sec-fetch-site")
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return NextResponse.json({ error: "跨站请求已拒绝。" }, { status: 403 })
  }
  const fetchMode = request.headers.get("sec-fetch-mode")
  if (fetchMode && !["cors", "same-origin"].includes(fetchMode)) {
    return NextResponse.json({ error: "非页面 API 请求已拒绝。" }, { status: 403 })
  }
  const origin = request.headers.get("origin")
  if (mutation && !origin) return NextResponse.json({ error: "缺少同源校验信息。" }, { status: 403 })
  if (origin) {
    try {
      const parsed = new URL(origin)
      if (!parsed.host || !["http:", "https:"].includes(parsed.protocol) || parsed.host.toLowerCase() !== host) {
        return NextResponse.json({ error: "跨源请求已拒绝。" }, { status: 403 })
      }
    } catch {
      return NextResponse.json({ error: "请求来源无效。" }, { status: 403 })
    }
  }
  return null
}

function errorResponse(error: unknown) {
  if (error instanceof BlogPublishingError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error("Local blog publishing request failed")
  return NextResponse.json({ error: "博客操作失败，请检查本机 Vault 与文件权限。" }, { status: 500 })
}
