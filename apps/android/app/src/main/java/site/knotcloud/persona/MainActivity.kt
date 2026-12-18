package site.knotcloud.persona

import android.content.Intent
import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.*
import site.knotcloud.persona.data.*

class MainActivity : ComponentActivity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    try {
      val sharedText = intent?.getStringExtra(Intent.EXTRA_TEXT)
      setContent {
        PersonaTheme {
          val context = LocalContext.current
          val persona: PersonaViewModel = viewModel(factory = PersonaViewModel.factory(context))
          val calendarRepo = remember { CalendarRepository.get(context) }
          val appContext = context.applicationContext
          val calendar: CalendarViewModel = viewModel(factory = remember(calendarRepo) {
            object : androidx.lifecycle.ViewModelProvider.Factory {
              @Suppress("UNCHECKED_CAST")
              override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
                CalendarViewModel(calendarRepo) { SyncWorker.enqueue(appContext) } as T
            }
          })
          PersonaApp(persona, calendar, sharedText)
        }
      }
    } catch (_: Exception) {
      Log.e("Persona", "startup failed")
      setContent {
        PersonaTheme {
          Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text("Persona 启动失败，请查看日志", modifier = Modifier.padding(24.dp))
          }
        }
      }
    }
  }
}

private data class Destination(val route: String, val label: String, val icon: ImageVector)

private val destinations = listOf(
  Destination("today", "Today", Icons.Outlined.Today),
  Destination("tools", "Tools", Icons.Outlined.Build),
  Destination("chat", "Chat", Icons.Outlined.ChatBubbleOutline),
  Destination("settings", "Settings", Icons.Outlined.Settings),
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PersonaApp(persona: PersonaViewModel, calendar: CalendarViewModel, sharedText: String? = null) {
  val nav = rememberNavController()
  val currentRoute = nav.currentBackStackEntryAsState().value?.destination?.route ?: "today"
  var captureOpen by rememberSaveable { mutableStateOf(!sharedText.isNullOrBlank()) }
  val personaState by persona.state.collectAsState()
  val context = LocalContext.current.applicationContext

  LaunchedEffect(personaState.deviceId) {
    val deviceId = personaState.deviceId
    if (deviceId == null) SyncWorker.cancel(context)
    calendar.setDevice(deviceId)
    if (deviceId != null) persona.todos.refresh()
  }

  LaunchedEffect(personaState.captureSaved) {
    if (personaState.captureSaved) {
      // Sheet closes after save; clear flag so it can reopen cleanly.
      persona.clearError()
    }
  }

  Scaffold(
    containerColor = MaterialTheme.colorScheme.background,
    bottomBar = {
      PersonaBottomBar(
        selectedRoute = currentRoute,
        onNavigate = { route ->
          nav.navigate(route) {
            popUpTo("today") { saveState = true }
            launchSingleTop = true
            restoreState = true
          }
        },
        onCapture = { captureOpen = true },
      )
    },
  ) { padding ->
    NavHost(navController = nav, startDestination = "today", modifier = Modifier.padding(padding)) {
      composable("today") { TodayScreen(calendar, persona.todos) }
      composable("tools") { ToolsScreen(persona) }
      composable("chat") { ChatScreen(persona, calendar) }
      composable("settings") { SettingsScreen(persona) }
    }
  }

  if (captureOpen) {
    ModalBottomSheet(
      onDismissRequest = { captureOpen = false },
      sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
      containerColor = MaterialTheme.colorScheme.surface,
    ) {
      CaptureSheet(persona, sharedText.orEmpty()) { captureOpen = false }
    }
  }
}

@Composable
private fun PersonaBottomBar(selectedRoute: String, onNavigate: (String) -> Unit, onCapture: () -> Unit) {
  NavigationBar(
    modifier = Modifier.navigationBarsPadding(),
    containerColor = MaterialTheme.colorScheme.surface,
    tonalElevation = 3.dp,
  ) {
    destinations.take(2).forEach { destination ->
      NavigationBarItem(
        selected = selectedRoute == destination.route,
        onClick = { onNavigate(destination.route) },
        icon = { Icon(destination.icon, contentDescription = null) },
        label = { Text(destination.label) },
      )
    }
    Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
      FloatingActionButton(
        onClick = onCapture,
        modifier = Modifier.offset(y = (-10).dp).size(58.dp),
        shape = CircleShape,
        containerColor = MaterialTheme.colorScheme.primary,
      ) {
        Icon(Icons.Outlined.Add, contentDescription = "快速记录", modifier = Modifier.size(28.dp))
      }
    }
    destinations.drop(2).forEach { destination ->
      NavigationBarItem(
        selected = selectedRoute == destination.route,
        onClick = { onNavigate(destination.route) },
        icon = { Icon(destination.icon, contentDescription = null) },
        label = { Text(destination.label) },
      )
    }
  }
}

