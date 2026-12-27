package site.knotcloud.persona

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.runtime.saveable.rememberSaveable
import java.time.LocalDate
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*

@Composable
internal fun VocabProgress(label: String, percent: Int?) {
  val value = percent?.takeIf { it in 0..100 }
  Text("$label · ${value?.let { "$it%" } ?: "进度暂缺"}", style = MaterialTheme.typography.labelLarge)
  if (value != null) LinearProgressIndicator(progress = { value / 100f }, modifier = Modifier.fillMaxWidth())
}

@Composable
internal fun VocabCard(study: Study, state: StudyState) {
  val config = state.vocab?.config
  val summary = state.overview?.vocabPlan
  val today = state.vocab?.todayPlan ?: summary
  val colors = MaterialTheme.colorScheme
  val type = MaterialTheme.typography
  var editing by remember(study, config) { mutableStateOf(false) }
  OutlinedCard(Modifier.fillMaxWidth()) {
    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Text("英语一 · 词汇规划", style = type.titleMedium)
      if (state.readingVocab) LinearProgressIndicator(Modifier.fillMaxWidth())
      if (today != null) {
        val phase = vocabPhases[config?.phase ?: today.phase]
        Text(listOfNotNull(phase, today.modeLabel(config), today.currentStudyDate).joinToString(" · "),
          color = colors.primary, style = type.titleSmall)
        today.advice?.let { Text(it, style = type.bodyMedium) }
        today.warning?.let {
          Text(it, Modifier.fillMaxWidth(), color = colors.error, style = type.bodySmall,
            maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        val progress = today.autoCompletion
        VocabProgress("自动结算", progress?.percent)
        Text("已完成 ${progress?.finishedWords ?: "—"} / ${progress?.totalPlannedWords ?: "—"} 词" +
          " · 真生词 ${progress?.trueNewCount ?: "—"} / ${progress?.trueNewCap ?: "—"}", style = type.bodyMedium)
        val checked = summary?.takeIf { it.currentStudyDate == today.currentStudyDate }?.checkedInToday
        val checkIn = when (checked) {
          true -> "今日已打卡"
          false -> "今日未打卡"
          null -> null
        }
        Text(listOfNotNull("预计剩余 ${progress?.estimatedRemainingMinutes ?: "—"} 分钟", checkIn)
          .joinToString(" · "), style = type.bodySmall)
        today.lexiconBreakdown?.line?.let {
          Text(it, Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), style = type.bodySmall,
            maxLines = 1, softWrap = false)
        }
        val tracks = today.tracks.orEmpty().filterNotNull()
        if (tracks.isNotEmpty()) {
          HorizontalDivider()
          var expanded by remember { mutableStateOf(false) }
          for (track in tracks) {
            Text("${track.title ?: "轨道"} · ${track.label}", style = type.labelLarge)
            if (expanded) {
              Text("建议 ${track.recommendedWords ?: "—"} 词 · ${track.recommendedMinutes ?: "—"} 分钟",
                style = type.bodySmall, color = colors.primary)
              track.detail?.let { Text(it, style = type.bodySmall) }
            }
          }
          TextButton({ expanded = !expanded }) { Text(if (expanded) "收起建议" else "查看轨道建议") }
        }
      }
      if (config != null) {
        OutlinedButton({ editing = true }, enabled = state.ready && !state.readingVocab) {
          Text("调整阶段和上限")
        }
      }
      state.vocabError?.let {
        Text(it, color = colors.error)
        TextButton({ study.readVocab(true) }, enabled = !state.writing) { Text("重新读取词汇计划") }
      }
    }
  }
  if (editing && config != null) VocabEditor(config, state.ready && !state.readingVocab,
    { editing = false }) { editing = false; study.saveVocab(it) }
}

