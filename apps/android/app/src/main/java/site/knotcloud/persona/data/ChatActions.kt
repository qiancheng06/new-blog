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
  @Serializable(with = MemoryReferences::class)
  val injectedMemories: List<MemoryReference> = emptyList(),
)
@Serializable data class ConfirmRequest(val requestId: String, val directApply: Boolean? = null)
@Serializable data class Confirmation(
  val eventId: String, val kind: String, val targetId: String, val duplicate: Boolean, val directApply: Boolean? = null,
)
@Serializable data class Dismissal(
  val eventId: String, val actionId: String, val status: String, val dismissedAt: String, val duplicate: Boolean,
)
@Serializable data class ActionResult(val kind: String, val targetId: String, val directApply: Boolean? = null)

@Serializable data class MemoryReference(val tier: String, val id: String, val label: String)

// Keep only the public, displayable fields. A bad optional reference cannot invalidate a sync page.
internal object MemoryReferences : JsonTransformingSerializer<List<MemoryReference>>(
  kotlinx.serialization.builtins.ListSerializer(MemoryReference.serializer()),
) {
  override fun transformDeserialize(element: JsonElement): JsonElement {
    val references = (element as? JsonArray).orEmpty().mapNotNull { raw ->
      val item = raw as? JsonObject ?: return@mapNotNull null
      fun text(name: String) = (item[name] as? JsonPrimitive)?.takeIf { it.isString }
        ?.content?.trim()?.takeIf { it.isNotEmpty() }
      val tier = text("tier") ?: return@mapNotNull null
      if (tier !in setOf("profile", "topic", "timeline")) return@mapNotNull null
      val id = text("id") ?: return@mapNotNull null
      val label = text("label") ?: return@mapNotNull null
      buildJsonObject { put("tier", tier); put("id", id); put("label", label) }
    }.distinctBy { it["tier"] to it["id"] }
    return JsonArray(references)
  }
}

@Serializable
data class ChatAction(
  val actionId: String, val sourceEventId: String? = null, val kind: String, val draft: ActionDraft,
  val status: String = "pending", val canConfirm: Boolean = false, val canDismiss: Boolean = false,
  val expiresAt: String? = null, val confirmedAt: String? = null, val dismissedAt: String? = null,
  val result: ActionResult? = null,
) {
  val confirmable get() = status == "pending" && canConfirm
  val dismissible get() = status == "pending" && canDismiss
  val memoryOutcome get() = when {
    kind != "memoryProposal" || status != "confirmed" -> null
    result?.kind == kind && result.directApply == true -> "已直接记住"
    else -> "已提交待审"
  }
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
  val directBlocked: Boolean = false,
)

class ActionCards {
  private val statuses = MutableStateFlow<Map<String, ActionStatus>>(emptyMap())
  val state = statuses.asStateFlow()

  fun clear() { statuses.value = emptyMap() }

  suspend fun confirm(
    action: ChatAction,
    send: suspend (String, ConfirmRequest) -> Confirmation,
    directApply: Boolean = false,
    onSaved: suspend (Confirmation) -> Unit,
  ) {
    if (!action.confirmable) return
    val mode = directApply.takeIf { action.kind == "memoryProposal" }
    submit(action, "confirm", mode, { request ->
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
    submit(action, "dismiss", null, { request ->
      val receipt = send(action.actionId, request)
      check(receipt.actionId == action.actionId && receipt.status == "dismissed" &&
        receipt.eventId.isNotBlank() && receipt.dismissedAt.isNotBlank())
      ActionStatus(dismissed = receipt)
    }) { onSaved(checkNotNull(it.dismissed)) }
  }

  private suspend fun submit(
    action: ChatAction, operation: String, directApply: Boolean?,
    send: suspend (ConfirmRequest) -> ActionStatus,
    onSaved: suspend (ActionStatus) -> Unit,
  ) {
    val id = action.actionId
    val current = statuses.value[id] ?: ActionStatus()
    if (current.pending || current.blocked || current.result != null || current.dismissed != null) return
    if (directApply == true && current.directBlocked) return
    // Keep legacy confirm/dismiss keys and a stable, distinct key for direct retries.
    val key = if (directApply == true) "apply" else operation
    val request = ConfirmRequest(UUID.nameUUIDFromBytes("today:$key:$id".toByteArray()).toString(), directApply)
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
      // Ambiguous preferences can be refused for direct application while the draft is still pending.
      if (directApply == true && code == 409) {
        statuses.value += id to ActionStatus(error = "无法直接记住。若卡片仍有效，可加入待审。", directBlocked = true)
        return
      }
      val message = when (code) {
        409 -> "动作已冲突或过期。"
        403, 404 -> "该动作不可用，请在原设备处理。"
        else -> error.apiMessage()
      }
      statuses.value += id to ActionStatus(error = message, blocked = code in listOf(403, 404, 409))
    }
  }
}
