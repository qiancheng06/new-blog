@file:OptIn(ExperimentalLayoutApi::class)

package site.knotcloud.persona.knowledge

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.wordDay
import site.knotcloud.persona.video.parseVideoLink
import site.knotcloud.persona.video.shanghai
import java.time.Instant

internal fun KnowledgeCard.meta(categories: List<Category>): String {
  val platform = when (source) {
    "bilibili" -> "B站"
    "douyin" -> "抖音"
    else -> "网页"
  }
  val day = Instant.parse(createdAt).atZone(shanghai).wordDay()
  return "$platform · ${categories.path(categoryId)} · $day"
}

internal fun KnowledgeCard.statusLabel() = when (status) {
  "failed" -> "提取失败，链接已保留。可补充正文或重试。"
  "ready" -> "已归档"
  else -> "仅存链接，可补充正文或字幕。"
}

@Composable
internal fun Article(model: Knowledge, state: Library, modifier: Modifier) {
  val item = state.selected
  val draft = state.draft
  val colors = MaterialTheme.colorScheme
  val enabled = !state.busy
  val scroll = rememberScrollState()
  LaunchedEffect(state.conflict) { if (state.conflict != null) scroll.scrollTo(0) }
  Column(modifier.fillMaxHeight().verticalScroll(scroll).padding(bottom = 24.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp)) {
    if (state.markdown != null) {
      SelectionContainer { Text(state.markdown) }
    } else if (draft != null) {
      Editor(model, state, draft)
    } else if (item != null) {
      var deleting by remember { mutableStateOf(false) }
      Text(item.meta(state.page.categories), color = colors.primary, style = MaterialTheme.typography.labelLarge)
      Text(item.title.ifBlank { "未命名资料" }, style = MaterialTheme.typography.headlineSmall)
      if (item.tags.isNotEmpty()) Text(item.tags.joinToString("  ") { "#$it" }, color = colors.primary)
      Source(item.url)
      if (item.summary.isNotBlank() || item.points.isNotEmpty()) {
        Surface(shape = MaterialTheme.shapes.large, color = colors.surfaceContainerLow) {
          Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("摘要与要点", style = MaterialTheme.typography.titleMedium, color = colors.primary)
            SelectionContainer {
              Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (item.summary.isNotBlank()) Text(item.summary)
                item.points.forEach { Text("•  $it", style = MaterialTheme.typography.bodyMedium) }
              }
            }
          }
        }
      }
      if (item.status != "ready" || item.summary.isBlank()) Text(item.statusLabel(), color = colors.onSurfaceVariant)
      if (item.note.isNotBlank()) {
        Text("我的批注", style = MaterialTheme.typography.titleMedium)
        SelectionContainer { Text(item.note) }
      }
      FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button({ model.edit(item.draft()) }, enabled = enabled) { Text("编辑资料") }
        OutlinedButton(model::showMarkdown, enabled = enabled) { Text("查看 Markdown") }
      }
      if (item.content.isNotBlank()) {
        HorizontalDivider()
        Text(if (item.source == "web") "归档正文" else "字幕或正文", style = MaterialTheme.typography.titleMedium)
        SelectionContainer { Text(item.content, style = MaterialTheme.typography.bodyMedium) }
      }
      TextButton({ deleting = true }, enabled = enabled) { Text("删除资料", color = colors.error) }
      if (deleting) AlertDialog(onDismissRequest = { deleting = false }, title = { Text("删除这条资料？") },
        text = { Text("正文和批注也会从知识库删除。") },
        dismissButton = { TextButton({ deleting = false }) { Text("取消") } },
        confirmButton = { TextButton({ deleting = false; model.remove() }) { Text("确认删除", color = colors.error) } })
    }
  }
}

