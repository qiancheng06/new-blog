package site.knotcloud.persona

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ProjectSettings(projects: Projects, show: Boolean, handled: () -> Unit) {
  var open by rememberSaveable { mutableStateOf(false) }
  LaunchedEffect(show) {
    if (show) {
      open = true
      projects.list()
      handled()
    }
  }
  val state by projects.state.collectAsState()
  val orca by projects.bridge.state.collectAsState()
  Card {
    ListItem(headlineContent = { Text("项目进展") }, leadingContent = { Icon(Icons.Outlined.Folder, null) },
      trailingContent = { Icon(Icons.Outlined.ChevronRight, null) },
      modifier = Modifier.clickable { open = true; projects.list() })
  }
  if (!open) return
  ModalBottomSheet(containerColor = MaterialTheme.colorScheme.surface, onDismissRequest = { open = false }, sheetMaxWidth = 680.dp,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
    Column(Modifier.fillMaxWidth().fillMaxHeight(.88f).padding(horizontal = 16.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text("项目进展", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
        RefreshButton(state.busy, "刷新项目") { projects.list() }
      }
      state.message?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(vertical = 10.dp)) {
        val page = state.page ?: return@LazyColumn
        if (page.items.isEmpty()) item { Text("暂无项目") }
        page.items.forEach { project ->
          val selected = project.id == state.selected
          item("project-${project.id}") {
            Card(onClick = { projects.select(project.id) }, enabled = !state.busy) {
              Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(project.name, style = MaterialTheme.typography.titleMedium)
                Text("${project.stage ?: "未设阶段"} · ${project.progressPercent?.let { "$it%" } ?: "未设进度"}")
                project.latestProgress?.let {
                  it.badge?.let { badge -> LabelPill(badge) }
                  Text(it.summary)
                }
                if (selected && state.timeline != null) ProgressEditor(projects, !state.busy)
                else Text("查看时间线 →", color = MaterialTheme.colorScheme.primary)
              }
            }
          }
          if (!selected) return@forEach
          if (orca.id == project.id) orcaSection(project.id, orca, projects.bridge)
          val timeline = state.timeline ?: return@forEach
          if (timeline.items.isEmpty()) item { Text("暂无进展") }
          items(timeline.items, key = { "entry-${it.id}" }) { entry ->
            var confirming by remember { mutableStateOf(false) }
            Column(Modifier.padding(start = 16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
              entry.badge?.let { LabelPill(it) }
              Text(listOfNotNull(entry.createdAt, entry.stage, entry.progressPercent?.let { "$it%" }).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall)
              Text(entry.summary)
              entry.nextStep?.let { Text("下一步 · $it") }
              TextButton({ confirming = true }, enabled = !state.busy) { Text("撤回") }
              HorizontalDivider()
            }
            if (confirming) AlertDialog({ confirming = false }, title = { Text("撤回这条进展？") },
              text = { Text(entry.summary, Modifier.verticalScroll(rememberScrollState())) },
              confirmButton = { TextButton({ confirming = false; projects.change(entry = entry.id) },
                enabled = !state.busy) { Text("确认撤回") } },
              dismissButton = { TextButton({ confirming = false }) { Text("取消") } })
          }
          if (timeline.items.size < timeline.total) item {
            TextButton({ projects.select(project.id, true) }, enabled = !state.busy) { Text("更早进展") }
          }
        }
        if (page.items.size < page.total) item {
          TextButton({ projects.list(true) }, enabled = !state.busy) { Text("更多项目") }
        }
      }
    }
  }
}

@Composable
private fun ProgressEditor(projects: Projects, enabled: Boolean) {
  var open by rememberSaveable { mutableStateOf(false) }
  FilledTonalButton({ open = true }, enabled = enabled) { Text("＋ 新增进展") }
  if (!open) return
  var summary by rememberSaveable { mutableStateOf("") }
  var stage by rememberSaveable { mutableStateOf("") }
  var percent by rememberSaveable { mutableStateOf("") }
  AlertDialog({ open = false }, title = { Text("新增进展") }, text = {
    Column(Modifier.verticalScroll(rememberScrollState())) {
      OutlinedTextField(summary, { summary = it }, label = { Text("进展 · 2000 字内") }, maxLines = 5)
      OutlinedTextField(stage, { stage = it }, label = { Text("阶段（选填）") }, singleLine = true)
      OutlinedTextField(percent, { percent = it }, label = { Text("百分比 0–100（选填）") }, singleLine = true)
    }
  }, confirmButton = {
    TextButton({
      projects.change(ProgressChange(summary.trim(), stage.trim().ifBlank { null }, percent.toIntOrNull()))
      open = false
    }, enabled = enabled && summary.trim().length in 1..2000 && stage.trim().length <= 120 &&
      (percent.isBlank() || percent.toIntOrNull() in 0..100)) { Text("保存") }
  }, dismissButton = { TextButton({ open = false }) { Text("取消") } })
}
