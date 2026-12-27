package site.knotcloud.persona

import android.app.TimePickerDialog
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*
import java.time.LocalDate
import java.time.LocalTime

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateChoice(date: LocalDate, select: (LocalDate) -> Unit, close: () -> Unit) {
  val picker = rememberDatePickerState(initialSelectedDateMillis = date.pickerMillis())
  DatePickerDialog(
    onDismissRequest = close,
    confirmButton = {
      TextButton(enabled = picker.selectedDateMillis != null, onClick = {
        picker.selectedDateMillis?.let { select(pickerDate(it)) }
        close()
      }) { Text("确定") }
    },
    dismissButton = { TextButton(onClick = close) { Text("取消") } },
  ) { DatePicker(picker, showModeToggle = false) }
}

@Composable
internal fun EventEditor(
  event: EventDraft, tags: List<CalendarTag>, tag: CalendarTag?, enabled: Boolean, edit: (EventDraft) -> Unit,
) {
  var tagMenu by remember { mutableStateOf(false) }
  Row(verticalAlignment = Alignment.CenterVertically) {
    Text("全天", Modifier.weight(1f))
    Switch(event.allDay, { edit(event.copy(allDay = it, reminder = Reminder())) }, enabled = enabled)
  }
  DateTimeRow("开始", event.first, event.from, event.allDay, enabled,
    { edit(event.starting(it)) }) { edit(event.copy(from = it)) }
  DateTimeRow(if (event.allDay) "至（含）" else "结束", event.last, event.to, event.allDay, enabled,
    { edit(event.copy(last = it)) }) { edit(event.copy(to = it)) }
  val context = LocalContext.current
  var reminderMenu by remember { mutableStateOf(false) }
  val options = listOf(0, 5, 15, 30, 60, 1440)
  fun label(minutes: Int) = when (minutes) {
    0 -> "准时"
    1440 -> "提前 1 天"
    else -> "提前 $minutes 分钟"
  }
  Box {
    val selection = event.reminder.minutes?.let(::label) ?: event.reminder.time?.let { "当天 $it" } ?: "无提醒"
    TextButton(onClick = { reminderMenu = true }, enabled = enabled) { Text("提醒 · $selection ▾") }
    DropdownMenu(reminderMenu, { reminderMenu = false }) {
      DropdownMenuItem(text = { Text("无提醒") }, onClick = {
        reminderMenu = false
        edit(event.copy(reminder = Reminder()))
      })
      if (event.allDay) {
        DropdownMenuItem(text = { Text("指定当天时间（上海）") }, onClick = {
          reminderMenu = false
          val time = LocalTime.parse(event.reminder.time ?: "09:00")
          TimePickerDialog(context, { _, hour, minute ->
            edit(event.copy(reminder = Reminder("allDayAt", time = LocalTime.of(hour, minute).toString())))
          }, time.hour, time.minute, true).show()
        })
      } else options.forEach { minutes ->
        DropdownMenuItem(text = { Text(label(minutes)) }, onClick = {
          reminderMenu = false
          edit(event.copy(reminder = Reminder("before", minutes)))
        })
      }
    }
  }
  if (tags.isNotEmpty()) Box {
    TextButton(onClick = { tagMenu = true }, enabled = enabled) {
      Text(tag?.let { "标签 · ${it.label} ▾" } ?: "请选择标签 ▾")
    }
    DropdownMenu(tagMenu, { tagMenu = false }) {
      tags.forEach { option ->
        DropdownMenuItem(text = { Text(option.label) }, onClick = { edit(event.copy(tagId = option.id)); tagMenu = false })
      }
    }
  }
  OutlinedTextField(event.notes, { edit(event.copy(notes = it)) }, label = { Text("备注（可选）") }, maxLines = 4,
    enabled = enabled, isError = event.notes.length > 500, modifier = Modifier.fillMaxWidth(),
    shape = MaterialTheme.shapes.large)
}

@Composable
private fun DateTimeRow(
  label: String, date: LocalDate, time: LocalTime, allDay: Boolean, enabled: Boolean,
  onDate: (LocalDate) -> Unit, onTime: (LocalTime) -> Unit,
) {
  val context = LocalContext.current
  var pick by remember { mutableStateOf(false) }
  Row(verticalAlignment = Alignment.CenterVertically) {
    Text(label, Modifier.weight(1f))
    TextButton(onClick = { pick = true }, enabled = enabled) { Text(date.toString()) }
    if (!allDay) TextButton(enabled = enabled, onClick = {
      TimePickerDialog(context, { _, hour, minute -> onTime(LocalTime.of(hour, minute)) },
        time.hour, time.minute, true).show()
    }) { Text(time.toString()) }
  }
  if (pick) DateChoice(date, onDate) { pick = false }
}
