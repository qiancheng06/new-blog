package site.knotcloud.persona

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import site.knotcloud.persona.data.*

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun MemorySettings(memories: Memories) {
  val state by memories.state.collectAsState()
  var open by rememberSaveable { mutableStateOf(false) }
  LifecycleEventEffect(Lifecycle.Event.ON_START) { memories.refresh() }
  if (!state.visible) return
  val total = state.pending.total
  Card {
    ListItem(
      headlineContent = { Text("记忆与偏好") },
      leadingContent = { Icon(Icons.Outlined.Bookmarks, null) },
      trailingContent = {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          if (total != null) Badge { Text("待审 $total") }
          else if (state.pending.error != null) Text("待审数获取失败", style = MaterialTheme.typography.labelSmall)
          Icon(Icons.Outlined.ChevronRight, null)
        }
      },
      modifier = Modifier.clickable { open = true },
    )
  }
  if (!open) return
  ModalBottomSheet(
    sheetMaxWidth = 680.dp,
    onDismissRequest = { open = false },
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = MaterialTheme.colorScheme.surface,
  ) {
    Column(Modifier.fillMaxWidth().fillMaxHeight(.88f).padding(horizontal = 16.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text("记忆与偏好", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
        IconButton(onClick = memories::refresh, enabled = !state.busy) {
          Icon(Icons.Outlined.Refresh, "刷新记忆与偏好")
        }
        if (state.profile.visible && state.canAdd) {
          IconButton(onClick = { memories.edit(ProfileDraft()) }, enabled = !state.busy) {
            Icon(Icons.Outlined.Add, "新增偏好或事实")
          }
        }
      }
      if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
      state.notice?.let {
        Text(it, Modifier.padding(vertical = 6.dp).semantics { liveRegion = LiveRegionMode.Polite },
          style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
      }
      LazyColumn(
        Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(vertical = 12.dp),
      ) {
        if (state.pending.visible) {
          item { SectionTitle(total?.let { "待审 · $it" } ?: "待审") }
          items(state.pending.items, key = { "proposal:${it.id}" }) { item ->
            ProposalCard(item, state, memories)
          }
          listFooter(state.pending, "暂无待审记忆", state.busy, memories::morePending, memories::refresh)
        }
        if (state.profile.visible) {
          val (pinned, active) = state.profile.items.partition { it.pinned == 1 }
          if (pinned.isNotEmpty()) {
            item { SectionTitle("置顶") }
            items(pinned, key = { "profile:${it.id}" }) { ProfileRow(it, state, memories) }
          }
          if (active.isNotEmpty() || pinned.isEmpty()) item { SectionTitle("活跃画像") }
          items(active, key = { "profile:${it.id}" }) { ProfileRow(it, state, memories) }
          listFooter(state.profile, "暂无活跃画像", state.busy, memories::moreProfile, memories::refresh)
        }
      }
    }
  }
  state.editor?.let { ProfileEditor(it, state, memories) }
}

@Composable
private fun SectionTitle(title: String) {
  Text(title, Modifier.padding(top = 6.dp), style = MaterialTheme.typography.titleMedium,
    color = MaterialTheme.colorScheme.primary)
}

private fun LazyListScope.listFooter(
  list: MemoryList<*>, empty: String, busy: Boolean, more: () -> Unit, refresh: () -> Unit,
) {
  item {
    when {
      list.error != null -> Row(verticalAlignment = Alignment.CenterVertically) {
        Text(list.error, Modifier.weight(1f), color = MaterialTheme.colorScheme.error)
        TextButton(onClick = if (list.more) more else refresh, enabled = !busy) { Text("重试") }
      }
      list.total == 0 -> Text(empty, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
      list.more -> TextButton(onClick = more, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("加载更多") }
    }
  }
}

@Composable
private fun ProposalCard(item: MemoryProposal, state: MemoryState, memories: Memories) {
  val value = remember(item.proposedValue) { memoryText(item.proposedValue) }
  OutlinedCard(Modifier.fillMaxWidth()) {
    Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Text(item.key?.takeIf { it.isNotBlank() } ?: "未提供名称", style = MaterialTheme.typography.titleMedium)
      Text(value ?: "未提供内容", style = MaterialTheme.typography.bodyLarge)
      item.percent?.let { Text("置信度 $it", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary) }
      item.sourceText?.trim()?.takeIf { it.isNotEmpty() }?.let {
        Text("来源 · $it", maxLines = 3, overflow = TextOverflow.Ellipsis,
          style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
      }
      if (state.canReview) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
        TextButton(onClick = { memories.review(item, false) }, enabled = !state.busy) { Text("拒绝") }
        Button(onClick = { memories.review(item, true) },
          enabled = !state.busy && !item.key.isNullOrBlank() && value != null) { Text("通过") }
      }
    }
  }
}

@Composable
private fun ProfileRow(item: MemoryProfile, state: MemoryState, memories: Memories) {
  Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      Text(item.key, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
      Text(remember(item.value) { memoryText(item.value) } ?: "未提供内容")
    }
    if (state.canPin && (item.pinned == 0 || item.pinned == 1)) {
      TextButton(onClick = { memories.toggle(item) }, enabled = !state.busy) {
        Text(if (item.pinned == 1) "取消置顶" else "置顶")
      }
    }
  }
}

@Composable
private fun ProfileEditor(draft: ProfileDraft, state: MemoryState, memories: Memories) {
  val dismiss = { memories.edit(null) }
  val validKey = draft.validKey
  val validValue = draft.validValue
  AlertDialog(
    onDismissRequest = dismiss, title = { Text("新增偏好或事实") },
    text = {
      Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedTextField(
          value = draft.key, onValueChange = { memories.edit(draft.copy(key = it)) },
          label = { Text("名称") }, placeholder = { Text("例如，回复风格") },
          modifier = Modifier.fillMaxWidth(), singleLine = true, enabled = !state.writing,
          isError = draft.key.isNotEmpty() && !validKey,
          supportingText = { Text(if (draft.key.isNotEmpty() && !validKey) "限 255 字，以文字、数字或下划线开头" else "同名会更新已有内容") },
        )
        OutlinedTextField(
          value = draft.value, onValueChange = { memories.edit(draft.copy(value = it)) },
          label = { Text("内容") }, placeholder = { Text("例如，先给结论") },
          modifier = Modifier.fillMaxWidth(), minLines = 2, maxLines = 5, enabled = !state.writing,
          isError = draft.value.isNotEmpty() && !validValue,
        )
        if (draft.value.isNotBlank() && !validValue) Text("内容过长，请缩短后保存。", color = MaterialTheme.colorScheme.error)
        if (state.canPin) Row(
          Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(draft.pin, enabled = !state.writing, role = Role.Checkbox) {
            memories.edit(draft.copy(pin = it))
          }, verticalAlignment = Alignment.CenterVertically,
        ) {
          Checkbox(checked = draft.pin, onCheckedChange = null)
          Text("保存后置顶", Modifier.padding(start = 10.dp))
        }
        state.editorError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      }
    },
    confirmButton = {
      TextButton(onClick = memories::save, enabled = !state.busy && validKey && validValue) {
        Text(if (state.writing) "保存中…" else "保存")
      }
    },
    dismissButton = { TextButton(onClick = dismiss, enabled = !state.writing) { Text("取消") } },
  )
}
