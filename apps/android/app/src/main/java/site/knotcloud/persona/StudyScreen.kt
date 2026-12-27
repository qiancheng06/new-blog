package site.knotcloud.persona

import android.app.TimePickerDialog
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*
import java.time.LocalTime

@Composable
private fun marker(hex: String?): Color =
  hex?.removePrefix("#")?.toLongOrNull(16)?.let { Color(it or 0xff000000) } ?: MaterialTheme.colorScheme.primary

@Composable
private fun ScheduleCard(color: Color, content: @Composable ColumnScope.() -> Unit) {
  Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surface) {
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).padding(start = 10.dp, end = 12.dp, top = 12.dp, bottom = 12.dp)) {
      Box(Modifier.width(4.dp).fillMaxHeight().clip(CircleShape).background(color))
      Column(Modifier.weight(1f).padding(start = 12.dp), verticalArrangement = Arrangement.spacedBy(3.dp), content = content)
    }
  }
}

@Composable
internal fun CourseCard(item: AgendaItem.Course) {
  val colors = MaterialTheme.colorScheme
  val course = item.course
  ScheduleCard(marker(course.color)) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
      Text(item.label, Modifier.weight(1f), color = colors.primary, style = MaterialTheme.typography.labelLarge)
      Text("课程", Modifier.background(colors.surfaceVariant, CircleShape).padding(horizontal = 10.dp, vertical = 3.dp),
        color = colors.onSurfaceVariant, style = MaterialTheme.typography.labelMedium)
    }
    Text(course.name, style = MaterialTheme.typography.titleMedium)
    Text(course.location.ifBlank { "教室待定" }, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
  }
}

@Composable
internal fun StudyCard(item: AgendaItem.Block, subject: StudySubject?, study: Study, enabled: Boolean) {
  val colors = MaterialTheme.colorScheme
  val block = item.block
  val scheduled = block.status == "scheduled"
  var menu by remember { mutableStateOf(false) }
  var deleting by remember { mutableStateOf(false) }
  ScheduleCard(marker(subject?.color)) {
    Text(item.label, color = colors.primary, style = MaterialTheme.typography.labelLarge)
    Text(block.title, style = MaterialTheme.typography.titleMedium)
    val status = when (block.status) {
      "done" -> "已完成"
      "skipped" -> "已跳过"
      else -> "待学习"
    }
    val name = subject?.name?.takeIf { it != block.title }
    Text(listOfNotNull(name, "${block.durationMinutes} 分钟", status).joinToString(" · "),
      color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
      Box {
        IconButton(onClick = { menu = true }, enabled = enabled) { Icon(Icons.Outlined.MoreHoriz, "管理学习块 ${block.title}") }
        DropdownMenu(menu, { menu = false }) {
          DropdownMenuItem(text = { Text("调整时段") }, onClick = {
            menu = false
            study.edit(BlockDraft.edit(block))
          })
          DropdownMenuItem(text = { Text("删除学习块", color = colors.error) }, onClick = {
            menu = false
            deleting = true
          })
        }
      }
      Spacer(Modifier.weight(1f))
      if (scheduled) {
        TextButton(onClick = { study.status(block, "skipped") }, enabled = enabled) { Text("跳过") }
        FilledTonalButton(onClick = { study.status(block, "done") }, enabled = enabled,
          colors = ButtonDefaults.filledTonalButtonColors(containerColor = colors.primaryContainer,
            contentColor = colors.onPrimaryContainer)) { Text("完成") }
      } else TextButton(onClick = { study.status(block, "scheduled") }, enabled = enabled) { Text("重开") }
    }
  }
  if (deleting) AlertDialog(
    onDismissRequest = { deleting = false }, title = { Text("删除学习块？") },
    text = { Text("「${block.title}」将从计划中移除。") },
    confirmButton = { TextButton(onClick = { deleting = false; study.delete(block) }, enabled = enabled) {
      Text("删除", color = colors.error)
    } },
    dismissButton = { TextButton(onClick = { deleting = false }) { Text("取消") } },
  )
}

@Composable
internal fun StudyNotice(study: Study, state: StudyState) {
  if (state.loading || state.writing) LinearProgressIndicator(Modifier.fillMaxWidth())
  state.message?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
  state.readError?.let { error ->
    Row(verticalAlignment = Alignment.CenterVertically) {
      Text("学习计划 · $error", Modifier.weight(1f), color = MaterialTheme.colorScheme.error)
      TextButton(onClick = study::refresh) { Text("重试") }
    }
  }
}

