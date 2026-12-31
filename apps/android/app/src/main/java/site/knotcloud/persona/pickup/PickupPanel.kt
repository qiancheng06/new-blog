package site.knotcloud.persona.pickup

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.PowerManager
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

internal val secureDialog = DialogProperties(securePolicy = SecureFlagPolicy.SecureOn)

@Composable
internal fun pickupUnlocked(): Boolean {
  val context = LocalContext.current
  var unlocked by remember { mutableStateOf(false) }
  LifecycleResumeEffect(context) {
    val keyguard = context.getSystemService(KeyguardManager::class.java)
    fun checkLock() {
      unlocked = context.getSystemService(PowerManager::class.java).isInteractive &&
        !keyguard.isDeviceLocked && !keyguard.isKeyguardLocked
    }
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_SCREEN_OFF) unlocked = false else checkLock()
      }
    }
    ContextCompat.registerReceiver(context, receiver, IntentFilter(Intent.ACTION_SCREEN_OFF).apply {
      addAction(Intent.ACTION_USER_PRESENT)
      addAction(Intent.ACTION_SCREEN_ON)
    }, ContextCompat.RECEIVER_NOT_EXPORTED)
    checkLock()
    onPauseOrDispose {
      context.unregisterReceiver(receiver)
      unlocked = false
    }
  }
  return unlocked
}

