@file:OptIn(ExperimentalLayoutApi::class)

package site.knotcloud.persona.knowledge

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import site.knotcloud.persona.DateChoice
import site.knotcloud.persona.data.wordDay
import site.knotcloud.persona.video.shanghai
import java.time.Instant
import java.time.LocalDate

@Composable
internal fun KnowledgeWindow(model: Knowledge, state: Library, now: Instant, paired: Boolean) {
  var discard by remember { mutableStateOf(false) }
  val back = {
    when {
      state.busy -> Unit
      state.markdown != null -> model.hideMarkdown()
      state.editing -> discard = true
      state.detail -> model.back()
      else -> model.close()
    }
  }
  Dialog(onDismissRequest = back, properties = DialogProperties(usePlatformDefaultWidth = false)) {
    Surface(Modifier.fillMaxSize()) {
      BoxWithConstraints(Modifier.safeDrawingPadding().imePadding(), contentAlignment = Alignment.TopCenter) {
        val split = maxWidth >= 720.dp && state.detail
        val enabled = !state.busy && state.loaded
        val colors = MaterialTheme.colorScheme
        Column(Modifier.widthIn(max = if (split) 1140.dp else 760.dp).fillMaxSize().padding(horizontal = 16.dp)) {
          Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)) {
            if (state.detail) IconButton(back, enabled = !state.busy) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回") }
            val title = when {
              state.markdown != null -> "Markdown"
              state.editing -> if (state.selected == null) "存入知识库" else "编辑资料"
              else -> "知识库"
            }
            Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
            if (paired && state.question == null && !state.editing && state.markdown == null)
              IconButton({ model.refresh() }, enabled = !state.busy) { Icon(Icons.Outlined.Refresh, "刷新知识库") }
            if (!state.editing) IconButton(model::close, enabled = !state.busy) { Icon(Icons.Outlined.Close, "关闭知识库") }
          }
          if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
          state.notice?.let { Text(it, color = colors.primary, style = MaterialTheme.typography.bodyMedium) }
          state.error?.let {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Text(it, Modifier.weight(1f), color = colors.error, style = MaterialTheme.typography.bodyMedium)
              if (paired) TextButton({ model.refresh() }, enabled = !state.busy) { Text("刷新核对") }
            }
          }
          Row(Modifier.weight(1f).padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(18.dp)) {
            if (!state.detail || split) {
              Browse(model, state, now.atZone(shanghai).wordDay(), enabled && !state.editing, Modifier.weight(1f))
            }
            if (state.detail) {
              if (split) VerticalDivider()
              key(state.selected?.id, state.editing, state.markdown != null) {
                Article(model, state, Modifier.weight(1.25f))
              }
            }
          }
        }
      }
    }
    if (discard) AlertDialog(onDismissRequest = { discard = false }, title = { Text("放弃这次编辑？") },
      text = { Text("未保存的草稿只保留在当前窗口。") },
      dismissButton = { TextButton({ discard = false }) { Text("继续编辑") } },
      confirmButton = { TextButton({
        discard = false
        if (state.selected == null) model.close() else model.back()
      }) { Text("放弃") } })
  }
}

