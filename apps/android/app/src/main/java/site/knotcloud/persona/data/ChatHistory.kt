package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import retrofit2.HttpException
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.time.Instant
import java.util.UUID

private const val MAX_SEQ = 9007199254740991L

@Serializable
data class ChatOrigin(val channel: String = "", val deviceId: String? = null, val label: String? = null) {
  val badge get() = when (val name = label?.trim()) {
    "Windows" -> "桌面"
    "Android" -> "手机"
    "Workspace" -> "网页"
    null, "" -> when (channel) {
      "web" -> "网页"
      "mobile" -> "手机"
      else -> null
    }
    else -> name
  }
}

@Serializable
data class ChatTurn(
  val jobId: String? = null, val sourceEventId: String? = null, val replyEventId: String? = null,
  val clientRequestId: String? = null, val conversationId: String = PERSONAL, val syncSeq: Long? = null,
  val createdAt: String, val updatedAt: String? = null, val status: String, val origin: ChatOrigin = ChatOrigin(),
  val userText: String, val replyText: String? = null, val errorMessage: String? = null,
  val actions: List<ChatAction> = emptyList(),
  @Serializable(with = MemoryReferences::class)
  val injectedMemories: List<MemoryReference> = emptyList(),
) {
  val key get() = jobId ?: "local:$clientRequestId"
  fun mine(device: String?) = origin.channel == "mobile" && origin.deviceId == device
  fun retryable(device: String?) = mine(device) && status == "failed" && !clientRequestId.isNullOrBlank()
}

@Serializable
data class ChatPage(
  val turns: List<ChatTurn>, val latestSyncSeq: Long,
  val hasMoreBefore: Boolean? = null, val nextBeforeCursor: String? = null,
  val hasMoreAfter: Boolean? = null, val nextAfterSeq: Long? = null,
) {
  private fun validate(id: String) {
    require(latestSyncSeq in 0..MAX_SEQ)
    require(turns.distinctBy { it.jobId }.size == turns.size)
    for (turn in turns) {
      require(!turn.jobId.isNullOrBlank() && !turn.sourceEventId.isNullOrBlank() && turn.conversationId == id)
      require(turn.createdAt.isNotBlank() && turn.status in setOf("queued", "running", "failed", "succeeded"))
      require(turn.syncSeq != null && turn.syncSeq in 1..latestSyncSeq)
      for (action in turn.actions) {
        require(action.actionId.isNotBlank() && action.status in setOf("pending", "confirmed", "dismissed", "expired"))
        if (action.kind == "calendar") requireNotNull(action.draft.schedule).local()
      }
    }
  }

  internal fun checkHistory(before: String?, id: String) {
    validate(id)
    require(hasMoreBefore != null && hasMoreAfter == null && nextAfterSeq == null)
    if (hasMoreBefore) require(turns.isNotEmpty() && !nextBeforeCursor.isNullOrBlank() && nextBeforeCursor != before)
    else require(nextBeforeCursor == null)
    if (before == null && turns.isEmpty()) require(latestSyncSeq == 0L)
  }

  internal fun checkDelta(after: Long, previousLatest: Long, id: String): Long {
    validate(id)
    require(hasMoreAfter != null && hasMoreBefore == null && nextBeforeCursor == null)
    require(latestSyncSeq >= previousLatest)
    var last = after
    for (turn in turns) {
      val seq = requireNotNull(turn.syncSeq)
      require(seq > last)
      last = seq
    }
    require(nextAfterSeq == last)
    if (hasMoreAfter) require(last > after && last < latestSyncSeq)
    else require(last == latestSyncSeq)
    return last
  }
}

@Serializable
internal data class ChatSnapshot(
  val owner: String?, val turns: List<ChatTurn> = emptyList(),
  val watermark: Long? = null, val nextBeforeCursor: String? = null, val hasMoreBefore: Boolean = false,
) {
  // Only unassigned, local optimistic turns can be matched by request id.
  fun merge(incoming: List<ChatTurn>, device: String?, receipt: Boolean = false): ChatSnapshot {
    val byId = turns.associateByTo(linkedMapOf()) { it.key }
    for (turn in incoming) {
      if (turn.mine(device) && turn.clientRequestId != null && turn.jobId != null) {
        byId.remove("local:${turn.clientRequestId}")
      }
      val old = byId[turn.key]
      if (old != null) {
        val seq = turn.syncSeq ?: -1
        val known = old.syncSeq ?: -1
        if (seq < known || (receipt && seq == known && old.status == "succeeded")) continue
        // A page captured before a local confirmation or undo can arrive after the receipt.
        val resolved = old.actions.filterNot { it.pending }
        if (resolved.isNotEmpty()) {
          val actions = turn.actions.map { card ->
            val previous = resolved.find { it.actionId == card.actionId }
            when {
              previous == null -> card
              previous.todoUndone && !card.todoUndone -> previous
              card.pending -> previous
              // An older sync projection may omit the optional bit on an already confirmed target.
              card.kind == "memoryProposal" && card.status == "confirmed" && previous.result?.directApply == true &&
                card.result?.directApply == null && (card.result == null || card.result.targetId == previous.result.targetId) ->
                card.copy(result = previous.result)
              else -> card
            }
          } + resolved.filter { card -> (receipt || card.todoUndone) && turn.actions.none { it.actionId == card.actionId } }
          byId[turn.key] = turn.copy(actions = actions)
          continue
        }
      }
      byId[turn.key] = turn
    }
    return copy(turns = byId.values.sortedWith(compareBy({ it.createdAt }, { it.key })))
  }
}

