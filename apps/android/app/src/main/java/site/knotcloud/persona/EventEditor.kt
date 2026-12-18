package site.knotcloud.persona

import android.app.TimePickerDialog
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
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
fun EventEditor(
  date: LocalDate, tags: List<CalendarTag>, saving: Boolean, error: String?,
  onSave: (CalendarWrite) -> Unit, onDismiss: () -> Unit,
) {
  var title by rememberSaveable { mutableStateOf("") }
  var notes by rememberSaveable { mutableStateOf("") }
  var allDay by rememberSaveable { mutableStateOf(true) }
  var first by rememberSaveable { mutableStateOf(date) }
  var last by rememberSaveable { mutableStateOf(date) }
  var from by rememberSaveable { mutableStateOf(LocalTime.of(9, 0)) }
  var to by rememberSaveable { mutableStateOf(LocalTime.of(10, 0)) }
  var chosenTag by rememberSaveable { mutableStateOf<String?>(null) }
  var tagMenu by remember { mutableStateOf(false) }
  val tag = tags.find { it.id == chosenTag } ?: tags.firstOrNull()
  val schedule = eventSchedule(first, last, allDay, from, to)
  AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text("新建日程") },
    text = {
      Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        OutlinedTextField(title, { title = it }, label = { Text("标题") }, maxLines = 3,
          enabled = !saving, isError = title.length > 80, modifier = Modifier.fillMaxWidth())
        Row(verticalAlignment = Alignment.CenterVertically) {
          Text("全天", Modifier.weight(1f))
          Switch(allDay, { allDay = it }, enabled = !saving)
        }
        DateTimeRow("开始", first, from, allDay, !saving, {
          if (last == first || last < it) last = it
          first = it
        }) { from = it }
        DateTimeRow(if (allDay) "至（含）" else "结束", last, to, allDay, !saving, { last = it }) { to = it }
        Box {
          TextButton(onClick = { tagMenu = true }, enabled = !saving && tag != null) {
            Text(tag?.let { "标签 · ${it.label} ▾" } ?: "暂无标签，请刷新日历")
          }
          DropdownMenu(tagMenu, { tagMenu = false }) {
            tags.forEach { option ->
              DropdownMenuItem(text = { Text(option.label) }, onClick = { chosenTag = option.id; tagMenu = false })
            }
          }
        }
        OutlinedTextField(notes, { notes = it }, label = { Text("备注（可选）") }, maxLines = 4,
          enabled = !saving, isError = notes.length > 500, modifier = Modifier.fillMaxWidth())
        val problem = when {
          schedule == null -> "请检查起止日期和时间。"
          title.length > 80 || notes.length > 500 -> "标题最多 80 字，备注最多 500 字。"
          else -> error
        }
        if (problem != null) Text(problem, color = MaterialTheme.colorScheme.error)
      }
    },
    confirmButton = {
      TextButton(
        enabled = !saving && title.isNotBlank() && title.length <= 80 && notes.length <= 500 && schedule != null && tag != null,
        onClick = {
          if (schedule != null && tag != null) onSave(CalendarWrite(title.trim(), notes.trim(), tag.id, schedule = schedule))
        },
      ) { Text(if (saving) "保存中…" else "保存") }
    },
    dismissButton = { TextButton(onClick = onDismiss, enabled = !saving) { Text("取消") } },
  )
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
