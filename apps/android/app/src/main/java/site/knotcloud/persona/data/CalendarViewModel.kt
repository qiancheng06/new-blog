package site.knotcloud.persona.data

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import retrofit2.HttpException
import java.time.LocalDate

data class CalendarUiState(
  val page: CalendarPage = CalendarPage(),
  val deviceId: String? = null,
  val extra: CalendarSnapshot? = null,
  val loading: Boolean = false,
  val error: String? = null,
  val writing: Boolean = false,
  val writeError: String? = null,
  val review: CalendarWrite? = null,
) {
  val reviewDate get() = review?.schedule?.local()?.days?.first

  fun snapshot(cache: CalendarSnapshot): CalendarSnapshot =
    if (page.visible in cache.range) cache else extra?.takeIf { page.visible in it.range } ?: cache
}

class CalendarViewModel(
  private val repository: CalendarSource,
  private val retryOffline: () -> Unit = {},
) : ViewModel() {
  val cache = repository.cache
  private val ui = MutableStateFlow(CalendarUiState())
  val state = ui.asStateFlow()
  private var browseJob: Job? = null
  private var syncJob: Job? = null
  private var writeJob: Job? = null
  private var syncError: String? = null

  fun setDevice(deviceId: String?) {
    if (deviceId != null && deviceId == ui.value.deviceId) return
    browseJob?.cancel()
    syncJob?.cancel()
    writeJob?.cancel()
    syncError = null
    ui.value = CalendarUiState(deviceId = deviceId)
    if (deviceId == null) repository.clear() else refresh()
  }

  fun show(page: CalendarPage) {
    if (page.date.year !in 1900..2100) return
    ui.value = ui.value.copy(page = page, writeError = null)
    loadPage()
  }

  fun refresh() {
    val device = ui.value.deviceId ?: return
    if (ui.value.page.visible in CalendarRange.offline()) syncDefault(device)
    loadPage(force = true)
  }

  private fun syncDefault(device: String) {
    syncJob?.cancel()
    syncError = null
    syncJob = viewModelScope.launch {
      val result = repository.sync(device)
      currentCoroutineContext().ensureActive()
      val failure = result.exceptionOrNull()
      syncError = failure?.apiMessage()
      if (failure != null && (failure as? HttpException)?.code() != 401) retryOffline()
      if (ui.value.page.visible in CalendarRange.offline()) {
        ui.value = ui.value.copy(loading = false, error = syncError)
      }
    }
  }

  private fun loadPage(force: Boolean = false) {
    val device = ui.value.deviceId ?: return
    val page = ui.value.page
    browseJob?.cancel()
    if (page.visible in CalendarRange.offline()) {
      ui.value = ui.value.copy(loading = syncJob?.isActive == true, error = syncError)
      return
    }
    if (!force && ui.value.extra?.let { page.visible in it.range } == true && ui.value.error == null) {
      ui.value = ui.value.copy(loading = false)
      return
    }
    ui.value = ui.value.copy(loading = true, error = null)
    browseJob = viewModelScope.launch {
      val result = runCatching { repository.browse(device, page.buffered) }
      currentCoroutineContext().ensureActive()
      ui.value = ui.value.copy(
        extra = result.getOrNull() ?: ui.value.extra,
        loading = false, error = result.exceptionOrNull()?.apiMessage(),
      )
    }
  }

  fun reviewed() {
    val current = ui.value
    if (!current.loading && current.error == null && current.page.date == current.reviewDate) {
      ui.value = current.copy(review = null)
    }
  }

  fun create(value: CalendarWrite, onResult: (Throwable?) -> Unit) {
    write(value, onResult) { repository.create(it, value) }
  }

  fun toggle(event: CachedCalendarEvent) = write { repository.complete(it, event) }

  private fun write(
    draft: CalendarWrite? = null, onCreate: ((Throwable?) -> Unit)? = null,
    request: suspend (String) -> CachedCalendarEvent,
  ) {
    val device = ui.value.deviceId
    if (device == null || ui.value.writing || (draft != null && ui.value.reviewDate != null)) {
      onCreate?.invoke(IllegalStateException())
      return
    }
    ui.value = ui.value.copy(writing = true, writeError = null)
    writeJob = viewModelScope.launch {
      val result = runCatching { request(device) }
      currentCoroutineContext().ensureActive()
      ui.value = ui.value.copy(writing = false)
      result.onSuccess { saved ->
        val days = saved.schedule().local().days
        val focus = if (draft != null) days.first else ui.value.page.date
        reloadAfterWrite(days, focus, saved)
      }.onFailure { error ->
        if (draft != null && error.uncertainWrite()) {
          ui.value = ui.value.copy(review = draft)
          confirmed(draft.schedule)
        } else {
          if (onCreate == null) ui.value = ui.value.copy(writeError = error.apiMessage())
          if ((error as? HttpException)?.code() == 409) refresh()
        }
      }
      onCreate?.invoke(result.exceptionOrNull())
    }
  }

  fun confirmed(schedule: Schedule) {
    val days = schedule.local().days
    reloadAfterWrite(days, days.first, null)
  }

  private fun reloadAfterWrite(days: CalendarRange, focus: LocalDate, saved: CachedCalendarEvent?) {
    val device = ui.value.deviceId ?: return
    val page = ui.value.page.select(focus)
    // Invalidate an overlapping three-month snapshot, including when the selected day
    // itself lives in the default window. Never reuse it after a confirmed write.
    val old = ui.value.extra
    val extra = when {
      saved != null && page.visible !in CalendarRange.offline() -> {
        val base = old?.takeIf { page.visible in it.range } ?: CalendarSnapshot(page.visible, emptyList(), cache.value.tags)
        base.withEvent(saved)
      }
      old != null && old.range.intersects(days) -> null
      else -> old
    }
    ui.value = ui.value.copy(page = page, extra = extra, writeError = null)
    if (days.intersects(CalendarRange.offline()) || page.visible in CalendarRange.offline()) syncDefault(device)
    loadPage(force = true)
  }
}
