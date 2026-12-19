package site.knotcloud.persona.data

import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.HttpException
import java.time.LocalDate
import java.util.UUID

@Serializable
data class ChatResponse(
  val reply: String? = null, val eventId: String? = null, val actions: JsonElement? = null,
  val conversationId: String? = null, val jobId: String? = null, val conversationJobId: String? = null,
  val sourceEventId: String? = null, val replyEventId: String? = null, val syncSeq: Long? = null,
)
@Serializable data class ConfirmRequest(val requestId: String)
@Serializable data class Confirmation(val eventId: String, val kind: String, val targetId: String, val duplicate: Boolean)
@Serializable data class Dismissal(
  val eventId: String, val actionId: String, val status: String, val dismissedAt: String, val duplicate: Boolean,
)
@Serializable data class ActionResult(val kind: String, val targetId: String)

@Serializable
data class ChatAction(
  val actionId: String, val sourceEventId: String? = null, val kind: String, val draft: ActionDraft,
  val status: String = "pending", val canConfirm: Boolean = false, val canDismiss: Boolean = false,
  val expiresAt: String? = null, val confirmedAt: String? = null, val dismissedAt: String? = null,
  val result: ActionResult? = null,
) {
  val confirmable get() = status == "pending" && canConfirm
  val dismissible get() = status == "pending" && canDismiss
}

@Serializable
data class ActionDraft(
  val title: String? = null, val dueDate: String? = null, val projectId: String? = null,
  val tagId: String? = null, val schedule: Schedule? = null,
  val key: String? = null, val proposedValue: String? = null,
)

private val actionJson = createJson()

// Decode suggestions separately: a new kind or one malformed draft must never hide the reply.
fun ChatResponse.suggestions(): List<ChatAction> = (actions as? JsonArray).orEmpty().mapNotNull { element ->
  runCatching {
    val action = actionJson.decodeFromJsonElement<ChatAction>(element)
    require(action.actionId.isNotBlank() && action.sourceEventId != null && action.sourceEventId == (sourceEventId ?: eventId))
    with(action.draft) {
      when (action.kind) {
        "todo" -> {
          require(!title.isNullOrBlank())
          dueDate?.let { LocalDate.parse(it) }
        }
        "calendar" -> {
          require(!title.isNullOrBlank() && !tagId.isNullOrBlank())
          requireNotNull(schedule).local()
        }
        "memoryProposal" -> require(!key.isNullOrBlank() && !proposedValue.isNullOrBlank())
        else -> return@mapNotNull null
      }
    }
    // POST returns only this device's pending suggestions. Sync permissions default to read-only.
    action.copy(
      canConfirm = action.canConfirm || "canConfirm" !in element.jsonObject,
      canDismiss = action.canDismiss || "canDismiss" !in element.jsonObject,
    )
  }.getOrNull()
}.distinctBy { it.actionId }

data class ActionStatus(
  val pending: Boolean = false,
  val result: Confirmation? = null,
  val error: String? = null,
  val blocked: Boolean = false,
  val dismissed: Dismissal? = null,
)

class ActionCards {
  private val statuses = MutableStateFlow<Map<String, ActionStatus>>(emptyMap())
  val state = statuses.asStateFlow()

  fun clear() { statuses.value = emptyMap() }

  suspend fun confirm(
    action: ChatAction,
    send: suspend (String, ConfirmRequest) -> Confirmation,
    onSaved: suspend (Confirmation) -> Unit,
  ) {
    if (!action.confirmable) return
    submit(action, "confirm", { request ->
      val receipt = send(action.actionId, request)
      check(receipt.kind == action.kind && receipt.eventId.isNotBlank() && receipt.targetId.isNotBlank())
      ActionStatus(result = receipt)
    }) { onSaved(checkNotNull(it.result)) }
  }

  suspend fun dismiss(
    action: ChatAction,
    send: suspend (String, ConfirmRequest) -> Dismissal,
    onSaved: suspend (Dismissal) -> Unit,
  ) {
    if (!action.dismissible) return
    submit(action, "dismiss", { request ->
      val receipt = send(action.actionId, request)
      check(receipt.actionId == action.actionId && receipt.status == "dismissed" &&
        receipt.eventId.isNotBlank() && receipt.dismissedAt.isNotBlank())
      ActionStatus(dismissed = receipt)
    }) { onSaved(checkNotNull(it.dismissed)) }
  }

  private suspend fun submit(
    action: ChatAction, operation: String,
    send: suspend (ConfirmRequest) -> ActionStatus,
    onSaved: suspend (ActionStatus) -> Unit,
  ) {
    val id = action.actionId
    val current = statuses.value[id] ?: ActionStatus()
    if (current.pending || current.blocked || current.result != null || current.dismissed != null) return
    // Confirm and dismiss share a key space. Keep the same operation id even across restarts.
    val request = ConfirmRequest(UUID.nameUUIDFromBytes("today:$operation:$id".toByteArray()).toString())
    val pending = ActionStatus(pending = true)
    statuses.value += id to pending
    val result = runCatching { send(request) }
    currentCoroutineContext().ensureActive()
    if (statuses.value[id] !== pending) return // disconnected
    result.onSuccess { saved ->
      statuses.value += id to saved
      onSaved(saved)
    }.onFailure { error ->
      val code = (error as? HttpException)?.code()
      val message = when (code) {
        409 -> "动作已冲突或过期。"
        403, 404 -> "该动作不可用，请在原设备处理。"
        else -> error.apiMessage()
      }
      statuses.value += id to ActionStatus(error = message, blocked = code in listOf(403, 404, 409))
    }
  }
}
