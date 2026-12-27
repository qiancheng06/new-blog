@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package site.knotcloud.persona

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*
import kotlin.math.roundToInt

internal val stages = mapOf("active" to "进行中", "planned" to "待开启", "completed" to "已完成")

@Composable
internal fun SubjectCard(subject: StudySubject, study: Study, state: StudyState) {
  val selected = subject == state.focus
  val colors = MaterialTheme.colorScheme
  Surface(onClick = { study.focus(subject) }, enabled = state.ready && !subject.archived,
    color = if (selected) colors.primaryContainer else colors.surface, shape = RoundedCornerShape(16.dp)) {
    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
      Text(subject.name + " · " + when {
        subject.archived -> "已归档"
        else -> stages[subject.activationState] ?: "学习计划"
      }, style = MaterialTheme.typography.titleMedium)
      if (selected) {
        Text("本周 ${subject.weekDoneMinutes}/${subject.weeklyTargetMinutes} 分钟")
        subject.weightedProgressPercent?.let {
          Text("综合进度 $it% · ${subject.totalNodes ?: "—"} 个节点")
          LinearProgressIndicator(progress = { it / 100f }, modifier = Modifier.fillMaxWidth())
          Text("听课 ${subject.lectureDoneCount ?: "—"} · 刷题 ${subject.practiceDoneCount ?: "—"} · " +
            "二刷 ${subject.reviewDoneCount ?: "—"} · 需二刷 ${subject.needsReviewCount ?: "—"}",
            style = MaterialTheme.typography.bodySmall)
        }
        if (subject.activationState in stages) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          stages.forEach { (key, label) ->
            FilterChip(subject.activationState == key, { study.activate(subject, key) }, { Text(label) },
              enabled = state.ready, colors = FilterChipDefaults.filterChipColors(selectedContainerColor = colors.surface))
          }
        }
      }
    }
  }
}

internal fun LazyListScope.outlineItems(study: Study, state: StudyState, compact: Boolean = false) {
  val subject = state.focus ?: return
  val tree = state.outline?.takeIf { it.subjectId == subject.id }
  val enabled = state.ready && !state.readingTree
  item("outline") {
    if (compact) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text("${subject.name} · 三步大纲", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        if (tree != null) key(subject.id) { NodeEditor("＋ 新增模块", enabled) { study.node(null, it) } }
      }
      subject.weightedProgressPercent?.let {
        Text("进度 $it% · 听课 ${subject.lectureDoneCount ?: "—"} · 刷题 ${subject.practiceDoneCount ?: "—"} · 二刷 ${subject.reviewDoneCount ?: "—"} · 需二刷 ${subject.needsReviewCount ?: "—"}",
          style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
      }
    } else Text("${subject.name} · 三步大纲", style = MaterialTheme.typography.titleLarge)
    if (state.readingTree) LinearProgressIndicator(Modifier.fillMaxWidth())
    state.outlineError?.let {
      Text(it)
      TextButton(study::readTree) { Text("重新读取") }
    }
    if (tree != null) key(subject.id) {
      if (tree.roots.isEmpty()) Text("暂无模块")
      if (!compact) NodeEditor("＋ 新增模块", enabled) { study.node(null, it) }
    }
  }
  tree?.roots?.forEach { root ->
    item("root-${root.id}") {
      Surface(shape = RoundedCornerShape(18.dp)) {
        Column(Modifier.fillMaxWidth().padding(12.dp)) {
          var expanded by rememberSaveable(subject.id) { mutableStateOf(!compact) }
          if (root.chapters.isNotEmpty()) TextButton({ expanded = !expanded }) {
            Text(if (expanded) "收起章节 ↑" else "展开 ${root.chapters.size} 章 ↓")
          }
          NodeRow(root, study, enabled)
          NodeEditor("＋ 新增章节", enabled) { study.node(null, it.copy(parentId = root.id)); expanded = true }
          if (expanded) root.chapters.forEach { child ->
            key(child.id) {
              HorizontalDivider()
              Box(Modifier.padding(start = 12.dp, top = 10.dp)) { NodeRow(child, study, enabled) }
            }
          }
        }
      }
    }
  }
}

@Composable
private fun NodeRow(node: OutlineNode, study: Study, enabled: Boolean) {
  var delete by remember { mutableStateOf(false) }
  Column {
    Text(node.title.orEmpty(), style = MaterialTheme.typography.titleMedium)
    node.notes?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
    if (node.tracked) {
      val progress = node.autoProgress
      VocabProgress("墨墨自动追踪", progress?.percent)
      progress?.checkedInDays?.let { Text("打卡 $it / ${progress.targetDays ?: "—"} 天") }
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
      @Composable fun step(label: String, checked: Boolean?, change: NodeChange) {
        FilterChip(checked == true, { study.node(node.id, change) },
          { Text(if (checked == true) "✓ $label" else label) }, enabled = enabled && checked != null,
          colors = FilterChipDefaults.filterChipColors(selectedContainerColor = MaterialTheme.colorScheme.primaryContainer))
      }
      if (!node.tracked) {
        step("听课", node.lectureDone, NodeChange(lectureDone = node.lectureDone != true))
        step("刷题", node.practiceDone, NodeChange(practiceDone = node.practiceDone != true))
        step("二刷", node.reviewDone, NodeChange(reviewDone = node.reviewDone != true))
      }
      step("需二刷", node.needsReview, NodeChange(needsReview = node.needsReview != true))
    }
    Row {
      NodeEditor("编辑", enabled, node) { study.node(node.id, it) }
      TextButton({ delete = true }, enabled = enabled && node.chapters.isEmpty()) { Text("删除") }
    }
  }
  if (delete) AlertDialog({ delete = false }, title = { Text("删除此节点？") },
    text = { Text(node.title.orEmpty(), Modifier.verticalScroll(rememberScrollState())) },
    confirmButton = { TextButton({ delete = false; study.node(node.id, null) }, enabled = enabled) { Text("删除") } },
    dismissButton = { TextButton({ delete = false }) { Text("取消") } })
}