internal data class ChatState(
  val snapshot: ChatSnapshot, val refreshing: Boolean = false, val loadingBefore: Boolean = false,
  val notice: String? = null, val sendingId: String? = null, val draft: String = "", val archived: Boolean = false,
)

// Stage off the UI thread. Publish on the binding's dispatcher only while it is still live.
internal suspend fun File.publishJson(encode: () -> String, active: () -> Boolean) {
  val temp = File(parentFile, name + ".${UUID.randomUUID()}")
  try {
    withContext(Dispatchers.IO) {
      temp.outputStream().use {
        it.write(encode().toByteArray())
        it.fd.sync()
      }
    }
    currentCoroutineContext().ensureActive()
    if (active()) Files.move(temp.toPath(), toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
  } finally {
    temp.delete()
  }
}

// One instance per conversation in a binding. Network requests may overlap, but all commits merge
// into the latest snapshot and publish only after the atomic file replacement.
internal class ChatHistory(
  private val scope: CoroutineScope,
  private val device: String?,
  owner: String?,
  private val api: ChatApi?,
  private val file: File,
  val conversationId: String = PERSONAL,
  // A cold cache may point at a server which now ignores conversationId.
  private val canWrite: () -> Boolean = { true },
  private val onTodosChanged: () -> Unit = {},
  private val onMetadataChanged: (archived: Boolean) -> Unit = {},
) {
  init { require(isPersonalConversation(conversationId)) }

  // Only legacy GET sync may omit the main conversation.
  private val wireId = conversationId.takeUnless { it == PERSONAL }
  private val json = createJson()
  private val ui = MutableStateFlow(ChatState(ChatSnapshot(owner)))
  val state = ui.asStateFlow()
  val cards = ActionCards { archivedConflict() }
  private val commits = Mutex()
  private var closed = false
  private var refreshJob: Job? = null
  private var refreshAfterWrite = false
  private var beforeJob: Job? = null
  private var retryId: String? = null
  private val ready = scope.launch {
    // An interrupted atomic replacement can leave an unpublished staging file.
    file.parentFile?.listFiles { _, name -> name.startsWith(file.name + ".") }?.forEach { it.delete() }
    if (owner == null) {
      file.delete()
      return@launch
    }
    val saved = withContext(Dispatchers.IO) {
      runCatching { json.decodeFromString<ChatSnapshot>(file.readText()) }.getOrNull()
    }
    if (closed) return@launch
    if (saved?.owner != owner || saved.turns.any { it.conversationId != conversationId }) file.delete()
    else ui.value = ui.value.copy(snapshot = saved.copy(turns = saved.turns.map {
      if (it.status == "sending") it.copy(status = "failed") else it
    }))
  }

  fun clear() {
    closed = true
    ready.cancel()
    refreshJob?.cancel()
    beforeJob?.cancel()
    cards.clear()
    ui.value = ChatState(ChatSnapshot(null))
    file.delete()
  }

  private suspend fun commit(change: (ChatSnapshot) -> ChatSnapshot) = commits.withLock {
    if (closed) return@withLock
    val current = ui.value.snapshot
    val next = change(current)
    if (next == current) return@withLock
    if (next.owner != null) {
      file.publishJson({ json.encodeToString(next) }) { !closed }
      if (closed) return@withLock
    }
    ui.value = ui.value.copy(snapshot = next)
    handleTodoChanges(current, next)
  }

  // Compare accepted cards, not incoming pages. A POST followed by the same sync projection
  // is one change, as is a local undo followed by its server-supplied dismissedAt.
  private fun handleTodoChanges(previous: ChatSnapshot, next: ChatSnapshot) {
    val known = previous.turns.asSequence().flatMap { it.actions }.filter { it.kind == "todo" }.associateBy { it.actionId }
    var refresh = false
    for (turn in next.turns) for (card in turn.actions) {
      if (card.kind != "todo") continue
      val old = known[card.actionId]
      if (card == old) continue
      if (card.undoable && old?.undoable == false) cards.undoAvailableAgain(card.actionId)
      if (card.todoUndone && old?.todoUndone != true ||
        card.todoConfirmed && (card.autoApplied || card.result?.autoApplied == true)) refresh = true
    }
    if (refresh) onTodosChanged()
  }

  fun refresh() {
    if (closed || api == null || refreshJob?.isActive == true) return
    refreshJob = scope.launch {
      do {
        refreshAfterWrite = false
        fetch(earlier = false)
      } while (isActive && !closed && refreshAfterWrite)
    }
  }

  // A sync already in flight may have been captured before the reply (or its action).
  private fun afterWrite() {
    if (refreshJob?.isActive == true) refreshAfterWrite = true else refresh()
  }

  fun earlier() {
    if (closed || api == null || beforeJob?.isActive == true || !ui.value.snapshot.hasMoreBefore) return
    beforeJob = scope.launch { fetch(earlier = true) }
  }

  private suspend fun fetch(earlier: Boolean) {
    ready.join()
    if (closed) return
    val start = ui.value.snapshot
    ui.value = if (earlier) ui.value.copy(loadingBefore = true, notice = null)
      else ui.value.copy(refreshing = true, notice = null)
    try {
      val client = checkNotNull(api)
      if (earlier || start.watermark == null) {
        val before = if (earlier) checkNotNull(start.nextBeforeCursor) else null
        val page = client.syncChat(before = before, conversationId = wireId)
        page.checkHistory(before, conversationId)
        commit { snapshot ->
          snapshot.merge(page.turns, device).copy(
            watermark = if (earlier) snapshot.watermark else page.latestSyncSeq,
            nextBeforeCursor = page.nextBeforeCursor, hasMoreBefore = page.hasMoreBefore == true,
          )
        }
      } else {
        // Intermediate cursors are private to this run. A failed run restarts
        // from the last fully committed watermark, including zero.
        var after: Long = start.watermark
        var latest = after
        val changes = mutableListOf<ChatTurn>()
        do {
          currentCoroutineContext().ensureActive()
          val page = client.syncChat(afterSeq = after, conversationId = wireId)
          after = page.checkDelta(after, latest, conversationId)
          latest = page.latestSyncSeq
          changes += page.turns
        } while (page.hasMoreAfter == true)
        if (changes.isNotEmpty()) commit { it.merge(changes, device).copy(watermark = latest) }
      }
    } catch (e: Exception) {
      if (!closed) ui.value = ui.value.copy(notice = when {
        e is HttpException && e.code() == 404 && (e.apiErrorCode() == "conversation_not_found" || wireId != null) ->
          "对话不存在，请刷新历史列表。"
        e is HttpException && e.code() == 404 -> "当前服务暂不支持历史同步，仍可发送消息。"
        else -> e.apiMessage()
      })
    } finally {
      if (!closed) ui.value = if (earlier) ui.value.copy(loadingBefore = false) else ui.value.copy(refreshing = false)
    }
  }

  private fun archivedConflict() {
    if (closed) return
    setArchived(true)
    onMetadataChanged(true)
    afterWrite()
  }

  fun setArchived(value: Boolean) {
    if (!closed) ui.value = ui.value.copy(archived = value)
  }

  fun draft(value: String) {
    if (!closed && !ui.value.archived) ui.value = ui.value.copy(draft = value)
  }

  fun submit(retry: ChatTurn? = null) {
    val text = retry?.userText ?: ui.value.draft.trim()
    if (text.isEmpty() || closed || ui.value.archived || ui.value.sendingId != null) return
    scope.launch {
      try {
        send(text, retry)
        if (!closed && ui.value.draft.trim() == text) draft("")
      } catch (e: Exception) {
        if (!closed && !ui.value.archived) ui.value = ui.value.copy(notice = when {
          !canWrite() -> "请联网刷新对话列表后重试。"
          e is HttpException && e.code() == 404 && wireId != null -> "对话不存在，请刷新历史列表。"
          else -> e.apiMessage()
        })
      }
    }
  }

  suspend fun send(text: String, retry: ChatTurn? = null) {
    require(retry == null || (retry.conversationId == conversationId && retry.userText == text))
    ready.join()
    if (closed || ui.value.archived || ui.value.sendingId != null) return
    // A timed-out POST can already have succeeded by the time the retained
    // draft is submitted again. Never create a second job for that retry.
    val previous = retry ?: retryId?.let { id ->
      ui.value.snapshot.turns.find { it.mine(device) && it.clientRequestId == id && it.userText == text }
    }
    if (previous != null && (!previous.retryable(device) || previous !in ui.value.snapshot.turns)) {
      retryId = null
      return
    }
    val turn = previous ?: ChatTurn(conversationId = conversationId, clientRequestId = UUID.randomUUID().toString(), userText = text,
      createdAt = Instant.now().toString(), status = "sending", origin = ChatOrigin("mobile", device, "Android"))
    val id = checkNotNull(turn.clientRequestId)
    ui.value = ui.value.copy(sendingId = id, notice = null)
    try {
      if (previous == null) commit { it.merge(listOf(turn), device) }
      if (closed) return
      check(!ui.value.archived && canWrite())
      val response = api?.chat(ChatRequest(text, id, conversationId)) ?: ChatResponse("本地演示，配对后即可对话。")
      check(response.reply != null && (response.conversationId ?: PERSONAL) == conversationId)
      receive(turn, response, "succeeded")
      retryId = null
      if (!closed) onMetadataChanged(false)
    } catch (e: Exception) {
      currentCoroutineContext().ensureActive()
      val failure = if (e is HttpException && e.code() == 500) runCatching {
        json.decodeFromString<ChatResponse>(e.response()!!.errorBody()!!.string())
      }.getOrNull() else null
      if (closed) return
      if (e.isArchivedConflict()) {
        archivedConflict()
        // No job was created. Keep the draft for restoration, without a phantom failed turn.
        if (turn.jobId == null) commit { it.copy(turns = it.turns - turn) }
        throw e
      }
      val current = ui.value.snapshot.turns.find { it.mine(device) && it.clientRequestId == id }
      if (current?.status == "succeeded") return
      retryId = id
      val receipt = failure?.takeIf { (it.conversationId ?: PERSONAL) == conversationId }
      if (current == turn || receipt?.syncSeq != null) receive(turn, receipt ?: ChatResponse(), "failed")
      throw e
    } finally {
      if (!closed) ui.value = ui.value.copy(sendingId = null)
    }
  }

  private suspend fun receive(turn: ChatTurn, response: ChatResponse, status: String) {
    val updated = turn.copy(
      jobId = response.jobId ?: response.conversationJobId ?: turn.jobId,
      sourceEventId = response.sourceEventId ?: response.eventId ?: turn.sourceEventId,
      replyEventId = response.replyEventId, syncSeq = response.syncSeq ?: turn.syncSeq,
      replyText = response.reply, actions = response.suggestions(), status = status,
      injectedMemories = response.injectedMemories,
    )
    commit { snapshot ->
      if (updated.jobId == null && turn !in snapshot.turns) snapshot
      else snapshot.merge(listOf(updated), device, receipt = true)
    }
    if (response.syncSeq != null) afterWrite()
  }

  fun resolve(action: ChatAction, confirm: Boolean, directApply: Boolean = false, onSaved: (Confirmation) -> Unit = {}) {
    perform(action) { client ->
      if (confirm) cards.confirm(action, client::confirm, directApply) { result ->
        onSaved(result)
        resolved(action.copy(status = "confirmed", result = ActionResult(result.kind, result.targetId, result.directApply)))
      } else cards.dismiss(action, client::dismiss) { result ->
        resolved(action.copy(status = "dismissed", dismissedAt = result.dismissedAt))
      }
    }
  }

  fun undo(action: ChatAction) {
    if (!action.undoable) return
    perform(action) { client ->
      cards.undo(action, client::undo) { receipt ->
        updateCard(action.actionId) { current ->
          if (current.todoUndone) current else current.copy(
            status = "dismissed", undone = true, canUndo = false, canConfirm = false, canDismiss = false,
            result = current.result ?: ActionResult(receipt.kind, receipt.targetId, autoApplied = current.autoApplied),
          )
        }
      }
    }
  }

  private fun perform(action: ChatAction, operation: suspend (ChatApi) -> Unit) {
    if (closed || api == null || device == null) return
    scope.launch {
      if (closed || ui.value.archived || !canWrite() || ui.value.snapshot.turns.none { it.mine(device) && action in it.actions }) return@launch
      val before = cards.state.value[action.actionId]
      try {
        operation(api)
      } catch (e: Exception) {
        if (!closed) ui.value = ui.value.copy(notice = e.apiMessage())
      }
      val status = cards.state.value[action.actionId] ?: return@launch
      if (status !== before && (status.blocked || status.directBlocked || status.result != null ||
          status.dismissed != null || status.undo != null)) afterWrite()
    }
  }

  private suspend fun resolved(saved: ChatAction) = updateCard(saved.actionId) { current ->
    if (current.pending) saved.copy(canConfirm = false, canDismiss = false) else current
  }

  private suspend fun updateCard(id: String, change: (ChatAction) -> ChatAction) = commit { snapshot ->
    snapshot.copy(turns = snapshot.turns.map { turn ->
      turn.copy(actions = turn.actions.map { if (it.actionId == id) change(it) else it })
    })
  }
}
