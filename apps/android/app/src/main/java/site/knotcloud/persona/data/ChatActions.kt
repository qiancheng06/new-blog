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

@Serializable data class ChatResponse(val reply: String, val eventId: String, val actions: JsonElement? = null)
@Serializable data class ConfirmRequest(val requestId: String)
@Serializable data class Confirmation(val eventId: String, val kind: String, val targetId: String, val duplicate: Boolean)

@Serializable
data class ChatAction(val actionId: String, val sourceEventId: String, val kind: String, val draft: ActionDraft)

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
    require(action.actionId.isNotBlank() && action.sourceEventId == eventId)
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
    action
  }.getOrNull()
}.distinctBy { it.actionId }

data class ActionStatus(
  val request: ConfirmRequest? = null,
  val pending: Boolean = false,
  val result: Confirmation? = null,
  val error: String? = null,
  val blocked: Boolean = false,
  val hidden: Boolean = false,
)

class ActionCards {
  private val statuses = MutableStateFlow<Map<String, ActionStatus>>(emptyMap())
  val state = statuses.asStateFlow()

  fun clear() { statuses.value = emptyMap() }

  fun ignore(id: String) {
    val current = statuses.value[id] ?: ActionStatus()
    if (!current.pending) statuses.value += id to current.copy(hidden = true)
  }

  // Called on the main dispatcher. Commit confirmation before triggering either readback.
  suspend fun confirm(
    action: ChatAction,
    send: suspend (String, ConfirmRequest) -> Confirmation,
    onSaved: (Confirmation) -> Unit,
  ) {
    val id = action.actionId
    val current = statuses.value[id] ?: ActionStatus()
    if (current.hidden || current.pending || current.blocked || current.result != null) return
    val request = current.request ?: ConfirmRequest(UUID.randomUUID().toString())
    val pending = ActionStatus(request = request, pending = true)
    statuses.value += id to pending
    val result = runCatching {
      send(id, request).also {
        check(it.kind == action.kind && it.eventId.isNotBlank() && it.targetId.isNotBlank())
      }
    }
    currentCoroutineContext().ensureActive()
    if (statuses.value[id] != pending) return // disconnected
    result.onSuccess { confirmation ->
      statuses.value += id to ActionStatus(result = confirmation)
      onSaved(confirmation)
    }.onFailure { error ->
      val code = (error as? HttpException)?.code()
      val message = when (code) {
        409 -> "动作已冲突或过期。"
        404 -> "该动作不可用。"
        else -> error.apiMessage()
      }
      statuses.value += id to ActionStatus(request, error = message, blocked = code == 409 || code == 404)
    }
  }
}