@Composable
private fun NodeEditor(label: String, enabled: Boolean, node: OutlineNode? = null, save: (NodeChange) -> Unit) {
  var open by rememberSaveable { mutableStateOf(false) }
  TextButton({ open = true }, enabled = enabled) { Text(label) }
  if (!open) return
  var title by rememberSaveable { mutableStateOf(node?.title.orEmpty()) }
  var notes by rememberSaveable { mutableStateOf(node?.notes.orEmpty()) }
  AlertDialog({ open = false }, title = { Text(label) }, text = {
    Column(Modifier.verticalScroll(rememberScrollState())) {
      OutlinedTextField(title, { title = it }, label = { Text("标题 · 120 字内") }, singleLine = true)
      OutlinedTextField(notes, { notes = it }, label = { Text("备注 · 500 字内") }, maxLines = 5)
    }
  }, confirmButton = {
    TextButton({
      save(NodeChange(title = title.trim(), notes = notes))
      open = false
    }, enabled = enabled && title.trim().length in 1..120 && notes.length <= 500) { Text("保存") }
  }, dismissButton = { TextButton({ open = false }) { Text("取消") } })
}

@Composable
internal fun LabelPill(text: String, warning: Boolean = false) {
  val colors = MaterialTheme.colorScheme
  Surface(shape = RoundedCornerShape(14.dp), color = if (warning) colors.errorContainer else colors.primaryContainer) {
    Text(text, Modifier.padding(horizontal = 10.dp, vertical = 5.dp), style = MaterialTheme.typography.labelLarge)
  }
}

private fun Double?.percent() = this?.takeIf { it in 0.0..1.0 }?.let { "${(it * 100).roundToInt()}%" } ?: "—"

@Composable
internal fun DiagnosisCard(study: Study, state: StudyState, phone: Boolean = false) {
  Surface(shape = RoundedCornerShape(18.dp)) {
    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text("墨墨深诊", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        RefreshButton(state.readingDiagnosis, "刷新诊断") { study.diagnose(true) }
      }
      val data = state.diagnosis
      if (data == null) {
        if (phone) Text(if (state.readingDiagnosis) "正在读取诊断…" else "暂无诊断数据")
        return@Column
      }
      data.notice?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      if (data.unconfigured) return@Column
      if (data.historical && (data.summary != null || data.forecast != null)) Text("历史快照 · ${data.asOf.orEmpty()}，不代表当前风险")
      data.summary?.let {
        Text("真生词 ${it.trueNewCount ?: "—"} / 总词量 ${it.total ?: "—"}", style = MaterialTheme.typography.titleMedium)
        Text("熟词率 ${it.knownRate.percent()} · 真生词密度 ${it.trueNewDensity.percent()}")
      }
      if (phone && !data.batches.isNullOrEmpty()) Text("批次趋势 · 真生词密度", style = MaterialTheme.typography.labelLarge)
      FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        data.batches.orEmpty().forEachIndexed { index, batch ->
          LabelPill("第 ${index + 1} 批 · ${batch?.trueNewDensity.percent()}")
        }
      }
      data.risk?.let { LabelPill(it, it != "安全") }
      data.forecast?.let { forecast ->
        Text("未来三天复习量", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          repeat(3) { index ->
            val day = forecast.next3Days?.getOrNull(index)
            Text("${day?.date?.takeLast(5) ?: "D+${index + 1}"} · ${day?.due ?: "—"}")
          }
        }
      }
      if (phone) {
        Text("薄弱词分析", style = MaterialTheme.typography.titleSmall)
        Text(data.weakSummary ?: "暂无模糊与忘记词统计", style = MaterialTheme.typography.bodyMedium)
        if (data.cognateClusters.isNullOrEmpty()) Text("暂无同根词组", style = MaterialTheme.typography.bodySmall)
      }
      if (!data.cognateClusters.isNullOrEmpty() || !data.recommendations.isNullOrEmpty()) {
        var expanded by rememberSaveable { mutableStateOf(phone) }
        TextButton({ expanded = !expanded }) { Text(if (expanded) "收起" else "同根串记与控速建议 ↓") }
        if (expanded) {
          data.cognateClusters.orEmpty().forEach { words ->
            FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) { words.forEach { LabelPill(it) } }
          }
          data.recommendations.orEmpty().forEach {
            Text(listOfNotNull(it.title, it.detail).joinToString(" · "), style = MaterialTheme.typography.bodyMedium)
          }
        }
      }
    }
  }
}
