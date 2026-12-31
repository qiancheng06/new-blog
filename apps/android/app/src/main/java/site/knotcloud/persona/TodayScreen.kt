package site.knotcloud.persona

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*
import site.knotcloud.persona.pickup.PickupPanel
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter


@Composable
internal fun TodayScreen(
  calendar: CalendarViewModel, todos: Todos, study: Study, now: Instant, add: (AddMode) -> Unit,
  videos: () -> Unit, wide: Boolean, target: String?, handled: () -> Unit, companion: @Composable () -> Unit,
) {
  val list by todos.state.collectAsState()
  val state by calendar.state.collectAsState()
  val cache by calendar.cache.collectAsState()
  val page = state.page
  val demo = state.deviceId == null
  val snapshot = state.snapshot(cache)
  val zone = ZoneId.systemDefault()
  val today = now.atZone(zone).toLocalDate()
  val server = ZoneId.of("Asia/Shanghai")
  val local = now.atZone(server)
  var detail by rememberSaveable { mutableStateOf(false) }
  var scheduleDate by rememberSaveable { mutableStateOf<LocalDate?>(null) }
  val plan by study.state.collectAsState()
  val currentDay = plan.current?.takeIf { plan.dates?.today == local.wordDay() }?.today ?: local.wordDay()
  val studyDate = if (detail && !wide) scheduleDate ?: currentDay else page.date
  val dates = StudyDates(local.wordDay(), studyDate, server, zone, local.toLocalDate())
  val scroll = rememberLazyListState()
  var expanded by rememberSaveable { mutableStateOf(false) }
  LaunchedEffect(study, demo, dates) { if (!demo) study.show(dates) }
  val overview = plan.overview?.takeIf { !demo && plan.dates?.today == dates.today }
  LaunchedEffect(target, demo) {
    if (target == null || demo) return@LaunchedEffect
    detail = target == "study"
    if (target == "calendar") {
      calendar.show(page.select(today))
      scroll.scrollToItem(0)
    }
    if (target == "todos") {
      expanded = false
      // The todo header precedes the open rows, optional empty state and completed toggle.
      withFrameNanos { }
      val trailing = if (!list.available) 0 else 1 + list.items.groups().active.size +
        if (list.items.groups().active.isEmpty() && list.error == null && !list.loading) 1 else 0
      scroll.scrollToItem((scroll.layoutInfo.totalItemsCount - trailing - 1).coerceAtLeast(0))
    }
    handled()
  }
  LaunchedEffect(plan.unsupported) { if (plan.unsupported) detail = false }
  if (!demo) StudyDialogs(study, plan)
  if (detail && overview != null) {
    val close = { detail = false; scheduleDate = null }
    BackHandler { close() }
    StudyDetails(study, plan, overview, wide, { scheduleDate = it.takeUnless { date -> date == currentDay } }, close)
    return
  }
  val data = if (demo) remember(today, zone) {
    val start = today.atTime(14, 30).atZone(zone)
    listOf(CachedCalendarEvent("sample", "下午例会", "", "", false,
      start.toInstant().toString(), start.plusMinutes(30).toInstant().toString(), zone.id, 1, ""))
  } else snapshot.events
  val visible = page.visible
  val days = remember(data, visible, zone) {
    val entries = data.mapNotNull { event -> runCatching { event to event.schedule().local(zone) }.getOrNull() }
    generateSequence(visible.first) { it.plusDays(1) }.takeWhile { it <= visible.last }.associateWith { date ->
      entries.filter { date in it.second.days.first..it.second.days.last }
    }
  }
  val selected = days[page.date].orEmpty()
  val day = plan.day.takeIf { !demo && plan.dates == dates }
  val items = remember(selected, day, page.date, zone) { agenda(page.date, zone, selected, day) }
  val groups = remember(list.items) { list.items.groups() }
  val colors = MaterialTheme.colorScheme
  Row(Modifier.fillMaxSize()) {
    LazyColumn(
      state = scroll, modifier = Modifier.weight(if (wide) .48f else 1f).fillMaxHeight(),
      contentPadding = PaddingValues(horizontal = if (wide) 10.dp else 16.dp, vertical = 12.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
      item {
        Row(verticalAlignment = Alignment.CenterVertically) {
          Text("Today", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.weight(1f))
          if (demo) Text("演示数据", color = MaterialTheme.colorScheme.onSurfaceVariant)
          else RefreshButton(state.loading || list.loading || plan.loading || plan.writing, "刷新日历、学习计划和待办") {
            calendar.refresh()
            todos.refresh()
            study.show(dates, refresh = true)
          }
          IconButton(onClick = { calendar.show(page.copy(month = !page.month)) }) {
            if (page.month) Icon(Icons.Outlined.ViewWeek, "切换到周视图")
            else Icon(Icons.Outlined.CalendarMonth, "切换到完整月历")
          }
        }
      }
      if (overview != null) item {
        Surface(onClick = { detail = true }, shape = RoundedCornerShape(24.dp), color = colors.primaryContainer) {
          Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Text("${overview.capsule} · ${overview.plannedMinutes} 分钟", Modifier.weight(1f), style = MaterialTheme.typography.labelLarge)
            Icon(Icons.Outlined.ChevronRight, "查看考研计划")
          }
        }
      }
      if (!demo && plan.dates?.today == dates.today && plan.showMaimemo) {
        item {
        Surface(shape = RoundedCornerShape(20.dp), color = colors.surface) {
          Box(Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) { MaimemoRow(plan, study::retryProgress) }
        }
      }
      }
      overview?.pending?.let { pending ->
        item { CarryoverCard(pending, study, plan.ready, compact = true) }
      }
      item {
        Column {
          PickupPanel(Modifier.padding(bottom = 10.dp))
          CalendarGrid(page, today, days.filterValues { it.isNotEmpty() }.keys, calendar::show)
        }
      }
      state.error?.let { error ->
        item {
          Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (selected.isEmpty()) error else "显示缓存 · $error", Modifier.weight(1f),
              color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
            TextButton(onClick = calendar::refresh) { Text("重试") }
          }
        }
      }
      item {
        Row(verticalAlignment = Alignment.CenterVertically) {
          val title = if (page.date == today) "今日日程" else page.date.format(DateTimeFormatter.ofPattern("M月d日 日程"))
          Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
          TextButton(onClick = { add(AddMode.Event) }) { Text("＋日程") }
        }
      }
      state.writeError?.let { item { Text(it, color = colors.error) } }
      if (state.reviewDate != null) item { CalendarReview(state, calendar) }
      if (!demo && plan.draft == null && (plan.loading || plan.writing || plan.message != null || plan.readError != null)) {
        item { StudyNotice(study, plan) }
      }
      if (items.isEmpty() && state.error == null && !state.loading && !plan.loading && plan.readError == null) {
        item { Text("这一天没有安排", color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium) }
      }
      items(items, key = { it.key }) { item ->
        when (item) {
          is AgendaItem.Event -> EventBlock(item.event, item.label, !demo && !state.writing) { calendar.toggle(item.event) }
          is AgendaItem.Course -> CourseCard(item)
          is AgendaItem.Block -> StudyCard(item, overview?.subjects?.find { it.id == item.block.subjectId }, study,
            plan.ready)
        }
      }

      item(key = "todos-header") {
        HorizontalDivider(Modifier.padding(top = 10.dp), color = colors.outline.copy(alpha = .45f))
        Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
          Column(Modifier.weight(1f)) {
            Text("待办", style = MaterialTheme.typography.titleMedium)
            Text(if (list.available) "全局清单 · ${groups.active.size} 项未完成" else "全局清单",
              style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
          }
          TextButton(onClick = videos) { Text("视频待看") }
          TextButton(onClick = { add(AddMode.Todo) }) { Text("＋新建") }
        }
        todoHint(demo, list)?.let {
          Text(it, Modifier.padding(top = 8.dp), color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
        }
        if (list.needsReview) TodoReview(list, todos)
        list.error?.let { Text(it, color = colors.error) }
      }
      if (list.available) {
        if (groups.active.isEmpty() && list.error == null && !list.loading) {
          item { Text("没有未完成的待办", color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium) }
        }
        val enabled = !list.loading && !list.writing && !list.needsReview
        items(groups.active, key = { "todo-${it.id}" }) {
          TodoRow(it, today, enabled, Modifier.animateItem()) { todos.toggle(it) }
        }
        item(key = "completed") {
          Row(Modifier.animateItem().fillMaxWidth().heightIn(min = 48.dp)
            .clickable { expanded = !expanded }, verticalAlignment = Alignment.CenterVertically) {
            Icon(if (expanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
              if (expanded) "收起" else "展开", tint = colors.onSurfaceVariant)
            Text("已完成 (${groups.completed.size})", color = colors.onSurfaceVariant, style = MaterialTheme.typography.labelLarge)
          }
        }
        if (expanded) items(groups.completed, key = { "todo-${it.id}" }) {
          TodoRow(it, today, enabled, Modifier.animateItem()) { todos.toggle(it) }
        }
      }
    }
    if (wide) Surface(Modifier.weight(.52f).fillMaxHeight().padding(8.dp), shape = RoundedCornerShape(22.dp)) {
      companion()
    }
  }
}

@Composable
private fun EventBlock(event: CachedCalendarEvent, label: String, enabled: Boolean, toggle: () -> Unit) {
  val colors = MaterialTheme.colorScheme
  Surface(shape = RoundedCornerShape(16.dp), color = colors.surface) {
    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).padding(start = 10.dp, top = 12.dp, bottom = 12.dp),
      verticalAlignment = Alignment.CenterVertically) {
      Box(Modifier.width(4.dp).fillMaxHeight().clip(CircleShape)
        .background(if (event.completed) colors.outline else colors.primary))
      Column(Modifier.weight(1f).padding(start = 12.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = colors.primary)
        Text(event.title, style = MaterialTheme.typography.titleMedium,
          textDecoration = if (event.completed) TextDecoration.LineThrough else null)
        if (event.notes.isNotBlank()) Text(event.notes, style = MaterialTheme.typography.bodyMedium,
          color = colors.onSurfaceVariant)
      }
      IconToggleButton(checked = event.completed, onCheckedChange = { toggle() }, enabled = enabled) {
        Icon(if (event.completed) Icons.Outlined.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
          if (event.completed) "重开日程 ${event.title}" else "完成日程 ${event.title}")
      }
    }
  }
}

