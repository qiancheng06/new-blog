package site.knotcloud.persona.video

import android.app.TimePickerDialog
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.DateChoice
import site.knotcloud.persona.data.wordDay
import java.time.Instant
import java.time.LocalTime

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun VideoSheet(videos: Videos, now: Instant, paired: Boolean, archive: (VideoDraft, String?) -> Unit) {
  val state by videos.state.collectAsState()
  if (!state.open) return
  val colors = MaterialTheme.colorScheme
  ModalBottomSheet(
    onDismissRequest = videos::close,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true, confirmValueChange = {
      it != SheetValue.Hidden || !videos.state.value.writing
    }),
    sheetMaxWidth = 920.dp, dragHandle = null, containerColor = colors.surface,
    contentWindowInsets = { WindowInsets.safeDrawing },
  ) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 12.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text("视频待看", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
        if (state.draft != null) TextButton({ videos.select(null) }, enabled = !state.busy) { Text("返回清单") }
        IconButton(videos::close, enabled = !state.writing) { Icon(Icons.Outlined.Close, "关闭待看") }
      }
      if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
      state.message?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = colors.primary) }
      state.error?.let {
        Row(verticalAlignment = Alignment.CenterVertically) {
          Text(it, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = colors.error)
          if (paired) TextButton({ videos.refresh() }) { Text("重试") }
        }
      }
      BoxWithConstraints(Modifier.fillMaxWidth().weight(1f, fill = false)) {
        val wide = maxWidth >= 560.dp
        Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
          if (wide || state.draft == null) {
            VideoList(videos, state, now, Modifier.weight(1f).heightIn(max = 510.dp))
          }
          if (state.draft != null) {
            key(state.link?.key) {
              VideoPreview(videos, state, now, Modifier.weight(1f).verticalScroll(rememberScrollState()), archive)
            }
          }
        }
      }
    }
  }
}

