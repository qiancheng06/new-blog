package site.knotcloud.persona

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*
import site.knotcloud.persona.video.parseVideoLink
import java.time.LocalDate

internal fun todoHint(demo: Boolean, list: TodoState) = when {
  demo -> "在 Settings 配对后即可使用待办。"
  list.unsupported -> "当前服务暂不支持待办，升级后可刷新。"
  list.loading && !list.available -> "正在读取待办…"
  else -> null
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
internal fun QuickAddSheet(draft: QuickDraft, persona: PersonaViewModel, calendar: CalendarViewModel, today: LocalDate,
  pickupText: ((String) -> Unit)? = null) {
  val editor = persona.quickAdd
  val user by persona.state.collectAsState()
  val state by calendar.state.collectAsState()
  val cache by calendar.cache.collectAsState()
  val list by persona.todos.state.collectAsState()
  val snapshot = state.snapshot(cache)
  val tags = snapshot.tags.ifEmpty { cache.tags }
  val tag = if (draft.event.tagId == null) tags.firstOrNull() else tags.find { it.id == draft.event.tagId }
  val saving = editor.saving
  val event = draft.mode == AddMode.Event
  val todo = draft.mode == AddMode.Todo
  val reviewing = (event && state.reviewDate != null) || (todo && list.needsReview)
  val enabled = !saving && !reviewing
  val ready = when (draft.mode) {
    AddMode.Event -> user.paired && !state.writing && tag != null
    AddMode.Todo -> user.paired && list.available && !list.writing && !list.loading
    AddMode.Capture -> !user.busy
  }
  val problem = draft.problem()
  val colors = MaterialTheme.colorScheme
  ModalBottomSheet(
    onDismissRequest = editor::dismiss,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = {
      it != SheetValue.Hidden || !editor.saving
    }),
    containerColor = colors.surface,
    contentWindowInsets = { WindowInsets.safeDrawing },
    dragHandle = null,
  ) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 12.dp)) {
      Row(Modifier.fillMaxWidth().selectableGroup().background(colors.surfaceVariant, CircleShape).padding(3.dp)) {
        AddMode.entries.forEach { mode ->
          val active = draft.mode == mode
          Box(Modifier.weight(1f).heightIn(min = 48.dp).clip(CircleShape)
            .background(if (active) colors.primary else Color.Transparent)
            .selectable(active, enabled = !saving, role = Role.Tab, onClick = { editor.edit(draft.copy(mode = mode)) }),
            contentAlignment = Alignment.Center) {
            Text(mode.label, style = MaterialTheme.typography.labelLarge,
              color = if (active) colors.onPrimary else colors.onSurfaceVariant)
          }
        }
      }
      val scroll = rememberScrollState()
      LaunchedEffect(draft.mode) { scroll.scrollTo(0) }
      Column(Modifier.weight(1f, fill = false).verticalScroll(scroll).padding(vertical = 10.dp)) {
        OutlinedTextField(draft.text, { editor.edit(draft.copy(text = it)) },
          label = { Text(if (event || todo) "标题" else "此刻在想什么？") },
          minLines = if (event || todo) 1 else 3, maxLines = if (event || todo) 3 else 6,
          enabled = enabled, modifier = Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large)
        val video = remember(draft.text) { parseVideoLink(draft.text) }
        if (video != null) TextButton({
          editor.dismiss()
          persona.videos.open(video)
        }, enabled = enabled) { Text("预览待看 · ${video.label}") }
        else if (pickupText != null && draft.text.isNotBlank() && draft.text.length <= 8192)
          TextButton({ editor.dismiss(); pickupText(draft.text) }, enabled = enabled) { Text("在本机识别取件信息") }
        when (draft.mode) {
          AddMode.Event -> EventEditor(draft.event, tags, tag, enabled) { editor.edit(draft.copy(event = it)) }
          AddMode.Todo -> DueChoices(draft.due, today, enabled) { editor.edit(draft.copy(due = it)) }
          AddMode.Capture -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("note" to "笔记", "idea" to "想法", "journal" to "日记").forEach { (type, label) ->
              FilterChip(colors = choiceColors(), selected = draft.type == type, enabled = enabled,
                onClick = { editor.edit(draft.copy(type = type)) }, label = { Text(label) })
            }
          }
        }
      }
      if (reviewing) {
        if (event) {
          val title = state.review?.title
          CalendarReview(state, calendar, snapshot.events.count { it.title == title }.takeIf { title == draft.text.trim() })
        } else {
          val title = list.reviewTitle
          TodoReview(list, persona.todos, list.items.count { it.title == title }.takeIf { title == draft.text.trim() })
        }
      } else {
        val hint = when {
          todo -> todoHint(!user.paired, list) ?: list.error?.takeUnless { list.available }
          event && !user.paired -> "在 Settings 配对后即可创建日程。"
          event && tag == null -> state.error ?: if (state.loading) "正在读取标签…" else "请选择标签或刷新日历。"
          !event && !user.paired -> "本地演示 · 仅在本次会话中保留"
          else -> null
        }
        val error = problem ?: editor.error
        if (error != null || hint != null) Text(error ?: hint.orEmpty(), Modifier.padding(bottom = 8.dp),
          color = if (error != null) colors.error else colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
      }
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        TextButton(onClick = editor::dismiss, enabled = !saving) { Text("取消") }
        Button(onClick = { editor.save(calendar, persona.todos, tag, user.paired, persona::saveCapture) },
          enabled = enabled && ready && problem == null && draft.text.isNotBlank(),
          modifier = Modifier.weight(1f).heightIn(min = 48.dp)) {
          Text(if (saving) "正在保存…" else "保存${draft.mode.label}")
        }
      }
    }
  }
}

