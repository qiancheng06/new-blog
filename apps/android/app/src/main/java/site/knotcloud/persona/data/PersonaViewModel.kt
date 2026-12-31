package site.knotcloud.persona.data

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import site.knotcloud.persona.video.Videos
import site.knotcloud.persona.knowledge.Knowledge
import site.knotcloud.persona.video.IncomingShare
import site.knotcloud.persona.pickup.PickupStore
import site.knotcloud.persona.PersonaApplication
import java.io.File
import java.util.UUID

enum class Operation { Capture, Connection }

enum class ConnectionMode { Demo, Live }

data class PersonaUiState(
  val mode: ConnectionMode = ConnectionMode.Demo,
  val paired: Boolean = false,
  val deviceId: String? = null,
  val calendarKey: String? = null,
  val busy: Boolean = false,
  val operation: Operation = Operation.Connection,
  val error: String? = null,
  val captures: List<CaptureRecord> = emptyList(),
  val pairingCodeHint: String = "工作台「系统」→「外观与服务」→「移动设备」",
)

class PersonaViewModel internal constructor(
  private val session: Session,
  private val apiProvider: () -> MobileApi?,
  internal val updates: AppUpdates,
  private val chatFile: File,
  private val syncReminders: () -> Unit,
  private val clearPickups: suspend () -> Unit,
  private val changeAccount: AccountChange,
  private val clearCalendar: () -> Unit,
) : ViewModel() {
  private val _state = MutableStateFlow(PersonaUiState())
  val state: StateFlow<PersonaUiState> = _state

  internal lateinit var conversations: Conversations
    private set
  internal lateinit var memories: Memories
    private set
  internal lateinit var projects: Projects
    private set
  internal lateinit var study: Study
    private set
  internal lateinit var videos: Videos
    private set
  internal lateinit var knowledge: Knowledge
    private set
  private var captureRetry: CaptureRequest? = null
  val todos = Todos(viewModelScope, apiProvider)
  internal val quickAdd = QuickAdd()
  internal var share by mutableStateOf<IncomingShare?>(null)
    private set

  internal fun receiveShare(value: IncomingShare): Boolean {
    if (share != null || _state.value.busy && _state.value.operation == Operation.Connection) return false
    share = value
    return true
  }

  internal fun consumeShare(value: IncomingShare) {
    if (share === value) share = null
  }

  internal fun toPickup(source: IncomingShare, input: IncomingShare.Pickup) {
    if (share === source) share = input
  }

  internal val pairing = Pairing(viewModelScope, session, clearPickups, changeAccount) {
    resetDevice()
    clearCalendar()
    bindDevice()
  }

  fun openPairingLink(text: String) {
    viewModelScope.launch {
      state.first { !it.busy }
      pairing.deepLink(text)
    }
  }

  init { bindDevice() }

  private fun bindDevice() {
    val paired = session.isPaired()
    val device = if (paired) session.deviceId() else null
    val owner = if (paired) session.calendarKey() else null
    val api = if (paired) apiProvider() else null
    conversations = Conversations(viewModelScope, device, owner, api, chatFile) { todos.refresh(fromChat = true) }
    memories = Memories(viewModelScope, api)
    projects = Projects(viewModelScope, api)
    study = Study(viewModelScope, api)
    knowledge = Knowledge(viewModelScope, api)
    videos = Videos(viewModelScope, api) {
      todos.refresh()
      syncReminders()
    }
    _state.value = PersonaUiState(
      paired = paired,
      mode = if (paired) ConnectionMode.Live else ConnectionMode.Demo,
      deviceId = device,
      calendarKey = owner,
    )
    updates.bind(_state.value.deviceId)
  }

  internal fun confirm(history: ChatHistory, action: ChatAction, directApply: Boolean, onCalendar: (Schedule) -> Unit) {
    val binding = memories
    history.resolve(action, confirm = true, directApply = directApply) { result ->
      when (result.kind) {
        "calendar" -> if (conversations.state.value.history === history) action.draft.schedule?.let(onCalendar)
        "todo" -> todos.refresh(result.targetId)
        "memoryProposal" -> binding.refresh()
      }
    }
  }

  internal fun saveCapture(type: String, value: String, onResult: (Throwable?) -> Unit) = launch(Operation.Capture, onResult) {
    val api = apiProvider()
    if (api != null && session.isPaired()) {
      val request = captureRetry?.takeIf { it.type == type && it.text == value }
        ?: CaptureRequest(type, value, UUID.randomUUID().toString())
      captureRetry = request
      api.capture(request)
      captureRetry = null
    } else {
      val local = CaptureRecord(
        id = UUID.randomUUID().toString(),
        type = type,
        text = value,
        timestamp = java.time.Instant.now().toString(),
        createdAt = java.time.Instant.now().toString(),
      )
      _state.value = _state.value.copy(captures = listOf(local) + _state.value.captures)
    }
  }

  private fun resetDevice() {
    share = null
    updates.bind(null)
    quickAdd.reset()
    captureRetry = null
    conversations.clear()
    memories.clear()
    projects.clear()
    study.clear()
    videos.clear()
    knowledge.clear()
    todos.clear()
  }

  fun disconnect() = launch {
    changeAccount {
      clearPickups()
      resetDevice()
      val api = apiProvider()
      val revoked = runCatching { api?.revoke() }.isSuccess
      session.clear()
      clearCalendar()
      bindDevice()
      if (!revoked) _state.value = _state.value.copy(error = "已断开本机连接。请在工作台确认设备已撤销。")
    }
  }

  private fun launch(
    operation: Operation = Operation.Connection, onResult: ((Throwable?) -> Unit)? = null, work: suspend () -> Unit,
  ) {
    if (_state.value.busy) {
      onResult?.invoke(IllegalStateException())
      return
    }
    _state.value = _state.value.copy(busy = true, operation = operation, error = null)
    viewModelScope.launch {
      val failure = runCatching { work() }.exceptionOrNull()
      if (onResult != null) onResult(failure)
      else if (failure != null) {
        _state.value = _state.value.copy(error = failure.apiMessage(pairing = operation == Operation.Connection && !_state.value.paired))
      }
      _state.value = _state.value.copy(busy = false)
    }
  }

  companion object {
    fun factory(context: Context): ViewModelProvider.Factory = object : ViewModelProvider.Factory {
      @Suppress("UNCHECKED_CAST")
      override fun <T : ViewModel> create(modelClass: Class<T>): T {
        val app = context.applicationContext as PersonaApplication
        val session = Session(TokenStore(app))
        return PersonaViewModel(session, { if (session.isPaired()) session.client().api else null },
          AppUpdates.get(app, session), File(app.noBackupFilesDir, "chat.json"), { SyncWorker.enqueue(app) },
          { PickupStore.clear(app) }, app::changeAccount) {
          SyncWorker.cancel(app)
          CalendarRepository.get(app).clear()
        } as T
      }
    }
  }
}
