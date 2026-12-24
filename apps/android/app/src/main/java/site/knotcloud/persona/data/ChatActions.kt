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
@Serializable data class UndoRequest(val requestId: String)
@Serializable data class UndoReceipt(
  val eventId: String, val kind: String, val targetId: String, val duplicate: Boolean, val undone: Boolean,
)
@Serializable data class ActionResult(
  val kind: String, val targetId: String, val directApply: Boolean? = null, val autoApplied: Boolean = false,
)

private val referenceSources = mapOf(
  "profile" to "画像", "topic" to "主题", "timeline" to "时间线",
  "conversation" to "对话", "study" to "考研", "workspace" to "工作台",
)

@Serializable data class MemoryReference(val tier: String, val id: String, val label: String) {
  val displayLabel get() = "${referenceSources.getValue(tier)} · $label"
}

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
      if (tier !in referenceSources) return@mapNotNull null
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
  val autoApplied: Boolean = false, val canUndo: Boolean = false, val undone: Boolean = false,
) {
  val todoUndone get() = kind == "todo" && undone
  val todoConfirmed get() = kind == "todo" && status == "confirmed" && !undone
  val pending get() = status == "pending" && !todoUndone
  val confirmable get() = pending && canConfirm
  val dismissible get() = pending && canDismiss
  val undoable get() = todoConfirmed && canUndo
  fun showUndo(local: Boolean, archived: Boolean) = local && !archived && undoable
  val terminalLabel get() = when {
    todoUndone -> "已撤销"
    todoConfirmed -> "已加入待办"
    status == "confirmed" -> memoryOutcome ?: "已添加"
    status == "dismissed" -> "已忽略"
    status == "expired" -> "已过期"
    else -> null
  }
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
    // Only pending POST drafts have the legacy four-field shape. Never infer undo permission.
    action.copy(
      canConfirm = action.pending && (action.canConfirm || "canConfirm" !in element.jsonObject),
      canDismiss = action.pending && (action.canDismiss || "canDismiss" !in element.jsonObject),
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
  val undo: UndoReceipt? = null,
  val undoError: String? = null,
)

internal fun Throwable.isArchivedConflict() =
  this is HttpException && code() == 409 && apiErrorCode() == "conversation_archived"

class ActionCards(private val onArchived: () -> Unit = {}) {
  private val statuses = MutableStateFlow<Map<String, ActionStatus>>(emptyMap())
  val state = statuses.asStateFlow()

  fun clear() { statuses.value = emptyMap() }

  internal fun undoAvailableAgain(id: String) {
    if (statuses.value[id]?.undoError != null) statuses.value -= id
  }

  suspend fun confirm(
    action: ChatAction,
    send: suspend (String, ConfirmRequest) -> Confirmation,
    directApply: Boolean = false,
    onSaved: suspend (Confirmation) -> Unit,
  ) {
    if (!action.confirmable) return
    val mode = directApply.takeIf { action.kind == "memoryProposal" }
    submit(action, "confirm", mode, { requestId ->
      val receipt = send(action.actionId, ConfirmRequest(requestId, mode))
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
    submit(action, "dismiss", null, { requestId ->
      val receipt = send(action.actionId, ConfirmRequest(requestId))
      check(receipt.actionId == action.actionId && receipt.status == "dismissed" &&
        receipt.eventId.isNotBlank() && receipt.dismissedAt.isNotBlank())
      ActionStatus(dismissed = receipt)
    }) { onSaved(checkNotNull(it.dismissed)) }
  }

  suspend fun undo(
    action: ChatAction,
    send: suspend (String, UndoRequest) -> UndoReceipt,
    onSaved: suspend (UndoReceipt) -> Unit,
  ) {
    if (!action.undoable) return
    submit(action, "undo", null, { requestId ->
      val receipt = send(action.actionId, UndoRequest(requestId))
      check(receipt.undone && receipt.kind == "todo" && receipt.eventId.isNotBlank() && receipt.targetId.isNotBlank())
      check(action.result == null || action.result.targetId == receipt.targetId)
      ActionStatus(undo = receipt)
    }) { onSaved(checkNotNull(it.undo)) }
  }

  private suspend fun submit(
    action: ChatAction, operation: String, directApply: Boolean?,
    send: suspend (String) -> ActionStatus,
    onSaved: suspend (ActionStatus) -> Unit,
  ) {
    val id = action.actionId
    val current = statuses.value[id] ?: ActionStatus()
    if (current.pending || current.dismissed != null || current.undo != null) return
    // A manual confirmation may be followed by an authorized undo, including after reopening a todo.
    if (operation != "undo" && (current.blocked || current.result != null)) return
    if (directApply == true && current.directBlocked) return
    // Keep legacy confirm/dismiss keys and a stable, distinct key for direct retries.
    val key = if (directApply == true) "apply" else operation
    val requestId = UUID.nameUUIDFromBytes("today:$key:$id".toByteArray()).toString()
    val pending = ActionStatus(pending = true)
    statuses.value += id to pending
    val result = runCatching { send(requestId) }
    currentCoroutineContext().ensureActive()
    if (statuses.value[id] !== pending) return // disconnected
    result.onSuccess { saved ->
      statuses.value += id to saved
      onSaved(saved)
    }.onFailure { error ->
      if (error.isArchivedConflict()) {
        statuses.value -= id
        onArchived()
        return
      }
      val code = (error as? HttpException)?.code()
      if (operation == "undo") {
        val message = when (code) {
          404 -> "当前服务可能不支持撤销，或此设备无法操作这张卡片。"
          409 -> "暂时无法撤销，待办可能已完成或已撤销。"
          else -> error.apiMessage()
        }
        statuses.value += id to ActionStatus(undoError = message, blocked = code == 404 || code == 409)
        return
      }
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