@Composable
private fun Browse(model: Knowledge, state: Library, today: LocalDate, enabled: Boolean, modifier: Modifier) {
  val colors = MaterialTheme.colorScheme
  val filters = state.filters
  val asking = state.question != null
  var input by remember(asking, filters.query) { mutableStateOf(state.question ?: filters.query) }
  var filter by remember { mutableStateOf(false) }
  val focus = LocalFocusManager.current
  val filtered = filters.category != null || filters.tag.isNotBlank() || filters.day != null
  LazyColumn(modifier.fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(8.dp),
    contentPadding = PaddingValues(bottom = 24.dp)) {
    item {
      FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        FilterChip(!asking, { model.askMode(false) }, enabled = enabled, label = { Text("资料") })
        FilterChip(asking, { model.askMode(true) }, enabled = enabled, label = { Text("提问") })
        if (!asking) {
          FilterChip(filtered, { filter = true }, enabled = enabled, label = { Text("筛选") },
            leadingIcon = { Icon(Icons.Outlined.Tune, null, Modifier.size(18.dp)) })
          FilterChip(filters.day == today, {
            model.refresh(filters.copy(day = if (filters.day == today) null else today))
          }, enabled = enabled, label = { Text("今日回顾") })
        }
      }
      OutlinedTextField(input, { input = it }, enabled = enabled, modifier = Modifier.fillMaxWidth(),
        label = { Text(if (asking) "向知识库提问" else "搜索资料") }, singleLine = true,
        trailingIcon = {
          IconButton({
            focus.clearFocus()
            if (asking) model.ask(input) else model.refresh(filters.copy(query = input))
          }, enabled = enabled && (!asking || input.isNotBlank())) {
            Icon(if (asking) Icons.Outlined.ArrowUpward else Icons.Outlined.Search, if (asking) "发送问题" else "搜索")
          }
        })
    }
    if (asking) {
      val answer = state.answer
      item {
        if (answer == null) Text("在已归档资料中查找依据。", color = colors.onSurfaceVariant)
        else {
          Text(state.question.orEmpty(), style = MaterialTheme.typography.titleMedium, color = colors.primary)
          Text(if (answer.sources.isEmpty()) "未找到匹配的资料。" else answer.answer,
            Modifier.padding(vertical = 10.dp))
          if (answer.sources.isNotEmpty()) Text("引用来源", style = MaterialTheme.typography.titleMedium)
        }
      }
      items(answer?.sources.orEmpty()) { source ->
        Surface({ model.select(source.id) }, enabled = enabled, color = colors.surfaceContainerLow,
          shape = MaterialTheme.shapes.medium) {
          Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(source.title, style = MaterialTheme.typography.titleMedium)
            Text(source.quote, style = MaterialTheme.typography.bodyMedium)
            Text(safeArticle(source.url) ?: "来源链接不可用", color = colors.primary,
              style = MaterialTheme.typography.bodySmall)
          }
        }
      }
    } else {
      item {
        Row(verticalAlignment = Alignment.CenterVertically) {
          val info = listOfNotNull(filters.query.takeIf { it.isNotBlank() },
            filters.category?.let { state.page.categories.path(it) }, filters.tag.takeIf { it.isNotBlank() }?.let { "#$it" },
            filters.day?.let { "$it 学习日 · 上海 03:00 切换" }, "${state.page.items.size} 条").joinToString(" · ")
          Text(info, Modifier.weight(1f), color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
          if (filtered || filters.query.isNotEmpty()) TextButton({ model.refresh(Filters()); input = "" }, enabled = enabled) {
            Text("清空筛选")
          }
        }
      }
      if (state.page.items.isEmpty() && enabled && state.error == null) item {
        Text(if (filtered || filters.query.isNotEmpty()) "没有匹配的资料" else "分享网页或视频到 Today，预览后存入知识库。",
          color = colors.onSurfaceVariant)
      }
      items(state.page.items, key = { it.id }) { card ->
        val selected = card.id == state.selected?.id
        Surface({ model.select(card.id) }, enabled = enabled, shape = MaterialTheme.shapes.large,
          color = if (selected) colors.primaryContainer else colors.surfaceContainerLow) {
          Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(card.meta(state.page.categories), color = colors.primary, style = MaterialTheme.typography.labelLarge)
            Text(card.title.ifBlank { card.url }, style = MaterialTheme.typography.titleMedium,
              maxLines = 2, overflow = TextOverflow.Ellipsis)
            val summary = card.summary.ifBlank { card.note }.ifBlank { card.statusLabel() }
            Text(summary, color = colors.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis,
              style = MaterialTheme.typography.bodyMedium)
            if (card.tags.isNotEmpty()) Text(card.tags.joinToString("  ") { "#$it" }, maxLines = 1,
              overflow = TextOverflow.Ellipsis, color = colors.primary, style = MaterialTheme.typography.labelMedium)
          }
        }
      }
    }
  }
  if (filter) FilterDialog(model, state, today) { filter = false }
}

