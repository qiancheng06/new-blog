package site.knotcloud.persona

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import site.knotcloud.persona.data.*
import java.time.LocalDate

private enum class StudyTab(val title: String) { Outline("大纲"), Diagnosis("深度诊断"), Schedule("今日排程") }

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun PhoneStudy(
  study: Study, state: StudyState, plan: StudyOverview, dates: StudyDates,
  selectDate: (LocalDate) -> Unit, back: () -> Unit,
) {
  var tab by rememberSaveable { mutableStateOf(StudyTab.Outline) }
  val list = rememberLazyListState()
  val scope = rememberCoroutineScope()
  val colors = MaterialTheme.colorScheme
  val pending = plan.pending
  LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
    verticalArrangement = Arrangement.spacedBy(8.dp)) {
    item("header") { PhoneHeader(study, state, plan, back) }
    item("words") { PhoneVocab(study, state, dates.today) }
    stickyHeader("tabs") {
      Row(Modifier.fillMaxWidth().background(colors.background).padding(vertical = 4.dp)
        .background(colors.surfaceVariant, CircleShape).padding(3.dp)) {
        StudyTab.entries.forEach { option ->
          val active = tab == option
          Surface(selected = active, onClick = {
            tab = option
            if (list.firstVisibleItemIndex >= 2) scope.launch { list.scrollToItem(2) }
          }, modifier = Modifier.weight(1f), shape = CircleShape,
            color = if (active) colors.primary else colors.surfaceVariant) {
            Row(Modifier.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.Center) {
              Text(option.title, style = MaterialTheme.typography.labelLarge)
              if (option == StudyTab.Schedule && pending != null) {
                Spacer(Modifier.width(4.dp))
                Badge { Text(pending.unfinishedCount.toString()) }
              }
            }
          }
        }
      }
    }
    if (state.draft == null && (state.message != null || state.readError != null || state.writing)) {
      item { StudyNotice(study, state) }
    }
    when (tab) {
      StudyTab.Outline -> {
        if (state.focus == null) item { Text("暂无可用科目") }
        outlineItems(study, state, compact = true)
      }
      StudyTab.Diagnosis -> {
        item { DiagnosisCard(study, state, phone = true) }
        item { LexiconDetails(state) }
      }
      StudyTab.Schedule -> {
        if (pending != null) item { CarryoverCard(pending, study, state.ready, compact = true, allowBatch = true) }
        val blocks = if (dates.selected == dates.today) plan.todayBlocks
          else state.day?.blocks?.filter { it.date == dates.selected.toString() }
        item {
          ScheduleActions(study, state, dates, selectDate)
          if (blocks != null) Text("学习块 · ${blocks.size} 项 · ${blocks.sumOf { it.durationMinutes }} 分钟",
            style = MaterialTheme.typography.titleSmall)
          else if (state.loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        }
        items(blocks.orEmpty(), key = { "block-${it.id}" }) { block ->
          StudyCard(block.agendaItem(), plan.subjects.find { it.id == block.subjectId }, study, state.ready)
        }
      }
    }
  }
}