@Composable
fun RefreshButton(loading: Boolean, description: String, onClick: () -> Unit) {
  IconButton(onClick = onClick, enabled = !loading) {
    if (loading) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
    else Icon(Icons.Outlined.Refresh, description)
  }
}

@Composable
private fun TodoRow(todo: Todo, today: LocalDate, enabled: Boolean, modifier: Modifier, toggle: () -> Unit) {
  val colors = MaterialTheme.colorScheme
  val done = todo.status == "done"
  Surface(modifier, shape = RoundedCornerShape(16.dp), color = colors.surface) {
    Row(Modifier.fillMaxWidth().toggleable(done, enabled, Role.Checkbox) { toggle() }
      .heightIn(min = 52.dp).padding(end = 12.dp, top = 10.dp, bottom = 10.dp),
      verticalAlignment = Alignment.CenterVertically) {
      Box(Modifier.width(48.dp), contentAlignment = Alignment.Center) {
        Checkbox(checked = done, onCheckedChange = null, enabled = enabled)
      }
      Column(Modifier.weight(1f)) {
        Text(todo.title, style = MaterialTheme.typography.bodyLarge,
          textDecoration = if (done) TextDecoration.LineThrough else null)
        val detail = listOfNotNull(if (todo.status == "waiting") "等待中" else null, todo.projectName)
        if (detail.isNotEmpty()) Text(detail.joinToString(" · "), style = MaterialTheme.typography.bodyMedium,
          color = colors.onSurfaceVariant)
      }
      todo.dueDate?.let { due ->
        val (label, background, foreground) = when (todo.dueKind(today)) {
          DueKind.Overdue -> Triple("已逾期", colors.errorContainer, colors.onErrorContainer)
          DueKind.Today -> Triple("今天", colors.primaryContainer, colors.onPrimaryContainer)
          else -> Triple(due.takeLast(5), colors.surfaceVariant, colors.onSurfaceVariant)
        }
        Text(label, Modifier.padding(start = 6.dp).semantics { contentDescription = "截止 $due，$label" }
          .background(background, CircleShape).padding(horizontal = 10.dp, vertical = 4.dp),
          color = foreground, style = MaterialTheme.typography.labelMedium)
      }
    }
  }
}

