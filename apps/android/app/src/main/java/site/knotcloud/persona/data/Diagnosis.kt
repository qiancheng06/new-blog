package site.knotcloud.persona.data

import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.serialization.Serializable
import retrofit2.HttpException

@Serializable data class Diagnosis(
  val status: String, val configured: Boolean? = null, val partial: Boolean = false,
  val stale: Boolean = false, val asOf: String? = null, val errorMessage: String? = null,
  val summary: WordSummary? = null, val batches: List<WordBatch?>? = null,
  val forecast: Forecast? = null, val cognateClusters: List<List<String>>? = null,
  val recommendations: List<Advice>? = null,
  val lexiconBreakdown: LexiconBreakdown? = null,
) {
  val weakSummary: String? get() {
    val rows = batches?.takeIf { it.isNotEmpty() } ?: return null
    val vague = rows.sumOf { it?.vague ?: return null }
    val forgotten = rows.sumOf { it?.forget ?: return null }
    return "各批次合计 · 模糊 $vague 词 · 忘记 $forgotten 词"
  }
  val unconfigured get() = configured == false || status == "unconfigured"
  val historical get() = stale || status !in listOf("ok", "partial")
  val notice get() = when {
    unconfigured -> "尚未配置墨墨凭据"
    status == "unauthorized" -> "墨墨授权失效，请检查配置"
    status == "rate_limited" -> "墨墨请求频繁，请稍后刷新"
    status == "stale" -> "诊断已过期"
    historical && status != "ok" -> errorMessage ?: "诊断暂不可用"
    partial || status == "partial" -> "仅有部分数据，请谨慎控速"
    else -> null
  }
  val risk get() = when {
    unconfigured || historical -> null
    forecast?.riskLevel == "avalanche_risk" -> "雪崩红线"
    forecast?.riskLevel == "watch" || partial || status == "partial" -> "控速警戒"
    forecast?.riskLevel == "safe" -> "安全"
    else -> null
  }
}

@Serializable data class WordSummary(
  val trueNewCount: Int? = null, val total: Int? = null,
  val knownRate: Double? = null, val trueNewDensity: Double? = null,
)
@Serializable data class WordBatch(val trueNewDensity: Double? = null, val vague: Int? = null, val forget: Int? = null)
@Serializable data class Forecast(val riskLevel: String? = null, val next3Days: List<Due?>? = null)
@Serializable data class Due(val date: String? = null, val due: Int? = null)
@Serializable data class Advice(val title: String? = null, val detail: String? = null)

internal suspend fun StudyApi.fetchDiagnosis(force: Boolean, discard: () -> Unit): Diagnosis? {
  var retry = true
  while (true) {
    try {
      return diagnosis(if (force && retry) 1 else null)
    } catch (error: Exception) {
      currentCoroutineContext().ensureActive()
      val code = (error as? HttpException)?.code()
      if (code == 404) return null
      if (error is HttpException && code == 409 && error.apiErrorCode() == "configuration_changed") {
        discard()
        if (retry) {
          retry = false
          continue
        }
      }
      return Diagnosis(if (code == 429) "rate_limited" else "error", errorMessage = error.apiMessage())
    }
  }
}