@Composable
private fun PhoneHeader(study: Study, state: StudyState, plan: StudyOverview, back: () -> Unit) {
  val week = plan.weekSummary
  val percent = if (week.targetMinutes > 0) "${week.doneMinutes * 100L / week.targetMinutes}%" else "—"
  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
    IconButton(back) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回 Today") }
    Text("${plan.plan.examYear} 考研", style = MaterialTheme.typography.titleMedium)
    Row(Modifier.weight(1f).padding(start = 6.dp).horizontalScroll(rememberScrollState())
      .background(MaterialTheme.colorScheme.surfaceVariant, CircleShape).padding(horizontal = 8.dp, vertical = 5.dp)) {
      Text("距考 ${plan.daysUntilExam}天 · 本周 $percent · 连卡 ${plan.streakDays}天", style = MaterialTheme.typography.labelSmall)
    }
    RefreshButton(state.loading || state.writing, "刷新学习计划", study::refresh)
  }
  Row(verticalAlignment = Alignment.CenterVertically) {
    for ((key, label) in listOf("foundation" to "基础", "reinforcement" to "强化", "sprint" to "冲刺")) {
      val active = plan.plan.stage == key
      FilterChip(active, { if (!active) study.stage(key) }, { Text(label) }, enabled = state.ready)
      Spacer(Modifier.width(4.dp))
    }
    Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
      var menu by remember { mutableStateOf(false) }
      TextButton({ menu = true }) {
        Text(state.focus?.name ?: "科目", Modifier.weight(1f, fill = false), maxLines = 1, overflow = TextOverflow.Ellipsis)
        Icon(Icons.Outlined.ExpandMore, "切换科目")
      }
      DropdownMenu(menu, { menu = false }, modifier = Modifier.width(328.dp)) {
        plan.subjects.forEach { subject ->
          val active = subject.activationState == "active"
          val enabled = state.ready && !subject.archived
          Row(verticalAlignment = Alignment.CenterVertically) {
            DropdownMenuItem(text = {
              Text(subject.name + " · " + if (subject.archived) "已归档" else stages[subject.activationState].orEmpty(),
                color = if (subject == state.focus) MaterialTheme.colorScheme.primary else LocalContentColor.current)
            }, onClick = { study.focus(subject); menu = false }, enabled = enabled, modifier = Modifier.weight(1f))
            if (subject.activationState in stages && !subject.archived) {
              fun change(value: String) {
                study.focus(subject)
                study.activate(subject, value)
                menu = false
              }
              TextButton({ change(if (active) "planned" else "active") }, enabled = enabled) {
                Text(if (active) "暂停" else "开启")
              }
              val completed = subject.activationState == "completed"
              TextButton({ change(if (completed) "planned" else "completed") }, enabled = enabled) {
                Text(if (completed) "重置" else "完成")
              }
            }
          }
        }
        HorizontalDivider()
        state.focus?.let {
          Text("${it.name} · 本周 ${it.weekDoneMinutes}/${it.weeklyTargetMinutes} 分钟 · ${it.totalNodes ?: "—"} 个节点",
            Modifier.padding(horizontal = 12.dp, vertical = 6.dp), style = MaterialTheme.typography.bodySmall)
        }
        Text("初试 ${plan.plan.examDate} · 本周 ${week.doneMinutes}/${week.targetMinutes} 分钟\n" +
          "完成 ${week.doneBlocks}/${week.scheduledBlocks} 块", Modifier.padding(12.dp), style = MaterialTheme.typography.bodySmall)
      }
    }
  }
}

@Composable
private fun ScheduleActions(study: Study, state: StudyState, dates: StudyDates, select: (LocalDate) -> Unit) {
  val day = dates.selected
  var picker by remember { mutableStateOf(false) }
  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
    IconButton({ select(day.minusDays(1)) }, enabled = day > LocalDate.of(1900, 1, 1)) { Icon(Icons.Outlined.ChevronLeft, "前一天") }
    TextButton({ picker = true }) { Text(day.toString()) }
    TextButton({ select(dates.today) }, enabled = day != dates.today) { Text("今天") }
    IconButton({ select(day.plusDays(1)) }) { Icon(Icons.Outlined.ChevronRight, "后一天") }
  }
  if (picker) DateChoice(day, select) { picker = false }
  Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    for (week in listOf(false, true)) {
      Button({ study.preview(week) }, Modifier.weight(1f), enabled = state.ready,
        contentPadding = PaddingValues(6.dp)) { Text(if (week) "排本周" else "排今日") }
    }
    OutlinedButton({ state.focus?.let { study.edit(BlockDraft(day, it.id)) } }, Modifier.weight(1f),
      enabled = state.ready && state.focus != null, contentPadding = PaddingValues(6.dp)) { Text("＋ 新增") }
  }
  Text("上海 ${(state.overview?.dayCutoffHour ?: 3).toString().padStart(2, '0')}:00 切换学习日",
    Modifier.padding(vertical = 6.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}