@Composable
private fun CalendarGrid(page: CalendarPage, today: LocalDate, marked: Set<LocalDate>, show: (CalendarPage) -> Unit) {
  var pick by remember { mutableStateOf(false) }
  val unit = if (page.month) "月" else "周"
  val colors = MaterialTheme.colorScheme
  Surface(shape = RoundedCornerShape(20.dp), color = colors.surface) {
    Column(Modifier.fillMaxWidth().padding(6.dp).pointerInput(page) {
      var distance = 0f
      detectHorizontalDragGestures(
        onDragStart = { distance = 0f },
        onHorizontalDrag = { _, delta -> distance += delta },
        onDragEnd = {
          if (kotlin.math.abs(distance) > 42.dp.toPx()) show(page.step(if (distance < 0) 1 else -1))
        },
      )
    }) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        TextButton(onClick = { pick = true }, modifier = Modifier.weight(1f), contentPadding = PaddingValues(0.dp)) {
          Text("${page.date.year}.${page.date.monthValue}", style = MaterialTheme.typography.labelLarge)
          Icon(Icons.Outlined.ArrowDropDown, "选择年月日")
        }
        if (today != page.date) IconButton(onClick = { show(page.select(LocalDate.now())) }) {
          Text("今", color = colors.primary, modifier = Modifier.semantics { contentDescription = "回到今天" })
        }
        IconButton(onClick = { show(page.step(-1)) }, enabled = page.step(-1).date.year >= 1900) {
          Icon(Icons.Outlined.ChevronLeft, "上一$unit")
        }
        IconButton(onClick = { show(page.step(1)) }, enabled = page.step(1).date.year <= 2100) {
          Icon(Icons.Outlined.ChevronRight, "下一$unit")
        }
      }
      Row {
        "一二三四五六日".forEach {
          Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
            Text(it.toString(), color = colors.onSurfaceVariant, style = MaterialTheme.typography.labelMedium)
          }
        }
      }
      val range = page.visible
      val count = (range.last.toEpochDay() - range.first.toEpochDay() + 1).toInt()
      repeat(count / 7) { week ->
        Row {
          repeat(7) { index ->
            val day = range.first.plusDays(week * 7L + index)
            val active = day == page.date
            val color = when {
              active -> colors.onPrimary
              today == day -> colors.primary
              page.month && day.month != page.date.month -> if (isSystemInDarkTheme()) colors.onSurfaceVariant else colors.outline
              else -> colors.onSurface
            }
            Column(
              Modifier.weight(1f).heightIn(min = 44.dp).clip(RoundedCornerShape(14.dp))
                .background(when { active -> colors.primary; day == today -> colors.primaryContainer; else -> Color.Transparent })
                .clickable(enabled = day.year in 1900..2100) { show(page.select(day)) }
                .semantics {
                  selected = active
                  contentDescription = day.toString() + if (day in marked) " 有日程" else ""
                },
              horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
            ) {
              Text(day.dayOfMonth.toString(), color = color, style = MaterialTheme.typography.titleMedium)
              Box(Modifier.size(5.dp).clip(CircleShape).background(if (day in marked) color else Color.Transparent))
            }
          }
        }
      }
    }
  }
  if (pick) DateChoice(page.date, { show(page.select(it)) }) { pick = false }
}
