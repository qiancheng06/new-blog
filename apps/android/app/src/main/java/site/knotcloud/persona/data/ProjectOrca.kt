package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.HttpException

@Serializable data class OrcaBinding(
  val targetType: String, val targetName: String, val botNames: List<String>? = null,
  val autoWriteProgress: Boolean = false,
)
@Serializable data class OrcaGroup(val name: String, val botNames: List<String>, val controller: String? = null)
@Serializable data class OrcaBot(val name: String)
@Serializable data class OrcaStatus(val status: String, val connected: Boolean, val lastSyncAt: String? = null)
@Serializable data class OrcaItem(
  val number: Long, val botName: String, val title: String, val status: String, val updatedAt: String,
  val needsDecision: Boolean? = null, val askQuestion: String? = null, val askOptions: List<String> = emptyList(),
) {
  val answerable get() = number > 0 && status == "needs_you" && needsDecision != false
}

@Serializable data class OrcaCommand(
  val action: String, val status: String, val targetType: String, val targetName: String,
  val createdAt: String, val payload: JsonObject, val errorMessage: String? = null,
) {
  val label get() = when (status) {
    "pending" -> "已入队"
    "claimed" -> "已认领"
    "succeeded" -> "已投递"
    "failed" -> "投递失败，请到 Orca 核对"
    "expired" -> "已过期，请到 Orca 核对"
    else -> status
  }
}
@Serializable data class OrcaReceipt(val command: OrcaCommand)

@Serializable data class OrcaOverview(
  val binding: OrcaBinding?, val orcaStatus: OrcaStatus,
  val availableGroups: List<OrcaGroup> = emptyList(), val availableBots: List<OrcaBot> = emptyList(),
  val matchedItems: List<OrcaItem>, val recentCommands: List<OrcaCommand>,
) {
  val group get() = availableGroups.singleOrNull { binding?.targetType == "group" && it.name == binding.targetName }
  val members get() = group?.botNames.orEmpty().filter { name ->
    binding?.botNames?.contains(name) != false && availableBots.count { it.name == name } == 1
  }
  val receipts get() = recentCommands.filter { it.targetType == binding?.targetType && it.targetName == binding.targetName }
}

@Serializable class OrcaRequest private constructor(
  val action: String, val payload: JsonObject,
  @kotlinx.serialization.Transient val question: OrcaItem? = null,
) {
  companion object {
    fun answer(item: OrcaItem, text: String) = OrcaRequest("answer_needs_you", buildJsonObject {
      require(item.answerable)
      put("itemNumber", item.number)
      put("answerText", text.trim())
    }, item)
    fun dispatch(subject: String, body: String, bot: String?) = OrcaRequest("dispatch_task", buildJsonObject {
      put("subject", subject.trim())
      put("body", body.trim())
      bot?.let { put("botName", it) }
    })
    fun sync() = OrcaRequest("request_sync", buildJsonObject {})
  }
}

internal data class OrcaState(
  val id: String? = null, val overview: OrcaOverview? = null,
  val busy: Boolean = false, val message: String? = null,
)

// Independent of timeline reads: an unavailable bridge must never block progress edits.
internal class ProjectOrca(private val scope: CoroutineScope, private var api: ProjectApi?) {
  private val ui = MutableStateFlow(OrcaState())
  val state = ui.asStateFlow()
  private var job: Job? = null

  fun reset() {
    job?.cancel()
    ui.value = OrcaState()
  }

  fun clear() {
    api = null
    reset()
  }

  fun select(id: String) {
    if (ui.value.id != id) reset()
    refresh(id)
  }

  fun refresh(id: String) = load(id, null, null)

  fun submit(id: String, expected: OrcaOverview, request: OrcaRequest) = load(id, expected, request)

  private fun load(id: String, expected: OrcaOverview?, request: OrcaRequest?) {
    val client = api ?: return
    val old = ui.value
    if (old.busy || old.id != null && old.id != id) return
    if (request != null && (old.overview != expected || expected?.binding == null)) return
    ui.value = old.copy(id = id, busy = true, message = null)
    job = scope.launch {
      var notice: String? = null
      try {
        var current = client.orca(id)
        ensureActive()
        if (request != null && expected != null) {
          // POST has no binding or question version field. Reject a changed destination before enqueue.
          if (current.binding != expected.binding || current.group != expected.group ||
            current.members != expected.members || request.question != null && request.question !in current.matchedItems) {
            notice = "绑定或问题已变化，未发送，请重新核对"
          } else {
            notice = try {
              client.command(id, request).command.label
            } catch (error: Exception) {
              ensureActive()
              when ((error as? HttpException)?.code()) {
                400 -> "请检查成员和单行文本，勿包含路径、凭据或命令"
                409 -> "目标或问题已变化、暂停或已答复，请核对 Orca"
                503 -> "Orca 同步未启用或未配置"
                else -> if (error.uncertainWrite()) "投递结果未知，请到 Orca 核对，勿重复提交" else error.apiMessage()
              }
            }
            ensureActive()
            current = client.orca(id)
            if (current.binding != expected.binding) notice = "绑定已变化，请到 Orca 核对投递结果"
          }
        }
        ensureActive()
        ui.value = OrcaState(id, current, message = notice)
      } catch (error: Exception) {
        ensureActive()
        val reason = if ((error as? HttpException)?.code() == 404) "暂无 Orca 服务" else error.apiMessage()
        ui.value = OrcaState(id, message = listOfNotNull(notice, reason).joinToString(" · "))
      }
    }
  }
}
