import { article } from "./article.js"
import { fetchPage, publicNetwork, Unavailable, videoReason, type Network } from "./public-http.js"
import { subtitles } from "./subtitles.js"

type Source = { title?: string; content: string; reason?: string }

/** Call only for a user-authorized public extraction. Saving a link must not invoke this. */
export async function extractPublicSource(url: string, network: Network = publicNetwork, timeoutMs = 8000): Promise<Source> {
  const signal = AbortSignal.timeout(timeoutMs)
  try {
    const source = await fetchPage(url, network, signal)
    const { text, mime } = source
    const page = mime === "text/html" ? article(text, source.video) : undefined
    const result: Source = page?.title ? { title: page.title, content: "" } : { content: "" }
    if (mime === "text/vtt" || page?.video || source.video) {
      const file = page?.track ? await fetchPage(page.track, network, signal, source.url) : source
      if (file.mime === "text/vtt") result.content = subtitles(file.text)
      if (!result.content) result.reason = videoReason
    } else {
      result.content = page?.content ?? text.trim()
      if (!result.content) result.reason = "未找到可读取的文章正文，请手动补充。"
    }
    return result
  } catch (error) {
    const reason = signal.aborted ? "提取超时，请稍后重试或手动补充正文。"
      : error instanceof Unavailable ? error.message : "无法读取公开网页，请检查链接或手动补充正文。"
    return { content: "", reason }
  }
}