@Composable
internal fun MaimemoRow(state: StudyState, retry: () -> Unit) {
  val day = state.current?.today ?: return
  var expanded by rememberSaveable(day) { mutableStateOf(false) }
  Column(Modifier.fillMaxWidth()) {
    state.maimemo?.let { display ->
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text(display.text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        if (display.retry) TextButton(onClick = retry) { Text("重试") }
      }
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
      Text(state.wordHint.orEmpty(), Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.primary)
      TextButton(onClick = { expanded = !expanded }) {
        Text("参考节奏")
        Icon(if (expanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, if (expanded) "收起" else "展开")
      }
    }
    if (expanded) referenceRhythm(day).forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
  }
}

@Composable
internal fun CarryoverCard(pending: BlockCarryover, study: Study, enabled: Boolean, compact: Boolean, allowBatch: Boolean = false) {
  var expanded by rememberSaveable { mutableStateOf(false) }
  Card(Modifier.fillMaxWidth()) {
    if (compact) {
      TextButton(onClick = { expanded = !expanded }, modifier = Modifier.fillMaxWidth()) {
        Text(pending.summary)
        Icon(if (expanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, if (expanded) "收起" else "展开")
      }
    } else {
      Text(pending.summary, Modifier.padding(start = 16.dp, top = 12.dp), style = MaterialTheme.typography.titleMedium)
      TextButton(onClick = study::carryAll, enabled = enabled) { Text("全部顺延今日") }
    }
    if (compact && expanded && allowBatch) TextButton(onClick = study::carryAll, enabled = enabled) { Text("全部顺延今日") }
    if (!compact || expanded) for (block in pending.blocks) {
      HorizontalDivider()
      Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 10.dp)) {
        Text(block.title, style = MaterialTheme.typography.titleSmall)
        val date = block.date + if (block.dayOffset == 1) "（次日）" else ""
        Text("$date · ${block.subjectName} · ${block.durationMinutes} 分", style = MaterialTheme.typography.bodySmall)
        Row {
          for (action in CarryAction.entries) {
            TextButton(onClick = { study.carry(block, action) }, enabled = enabled) { Text(action.label) }
          }
        }
      }
    }
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun StudyDetails(study: Study, state: StudyState, overview: StudyOverview, wide: Boolean, selectDate: (java.time.LocalDate) -> Unit, back: () -> Unit) {
  LaunchedEffect(study) { study.openDetails() }
  val colors = MaterialTheme.colorScheme
  val dates = state.current ?: return
  if (!wide) return PhoneStudy(study, state, overview, dates, selectDate, back)
  val week = overview.weekSummary
  val first = state.focus
  val left = rememberLazyListState()
  val right = rememberLazyListState()
  val outline: LazyListScope.() -> Unit = {
    outlineItems(study, state)
    item { Text("今日计划 · ${overview.plannedMinutes} 分钟", style = MaterialTheme.typography.titleMedium) }
    items(overview.todayBlocks, key = { "block-${it.id}" }) { block ->
      StudyCard(block.agendaItem(), overview.subjects.find { it.id == block.subjectId }, study, state.ready)
    }
  }
  val summary: LazyListScope.() -> Unit = {
    item {
      Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = back) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回 Today") }
        Text(overview.plan.title, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
        RefreshButton(state.loading || state.writing, "刷新学习计划", study::refresh)
      }
      if (state.draft == null) StudyNotice(study, state)
    }
    item {
      Surface(shape = RoundedCornerShape(20.dp), color = colors.primaryContainer) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Text("距初试 ${overview.daysUntilExam} 天", style = MaterialTheme.typography.headlineMedium)
          Text("初试 ${overview.plan.examDate} · 连续学习 ${overview.streakDays} 天", style = MaterialTheme.typography.bodyMedium)
          FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for ((key, label) in listOf("foundation" to "基础", "reinforcement" to "强化", "sprint" to "冲刺")) {
              val active = overview.plan.stage == key
              FilterChip(active, { if (!active) study.stage(key) }, { Text(label) }, enabled = state.ready,
                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = colors.surface),
                leadingIcon = if (active) {{ Icon(Icons.Outlined.Check, null, Modifier.size(16.dp)) }} else null)
            }
          }
        }
      }
    }
    item {
      Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Button({ study.preview(false) }, Modifier.weight(1f), enabled = state.ready) { Text("排今日") }
        Button({ study.preview(true) }, Modifier.weight(1f), enabled = state.ready) { Text("排本周") }
      }
      OutlinedButton(onClick = { first?.let { study.edit(BlockDraft(dates.today, it.id)) } },
        modifier = Modifier.fillMaxWidth(), enabled = state.ready && first != null) {
        Text("＋ 手动新增学习块")
      }
      Text("学习日 ${dates.today} · 上海 ${(overview.dayCutoffHour ?: 3).toString().padStart(2, '0')}:00 切换", style = MaterialTheme.typography.bodyMedium)
    }
    if (state.vocab != null || overview.vocabPlan != null || state.vocabError != null || state.readingVocab) {
      item("vocab") { VocabCard(study, state) }
    }
    item {
      Text("本周学习 · ${week.doneMinutes} / ${week.targetMinutes} 分钟", style = MaterialTheme.typography.titleMedium)
      Text("${week.weekStart} 至 ${week.weekEnd} · 完成 ${week.doneBlocks}/${week.scheduledBlocks} 块",
        color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
      if (first == null) Text("暂无可排程的科目")
    }
    items(overview.subjects.sortedBy { it.activationState != "active" }, key = { "subject-${it.id}" }) {
      SubjectCard(it, study, state)
    }
    if (state.diagnosis != null || state.readingDiagnosis) item { DiagnosisCard(study, state) }
    if (state.showMaimemo) {
      item {
        Card { Box(Modifier.padding(16.dp)) { MaimemoRow(state, study::retryProgress) } }
      }
    }
    overview.pending?.let { pending ->
      item { CarryoverCard(pending, study, state.ready, compact = false) }
    }
  }
  val inset = PaddingValues(10.dp)
  val gap = Arrangement.spacedBy(12.dp)
  Row(Modifier.fillMaxSize()) {
    LazyColumn(Modifier.weight(.48f), state = left, contentPadding = inset, verticalArrangement = gap) {
      summary()
    }
    LazyColumn(Modifier.weight(.52f), state = right, contentPadding = inset, verticalArrangement = gap,
      content = outline)
  }
}

