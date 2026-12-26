package site.knotcloud.persona.data

import kotlinx.serialization.Serializable

@Serializable data class VocabPlan(val config: VocabConfig? = null, val todayPlan: VocabToday? = null)

internal val vocabPhases = mapOf(
  "1A_screening_and_start" to "1A",
  "1B_maintain_and_boost" to "1B",
  "custom" to "自定义",
)

@Serializable data class VocabConfig(
  val enabled: Boolean? = null, val phase: String? = null, val trueNewDailyCap: Int? = null,
) {
  fun change(selected: String?, input: String): VocabChange? {
    val next = selected?.takeIf { it != phase }
    if (next != null && next !in vocabPhases) return null
    val cap = input.toIntOrNull()
    if (input != trueNewDailyCap?.toString().orEmpty() && (cap == null || cap !in 20..200)) return null
    if (next == null && cap == trueNewDailyCap) return null
    return VocabChange(next, cap?.takeIf { it != trueNewDailyCap })
  }
}

// Omit unchanged fields. The server owns phase transitions and examTrackNewTarget.
@Serializable data class VocabChange(val phase: String? = null, val trueNewDailyCap: Int? = null) {
  init {
    require(phase != null || trueNewDailyCap != null)
    require(phase == null || phase in vocabPhases)
    require(trueNewDailyCap == null || trueNewDailyCap in 20..200)
  }
}

@Serializable data class VocabToday(
  val currentStudyDate: String? = null, val mode: String? = null, val headline: String? = null,
  val enabled: Boolean? = null, val phase: String? = null, val dataStatus: String? = null,
  val checkedInToday: Boolean? = null, val degraded: Boolean? = null,
  val autoCompletion: VocabCompletion? = null, val tracks: List<VocabTrack?>? = null,
  val riskBanner: VocabRisk? = null, val partial: Boolean? = null,
  val lexiconBreakdown: LexiconBreakdown? = null,
) {
  val warning: String? get() {
    val risk = riskBanner
    val message = (listOf(risk?.title, risk?.action) + risk?.reasons.orEmpty())
      .firstOrNull { !it.isNullOrBlank() }
    return when {
      message != null -> message.trim().replace(Regex("\\s+"), " ")
      degraded == true || partial == true || dataStatus == "partial" -> "数据不完整，仅供参考"
      risk != null -> "风险提示"
      else -> null
    }
  }

  // The server can prepend the same degradation notice to the daily advice.
  val advice: String? get() {
    val notice = warning ?: return headline
    return headline?.trim()?.removePrefix("墨墨数据暂处于降级状态，请刷新确认；")
      ?.takeUnless { it.isBlank() || it == notice }
  }

  fun modeLabel(config: VocabConfig? = null) = when {
    config?.enabled == false || enabled == false || dataStatus == "disabled" -> "已停用"
    mode == "normal_dual_track" -> "双轨推进"
    mode == "sunday_review_only" -> "周日纯复习"
    mode == "avalanche_protect" -> "雪崩保护"
    mode == "goal_completed" -> "今日已达标"
    mode == "unconfigured" -> "未配置"
    else -> "模式暂缺"
  }
}

@Serializable data class LexiconBreakdown(
  val highschool3500: LexiconStats? = null, val kaoyanCore: LexiconStats? = null,
  val extended: LexiconStats? = null,
) {
  val line: String? get() = listOfNotNull(
    highschool3500?.summary("高中"),
    kaoyanCore?.summary("考研核心"),
    extended?.todayTotal?.let { "拓展 $it" },
  ).takeIf { it.isNotEmpty() }?.joinToString(" · ", prefix = "词表分轨：")
}

@Serializable data class LexiconStats(
  val lexiconTotal: Int? = null, val cumulativeMastered: Int? = null,
  val todayTotal: Int? = null, val todayFinished: Int? = null,
  val todayKnown: Int? = null, val todayTrueNew: Int? = null,
) {
  internal fun summary(name: String): String? {
    val progress = when {
      cumulativeMastered != null && lexiconTotal != null -> "$cumulativeMastered/$lexiconTotal"
      cumulativeMastered != null -> "已掌握 $cumulativeMastered"
      lexiconTotal != null -> "共 $lexiconTotal"
      else -> return todayTotal?.let { "$name 今日 $it" }
    }
    return "$name $progress" + (todayTotal?.let { "（今日 $it）" } ?: "")
  }
}
@Serializable data class VocabCompletion(
  val percent: Int? = null, val finishedWords: Int? = null, val totalPlannedWords: Int? = null,
  val trueNewCount: Int? = null, val trueNewCap: Int? = null, val estimatedRemainingMinutes: Int? = null,
  val maimemoTotalWords: Int? = null, val maimemoFinishedWords: Int? = null,
)

@Serializable data class VocabRisk(
  val level: String? = null, val title: String? = null, val reasons: List<String?>? = null, val action: String? = null,
)

@Serializable data class VocabTrack(
  val title: String? = null, val status: String? = null, val detail: String? = null,
  val recommendedWords: Int? = null, val recommendedMinutes: Int? = null,
  val todayTotal: Int? = null, val completedWords: Int? = null, val knownCount: Int? = null,
  val trueNewCount: Int? = null, val cumulativeMastered: Int? = null, val lexiconTotal: Int? = null,
) {
  val label get() = when (status) {
    "auto_done" -> "自动完成"
    "in_progress" -> "进行中"
    "pending" -> "待开始"
    "paused_by_risk" -> "已暂停"
    else -> "状态暂缺"
  }
}

@Serializable data class AutoProgress(
  val percent: Int? = null, val checkedInDays: Int? = null, val targetDays: Int? = null,
)
