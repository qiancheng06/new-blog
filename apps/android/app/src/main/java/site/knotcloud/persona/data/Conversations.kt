package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import retrofit2.HttpException
import java.io.File
import java.time.Instant

internal const val PERSONAL = "personal:main"
private val personalId = Regex("personal:[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}")

@Serializable
data class ConversationSummary(
  val conversationId: String, val title: String, val titleSource: String, val isDefault: Boolean,
  val turnCount: Int, val lastMessagePreview: String? = null, val lastOrigin: ChatOrigin? = null,
  val createdAt: String, val updatedAt: String, val archivedAt: String? = null, val latestSyncSeq: Long,
) {
  init {
    require(isDefault == (conversationId == PERSONAL) && (isDefault || personalId.matches(conversationId)))
  }
}

@Serializable data class ConversationList(val defaultConversationId: String, val items: List<ConversationSummary>)
@Serializable data class ConversationEnvelope(val conversation: ConversationSummary)
@Serializable data class ConversationChange(val title: String? = null, val archived: Boolean? = null)
@Serializable data class ArchiveReceipt(val ok: Boolean, val conversationId: String, val archivedAt: String)

internal fun conversationTitle(raw: String): String? = raw.trim { it.isWhitespace() || it == '\uFEFF' }.takeIf {
  it.codePointCount(0, it.length) in 1..60 && it.codePoints().noneMatch { cp -> cp == 0 || cp in 0xd800..0xdfff }
}

internal fun HttpException.conversationError(): String? = runCatching {
  Json.parseToJsonElement(response()!!.errorBody()!!.string()).jsonObject["error"]?.jsonPrimitive?.content
}.getOrNull()

@Serializable
internal data class ConversationIndex(
  val owner: String?, val selected: String = PERSONAL, val items: List<ConversationSummary> = emptyList(),
) {
  val current get() = items.find { it.conversationId == selected }

  // A limited response cannot evict other cached conversations. The returned prefix owns order.
  fun merge(recent: List<ConversationSummary>) = copy(items = (recent + items).distinctBy { it.conversationId })
}

internal data class ConversationState(
  val index: ConversationIndex, val history: ChatHistory? = null, val legacy: Boolean = false,
  val sheet: Boolean = false, val loading: Boolean = false, val writing: Boolean = false,
  val error: String? = null, val query: String = "", val includeArchived: Boolean = false,
  val results: List<ConversationSummary>? = null, val searchError: String? = null,
) {
  val searching get() = query.isNotBlank() && results == null && searchError == null
  val visible get() = if (query.isNotBlank()) results.orEmpty()
    else index.items.filter { includeArchived || it.archivedAt == null }
}

