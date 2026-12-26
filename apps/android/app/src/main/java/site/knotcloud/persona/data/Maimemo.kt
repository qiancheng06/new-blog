package site.knotcloud.persona.data

import kotlinx.serialization.Serializable
import java.time.Instant
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZonedDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

// A cold overview has no progress fields. Only the dedicated GET supplies the progress row.
@Serializable data class OverviewMaimemo(val carryover: WordCarryover? = null)
@Serializable data class WordCarryover(val yesterdayRemaining: Int = 0) {
  val hint get() = if (yesterdayRemaining > 0) "昨日余 $yesterdayRemaining 词可弹性补学" else null
}

internal fun ZonedDateTime.wordDay(): LocalDate = minusHours(3).toLocalDate()

internal fun referenceRhythm(day: LocalDate) = buildList {
  if (day.dayOfWeek == DayOfWeek.SUNDAY) {
    add("周日纯复习 · 3 段共 95 分钟")
  } else {
    add("周一至周六 · 5 段共 185 分钟")
    add("10:00–10:30 · 高中基础词新学 45 词 · 30 分")
    add("14:30–15:30 · 考研核心词新学 60–80 词 · 60 分")
  }
  add("19:30–20:00 · 高中基础词复习，上限 150 词 · 25 分")
  add("21:30–22:30 · 核心词复习，上限 250 词，遮中文快刷 · 60 分")
  add("次日 00:30–00:40 · 全天错词快刷 · 10 分")
}

@Serializable data class MaimemoResponse(
  val configured: Boolean, val status: String, val progress: MaimemoProgress? = null,
  val stale: Boolean = false, val fetchedAt: String? = null,
  val carryover: WordCarryover? = null,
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
  val label = if (status == "stale" || stale) "过期缓存（可能非今日）" else "缓存"
  return MaimemoDisplay("$summary · $label" + (time?.let { " $it" } ?: ""), retry = true)
}