@Composable
private fun ChatScreen(viewModel: PersonaViewModel, calendar: CalendarViewModel) {
  val state by viewModel.state.collectAsState()
  val statuses by viewModel.cards.state.collectAsState()
  val sending = state.busy && state.operation == Operation.Chat
  val scroll = rememberLazyListState()
  LaunchedEffect(state.chat.size) {
    if (state.chat.isNotEmpty()) scroll.scrollToItem(state.chat.lastIndex)
  }

  Column(Modifier.fillMaxSize().imePadding()) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
      Text("Persona", Modifier.weight(1f), style = MaterialTheme.typography.headlineMedium)
      if (!state.paired) Text("本地演示", color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    LazyColumn(
      state = scroll, modifier = Modifier.weight(1f).fillMaxWidth(),
      contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      if (state.chat.isEmpty()) item { ChatBubble(ChatLine(false, "今天想聊什么？")) }
      items(state.chat) { line ->
        Column {
          ChatBubble(line)
          line.actions.forEach { action ->
            val status = statuses[action.actionId] ?: ActionStatus()
            if (!status.hidden) ChatActionCard(action, status,
              confirm = { viewModel.confirm(action, calendar::confirmed) },
              ignore = { viewModel.cards.ignore(action.actionId) })
          }
        }
      }
      if (sending) item { Text("正在思考…", color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
    if (state.operation == Operation.Chat) state.error?.let {
      Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 18.dp, vertical = 4.dp))
    }
    Row(
      modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(10.dp),
      verticalAlignment = Alignment.CenterVertically,
    ) {
      OutlinedTextField(
        value = state.chatInput, onValueChange = viewModel::draft, modifier = Modifier.weight(1f),
        placeholder = { Text("说点什么…") }, maxLines = 4, shape = RoundedCornerShape(24.dp), readOnly = sending,
      )
      Spacer(Modifier.width(8.dp))
      FilledIconButton(
        onClick = viewModel::sendChat,
        enabled = state.chatInput.isNotBlank() && !state.busy,
        modifier = Modifier.size(48.dp),
      ) { Icon(Icons.AutoMirrored.Outlined.Send, contentDescription = "发送") }
    }
  }
}

@Composable
private fun ChatActionCard(
  action: ChatAction, status: ActionStatus, confirm: () -> Unit, ignore: () -> Unit,
) {
  val draft = action.draft
  val (kind, success) = when (action.kind) {
    "calendar" -> "日程" to "已加入日历"
    "todo" -> "待办" to "已加入待办"
    else -> "记忆提案" to "已生成提案"
  }
  val details = when (action.kind) {
    "calendar" -> listOfNotNull(draft.schedule?.local()?.label, draft.tagId?.let { "标签 · $it" })
    "todo" -> listOfNotNull(draft.dueDate?.let { "截止 $it" }, draft.projectId?.let { "项目 · $it" })
    else -> listOfNotNull(draft.proposedValue)
  }
  OutlinedCard(Modifier.fillMaxWidth().padding(top = 6.dp)) {
    Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      Text(kind, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
      Text(if (action.kind == "memoryProposal") draft.key.orEmpty() else draft.title.orEmpty(),
        style = MaterialTheme.typography.titleMedium)
      details.forEach { Text(it, style = MaterialTheme.typography.bodyMedium) }
      status.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      if (status.result != null) {
        Text(success, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleMedium)
      } else Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
        TextButton(onClick = ignore, enabled = !status.pending) { Text("忽略") }
        if (!status.blocked) Button(onClick = confirm, enabled = !status.pending) {
          Text(if (status.pending) "确认中…" else "确认添加")
        }
      }
    }
  }
}

@Composable
private fun ChatBubble(line: ChatLine) {
  Row(Modifier.fillMaxWidth(), horizontalArrangement = if (line.fromUser) Arrangement.End else Arrangement.Start) {
    Surface(
      shape = RoundedCornerShape(
        topStart = 20.dp, topEnd = 20.dp,
        bottomStart = if (line.fromUser) 20.dp else 6.dp,
        bottomEnd = if (line.fromUser) 6.dp else 20.dp,
      ),
      color = if (line.fromUser) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
      modifier = Modifier.fillMaxWidth(0.82f),
    ) {
      Text(
        line.text, modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
        color = if (line.fromUser) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
      )
    }
  }
}

