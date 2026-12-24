package site.knotcloud.persona.data

import kotlinx.serialization.Serializable
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@Serializable data class MaimemoResponse(
  val configured: Boolean, val status: String, val progress: MaimemoProgress? = null,
  val stale: Boolean = false, val fetchedAt: String? = null,
)

@Serializable data class MaimemoProgress(
  val finished: Int, val total: Int, val completionPercent: Int, val studyMinutes: Int,
)

internal data class MaimemoDisplay(val text: String, val retry: Boolean = false)

internal fun progressFailure(status: String) = MaimemoDisplay(when (status) {
  "rate_limited" -> "墨墨请求频繁，请稍后重试"
  "unauthorized" -> "墨墨授权失效"
  else -> "墨墨进度暂不可用"
}, retry = true)

internal fun MaimemoResponse.display(zone: ZoneId = ZoneId.systemDefault()): MaimemoDisplay {
  if (!configured || status == "unconfigured") return MaimemoDisplay("墨墨未配置")
  val p = progress ?: return progressFailure(status)
  val summary = "墨墨 · ${p.finished}/${p.total} 词 · ${p.completionPercent}% · 已学 ${p.studyMinutes} 分钟"
  if (!stale && status == "ok") return MaimemoDisplay(summary)
  val time = runCatching {
    Instant.parse(fetchedAt).atZone(zone).format(DateTimeFormatter.ofPattern("MM-dd HH:mm"))
  }.getOrNull()
  return MaimemoDisplay("$summary · 缓存" + (time?.let { " $it" } ?: ""), retry = true)
}