@Composable
private fun choiceColors() = FilterChipDefaults.filterChipColors(
  selectedContainerColor = MaterialTheme.colorScheme.primaryContainer,
  selectedLabelColor = MaterialTheme.colorScheme.onPrimaryContainer,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DueChoices(due: LocalDate?, today: LocalDate, enabled: Boolean, select: (LocalDate?) -> Unit) {
  var pick by remember { mutableStateOf(false) }
  val tomorrow = today.plusDays(1)
  Text(due?.let { "截止日期 · $it" } ?: "截止日期（可选）", Modifier.padding(top = 12.dp),
    style = MaterialTheme.typography.bodyMedium)
  FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    listOf(null to "无日期", today to "今天", tomorrow to "明天").forEach { (date, label) ->
      FilterChip(colors = choiceColors(), selected = due == date, enabled = enabled, onClick = { select(date) }, label = { Text(label) })
    }
    FilterChip(colors = choiceColors(), selected = due != null && due != today && due != tomorrow, enabled = enabled,
      onClick = { pick = true }, label = { Text("选日期") })
  }
  if (pick) DateChoice(due ?: today, select) { pick = false }
}

@Composable
internal fun CalendarReview(state: CalendarUiState, calendar: CalendarViewModel, matches: Int? = null) {
  val date = state.reviewDate ?: return
  val onDate = state.page.date == date
  Review("$date 日程", matches, state.loading, onDate && state.error == null, calendar::reviewed) {
    if (!onDate) calendar.show(state.page.select(date))
    calendar.refresh()
  }
}

@Composable
internal fun TodoReview(list: TodoState, todos: Todos, matches: Int? = null) {
  Review("待办", matches, list.loading, list.available && list.error == null, todos::reviewed) { todos.refresh() }
}

@Composable
private fun Review(
  title: String, matches: Int?, loading: Boolean, ready: Boolean, reviewed: () -> Unit, refresh: () -> Unit,
) {
  val result = when {
    loading -> "正在刷新…"
    !ready -> "请刷新后核对。"
    matches != null -> "列表中同标题有 $matches 条，请核对后再操作。"
    else -> "请在 Today 核对列表，避免重复添加。"
  }
  Row(verticalAlignment = Alignment.CenterVertically) {
    Text("$title 写入结果不确定。$result", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
    TextButton(enabled = !loading, onClick = if (ready) reviewed else refresh) { Text(if (ready) "已核对" else "刷新") }
  }
}