/** Mount in a scrolling parent. With settings=false an empty list takes no space. */
@Composable
internal fun PickupPanel(modifier: Modifier = Modifier, settings: Boolean = false) {
  if (!pickupUnlocked()) return
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val revision by PickupStore.revision.collectAsState()
  var view by remember { mutableStateOf<PickupView?>(null) }
  var failure by remember { mutableStateOf(false) }
  var clearing by remember { mutableStateOf(false) }
  suspend fun run(block: suspend () -> Unit) {
    try {
      block()
      failure = false
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      failure = true
    }
  }
  suspend fun refresh() { view = PickupStore.update(context) }
  LaunchedEffect(revision) {
    while (true) {
      run { refresh() }
      delay(MINUTE)
    }
  }
  if (failure) {
    Card(modifier.fillMaxWidth()) {
      Text("本机取件服务暂不可用", Modifier.padding(12.dp))
      Row {
        TextButton({ scope.launch { run { refresh() } } }) { Text("重试") }
        TextButton({ clearing = true }) { Text("清除本机记录") }
      }
    }
  } else view?.let { state ->
    PickupContent(state, System.currentTimeMillis(), settings, modifier,
      edit = { transform ->
        scope.launch {
          run {
            val updated = PickupStore.update(context, transform)
            view = updated
            if (!state.book.enabled && updated.book.enabled) PickupListener.bind(context)
          }
        }
      },
      open = { action ->
        scope.launch {
          run {
            context.startActivity(Intent(action).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
          }
        }
      },
      clear = { clearing = true })
  }
  if (clearing) AlertDialog(onDismissRequest = { clearing = false },
    title = { Text("关闭并清除？") },
    text = { Text("将删除本机全部取件、取餐记录和来源设置。通知读取权限还需在系统设置中撤销。") },
    confirmButton = { TextButton({
      clearing = false
      scope.launch { run { PickupStore.clear(context); refresh() } }
    }) { Text("关闭并清除") } },
    dismissButton = { TextButton({ clearing = false }) { Text("取消") } })
}

internal typealias EditPickup = ((PickupBook, Long, Boolean) -> PickupBook) -> Unit

@Composable
internal fun PickupContent(
  state: PickupView, now: Long, settings: Boolean, modifier: Modifier,
  edit: EditPickup, open: (String) -> Unit, clear: () -> Unit,
) {
  val book = state.book
  val active = book.items.filter { it.completed == null && it.expires > now }.sortedBy { it.expires }
  if (!settings && active.isEmpty()) return
  val done = book.items.count { it.completed?.let { at -> pickupDay(at) == pickupDay(now) } == true }
  var selected by remember { mutableStateOf<String?>(null) }
  Card(modifier.fillMaxWidth()) {
    Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
      Text("取件与取餐", style = MaterialTheme.typography.titleMedium)
      Text("待领取 ${active.size}  ·  今日已取 $done  ·  仅本机",
        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
      if (active.isEmpty()) Text("没收到通知？可从其他应用分享文字或截图到 Today，选择取件与取餐。",
        Modifier.padding(top = 10.dp), style = MaterialTheme.typography.bodyMedium)
      BoxWithConstraints(Modifier.fillMaxWidth()) {
        val columns = if (maxWidth >= 600.dp) 2 else 1
        Column {
          active.chunked(columns).forEach { line ->
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
              line.forEach { item ->
                Column(Modifier.weight(1f)) {
                  HorizontalDivider(Modifier.padding(top = 10.dp))
                  Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                      val source = deliveryApps[item.source] ?: "主动分享"
                      Text("${item.value.label} · $source", style = MaterialTheme.typography.labelLarge)
                      val time = Instant.ofEpochMilli(item.expires).atZone(ZoneId.of("Asia/Shanghai"))
                        .format(DateTimeFormatter.ofPattern("MM-dd HH:mm"))
                      Text(if (item.due > now) "${1 + (item.due - now - 1) / MINUTE} 分钟后提醒"
                        else "$time 自动移除", style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    TextButton({ selected = item.id }) { Text("查看取码") }
                  }
                }
              }
              if (columns == 2 && line.size == 1) Spacer(Modifier.weight(1f))
            }
          }
        }
      }
      if (settings) {
        HorizontalDivider(Modifier.padding(vertical = 10.dp))
        PickupSettings(state, edit, open, clear)
      }
    }
  }
  active.firstOrNull { it.id == selected }?.let { item ->
    fun act(finish: Boolean) {
      selected = null
      edit { current, at, _ -> current.change(item.id, finish, at) }
    }
    AlertDialog(properties = secureDialog, onDismissRequest = { selected = null },
      title = { Text(item.value.label + "码") },
      text = {
        Column {
          Text(item.value.place.ifBlank { "地点未识别，请核对原通知" })
          Text(item.value.code, style = MaterialTheme.typography.headlineLarge)
          Text("如有误识别，可点完成移除。", style = MaterialTheme.typography.bodySmall)
        }
      },
      confirmButton = { Button({ act(true) }) { Text("完成") } },
      dismissButton = {
        if (book.reminders && item.expires > now + SNOOZE) {
          TextButton({ act(false) }) { Text("15 分钟后提醒") }
        } else TextButton({ selected = null }) { Text("返回") }
      })
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PickupSettings(state: PickupView, edit: EditPickup, open: (String) -> Unit, clear: () -> Unit) {
  val book = state.book
  val app = LocalContext.current.applicationContext
  val scope = rememberCoroutineScope()
  var unavailable by remember { mutableStateOf<String?>(null) }
  Text("通知读取", style = MaterialTheme.typography.titleSmall)
  Text("系统授权包括其他应用的通知正文，撤权会停止全部通知识别。取件仅解析下方勾选应用的新通知，原文和截图不保存，号码加密留在本机。关闭识别、撤权或取消勾选会移除对应自动记录。",
    style = MaterialTheme.typography.bodySmall)
  FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    deliveryApps.forEach { (pkg, name) ->
      val chosen = pkg in book.sources
      FilterChip(chosen, {
        PickupStore.access.retire()
        scope.launch {
          val pin = if (chosen) null else withContext(Dispatchers.IO) { app.signer(pkg) }
          unavailable = if (pin == null && !chosen) name else null
          if (unavailable == null) edit { current, _, _ ->
            current.copy(pins = if (pin == null) current.pins - pkg else current.pins + (pkg to pin))
          }
        }
      }, { Text(name) })
    }
  }
  unavailable?.let { Text("$it 未安装或签名不可验证，未添加。", color = MaterialTheme.colorScheme.error) }
  TextButton({ open(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS) }) {
    Text(if (state.granted) "已授权 · 去系统撤销" else "未授权 · 打开系统通知读取设置")
  }
  Row(verticalAlignment = Alignment.CenterVertically) {
    Text("自动识别", Modifier.weight(1f))
    Switch(book.enabled, { on ->
      PickupStore.access.retire()
      edit { current, _, granted -> current.copy(enabled = on && granted && current.sources.isNotEmpty()) }
    }, enabled = state.granted && book.sources.isNotEmpty())
  }
  Row(verticalAlignment = Alignment.CenterVertically) {
    Text("到站提醒", Modifier.weight(1f))
    Switch(book.reminders, { on -> edit { current, _, _ -> current.copy(reminders = on) } })
  }
  if (book.reminders && state.silent) Text("智能提醒已关闭或处于免打扰时段", style = MaterialTheme.typography.bodySmall)
  if (book.reminders && !state.canNotify) TextButton({ open(Settings.ACTION_APP_NOTIFICATION_SETTINGS) }) {
    Text("通知不可用 · 检查 Today 提醒权限")
  }
  TextButton(clear) { Text("关闭并清除本机记录", color = MaterialTheme.colorScheme.error) }
}
