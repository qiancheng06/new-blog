package site.knotcloud.persona

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
fun TodayScreen(calendar: CalendarViewModel, todos: Todos) {
  val list by todos.state.collectAsState()
  val state by calendar.state.collectAsState()
  val cache by calendar.cache.collectAsState()
  val page = state.page
  val today = LocalDate.now()
  val demo = state.deviceId == null
  val snapshot = state.snapshot(cache)
  val zone = ZoneId.systemDefault()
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
  val tags = snapshot.tags.ifEmpty { cache.tags }
  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    item {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text("Today", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.weight(1f))
        if (demo) Text("演示数据", color = MaterialTheme.colorScheme.onSurfaceVariant)
        else RefreshButton(state.loading || list.loading, "刷新日历和待办") {
          calendar.refresh()
          todos.refresh()
        }
        IconButton(onClick = { calendar.show(page.copy(month = !page.month)) }) {
          if (page.month) Icon(Icons.Outlined.ViewWeek, "切换到周视图")
          else Icon(Icons.Outlined.CalendarMonth, "切换到完整月历")
        }
      }
    }
    item { CalendarGrid(page, today, days.filterValues { it.isNotEmpty() }.keys, calendar::show) }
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
        Text(page.date.format(DateTimeFormatter.ofPattern("M月d日 EEEE", Locale.CHINA)),
          Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        if (!demo) {
          TextButton(enabled = !state.writing, onClick = { calendar.edit(true) }) { Text("+ 日程") }
        }
      }
    }
    if (!state.editing) state.writeError?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
    if (selected.isEmpty() && state.error == null && !state.loading) {
      item { Text("这一天没有安排", color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
    items(selected, key = { it.first.id }) { (event, local) ->
      CheckRow(event.title, event.completed, !demo && !state.writing, { calendar.toggle(event) }) {
        val label = if (local.days.first == local.days.last) local.label.removePrefix("${page.date} ") else local.label
        Text(label, style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.primary)
        if (event.notes.isNotBlank()) Text(event.notes, style = MaterialTheme.typography.bodyMedium)
      }
    }
    val open = list.items.filter { it.status == "open" || it.status == "waiting" }.take(3)
    if (open.isNotEmpty()) {
      item { Text("待办", style = MaterialTheme.typography.titleMedium) }
      items(open, key = { "todo-${it.id}" }) { TodoRow(it, list, todos) }
    }
    if (list.needsReview || (list.error != null && list.error != state.error)) item { TodoFeedback(list, todos) }
  }
  if (state.editing) EventEditor(page.date, tags, state.writing, state.writeError,
    onSave = calendar::create, onDismiss = { calendar.edit(false) })
}

@Composable
fun RefreshButton(loading: Boolean, description: String, onClick: () -> Unit) {
  IconButton(onClick = onClick, enabled = !loading) {
    if (loading) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
    else Icon(Icons.Outlined.Refresh, description)
  }
}

@Composable
fun CheckRow(title: String, done: Boolean, enabled: Boolean, toggle: () -> Unit, detail: @Composable () -> Unit) {
  Surface(shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.surface) {
    Row(Modifier.fillMaxWidth().toggleable(done, enabled, Role.Checkbox) { toggle() }
      .padding(end = 14.dp, top = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
      Box(Modifier.width(48.dp), contentAlignment = Alignment.Center) {
        Checkbox(checked = done, onCheckedChange = null, enabled = enabled)
      }
      Column(Modifier.weight(1f)) {
        Text(title, style = MaterialTheme.typography.bodyLarge, textDecoration = if (done) TextDecoration.LineThrough else null)
        detail()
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
        TextButton(onClick = { pick = true }, modifier = Modifier.weight(1f)) {
          Text("${page.date.year}年${page.date.monthValue}月", style = MaterialTheme.typography.titleMedium)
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
              page.month && day.month != page.date.month -> colors.outline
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