@Composable
internal fun PhoneVocab(study: Study, state: StudyState, day: LocalDate) {
  val config = state.vocab?.config
  val today = state.vocab?.todayPlan ?: state.overview?.vocabPlan
  val progress = today?.autoCompletion
  val colors = MaterialTheme.colorScheme
  val type = MaterialTheme.typography
  var expanded by rememberSaveable { mutableStateOf(false) }
  var editing by remember(study, config) { mutableStateOf(false) }
  Surface(shape = MaterialTheme.shapes.extraLarge, color = colors.surface) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
      verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text("英语一 · 今日词汇", Modifier.weight(1f), style = type.titleMedium)
        TextButton({ expanded = !expanded }) { Text(if (expanded) "收起 ↑" else "节奏与设置 ↓") }
      }
      if (today != null) {
        val percent = progress?.percent?.takeIf { it in 0..100 }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          Text(percent?.let { "$it%" } ?: "—", color = colors.primary, style = type.headlineLarge)
          Text("自动结算 · ${today.modeLabel(config)}", style = type.labelLarge)
        }
        if (percent != null) LinearProgressIndicator(progress = { percent / 100f }, modifier = Modifier.fillMaxWidth())
        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
          @Composable fun metric(label: String, value: String) {
            Column {
              Text(label, style = type.bodySmall, color = colors.onSurfaceVariant)
              Text(value, style = type.titleMedium)
            }
          }
          metric("今日词数", "${progress?.finishedWords ?: "—"} / ${progress?.totalPlannedWords ?: "—"}")
          metric("真生词", "${progress?.trueNewCount ?: "—"} / ${progress?.trueNewCap ?: "—"}")
          metric("预计剩余", "${progress?.estimatedRemainingMinutes ?: "—"} 分钟")
        }
        today.lexiconBreakdown?.let { lex ->
          val line = listOfNotNull(lex.highschool3500?.todayTotal?.let { "高中 $it" },
            lex.kaoyanCore?.todayTotal?.let { "考研 $it" }, lex.extended?.todayTotal?.let { "拓展 $it" })
          if (line.isNotEmpty()) Text(line.joinToString("   ·   ", prefix = "今日分轨   "),
            Modifier.horizontalScroll(rememberScrollState()), style = type.bodySmall, color = colors.onSurfaceVariant)
        }
      } else Text(state.maimemo?.text ?: if (state.readingVocab) "正在读取词汇计划…" else "暂无词汇计划")
      val stale = if (today != null && state.maimemo?.retry == true) "墨墨进度暂不可用或已过期，请刷新" else null
      val notice = today?.warning ?: state.vocabError ?: stale ?: state.wordHint
      notice?.let {
        Text(it, style = type.bodySmall, color = if (it == state.wordHint) colors.primary else colors.error,
          maxLines = if (expanded) Int.MAX_VALUE else 1, overflow = TextOverflow.Ellipsis)
      }
      if (expanded) {
        HorizontalDivider()
        today?.advice?.let { Text(it, style = type.bodyMedium) }
        state.overview?.vocabPlan?.takeIf { it.currentStudyDate == today?.currentStudyDate }?.checkedInToday?.let { Text(if (it) "今日已打卡" else "今日未打卡") }
        if (state.wordHint != notice) state.wordHint?.let { Text(it) }
        if (state.vocabError != notice) state.vocabError?.let { Text(it, color = colors.error) }
        if (config != null) OutlinedButton({ editing = true }, enabled = state.ready && !state.readingVocab) {
          Text("调整阶段和上限 · ${vocabPhases[config.phase] ?: "—"}")
        }
        Row {
          TextButton({ study.readVocab(true) }, enabled = !state.writing && !state.readingVocab) { Text("重读词汇计划") }
          TextButton(study::retryProgress, enabled = !state.writing) { Text("刷新墨墨") }
        }
        Text("参考节奏", style = type.titleSmall)
        referenceRhythm(day).forEach { Text(it, style = type.bodySmall) }
      }
    }
  }
  if (editing && config != null) VocabEditor(config, state.ready && !state.readingVocab,
    { editing = false }) { editing = false; study.saveVocab(it) }
}

@Composable
internal fun LexiconDetails(state: StudyState) {
  val today = state.vocab?.todayPlan ?: state.overview?.vocabPlan
  val lex = today?.lexiconBreakdown ?: state.diagnosis?.takeUnless { it.historical || it.unconfigured }?.lexiconBreakdown
  Surface(shape = MaterialTheme.shapes.large) {
    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      Text("词表精准分轨", style = MaterialTheme.typography.titleMedium)
      if (lex == null) Text("暂无分轨数据")
      for ((title, stats) in listOf("高中" to lex?.highschool3500, "考研核心" to lex?.kaoyanCore, "拓展" to lex?.extended)) {
        if (stats == null) continue
        Text(stats.summary(title) ?: title, style = MaterialTheme.typography.titleSmall)
        Text("完成 ${stats.todayFinished ?: "—"} · 熟词 ${stats.todayKnown ?: "—"} · 真生词 ${stats.todayTrueNew ?: "—"}",
          style = MaterialTheme.typography.bodySmall)
      }
      for (track in today?.tracks.orEmpty().filterNotNull()) {
        HorizontalDivider()
        Text("${track.title ?: "轨道"} · ${track.label}", style = MaterialTheme.typography.titleSmall)
        Text("建议 ${track.recommendedWords ?: "—"} 词 · ${track.recommendedMinutes ?: "—"} 分钟")
        track.detail?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
      }
    }
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VocabEditor(config: VocabConfig, enabled: Boolean, close: () -> Unit, save: (VocabChange) -> Unit) {
  var phase by remember { mutableStateOf(config.phase) }
  var cap by remember { mutableStateOf(config.trueNewDailyCap?.toString().orEmpty()) }
  val change = config.change(phase, cap)
  AlertDialog(onDismissRequest = close, title = { Text("词汇规划") },
    text = {
      Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          for ((key, label) in vocabPhases) {
            FilterChip(phase == key, { phase = key }, { Text(label) })
          }
        }
        Text("切换至 1A 或 1B 时，考研核心词目标分别重置为每日 35 或 60 词。自定义保留原目标。")
        OutlinedTextField(cap, { value -> if (value.length <= 3 && value.all { it in '0'..'9' }) cap = value },
          Modifier.fillMaxWidth(), singleLine = true, label = { Text("每日真生词上限") },
          keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
          isError = (cap.toIntOrNull() ?: -1) !in 20..200 && (cap.isNotEmpty() || config.trueNewDailyCap != null),
          supportingText = { Text("两轨合计，填 20–200 的整数") })
      }
    },
    confirmButton = { TextButton({ change?.let(save) }, enabled = enabled && change != null) { Text("保存") } },
    dismissButton = { TextButton(close) { Text("取消") } })
}