@Composable
internal fun StudyDialogs(study: Study, state: StudyState) {
  state.preview?.let { preview ->
    val cancel = { study.cancelPreview() }
    AlertDialog(onDismissRequest = cancel, containerColor = MaterialTheme.colorScheme.surface, title = { Text("排程预览") }, text = {
      Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(if (preview.startDate == preview.endDate) preview.startDate else "${preview.startDate} 至 ${preview.endDate}")
        Text("预计新增 ${preview.blocks.size} 块 · ${preview.generatedMinutes} 分钟", style = MaterialTheme.typography.titleMedium)
        Text(if (preview.blocks.isEmpty()) "当前没有可新增的学习块。" else "确认后按最新空档排程，实际结果可能变化。")
      }
    }, confirmButton = {
      if (preview.blocks.isNotEmpty()) Button(onClick = study::confirm, enabled = state.ready) { Text("确认排程") }
    }, dismissButton = { TextButton(onClick = cancel) { Text("取消") } })
  }
  state.draft?.let { draft -> BlockEditor(study, state, draft) }
}

@Composable
private fun BlockEditor(study: Study, state: StudyState, draft: BlockDraft) {
  val zone = state.dates?.server ?: return
  val subjects = state.overview?.subjects.orEmpty()
  var menu by remember { mutableStateOf(false) }
  var datePicker by remember { mutableStateOf(false) }
  val close = { study.edit(null) }
  val valid = draft.request(zone) != null
  val colors = MaterialTheme.colorScheme
  AlertDialog(onDismissRequest = close, containerColor = colors.surface, title = {
    Text(when {
      draft.reopen -> "重开学习块"
      draft.original != null -> "调整学习块"
      else -> "新增学习块"
    })
  }, text = {
    Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      val subject = subjects.find { it.id == draft.subjectId }
      if (draft.original == null) Box {
        TextButton(onClick = { menu = true }, enabled = state.ready) { Text("科目 · ${subject?.name.orEmpty()} ▾") }
        DropdownMenu(menu, { menu = false }) {
          subjects.filterNot { it.archived }.forEach { option ->
            DropdownMenuItem(text = { Text(option.name) }, onClick = {
              menu = false
              study.edit(draft.copy(subjectId = option.id))
            })
          }
        }
      } else Text(subject?.name.orEmpty())
      OutlinedTextField(draft.title, { study.edit(draft.copy(title = it)) }, label = { Text("标题（默认科目名）") },
        enabled = state.ready, isError = draft.title.trim().length > 80, maxLines = 3)
      Text("选择学习日 · 03:00 前开始的时段在次日 · $zone", color = colors.onSurfaceVariant)
      TextButton(onClick = { datePicker = true }, enabled = state.ready) { Text(draft.date.toString()) }
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        StudyTime("开始", draft.from, state.ready) { study.edit(draft.copy(from = it)) }
        StudyTime("结束", draft.to, state.ready) { study.edit(draft.copy(to = it)) }
      }
      if (!valid) Text(if (draft.title.trim().length > 80) "标题最多 80 字" else "请选择有效时段，结束时间须晚于开始。",
        color = colors.error)
      StudyNotice(study, state)
      state.conflicts.forEach { Text(it.description(zone), color = colors.error) }
      if (state.conflicts.isNotEmpty()) OutlinedButton(onClick = study::forceOverlap, enabled = state.ready) {
        Text("仍强制写入", color = colors.error)
      }
    }
  }, confirmButton = {
    Button(onClick = study::save, enabled = state.ready && valid) { Text("保存") }
  }, dismissButton = { TextButton(onClick = close, enabled = !state.writing) { Text("取消") } })
  if (datePicker) DateChoice(draft.date, { study.edit(draft.copy(date = it)) }) { datePicker = false }
}

@Composable
private fun StudyTime(label: String, time: LocalTime, enabled: Boolean, choose: (LocalTime) -> Unit) {
  val context = LocalContext.current
  TextButton(onClick = {
    TimePickerDialog(context, { _, h, m -> choose(LocalTime.of(h, m)) }, time.hour, time.minute, true).show()
  }, enabled = enabled) { Text("$label $time") }
}
