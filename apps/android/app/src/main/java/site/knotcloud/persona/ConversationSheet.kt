package site.knotcloud.persona

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@Composable
internal fun ConversationHeader(
  chats: Conversations, state: ConversationState, refreshing: Boolean, paired: Boolean,
) {
  val manage = paired && !state.legacy
  Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
    if (manage) IconButton(onClick = chats::openSheet) {
      Icon(Icons.Outlined.History, contentDescription = "历史对话")
    }
    Text(
      if (manage) state.index.current?.title ?: "主对话" else "Persona",
      Modifier.weight(1f).clickable(enabled = manage, onClick = chats::openSheet).padding(10.dp),
      style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis,
    )
    if (!paired) Text("本地演示", color = MaterialTheme.colorScheme.onSurfaceVariant)
    else IconButton(onClick = chats::refresh, enabled = !refreshing) {
      if (refreshing) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
      else Icon(Icons.Outlined.Refresh, contentDescription = "刷新聊天")
    }
    if (manage) IconButton(onClick = chats::create, enabled = !state.writing) {
      Icon(Icons.Outlined.AddComment, contentDescription = "新建对话")
    }
  }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ConversationSheet(chats: Conversations, state: ConversationState) {
  var rename by remember { mutableStateOf<ConversationSummary?>(null) }
  ModalBottomSheet(
    onDismissRequest = chats::closeSheet, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = MaterialTheme.colorScheme.surface,
  ) {
    Column(Modifier.fillMaxWidth().fillMaxHeight(.88f).padding(horizontal = 16.dp)) {
      OutlinedTextField(
        value = state.query, onValueChange = { chats.search(it) }, singleLine = true,
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(20.dp),
        placeholder = { Text("搜索标题或消息", maxLines = 1) },
        leadingIcon = { Icon(Icons.Outlined.Search, null) },
        trailingIcon = {
          if (state.query.isNotEmpty()) IconButton(onClick = { chats.search("") }) {
            Icon(Icons.Outlined.Close, "清空搜索")
          }
        },
      )
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        TextButton(onClick = chats::create, enabled = !state.writing) {
          Icon(Icons.Outlined.Add, null, Modifier.size(18.dp))
          Text("新建对话")
        }
        Spacer(Modifier.weight(1f))
        Text("显示已归档", style = MaterialTheme.typography.labelMedium)
        Spacer(Modifier.width(6.dp))
        Switch(checked = state.includeArchived, onCheckedChange = { chats.search(state.query, it) })
      }
      val error = state.searchError ?: state.error
      if (error != null) Row(verticalAlignment = Alignment.CenterVertically) {
        Text(error, Modifier.weight(1f), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
        TextButton(onClick = chats::refresh) { Text("重试") }
      }
      val loading = state.loading || state.searching || state.writing
      if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
      val visible = state.visible
      if (!loading && visible.isEmpty() && error == null) {
        Text(if (state.query.isBlank()) "暂无对话" else "没有匹配的对话", Modifier.padding(16.dp))
      }
      LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        items(visible, key = { it.conversationId }) { item ->
          ConversationRow(item, item.conversationId == state.index.selected, chats, state.writing) { rename = item }
        }
      }
    }
  }
  rename?.let { item ->
    var input by remember(item.conversationId) { mutableStateOf(item.title) }
    val title = conversationTitle(input)
    AlertDialog(
      onDismissRequest = { rename = null }, title = { Text("重命名对话") },
      text = {
        OutlinedTextField(
          value = input, onValueChange = { input = it }, singleLine = true, isError = title == null,
          supportingText = { Text("请输入 1–60 个字符") },
        )
      },
      confirmButton = {
        TextButton(enabled = title != null && !state.writing, onClick = {
          chats.rename(item, input)
          rename = null
        }) { Text("保存") }
      },
      dismissButton = { TextButton(onClick = { rename = null }) { Text("取消") } },
    )
  }
}

@Composable
private fun ConversationRow(
  item: ConversationSummary, current: Boolean, chats: Conversations, writing: Boolean, rename: () -> Unit,
) {
  var menu by remember { mutableStateOf(false) }
  val colors = MaterialTheme.colorScheme
  Surface(
    shape = RoundedCornerShape(16.dp),
    color = if (current) colors.primaryContainer.copy(alpha = .65f) else colors.surface,
  ) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
      Column(Modifier.weight(1f).clickable(enabled = !writing) { chats.select(item) }.padding(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
          Text(item.title, Modifier.weight(1f).padding(end = 4.dp), maxLines = 1,
            overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleMedium)
          Text(relativeTime(item.updatedAt), style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
          val source = item.lastOrigin?.let { if (it.channel == "web") "工作台" else it.label }
          listOfNotNull(if (item.archivedAt != null) "已归档" else null, source).forEach { label ->
            Text(label, Modifier.padding(end = 6.dp).widthIn(max = 60.dp), maxLines = 1,
              overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelSmall, color = colors.primary)
          }
          Text(item.lastMessagePreview ?: "暂无消息", maxLines = 1, overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
        }
      }
      if (!item.isDefault && item.archivedAt != null) IconButton(onClick = { chats.restore(item) }, enabled = !writing) {
        Icon(Icons.Outlined.Unarchive, "恢复对话")
      }
      Box {
        IconButton(onClick = { menu = true }, enabled = !writing) { Icon(Icons.Outlined.MoreHoriz, "对话选项") }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
          DropdownMenuItem(text = { Text("重命名") }, onClick = { menu = false; rename() })
          if (!item.isDefault && item.archivedAt == null) {
            DropdownMenuItem(text = { Text("归档") }, onClick = { menu = false; chats.archive(item) })
          }
        }
      }
    }
  }
}

private fun relativeTime(value: String): String {
  val time = runCatching { Instant.parse(value) }.getOrNull() ?: return ""
  val age = Duration.between(time, Instant.now())
  return when {
    age.toMinutes() < 1 -> "刚刚"
    age.toHours() < 1 -> "${age.toMinutes()} 分钟前"
    age.toDays() < 1 -> "${age.toHours()} 小时前"
    age.toDays() < 7 -> "${age.toDays()} 天前"
    else -> DateTimeFormatter.ofPattern("M月d日").withZone(ZoneId.systemDefault()).format(time)
  }
}
