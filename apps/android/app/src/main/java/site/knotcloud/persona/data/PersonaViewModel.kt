package site.knotcloud.persona.data

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import site.knotcloud.persona.BuildConfig
import java.util.UUID

data class ChatLine(val fromUser: Boolean, val text: String, val actions: List<ChatAction> = emptyList())

enum class Operation { Chat, Capture, Connection }

enum class ConnectionMode { Demo, Live }

data class PersonaUiState(
  val mode: ConnectionMode = ConnectionMode.Demo,
  val paired: Boolean = false,
  val deviceId: String? = null,
  val busy: Boolean = false,
  val operation: Operation = Operation.Connection,
  val chatInput: String = "",
  val error: String? = null,
  val chat: List<ChatLine> = emptyList(),
  val captures: List<CaptureRecord> = emptyList(),
  val captureSaved: Boolean = false,
  val loadingCaptures: Boolean = false,
  val capturesError: String? = null,
  val pairingCodeHint: String = "工作台「系统」→「外观与服务」→「移动设备」",
)

class PersonaViewModel internal constructor(
  private val session: Session,
  private val apiProvider: () -> MobileApi?,
  internal val updates: AppUpdates,
) : ViewModel() {
  private val _state = MutableStateFlow(PersonaUiState())
  val state: StateFlow<PersonaUiState> = _state

  val cards = ActionCards()
  private var chatRetry: ChatRequest? = null
  private var captureRetry: CaptureRequest? = null
  val todos = Todos(viewModelScope, apiProvider)
  private var capturesJob: Job? = null

  fun refreshCaptures() {
    val api = apiProvider() ?: return
    capturesJob?.cancel()
    _state.value = _state.value.copy(loadingCaptures = true, capturesError = null)
    capturesJob = viewModelScope.launch {
      val result = runCatching { api.captures() }
      ensureActive()
      _state.value = _state.value.copy(
        captures = result.getOrNull()?.items ?: _state.value.captures,
        loadingCaptures = false,
        capturesError = result.exceptionOrNull()?.apiMessage(),
      )
    }
  }

  init {
    val paired = session.isPaired()
    _state.value = _state.value.copy(
      paired = paired,
      mode = if (paired) ConnectionMode.Live else ConnectionMode.Demo,
      deviceId = if (paired) session.deviceId() else null,
    )
    updates.bind(_state.value.deviceId)
  }

  fun draft(value: String) {
    _state.value = _state.value.copy(chatInput = value)
  }

  fun sendChat() = launch(Operation.Chat) {
    val value = _state.value.chatInput.trim()
    if (value.isEmpty()) return@launch
    val retry = chatRetry?.takeIf { it.text == value }
    val request = retry ?: ChatRequest(value, UUID.randomUUID().toString())
    if (retry == null) _state.value = _state.value.copy(chat = _state.value.chat + ChatLine(true, value))
    chatRetry = request
    val api = apiProvider()
    val line = if (api != null) {
      val reply = api.chat(request)
      ChatLine(false, reply.reply, reply.suggestions())
    } else ChatLine(false, "本地演示，配对后即可对话。")
    chatRetry = null
    _state.value = _state.value.copy(chat = _state.value.chat + line, chatInput = "")
  }

  fun confirm(action: ChatAction, onCalendar: (Schedule) -> Unit) {
    val api = apiProvider() ?: return
    viewModelScope.launch {
      cards.confirm(action, api::confirm) { result ->
        when (result.kind) {
          "calendar" -> action.draft.schedule?.let(onCalendar)
          "todo" -> todos.refresh(result.targetId)
        }
      }
    }
  }

  fun saveCapture(type: String, text: String) = launch(Operation.Capture) {
    val value = text.trim()
    if (value.isEmpty()) return@launch
    val api = apiProvider()
    if (api != null && session.isPaired()) {
      val request = captureRetry?.takeIf { it.type == type && it.text == value }
        ?: CaptureRequest(type, value, UUID.randomUUID().toString())
      captureRetry = request
      val result = api.capture(request)
      captureRetry = null
      capturesJob?.cancel()
      _state.value = _state.value.copy(
        loadingCaptures = false,
        capturesError = null,
        captures = listOf(result.capture) + _state.value.captures.filterNot { it.id == result.capture.id },
        captureSaved = true,
      )
    } else {
      val local = CaptureRecord(
        id = UUID.randomUUID().toString(),
        type = type,
        text = value,
        timestamp = java.time.Instant.now().toString(),
        createdAt = java.time.Instant.now().toString(),
      )
      _state.value = _state.value.copy(captures = listOf(local) + _state.value.captures, captureSaved = true)
    }
  }

  fun pair(code: String) = launch {
    val normalized = code.trim().uppercase()
    if (!normalized.matches(Regex("[A-Z0-9]{12}"))) {
      _state.value = _state.value.copy(error = "请输入 12 位字母数字配对码")
      return@launch
    }
    val api = withContext(Dispatchers.IO) { createPairingApi() }
    val tokens = api.pair(
      PairRequest(
        code = normalized,
        name = android.os.Build.MODEL ?: "Android device",
        appVersion = BuildConfig.VERSION_NAME,
      ),
    )
    chatRetry = null
    session.save(tokens)
    updates.bind(tokens.deviceId)
    _state.value = PersonaUiState(
      paired = true,
      mode = ConnectionMode.Live,
      deviceId = tokens.deviceId,
    )
  }

  fun disconnect() = launch {
    updates.bind(null)
    val api = apiProvider()
    val revoked = runCatching { api?.revoke() }.isSuccess
    capturesJob?.cancel()
    chatRetry = null
    captureRetry = null
    cards.clear()
    todos.clear()
    session.clear()
    _state.value = PersonaUiState(error = if (revoked) null else "已断开本机连接。请在工作台确认设备已撤销。")
  }

  fun clearError() {
    _state.value = _state.value.copy(error = null, captureSaved = false)
  }

  private fun launch(operation: Operation = Operation.Connection, work: suspend () -> Unit) {
    if (_state.value.busy) return
    _state.value = _state.value.copy(busy = true, operation = operation, error = null, captureSaved = false)
    viewModelScope.launch {
      runCatching { work() }.onFailure { error ->
        _state.value = _state.value.copy(error = error.apiMessage(pairing = operation == Operation.Connection && !_state.value.paired))
      }
      _state.value = _state.value.copy(busy = false)
    }
  }

  companion object {
    fun factory(context: Context): ViewModelProvider.Factory = object : ViewModelProvider.Factory {
      @Suppress("UNCHECKED_CAST")
      override fun <T : ViewModel> create(modelClass: Class<T>): T {
        val session = Session(TokenStore(context.applicationContext))
        val api by lazy { createMobileApi(session) }
        return PersonaViewModel(session, { if (session.isPaired()) api else null }, AppUpdates.get(context, session)) as T
      }
    }
  }
}
