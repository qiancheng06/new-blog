package site.knotcloud.persona.video

import java.net.URI

internal data class VideoLink(val platform: String, val url: String, val key: String, val label: String)

private val webScheme = Regex("""https?://""", RegexOption.IGNORE_CASE)
private val bilibiliPath = Regex("""/video/(BV[A-Za-z0-9]{10})/?""")
private val douyinPath = Regex("""/video/([1-9][0-9]{0,19})/?""")
private val douyinModalPath = Regex("""/(?:jingxuan|discover|user/[A-Za-z0-9_-]{1,128})/?""")
private val shortPath = Regex("""/([A-Za-z0-9_-]{1,64})/?""")
private val positiveNumber = Regex("[1-9][0-9]{0,19}")

// Only the reconstructed URL may be saved or opened. Never follow a share redirect.
internal fun parseVideoLink(text: String): VideoLink? {
  if (text.length !in 1..8192) return null
  val start = webScheme.findAll(text).singleOrNull()?.range?.first ?: return null
  val before = text.getOrNull(start - 1)
  if (before != null && !before.isWhitespace() && before !in """【】「」『』《》“”‘’（），。！？：、；[("<""") return null
  val token = text.substring(start).takeWhile { !it.isWhitespace() && it !in """】」』》”’），。！？：、；]">""" }
    .trimEnd('.', ',', '!', ';', ')', '\'')
  if (token.length > 2048 || token.any { it !in '!'..'~' }) return null
  val uri = runCatching { URI(token) }.getOrNull() ?: return null
  if (!uri.scheme.equals("https", ignoreCase = true)) return null
  val host = uri.rawAuthority?.lowercase() ?: return null
  val path = uri.rawPath ?: return null
  val params = mutableMapOf<String, String>()
  for (field in uri.rawQuery.orEmpty().split('&')) {
    val name = field.substringBefore('=')
    if ('%' in name) return null
    if (name != "p" && name != "modal_id") continue
    val value = field.substringAfter('=', "")
    if (!positiveNumber.matches(value) || params.put(name, value) != null) return null
  }

  return when (host) {
    "www.bilibili.com", "m.bilibili.com", "bilibili.com", "b23.tv" -> {
      val part = (params["p"] ?: "1").toIntOrNull() ?: return null
      val suffix = if (part == 1) "" else "?p=$part"
      val partLabel = if (part == 1) "" else " · P$part"
      if (host == "b23.tv") {
        val code = shortPath.matchEntire(path)?.groupValues?.get(1) ?: return null
        val url = "https://b23.tv/$code$suffix"
        VideoLink("bilibili", url, "short:$url", "B站 · $code$partLabel")
      } else {
        val id = bilibiliPath.matchEntire(path)?.groupValues?.get(1) ?: return null
        VideoLink("bilibili", "https://www.bilibili.com/video/$id$suffix", "bilibili:$id:p$part", "B站 · $id$partLabel")
      }
    }
    "v.douyin.com" -> {
      val code = shortPath.matchEntire(path)?.groupValues?.get(1) ?: return null
      val url = "https://v.douyin.com/$code"
      VideoLink("douyin", url, "short:$url", "抖音 · $code")
    }
    "www.douyin.com", "m.douyin.com", "douyin.com", "www.iesdouyin.com" -> {
      val modal = params["modal_id"]
      val id = when {
        host == "www.iesdouyin.com" && path.startsWith("/share/") ->
          douyinPath.matchEntire(path.removePrefix("/share"))?.groupValues?.get(1)
        host == "www.iesdouyin.com" -> null
        path == "/" || douyinModalPath.matches(path) -> modal
        else -> douyinPath.matchEntire(path)?.groupValues?.get(1)
      } ?: return null
      if (modal != null && modal != id) return null
      VideoLink("douyin", "https://www.douyin.com/video/$id", "douyin:$id", "抖音 · $id")
    }
    else -> null
  }
}
