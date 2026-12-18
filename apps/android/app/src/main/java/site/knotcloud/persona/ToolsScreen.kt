package site.knotcloud.persona

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*
import java.time.LocalDate

@Composable
fun ToolsScreen(persona: PersonaViewModel) {
  val state by persona.state.collectAsState()
  val todos = persona.todos
  val list by todos.state.collectAsState()
  LaunchedEffect(state.calendarKey) { if (state.paired) persona.refreshCaptures() }
  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    item {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text("Tools", Modifier.weight(1f), style = MaterialTheme.typography.headlineMedium)
        if (state.paired) RefreshButton(list.loading || state.loadingCaptures, "刷新工具") {
          todos.refresh()
          persona.refreshCaptures()
        } else Text("本地演示", color = MaterialTheme.colorScheme.onSurfaceVariant)
      }
    }
    if (list.available) {
      item {
        Row(verticalAlignment = Alignment.CenterVertically) {
          Text("待办", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
          TextButton(onClick = { todos.edit(true) }, enabled = !list.loading && !list.writing && !list.needsReview) { Text("+ 待办") }
        }
      }
      if (list.items.isEmpty()) item { Text("还没有待办", color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
    if (!list.editing && (list.needsReview || list.error != null)) item { TodoFeedback(list, todos) }
    items(list.items, key = { "todo-${it.id}" }) { TodoRow(it, list, todos) }
    item { Text("最近速记", style = MaterialTheme.typography.titleMedium) }
    state.capturesError?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
    if (state.captures.isEmpty() && !state.loadingCaptures && state.capturesError == null) {
      item { Text("点中央 + 记下第一条", color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
    items(state.captures, key = { "capture-${it.id}" }) {
      Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Text(it.text, modifier = Modifier.fillMaxWidth().padding(14.dp))
      }
    }
  }
  if (list.editing) TodoEditor(list, todos)
}

@Composable
fun TodoRow(todo: Todo, list: TodoState, todos: Todos) {
  CheckRow(todo.title, todo.status == "done", !list.loading && !list.writing && !list.needsReview, { todos.toggle(todo) }) {
    val detail = listOfNotNull(if (todo.status == "waiting") "等待中" else null, todo.dueDate?.let { "截止 $it" }, todo.projectName)
    if (detail.isNotEmpty()) Text(detail.joinToString(" · "), style = MaterialTheme.typography.bodyMedium,
      color = MaterialTheme.colorScheme.onSurfaceVariant)
  }
}

@Composable
fun TodoFeedback(list: TodoState, todos: Todos) {
  Column {
    if (list.needsReview) {
      Text("待办写入结果不确定，请先核对刷新后的列表，避免重复添加。")
      if (!list.loading && list.error == null) TextButton(onClick = todos::reviewed) { Text("已核对") }
    }
    list.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
  }
}

@Composable
private fun TodoEditor(list: TodoState, todos: Todos) {
  var title by rememberSaveable { mutableStateOf("") }
  var due by rememberSaveable { mutableStateOf<LocalDate?>(null) }
  var pick by remember { mutableStateOf(false) }
  AlertDialog(
    onDismissRequest = { todos.edit(false) },
    title = { Text("新建待办") },
    text = {
      Column(Modifier.verticalScroll(rememberScrollState())) {
        OutlinedTextField(title, { title = it }, label = { Text("标题") }, enabled = !list.writing,
          modifier = Modifier.fillMaxWidth(), maxLines = 5, isError = title.length > 500)
        Row {
          TextButton(onClick = { pick = true }, enabled = !list.writing) { Text(due?.let { "截止 $it" } ?: "截止日期（可选）") }
          if (due != null) TextButton(onClick = { due = null }, enabled = !list.writing) { Text("清除") }
        }
        if (title.length > 500) Text("标题最多 500 字", color = MaterialTheme.colorScheme.error)
        list.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      }
    },
    confirmButton = {
      TextButton(onClick = { todos.create(TodoCreate(title.trim(), due?.toString())) },
        enabled = !list.writing && !list.loading && title.isNotBlank() && title.length <= 500) {
        Text(if (list.writing) "保存中…" else "保存")
      }
    },
    dismissButton = { TextButton(onClick = { todos.edit(false) }, enabled = !list.writing) { Text("取消") } },
  )
  if (pick) DateChoice(due ?: LocalDate.now(), { due = it }) { pick = false }
}
