package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.*
import retrofit2.HttpException
import retrofit2.http.*

@Serializable data class MemoryPage<T>(val items: List<T>, val total: Int, val limit: Int, val offset: Int)

@Serializable data class MemoryProposal(
  val id: String, val status: String,
  @SerialName("proposal_key") val key: String? = null,
  @SerialName("proposed_value") val proposedValue: String? = null,
  val confidence: Double? = null,
  @SerialName("source_text") val sourceText: String? = null,
) {
  val percent get() = confidence?.takeIf { it in 0.0..1.0 }
    ?.toBigDecimal()?.movePointRight(2)?.stripTrailingZeros()?.toPlainString()?.plus("%")
}

@Serializable data class MemoryProfile(
  val id: String, val key: String, val value: String? = null, val pinned: Int? = null, val state: String? = null,
)

// Read models contain JSON-encoded values. Decode once, preserving arrays, objects, false and zero.
internal fun memoryText(encoded: String?): String? {
  if (encoded.isNullOrBlank()) return null
  return when (val value = runCatching { Json.parseToJsonElement(encoded) }.getOrNull()) {
    null, JsonNull -> null
    is JsonPrimitive -> value.content.takeIf {
      it.isNotBlank() && (value.isString || value.booleanOrNull != null || value.doubleOrNull?.isFinite() == true)
    }
    else -> value.toString()
  }
}

@Serializable data class MemoryReview(val decision: String, val reason: String? = null)
@Serializable data class ProfileWrite(val key: String, val value: String)
@Serializable data class ProfilePin(val key: String, val pinned: Boolean)
@Serializable data class ProfileReceipt(val eventId: String, val profile: MemoryProfile)
@Serializable data class ReviewReceipt(val eventId: String, val proposal: MemoryProposal, val profile: MemoryProfile? = null)

interface MemoryApi {
  @GET("api/mobile/v1/memory/proposals?status=pending")
  suspend fun pendingMemories(@Query("offset") offset: Int, @Query("limit") limit: Int = 20): MemoryPage<MemoryProposal>
  @GET("api/mobile/v1/memory/profile?state=active")
  suspend fun activeProfile(@Query("offset") offset: Int, @Query("limit") limit: Int = 20): MemoryPage<MemoryProfile>
  @POST("api/mobile/v1/memory/proposals/{id}/review")
  suspend fun reviewMemory(@Path("id") id: String, @Body value: MemoryReview): ReviewReceipt
  @POST("api/mobile/v1/memory/profile")
  suspend fun saveProfile(@Body value: ProfileWrite): ProfileReceipt
  @POST("api/mobile/v1/memory/profile/pin")
  suspend fun pinProfile(@Body value: ProfilePin): ProfileReceipt
}

internal data class MemoryList<T>(
  val items: List<T> = emptyList(), val total: Int? = null, val error: String? = null,
) {
  val more get() = total != null && items.size < total
  val visible get() = total != null || error != null
}

internal data class ProfileDraft(val key: String = "", val value: String = "", val pin: Boolean = false) {
  val validKey get() = key.trim().let { it.length <= 255 && it.matches(Regex("""[\p{L}\p{N}_][\p{L}\p{N}_. -]*""")) }
  val validValue get() = value.isNotBlank() && JsonPrimitive(value.trim()).toString().length <= 16000
}

internal data class MemoryState(
  val pending: MemoryList<MemoryProposal> = MemoryList(),
  val profile: MemoryList<MemoryProfile> = MemoryList(),
  val loading: Boolean = false, val writing: Boolean = false,
  val canAdd: Boolean = true, val canReview: Boolean = true, val canPin: Boolean = true,
  val editor: ProfileDraft? = null, val editorError: String? = null, val notice: String? = null,
) {
  val visible get() = pending.visible || profile.visible
  val busy get() = loading || writing
}

private suspend fun <T> readMemories(
  previous: MemoryList<T>, id: (T) -> String, fetch: suspend (Int) -> MemoryPage<T>,
): MemoryList<T> {
  val offset = previous.items.size
  return try {
    val page = fetch(offset)
    check(page.offset == offset && page.total >= 0 && page.limit > 0 && page.items.size <= page.limit)
    val items = previous.items + page.items
    check(items.size <= page.total && (items.size == page.total || page.items.isNotEmpty()))
    check(items.distinctBy(id).size == items.size && items.none { id(it).isBlank() })
    MemoryList(items, page.total)
  } catch (e: Exception) {
    currentCoroutineContext().ensureActive()
    if (offset == 0 && e is HttpException && e.code() == 404) MemoryList()
    else previous.copy(error = e.apiMessage())
  }
}

// One in-memory owner per device binding. No proposal, source text or editor draft is persisted.
internal class Memories(private val scope: CoroutineScope, private val api: MemoryApi?) {
  private val ui = MutableStateFlow(MemoryState())
  val state = ui.asStateFlow()
  private var readJob: Job? = null
  private var writeJob: Job? = null
  private var closed = false

  fun clear() {
    closed = true
    readJob?.cancel()
    writeJob?.cancel()
    ui.value = MemoryState()
  }

