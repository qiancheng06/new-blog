package site.knotcloud.persona.data

import androidx.lifecycle.ViewModel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

sealed interface CalendarUiState {
  data object Loading : CalendarUiState
  data object Demo : CalendarUiState
  data class Live(val offline: Boolean, val eventCount: Int) : CalendarUiState
}

class CalendarViewModel(private val repository: CalendarRepository) : ViewModel() {
  val events = repository.events
  private val _state = MutableStateFlow<CalendarUiState>(CalendarUiState.Loading)
  val state: StateFlow<CalendarUiState> = _state

  suspend fun setDevice(deviceId: String?) {
    if (deviceId == null) {
      repository.clear()
      _state.value = CalendarUiState.Demo
      return
    }
    _state.value = CalendarUiState.Loading
    val result = repository.sync(deviceId)
    currentCoroutineContext().ensureActive()
    _state.value = CalendarUiState.Live(offline = result.isFailure, eventCount = events.value.size)
  }
}
