package site.knotcloud.persona.data

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.LocalDate
import java.time.LocalTime

internal enum class AddMode(val label: String) { Event("日程"), Todo("待办"), Capture("随手记") }

internal data class EventDraft(
  val first: LocalDate,
  val last: LocalDate = first,
  val allDay: Boolean = true,
  val from: LocalTime = LocalTime.of(9, 0),
  val to: LocalTime = LocalTime.of(10, 0),
  val tagId: String? = null,
  val notes: String = "",
  val reminder: Reminder = Reminder(),
) {
  fun starting(date: LocalDate) = copy(first = date, last = if (first == last || last < date) date else last)
  fun schedule() = eventSchedule(first, last, allDay, from, to)
}

internal data class QuickDraft(
  val mode: AddMode,
  val event: EventDraft,
  val text: String = "",
  val due: LocalDate? = null,
  val type: String = "note",
) {
  fun problem(): String? = when {
    mode == AddMode.Event && text.length > 80 -> "日程标题最多 80 字，可切换到随手记保留全文。"
    mode == AddMode.Event && event.notes.length > 500 -> "备注最多 500 字。"
    mode == AddMode.Event && event.schedule() == null -> "请检查起止日期和时间。"
    mode == AddMode.Todo && text.length > 500 -> "待办标题最多 500 字，可切换到随手记保留全文。"
    else -> null
  }
}

// Activity-scoped via PersonaViewModel. Long shared text never goes through a saved-state Bundle.
internal class QuickAdd {
  var draft by mutableStateOf<QuickDraft?>(null)
    private set
  var saving by mutableStateOf(false)
    private set
  var error by mutableStateOf<String?>(null)
    private set
  var receipt by mutableStateOf<String?>(null)
    private set

  fun open(mode: AddMode, date: LocalDate, text: String = "") {
    if (saving) return
    draft = QuickDraft(mode, EventDraft(date), text)
    error = null
  }

  fun edit(value: QuickDraft) {
    if (saving || draft == null) return
    draft = value
    error = null
  }

  fun dismiss() {
    if (!saving) draft = null
  }

  fun clearReceipt() { receipt = null }

  fun reset() {
    saving = false
    draft = null
    error = null
    receipt = null
  }

  fun save(
    calendar: CalendarViewModel, todos: Todos, tag: CalendarTag?, paired: Boolean,
    capture: (String, String, (Throwable?) -> Unit) -> Unit,
  ) {
    val value = draft ?: return
    if (saving || value.text.isBlank() || value.problem() != null) return
    if (value.mode != AddMode.Capture && !paired) return
    if (value.mode == AddMode.Event && tag == null) return
    saving = true
    error = null
    val result: (Throwable?) -> Unit = { failure ->
      if (draft === value) {
        saving = false
        if (failure == null) {
          receipt = if (paired) "${value.mode.label}已保存" else "随手记已保存 · 本地演示"
          draft = null
        } else if (value.mode == AddMode.Capture || !failure.uncertainWrite()) {
          error = failure.apiMessage()
        }
      }
    }
    val text = value.text.trim()
    when (value.mode) {
      AddMode.Event -> calendar.create(CalendarWrite(text, value.event.notes.trim(), requireNotNull(tag).id,
        schedule = requireNotNull(value.event.schedule()), reminder = value.event.reminder), result)
      AddMode.Todo -> todos.create(TodoCreate(text, value.due?.toString()), result)
      AddMode.Capture -> capture(value.type, text, result)
    }
  }
}