@Composable
private fun Source(url: String) {
  val context = LocalContext.current
  var failed by remember(url) { mutableStateOf(false) }
  val safe = safeArticle(url)
  if (safe == null) Text("来源链接不可安全打开", color = MaterialTheme.colorScheme.error)
  else {
    TextButton({
      failed = runCatching {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(safe)).addCategory(Intent.CATEGORY_BROWSABLE))
      }.isFailure
    }, contentPadding = PaddingValues(vertical = 4.dp)) {
      Text("原链接 ↗  $safe", Modifier.fillMaxWidth(), style = MaterialTheme.typography.bodyMedium)
    }
    if (failed) Text("无法打开链接，请检查浏览器。", color = MaterialTheme.colorScheme.error)
  }
}

@Composable
private fun Editor(model: Knowledge, state: Library, draft: ArchiveDraft) {
  val colors = MaterialTheme.colorScheme
  val enabled = !state.busy
  var create by remember { mutableStateOf(false) }
  var extract by remember { mutableStateOf(false) }
  val video = parseVideoLink(draft.url)
  state.conflict?.let { latest ->
    Surface(color = colors.secondaryContainer, shape = MaterialTheme.shapes.medium) {
      Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("最新版本 · ${latest.title}", style = MaterialTheme.typography.titleMedium)
        Text("${state.page.categories.path(latest.categoryId)} · ${latest.tags.joinToString()}")
        Text("批注 · ${latest.note}")
        Text("正文 · ${latest.content}", Modifier.heightIn(max = 150.dp).verticalScroll(rememberScrollState()))
        Text("合并会保留你改过的字段，其余采用最新版本。请再次确认保存。", style = MaterialTheme.typography.bodySmall)
        FlowRow {
          TextButton(model::back, enabled = enabled) { Text("放弃草稿") }
          Button(model::reconcile, enabled = enabled) { Text("合并草稿") }
        }
      }
    }
  }
  Text(video?.label ?: "网页文章", style = MaterialTheme.typography.labelLarge, color = colors.primary)
  Source(draft.url)
  OutlinedTextField(draft.title, { model.edit(draft.copy(title = it)) }, enabled = enabled, singleLine = true,
    label = { Text(if (state.selected == null) "标题（可选）" else "标题") }, modifier = Modifier.fillMaxWidth())
  OutlinedTextField(draft.content, { model.edit(draft.copy(content = it)) }, enabled = enabled,
    label = { Text(if (video == null) "补充正文" else "补充字幕或正文") }, minLines = 2, maxLines = 7,
    modifier = Modifier.fillMaxWidth())
  OutlinedTextField(draft.note, { model.edit(draft.copy(note = it)) }, enabled = enabled,
    label = { Text("我的批注") }, maxLines = 4, modifier = Modifier.fillMaxWidth())
  OutlinedTextField(draft.tags, { model.edit(draft.copy(tags = it)) }, enabled = enabled,
    label = { Text("标签，逗号分隔") }, singleLine = true, modifier = Modifier.fillMaxWidth())
  Categories(state.page.categories, draft.category, "待整理", state.loaded && enabled,
    { model.edit(draft.copy(category = it)) }, { create = true })
  if (create) CategoryDialog(model, state.page.categories, null, { create = false }, { create = false })
  Text("仅保存链接和填写的内容。不会读取平台收藏。", color = colors.onSurfaceVariant,
    style = MaterialTheme.typography.bodySmall)
  Button({ model.save() }, enabled = state.canSave, modifier = Modifier.fillMaxWidth()) {
    Text(if (state.selected == null) "确认存入知识库" else "保存修改")
  }
  if (draft.content.isBlank() && state.conflict == null) {
    OutlinedButton({ extract = true }, enabled = enabled && state.loaded &&
      (state.selected == null || draft.title.isNotBlank()), modifier = Modifier.fillMaxWidth()) {
      Text(if (state.selected?.status == "failed") "重试提取公开内容…" else "保存并提取公开内容…")
    }
    if (extract) AlertDialog(onDismissRequest = { extract = false }, title = { Text("允许本次提取？") },
      text = { Text("保存时允许工作台访问这条公开链接并尝试提取正文或字幕。不会使用你的平台登录状态。") },
      dismissButton = { TextButton({ extract = false }) { Text("取消") } },
      confirmButton = { Button({ extract = false; model.save(extract = true) }) { Text("允许并保存") } })
  }
}
