package site.knotcloud.persona

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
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
