package site.knotcloud.persona

import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.launch
import kotlinx.serialization.json.*
import site.knotcloud.persona.reminders.ReminderStore
import java.time.Instant

@Composable
internal fun ReminderSettingsCard(owner: String) {
  val context = LocalContext.current
  val store = remember(owner) { ReminderStore(context) }
  val scope = rememberCoroutineScope()
  var cache by remember(owner) { mutableStateOf(store.current()) }
  var busy by remember { mutableStateOf(false) }
  var failed by remember { mutableStateOf(false) }
  suspend fun load(patch: JsonObject? = null) {
    busy = true
    try {
      cache = store.refresh(owner, patch)
      failed = false
    } catch (e: kotlinx.coroutines.CancellationException) {
      throw e
    } catch (_: Exception) {
      failed = true
      cache = store.current()
    } finally { busy = false }
  }
  LaunchedEffect(owner) { load() }
  val current = cache
  if (current?.legacy == true || (current == null && !failed)) return
  Card {
    if (current != null) {
      ListItem(headlineContent = { Text("智能提醒") }, supportingContent = { Text("同步所有已配对设备") },
        trailingContent = {
          Switch(current.enabled, { on -> scope.launch { load(buildJsonObject { put("enabled", on) }) } }, enabled = !busy)
        })
      val muted = current.copy(enabled = true).silent(System.currentTimeMillis())
      ListItem(headlineContent = { Text("免打扰") }, trailingContent = {
        TextButton(enabled = !busy, onClick = {
          val until = if (muted) JsonNull else JsonPrimitive(Instant.now().plusSeconds(3600).toString())
          scope.launch { load(buildJsonObject { put("mutedUntil", until) }) }
        }) { Text(if (muted) "结束免打扰" else "静音 1 小时") }
      })
    }
    if (failed) TextButton(onClick = { scope.launch { load() } }, enabled = !busy) { Text("提醒设置同步失败，点此重读") }
  }
}