@Composable
private fun CaptureSheet(viewModel: PersonaViewModel, initialText: String, onClose: () -> Unit) {
  var text by rememberSaveable { mutableStateOf(initialText) }
  var type by rememberSaveable { mutableStateOf("note") }
  val state by viewModel.state.collectAsState()

  LaunchedEffect(state.captureSaved) {
    if (state.captureSaved) onClose()
  }

  Column(Modifier.fillMaxWidth().padding(horizontal = 22.dp).padding(bottom = 32.dp)) {
    Text("Write it down", style = MaterialTheme.typography.headlineLarge)
    Text(
      if (state.mode == ConnectionMode.Live) "会写入 Persona Capture。" else "先记下来，之后再慢慢整理。",
      color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    Spacer(Modifier.height(18.dp))
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      listOf("note" to "笔记", "idea" to "想法", "journal" to "日记").forEach { (value, label) ->
        FilterChip(selected = type == value, onClick = { type = value }, label = { Text(label) })
      }
    }
    Spacer(Modifier.height(12.dp))
    OutlinedTextField(
      value = text, onValueChange = { text = it }, modifier = Modifier.fillMaxWidth().height(190.dp),
      placeholder = { Text("此刻在想什么？") }, shape = RoundedCornerShape(20.dp),
    )
    if (state.operation == Operation.Capture) state.error?.let {
      Spacer(Modifier.height(8.dp))
      Text(it, color = MaterialTheme.colorScheme.error)
    }
    Spacer(Modifier.height(16.dp))
    Button(
      onClick = { viewModel.saveCapture(type, text.trim()) },
      enabled = text.isNotBlank() && !state.busy,
      modifier = Modifier.fillMaxWidth().height(54.dp),
      shape = RoundedCornerShape(18.dp),
    ) { Text(if (state.busy) "正在保存…" else "保存记录") }
  }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SettingsScreen(viewModel: PersonaViewModel) {
  val state by viewModel.state.collectAsState()
  var pairingOpen by rememberSaveable { mutableStateOf(false) }
  var pairingCode by remember { mutableStateOf("") }

  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 18.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    item { Text("Settings", style = MaterialTheme.typography.headlineLarge) }
    item {
      Card(shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
        Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
          Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primary, modifier = Modifier.size(46.dp)) {
            Box(contentAlignment = Alignment.Center) { Text("P", color = MaterialTheme.colorScheme.onPrimary, fontWeight = FontWeight.Bold) }
          }
          Spacer(Modifier.width(14.dp))
          Column(Modifier.weight(1f)) {
            Text(
              if (state.paired) "Persona 已连接" else "Persona Preview",
              style = MaterialTheme.typography.titleMedium,
            )
            Text(
              when {
                state.paired -> "设备 ${state.deviceId?.take(8) ?: "—"} · Mobile API v1"
                else -> "本地演示模式 · 设置中可配对"
              },
              color = MaterialTheme.colorScheme.onPrimaryContainer,
            )
          }
          Icon(
            if (state.paired) Icons.Outlined.CloudDone else Icons.Outlined.Visibility,
            contentDescription = if (state.paired) "已连接" else "本地演示模式",
            tint = MaterialTheme.colorScheme.primary,
          )
        }
      }
    }
    item {
      Card(shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column {
          ListItem(
            headlineContent = { Text(if (state.paired) "断开设备" else "输入配对码连接") },
            supportingContent = {
              Text(
                if (state.paired) "断开后将清除本机凭据和日历缓存" else state.pairingCodeHint,
                style = MaterialTheme.typography.bodyMedium,
              )
            },
            leadingContent = {
              Icon(
                if (state.paired) Icons.Outlined.LinkOff else Icons.Outlined.Link,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
              )
            },
            modifier = Modifier.clickable(enabled = !state.busy) {
              if (state.paired) viewModel.disconnect() else pairingOpen = true
            },
          )
        }
      }
    }
    item { SettingsGroup("偏好", listOf(Icons.Outlined.DarkMode to "外观", Icons.Outlined.NotificationsNone to "通知与提醒")) }
    item { SettingsGroup("应用", listOf(Icons.Outlined.Info to "关于 Persona")) }
    if (state.operation == Operation.Connection) state.error?.let { message ->
      item {
        Text(message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
      }
    }
  }

  if (pairingOpen) {
    AlertDialog(
      onDismissRequest = { pairingOpen = false },
      title = { Text("设备配对") },
      text = {
        Column {
          Text("${state.pairingCodeHint}，请在 5 分钟内输入 12 位一次性配对码。")
          Spacer(Modifier.height(12.dp))
          OutlinedTextField(
            value = pairingCode,
            onValueChange = { pairingCode = it },
            label = { Text("配对码") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
          )
          if (state.busy) {
            Spacer(Modifier.height(8.dp))
            LinearProgressIndicator(Modifier.fillMaxWidth())
          }
        }
      },
      confirmButton = {
        TextButton(
          enabled = pairingCode.isNotBlank() && !state.busy,
          onClick = {
            viewModel.pair(pairingCode)
            pairingCode = ""
            pairingOpen = false
          },
        ) { Text("连接") }
      },
      dismissButton = {
        TextButton(onClick = { pairingOpen = false }) { Text("取消") }
      },
    )
  }
}

@Composable
private fun SettingsGroup(title: String, entries: List<Pair<ImageVector, String>>) {
  Column {
    Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(start = 6.dp, bottom = 8.dp))
    Card(shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
      entries.forEachIndexed { index, (icon, label) ->
        ListItem(
          headlineContent = { Text(label) },
          leadingContent = { Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary) },
          trailingContent = { Icon(Icons.Outlined.ChevronRight, contentDescription = null) },
          modifier = Modifier.clickable { },
        )
        if (index < entries.lastIndex) {
          HorizontalDivider(Modifier.padding(start = 56.dp), color = MaterialTheme.colorScheme.outline.copy(alpha = 0.25f))
        }
      }
    }
  }
}
