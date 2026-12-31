package site.knotcloud.persona.video

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import retrofit2.HttpException
import site.knotcloud.persona.data.apiMessage
import site.knotcloud.persona.data.uncertainWrite
import java.time.Instant
import java.util.UUID

internal data class VideoState(
  val open: Boolean = false,
  val items: List<VideoItem> = emptyList(),
  val draft: VideoDraft? = null,
  val editing: VideoItem? = null,
  val reading: Boolean = false,
  val writing: Boolean = false,
  val error: String? = null,
  val message: String? = null,
) {
  val busy get() = reading || writing
  val link get() = draft?.let { parseVideoLink(it.url) }
  val match get() = link?.key?.let { key -> items.find { it.videoKey == key } }
  fun problem(now: Instant): String? {
    val value = draft ?: return null
    return when {
      value.title.isBlank() || value.title.length > 80 || value.title.any { it.isISOControl() } ->
        "请填写 1 到 80 字的视频名称。"
      value.remindAt != null && value.remindAt != editing?.remindAt && !Instant.parse(value.remindAt).isAfter(now) ->
        "请选择未来的提醒时间。"
      else -> null
    }
  }
}

private fun VideoItem.checked(): VideoItem {
  check(UUID.fromString(id).toString().equals(id, true) && revision >= 1)
  check(verifiedLink() != null && purpose in setOf("study", "leisure") && status in setOf("pending", "done"))
  remindAt?.let { Instant.parse(it) }
  completedAt?.let { Instant.parse(it) }
  return this
}

// Owned by one binding in PersonaViewModel. Only the server owns identity and scheduling.
internal class Videos(
  private val scope: CoroutineScope, private var api: VideoApi?, private val sync: () -> Unit,
) {
  private val ui = MutableStateFlow(VideoState())
  val state = ui.asStateFlow()
  private var job: Job? = null

  fun clear() {
    api = null
    job?.cancel()
    ui.value = VideoState()
  }

  fun close() {
    if (ui.value.writing) return
    job?.cancel()
    ui.value = VideoState()
  }

  fun open(link: VideoLink? = null) {
    val old = ui.value
    if (old.writing || old.open && (link == null || old.link?.key == link.key)) return
    val draft = link?.let { VideoDraft(it.platform, it.url, it.label, "leisure", null) }
    ui.value = VideoState(open = true, draft = draft)
    refresh()
  }

  fun refresh(message: String? = null) {
    if (ui.value.writing) return
    val client = api ?: run {
      ui.value = ui.value.copy(error = "请先在 Settings 配对，再保存待看。")
      return
    }
    job?.cancel()
    ui.value = ui.value.copy(reading = true, error = null, message = message)
    job = scope.launch {
      val result = runCatching { client.videos().items.map { it.checked() } }
      ensureActive()
      val current = ui.value
      val error = result.exceptionOrNull()
      if (error != null) {
        val reason = if ((error as? HttpException)?.code() == 404) "当前服务暂不支持视频待看。" else error.apiMessage()
        ui.value = current.copy(reading = false, error = reason, items = emptyList(),
          editing = null, draft = current.draft.takeIf { current.editing == null })
      } else {
        val next = current.copy(reading = false, items = result.getOrThrow())
        val item = next.match
        ui.value = if (item != null)
          next.copy(editing = item, draft = item.draft(), message = message ?: "已在清单中，保留原记录。")
        else next
      }
    }
  }

  fun select(item: VideoItem?) {
    if (ui.value.busy) return
    ui.value = ui.value.copy(editing = item, draft = item?.draft(), message = null)
  }

  fun edit(value: VideoDraft) {
    val current = ui.value
    if (!current.writing && current.draft?.url == value.url && current.draft.platform == value.platform) {
      ui.value = current.copy(draft = value, message = null)
    }
  }

  fun confirm(now: Instant = Instant.now()) {
    val current = ui.value
    val draft = current.draft ?: return
    val link = current.link ?: return
    if (current.problem(now) != null || draft.platform != link.platform || draft.url != link.url) return
    val item = current.editing
    if (item == null) write {
      val receipt = it.saveVideo(draft)
      check(receipt.item.videoKey == link.key)
      receipt.item to if (receipt.created) "已加入待看" else "已在清单中，保留原记录。"
    } else if (!item.done) update(item, draft, "pending", "已保存修改")
  }

  fun complete() {
    val item = ui.value.editing?.takeUnless { it.done } ?: return
    update(item, item.draft(), "done", "已看完 · 已停止提醒")
  }

  fun replay(now: Instant = Instant.now()) {
    val item = ui.value.editing?.takeIf { it.done } ?: return
    val draft = ui.value.draft ?: return
    val time = draft.remindAt?.takeIf { Instant.parse(it).isAfter(now) }
    update(item, draft.copy(remindAt = time), "pending", "已安排复看")
  }

  fun postpone(now: Instant = Instant.now()) {
    val item = ui.value.editing?.takeUnless { it.done } ?: return
    val at = maxOf(now, item.remindAt?.let { Instant.parse(it) } ?: now).plusSeconds(15 * 60)
    update(item, item.draft().copy(remindAt = at.toString()), "pending", "已延后 15 分钟")
  }

  private fun update(item: VideoItem, draft: VideoDraft, status: String, message: String) {
    val patch = item.patch(draft, status)
    if (patch.size == 1) return
    write {
      val next = it.updateVideo(item.id, patch).item
      check(next.id == item.id && next.videoKey == item.videoKey && next.revision > item.revision)
      next to message
    }
  }

  private fun write(request: suspend (VideoApi) -> Pair<VideoItem, String>) {
    val client = api ?: return
    val current = ui.value
    if (current.busy || current.error != null || !current.open) return
    ui.value = current.copy(writing = true, message = null)
    job = scope.launch {
      val result = runCatching {
        val (item, message) = request(client)
        item.checked() to message
      }
      ensureActive()
      result.onSuccess { (item, message) ->
        ui.value = current.copy(items = listOf(item) + current.items.filterNot { it.id == item.id },
          draft = item.draft(), editing = item, message = message)
        sync()
      }.onFailure { error ->
        val code = (error as? HttpException)?.code()
        when {
          code == 409 || code == 404 || error.uncertainWrite() || code == null -> {
            ui.value = current.copy(editing = null, draft = current.editing?.draft() ?: current.draft)
            refresh(if (code == 409 || code == 404) "记录已变化，请核对最新清单。" else "写入结果不确定，请核对清单。")
            sync()
          }
          code == 401 || code == 403 -> ui.value = current.copy(error = error.apiMessage(), items = emptyList(),
            editing = null, draft = current.draft.takeIf { current.editing == null })
          else -> ui.value = current.copy(message = error.apiMessage())
        }
      }
    }
  }
}
