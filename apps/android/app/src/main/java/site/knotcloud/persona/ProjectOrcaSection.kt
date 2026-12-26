package site.knotcloud.persona

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.jsonPrimitive
import site.knotcloud.persona.data.*

internal fun LazyListScope.orcaSection(id: String, state: OrcaState, bridge: ProjectOrca) {
  val view = state.overview
  val binding = view?.binding
  item("orca-$id") {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        val title = when (binding?.targetType) {
          "group" -> "群组 · ${binding.targetName}"
          "bot" -> "Bot · ${binding.targetName}"
          else -> if (view != null) "未绑定" else "项目联动"
        }
        Text("Orca · $title", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        RefreshButton(state.busy, "刷新 Orca 状态") { bridge.refresh(id) }
      }
      state.message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
      if (view != null && binding != null) key(binding, view.group, view.members) {
        val status = view.orcaStatus
        val sync = when (status.status) {
          "fresh" -> "同步正常"
          "stale" -> "快照已过时"
          "disabled" -> "同步已停用"
          "unconfigured" -> "未配置同步"
          "unsynced" -> "尚未同步"
          else -> "同步异常"
        }
        Text(listOfNotNull(sync, status.lastSyncAt).joinToString(" · "), style = MaterialTheme.typography.bodySmall)
        var dispatch by remember { mutableStateOf(false) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          FilledTonalButton({ dispatch = true }, enabled = !state.busy && status.connected,
            modifier = Modifier.weight(1f)) { Text("派单") }
          OutlinedButton({ bridge.submit(id, view, OrcaRequest.sync()) }, modifier = Modifier.weight(1f),
            enabled = !state.busy && status.status !in listOf("disabled", "unconfigured")) { Text("请求同步") }
        }
        if (dispatch) CommandDialog(view, null, { dispatch = false }) {
          dispatch = false
          bridge.submit(id, view, it)
        }
        Text("任务 · ${view.matchedItems.size}   投递后请刷新查看任务进展", style = MaterialTheme.typography.labelLarge)
      }
    }
  }
  if (view == null || binding == null) return
  items(view.matchedItems, key = { "orca-$id-item-${it.number}" }) { task ->
    key(binding, task) {
      OutlinedCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
          val status = when (task.status) {
            "needs_you" -> "待你处理"
            "in_progress" -> "进行中"
            "waiting" -> "等待中"
            "planned" -> "已计划"
            else -> task.status
          }
          Text("#${task.number} · ${task.botName} · $status", color = MaterialTheme.colorScheme.primary)
          Text(task.title, style = MaterialTheme.typography.titleMedium)
          task.askQuestion?.let { Text(it) }
          if (task.answerable) {
            var reply by remember { mutableStateOf(false) }
            TextButton({ reply = true }, enabled = !state.busy && view.orcaStatus.connected) { Text("回复决定") }
            if (reply) CommandDialog(view, task, { reply = false }) {
              reply = false
              bridge.submit(id, view, it)
            }
          }
        }
      }
    }
  }
  item("orca-$id-receipts") {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
      val commands = view.receipts
      var expanded by remember(binding) { mutableStateOf(false) }
      Text("最近指令 · ${commands.size}", style = MaterialTheme.typography.titleSmall)
      commands.take(if (expanded) commands.size else 2).forEach { command ->
        val payload = command.payload
        val title = when (command.action) {
          "answer_needs_you" -> "回复 #${payload["itemNumber"]}"
          "dispatch_task" -> "派单 · ${payload["subject"]?.jsonPrimitive?.content.orEmpty()}"
          else -> "请求同步"
        }
        Text("$title · ${command.label}")
        Text(command.createdAt, style = MaterialTheme.typography.bodySmall)
        if (command.status == "failed") command.errorMessage?.let { Text(it) }
      }
      if (commands.size > 2) TextButton({ expanded = !expanded }) { Text(if (expanded) "收起" else "查看全部指令") }
      HorizontalDivider()
    }
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CommandDialog(view: OrcaOverview, task: OrcaItem?, dismiss: () -> Unit, send: (OrcaRequest) -> Unit) {
  var subject by remember { mutableStateOf("") }
  var text by remember { mutableStateOf("") }
  var bot by remember { mutableStateOf<String?>(null) }
  val limit = if (task == null) 2000 else 1000
  fun singleLine(input: String) = input.replace(Regex("[\\p{Cntrl}\\u2028\\u2029]+"), " ")
  AlertDialog(onDismissRequest = dismiss,
    title = { Text(if (task == null) "派单" else "回复 #${task.number}") },
    text = {
      Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (task != null) {
          Text(task.askQuestion ?: task.title)
          FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            task.askOptions.forEach { option ->
              FilterChip(text == option, { text = option }, label = { Text(option) })
            }
          }
        } else {
          if (view.group != null) {
            var choosing by remember { mutableStateOf(false) }
            OutlinedButton({ choosing = !choosing }) { Text("成员 · ${bot ?: "默认主控"}") }
            if (choosing) {
              TextButton({ bot = null; choosing = false }) { Text("默认主控") }
              view.members.forEach { name -> TextButton({ bot = name; choosing = false }) { Text(name) } }
            }
          }
          OutlinedTextField(subject, { subject = singleLine(it) }, Modifier.fillMaxWidth(),
            label = { Text("标题 · 120 字内") }, isError = subject.length > 120, maxLines = 3)
        }
        OutlinedTextField(text, { text = singleLine(it) }, Modifier.fillMaxWidth(), maxLines = 5,
          label = { Text(if (task == null) "正文 · 2000 字内" else "自定义回复 · 1000 字内") },
          isError = text.length > limit)
        Text("仅发送单行文本，请勿包含路径、凭据或命令。", style = MaterialTheme.typography.bodySmall)
      }
    },
    confirmButton = {
      TextButton({
        send(if (task == null) OrcaRequest.dispatch(subject, text, bot) else OrcaRequest.answer(task, text))
      }, enabled = text.isNotBlank() && text.length <= limit &&
        (task != null || subject.isNotBlank() && subject.length <= 120)) { Text("发送") }
    },
    dismissButton = { TextButton(dismiss) { Text("取消") } })
}