  fun refresh() = read()
  fun morePending() = read(Page.Pending)
  fun moreProfile() = read(Page.Profile)

  private enum class Page { Pending, Profile }

  private fun read(append: Page? = null) {
    val start = ui.value
    if (closed || api == null || start.writing) return
    if (append != null && start.loading) return
    if (append == Page.Pending && !start.pending.more || append == Page.Profile && !start.profile.more) return
    readJob?.cancel()
    ui.value = start.copy(loading = true)
    readJob = scope.launch {
      val pending = async {
        if (append == Page.Profile) start.pending
        else readMemories(if (append == Page.Pending) start.pending else MemoryList(), MemoryProposal::id) { offset ->
          api.pendingMemories(offset).also { page -> check(page.items.all { it.status == "pending" }) }
        }
      }
      val profile = if (append == Page.Pending) start.profile
      else readMemories(if (append == Page.Profile) start.profile else MemoryList(), MemoryProfile::id) { offset ->
        api.activeProfile(offset).also { page -> check(page.items.all { it.state == null || it.state == "active" }) }
      }
      val proposals = pending.await()
      ensureActive()
      ui.value = ui.value.copy(loading = false, pending = proposals, profile = profile,
        editor = ui.value.editor.takeIf { profile.visible })
    }
  }

  fun edit(draft: ProfileDraft?) {
    if (!closed && !ui.value.writing && ui.value.canAdd) {
      ui.value = ui.value.copy(editor = draft, editorError = null, notice = null)
    }
  }

  fun review(item: MemoryProposal, accept: Boolean) {
    if (!ui.value.canReview || item !in ui.value.pending.items) return
    write(Change.Review) {
      val receipt = reviewMemory(item.id, MemoryReview(if (accept) "accept" else "reject"))
      check(receipt.eventId.isNotBlank() && receipt.proposal.id == item.id &&
        receipt.proposal.status == (if (accept) "accepted" else "rejected"))
      if (accept) "已通过" else "已拒绝"
    }
  }

  fun save() {
    val draft = ui.value.editor ?: return
    if (!ui.value.canAdd || !draft.validKey || !draft.validValue) return
    write(Change.Add) {
      val request = ProfileWrite(draft.key.trim(), draft.value.trim())
      val receipt = saveProfile(request)
      currentCoroutineContext().ensureActive()
      if (receipt.eventId.isBlank() || receipt.profile.key != request.key) throw SerializationException()
      // Acknowledge creation before starting the separate pin write. Retries use the profile row.
      ui.value = ui.value.copy(editor = null, editorError = null)
      if (draft.pin && ui.value.canPin && receipt.profile.pinned != 1) {
        setPinned(request.key, true)
        "已保存并置顶"
      } else "已保存"
    }
  }

  fun toggle(item: MemoryProfile) {
    if (!ui.value.canPin || item !in ui.value.profile.items || item.pinned !in listOf(0, 1)) return
    write(Change.Pin) {
      setPinned(item.key, item.pinned == 0)
      if (item.pinned == 0) "已置顶" else "已取消置顶"
    }
  }

  private suspend fun MemoryApi.setPinned(key: String, pinned: Boolean) {
    val receipt = pinProfile(ProfilePin(key, pinned))
    check(receipt.eventId.isNotBlank() && receipt.profile.key == key && receipt.profile.pinned == (if (pinned) 1 else 0))
  }

  private enum class Change { Review, Add, Pin }

  private fun write(change: Change, request: suspend MemoryApi.() -> String) {
    if (closed || api == null || ui.value.busy) return
    ui.value = ui.value.copy(writing = true, notice = null, editorError = null)
    writeJob = scope.launch {
      val result = runCatching { api.request() }
      ensureActive()
      val current = ui.value
      val failure = result.exceptionOrNull()
      val saved = change == Change.Add && current.editor == null
      val operation = if (saved) Change.Pin else change
      // The router returns "not found". Hidden/deleted targets have a different 404 and must not disable writes.
      val missing = failure is HttpException && failure.code() == 404 && failure.apiErrorCode() == "not found"
      val keepDraft = failure != null && operation == Change.Add && !missing && !failure.uncertainWrite()
      val message = when {
        failure == null -> result.getOrThrow()
        saved && missing -> "已保存，当前服务暂不支持置顶。"
        saved -> "已保存，置顶未确认。请在画像中核对，必要时点「置顶」重试。"
        missing -> "当前服务暂不支持此操作。"
        failure.uncertainWrite() -> "结果未确认，请先刷新核对，再决定是否重试。"
        else -> failure.apiMessage()
      }
      ui.value = current.copy(
        writing = false, notice = message.takeUnless { keepDraft },
        canAdd = current.canAdd && !(missing && operation == Change.Add),
        canPin = current.canPin && !(missing && operation == Change.Pin),
        canReview = current.canReview && !(missing && operation == Change.Review),
        editor = current.editor.takeIf { keepDraft }, editorError = message.takeIf { keepDraft },
      )
      refresh()
    }
  }
}