@Composable
private fun VideoList(videos: Videos, state: VideoState, now: Instant, modifier: Modifier) {
  var input by remember { mutableStateOf("") }
  var review by remember { mutableStateOf(false) }
  val link = remember(input) { parseVideoLink(input) }
  val colors = MaterialTheme.colorScheme
  val list = remember(state.items, review) {
    if (review) state.items.filter { it.done }.sortedByDescending { it.completedAt?.let(Instant::parse) }
    else state.items.filterNot { it.done }.sortedBy { it.remindAt?.let(Instant::parse) ?: Instant.MAX }
  }
  LazyColumn(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
    item {
      OutlinedTextField(input, { input = it }, label = { Text("粘贴链接或分享文案") },
        placeholder = { Text("B站或抖音的 HTTPS 链接") }, maxLines = 3, modifier = Modifier.fillMaxWidth(),
        enabled = !state.writing, isError = input.isNotBlank() && link == null)
      if (input.isNotBlank() && link == null)
        Text("请提供一条有效的视频链接，文案不超过 8192 字。", color = colors.error, style = MaterialTheme.typography.bodySmall)
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        FilterChip(!review, { review = false }, label = { Text("待看") })
        FilterChip(review, { review = true }, label = { Text("回顾") })
        Spacer(Modifier.weight(1f))
        Button({ videos.open(link); input = "" }, enabled = link != null && !state.busy) { Text("预览") }
      }
    }
    if (review) item {
      Text("学习日 · 上海 03:00 切换", color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
    }
    if (list.isEmpty() && !state.busy && state.error == null) item {
      Text(if (review) "还没有看完的视频" else "分享视频到 Today，或在这里粘贴。", color = colors.onSurfaceVariant)
    }
    items(list, key = { it.id }) { item ->
      val label = if (review) {
        val day = item.reviewDay()
        if (day == now.atZone(shanghai).wordDay()) "今天看完" else day?.toString() ?: "已看完"
      } else item.remindAt?.let { Instant.parse(it).shanghaiTime() } ?: "不提醒"
      Surface({ videos.select(item) }, enabled = !state.busy, shape = MaterialTheme.shapes.medium,
        color = if (state.editing?.id == item.id) colors.primaryContainer else colors.surfaceContainerLow) {
        Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
          Column(Modifier.weight(1f)) {
            Text(item.title, maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleMedium)
            val source = if (item.platform == "bilibili") "B站" else "抖音"
            val purpose = if (item.purpose == "study") "学习" else "休闲"
            Text("$source · $purpose · $label", color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
          }
          Icon(Icons.Outlined.ChevronRight, null)
        }
      }
    }
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VideoPreview(videos: Videos, state: VideoState, now: Instant, modifier: Modifier,
  archive: (VideoDraft, String?) -> Unit) {
  val draft = state.draft ?: return
  val item = state.editing
  val link = state.link ?: return
  val context = LocalContext.current
  val colors = MaterialTheme.colorScheme
  var failed by remember { mutableStateOf(false) }
  val done = item?.done == true
  val changed = item?.draft() != draft
  val enabled = !state.busy && state.error == null
  val issue = state.problem(now)
  Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Surface(shape = MaterialTheme.shapes.large, color = colors.surfaceContainerLow) {
      Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(link.label, color = colors.primary, style = MaterialTheme.typography.labelLarge)
        Text(link.url, style = MaterialTheme.typography.bodyMedium)
        if (link.key.startsWith("short:"))
          Text("短链未展开，仅按此链接去重。", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
      }
    }
    OutlinedTextField(draft.title, { videos.edit(draft.copy(title = it)) }, label = { Text("视频名称") },
      singleLine = true, enabled = !state.busy && !done, modifier = Modifier.fillMaxWidth())
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      listOf("study" to "学习", "leisure" to "休闲").forEach { (purpose, label) ->
        FilterChip(draft.purpose == purpose, { videos.edit(draft.copy(purpose = purpose)) },
          label = { Text(label) }, enabled = !state.busy && !done)
      }
      TextButton({
        failed = runCatching {
          context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link.url)).addCategory(Intent.CATEGORY_BROWSABLE))
        }.isFailure
      }) { Text("打开原视频 ↗") }
    }
    if (failed) Text("没有可打开视频的应用，请检查浏览器。", color = colors.error)
    ReminderTime(draft, done, now, !state.busy, videos::edit)
    if (issue != null) Text(issue, color = colors.error, style = MaterialTheme.typography.bodyMedium)
    if (item == null || changed || done) {
      Button({ if (done) videos.replay() else videos.confirm() },
        enabled = enabled && issue == null, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
        Text(if (done) "重新加入待看" else if (item == null) "确认加入待看" else "保存修改")
      }
    } else {
      FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton({ videos.postpone() }, enabled = enabled) { Text("延后 15 分钟") }
        Button(videos::complete, enabled = enabled) { Text("看完了") }
      }
    }
    OutlinedButton({ archive(draft, item?.id) }, enabled = !state.busy, modifier = Modifier.fillMaxWidth()) {
      Text(if (item == null) "预览并存入知识库" else "转存知识库")
    }
    Spacer(Modifier.height(4.dp))
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ReminderTime(draft: VideoDraft, done: Boolean, now: Instant, enabled: Boolean, edit: (VideoDraft) -> Unit) {
  val context = LocalContext.current
  val instant = draft.remindAt?.let(Instant::parse)?.takeUnless { done && !it.isAfter(now) }
  val time = (instant ?: now.plusSeconds(3600)).atZone(shanghai).withSecond(0).withNano(0)
  var pick by remember { mutableStateOf(false) }
  val label = if (done) "复看提醒" else "提醒"
  Text("$label · 上海时间", style = MaterialTheme.typography.labelLarge)
  FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    FilterChip(instant == null, { edit(draft.copy(remindAt = null)) }, enabled = enabled, label = { Text("不提醒") })
    FilterChip(instant != null, { pick = true }, enabled = enabled,
      label = { Text(instant?.shanghaiTime() ?: "选日期和时间") })
    TextButton({ edit(draft.copy(remindAt = now.plusSeconds(1800).toString())) }, enabled = enabled) { Text("30 分钟后") }
  }
  if (pick) DateChoice(time.toLocalDate(), { date ->
    TimePickerDialog(context, { _, h, m ->
      edit(draft.copy(remindAt = date.atTime(LocalTime.of(h, m)).atZone(shanghai).toInstant().toString()))
    }, time.hour, time.minute, true).show()
  }) { pick = false }
  if (instant != null) Text("遵循智能提醒开关和免打扰。", color = MaterialTheme.colorScheme.onSurfaceVariant,
    style = MaterialTheme.typography.bodySmall)
}