// All transitions run on the binding's main dispatcher. Each history owns its own jobs,
// optimistic posts, drafts, cards, cursors and cache file, even while off screen.
internal class Conversations(
  private val scope: CoroutineScope, private val device: String?, private val owner: String?,
  private val api: MobileApi?, private val mainFile: File,
) {
  private val directory = File(mainFile.parentFile, "conversations")
  private val indexFile = File(directory, "index.json")
  private val json = createJson()
  private val histories = mutableMapOf<String, ChatHistory>()
  private val ui = MutableStateFlow(ConversationState(ConversationIndex(owner)))
  val state = ui.asStateFlow()
  private var closed = false
  private var supportsConversations = false
  private var lastCreate: Long? = null
  private var listJob: Job? = null
  private var searchJob: Job? = null
  private var saveJob: Job? = null
  private var writeJob: Job? = null

  private val ready = scope.launch {
    val saved = withContext(Dispatchers.IO) {
      runCatching { json.decodeFromString<ConversationIndex>(indexFile.readText()) }.getOrNull()
    }
    if (closed) return@launch
    if (owner == null || saved?.owner != owner) {
      directory.deleteRecursively()
      if (owner == null || saved != null) mainFile.delete()
    } else {
      ui.value = ui.value.copy(index = if (saved.current == null) saved.copy(selected = PERSONAL) else saved)
    }
    if (owner != null) directory.mkdirs()
    activate()
  }

  private fun activate() {
    val index = ui.value.index
    val id = index.selected
    val history = histories.getOrPut(id) {
      val file = if (id == PERSONAL) mainFile else File(directory, id.removePrefix("personal:") + ".json")
      ChatHistory(scope, device, owner, api, file, id, canWrite = { id == PERSONAL || supportsConversations }) { archived ->
        if (!closed) {
          if (archived) markArchived(id, Instant.now().toString())
          reload()
        }
      }
    }
    history.setArchived(index.current?.archivedAt != null)
    ui.value = ui.value.copy(history = history)
  }

  private fun publish(index: ConversationIndex) {
    if (index == ui.value.index) return
    ui.value = ui.value.copy(index = index)
    index.items.forEach { histories[it.conversationId]?.setArchived(it.archivedAt != null) }
    if (owner == null) return
    saveJob?.cancel()
    saveJob = scope.launch {
      try {
        indexFile.publishJson({ json.encodeToString(index) }) { !closed && ui.value.index === index }
      } catch (e: Exception) {
        ensureActive()
        if (!closed) ui.value = ui.value.copy(error = "历史列表未能保存到本机。")
      }
    }
  }

  fun clear() {
    closed = true
    listOf(ready, listJob, searchJob, saveJob, writeJob).forEach { it?.cancel() }
    histories.values.forEach { it.clear() }
    histories.clear()
    directory.deleteRecursively()
    mainFile.delete()
    ui.value = ConversationState(ConversationIndex(null))
  }

  fun refresh() {
    if (closed || api == null) return
    scope.launch {
      ready.join()
      if (closed) return@launch
      ui.value.history?.refresh()
      if (listJob?.isActive != true) reload()
    }
  }

  private fun reload() {
    if (closed || api == null) return
    listJob?.cancel()
    listJob = scope.launch {
      ui.value = ui.value.copy(loading = true, error = null)
      try {
        // Fetch archived metadata too, including when the current chat was archived on Web.
        val list = api.conversations(1)
        ensureActive()
        require(list.defaultConversationId == PERSONAL)
        supportsConversations = true
        publish(ui.value.index.merge(list.items))
        ui.value = ui.value.copy(legacy = false)
      } catch (e: Exception) {
        ensureActive()
        if (e is HttpException && e.code() == 404 && e.conversationError() != "conversation_not_found") {
          supportsConversations = false
          closeSheet()
          ui.value = ui.value.copy(legacy = true)
          if (ui.value.index.selected != PERSONAL) {
            publish(ui.value.index.copy(selected = PERSONAL))
            activate()
            ui.value.history?.refresh()
          }
        } else ui.value = ui.value.copy(error = e.apiMessage())
      } finally {
        if (isActive) ui.value = ui.value.copy(loading = false)
      }
    }
    if (ui.value.query.isNotBlank()) search(ui.value.query)
  }

  fun openSheet() {
    if (closed || api == null || ui.value.legacy) return
    ui.value = ui.value.copy(sheet = true)
    reload()
  }

  fun closeSheet() {
    searchJob?.cancel()
    ui.value = ui.value.copy(sheet = false, query = "", results = null, searchError = null, includeArchived = false)
  }

  fun search(raw: String, includeArchived: Boolean = ui.value.includeArchived) {
    if (closed || api == null || !ui.value.sheet) return
    searchJob?.cancel()
    ui.value = ui.value.copy(query = raw, includeArchived = includeArchived, results = null, searchError = null)
    if (raw.isBlank()) return
    searchJob = scope.launch {
      delay(300)
      try {
        val list = api.conversations(if (includeArchived) 1 else 0, q = raw.trim())
        ensureActive()
        ui.value = ui.value.copy(results = list.items)
      } catch (e: Exception) {
        ensureActive()
        ui.value = ui.value.copy(searchError = e.apiMessage())
      }
    }
  }

  fun select(item: ConversationSummary) {
    if (closed || api == null || ui.value.legacy || ui.value.writing) return
    closeSheet()
    val index = ui.value.index
    val items = if (index.items.any { it.conversationId == item.conversationId })
      index.items.map { if (it.conversationId == item.conversationId && it.latestSyncSeq <= item.latestSyncSeq) item else it }
      else index.items + item
    publish(index.copy(selected = item.conversationId, items = items))
    activate()
    refresh()
  }

  private fun markArchived(id: String, time: String) {
    val index = ui.value.index
    publish(index.copy(items = index.items.map { if (it.conversationId == id) it.copy(archivedAt = time) else it }))
  }

  fun create() {
    // A second tap can arrive after a fast local POST has already completed.
    val now = System.nanoTime()
    if (lastCreate?.let { now - it < 500_000_000L } == true) return
    write {
      lastCreate = now
      val item = createConversation().conversation
      currentCoroutineContext().ensureActive()
      require(!item.isDefault && item.archivedAt == null)
      supportsConversations = true
      closeSheet()
      publish(ui.value.index.merge(listOf(item)).copy(selected = item.conversationId))
      activate()
      ui.value.history?.refresh()
    }
  }

  fun rename(item: ConversationSummary, raw: String) {
    val title = conversationTitle(raw) ?: return
    update(item, ConversationChange(title = title))
  }

  fun restore(item: ConversationSummary) {
    if (!item.isDefault && item.archivedAt != null) update(item, ConversationChange(archived = false))
  }

  private fun update(item: ConversationSummary, change: ConversationChange) = write {
    val updated = updateConversation(item.conversationId, change).conversation
    currentCoroutineContext().ensureActive()
    require(updated.conversationId == item.conversationId)
    publish(ui.value.index.merge(listOf(updated)))
  }

  fun archive(item: ConversationSummary) {
    if (item.isDefault || item.conversationId == PERSONAL || item.archivedAt != null) return
    write {
      val receipt = archiveConversation(item.conversationId)
      currentCoroutineContext().ensureActive()
      require(receipt.ok && receipt.conversationId == item.conversationId && receipt.archivedAt.isNotBlank())
      markArchived(receipt.conversationId, receipt.archivedAt)
    }
  }

  private fun write(operation: suspend MobileApi.() -> Unit) {
    if (closed || api == null || ui.value.legacy || ui.value.writing || ui.value.history == null) return
    ui.value = ui.value.copy(writing = true, error = null)
    writeJob = scope.launch {
      try {
        api.operation()
        ensureActive()
        reload()
      } catch (e: Exception) {
        ensureActive()
        ui.value = ui.value.copy(error = e.apiMessage())
      } finally {
        if (!closed) ui.value = ui.value.copy(writing = false)
      }
    }
  }
}