internal fun List<Category>.path(id: String?): String {
  val names = mutableListOf<String>()
  val seen = mutableSetOf<String>()
  var next = id
  while (next != null && seen.add(next)) {
    val category = find { it.id == next } ?: break
    names.add(category.name)
    next = category.parentId
  }
  return names.reversed().joinToString(" / ").ifEmpty { "待整理" }
}

@Composable
internal fun Categories(categories: List<Category>, selected: String?, empty: String, enabled: Boolean,
  choose: (String?) -> Unit, manage: ((Category?) -> Unit)? = null) {
  var menu by remember { mutableStateOf(false) }
  Row(verticalAlignment = Alignment.CenterVertically) {
    Box(Modifier.weight(1f)) {
      OutlinedButton({ menu = true }, enabled = enabled, modifier = Modifier.fillMaxWidth()) {
        Text(if (selected == null) empty else categories.path(selected), Modifier.weight(1f))
        Icon(Icons.Outlined.ExpandMore, null)
      }
      DropdownMenu(menu, { menu = false }) {
        DropdownMenuItem({ Text(empty) }, { choose(null); menu = false })
        categories.forEach { item ->
          DropdownMenuItem({ Text(categories.path(item.id)) }, { choose(item.id); menu = false })
        }
      }
    }
    if (manage != null) {
      IconButton({ manage(null) }, enabled = enabled) { Icon(Icons.Outlined.CreateNewFolder, "新建分类") }
      categories.find { it.id == selected }?.let { current ->
        IconButton({ manage(current) }, enabled = enabled) { Icon(Icons.Outlined.Edit, "管理分类") }
      }
    }
  }
}

@Composable
private fun FilterDialog(model: Knowledge, state: Library, today: LocalDate, close: () -> Unit) {
  var draft by remember { mutableStateOf(state.filters) }
  var pick by remember { mutableStateOf(false) }
  var manage by remember { mutableStateOf(false) }
  var selected by remember { mutableStateOf<Category?>(null) }
  AlertDialog(onDismissRequest = close, title = { Text("筛选资料") },
    text = {
      Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Categories(state.page.categories, draft.category, "全部分类", true, { draft = draft.copy(category = it) }) {
          selected = it
          manage = true
        }
        OutlinedTextField(draft.tag, { draft = draft.copy(tag = it) }, label = { Text("标签") }, singleLine = true)
        Text("归档学习日 · 上海 03:00 切换")
        Row {
          OutlinedButton({ pick = true }) { Text(draft.day?.toString() ?: "选择日期") }
          if (draft.day != null) TextButton({ draft = draft.copy(day = null) }) { Text("不限日期") }
        }
      }
    },
    dismissButton = { TextButton(close) { Text("取消") } },
    confirmButton = { Button({ model.refresh(draft); close() }) { Text("应用") } })
  if (pick) DateChoice(draft.day ?: today, { draft = draft.copy(day = it) }) { pick = false }
  if (manage) CategoryDialog(model, state.page.categories, selected, { manage = false }, close)
}

@Composable
internal fun CategoryDialog(model: Knowledge, categories: List<Category>, item: Category?, cancel: () -> Unit,
  done: () -> Unit) {
  var name by remember { mutableStateOf(item?.name.orEmpty()) }
  var parent by remember { mutableStateOf(item?.parentId) }
  var deleting by remember { mutableStateOf(false) }
  AlertDialog(onDismissRequest = cancel, title = { Text(if (item == null) "新建分类" else "管理分类") },
    text = {
      if (deleting) Text("删除「${item?.name}」？资料会保留。")
      else Column(Modifier.verticalScroll(rememberScrollState())) {
        OutlinedTextField(name, { name = it }, label = { Text("分类名") }, singleLine = true)
        Categories(categories.filterNot { it.id == item?.id }, parent, "顶层分类", true, { parent = it })
        if (item != null) TextButton({ deleting = true }) { Text("删除分类", color = MaterialTheme.colorScheme.error) }
      }
    }, dismissButton = { TextButton(cancel) { Text("取消") } },
    confirmButton = { Button({
      model.category(item?.id, name.takeUnless { deleting }, parent)
      done()
    }, enabled = deleting || name.isNotBlank()) { Text(if (deleting) "确认删除" else "保存分类") } })
}
