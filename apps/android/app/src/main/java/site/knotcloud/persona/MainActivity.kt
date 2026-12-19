package site.knotcloud.persona

import android.content.Intent
import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import java.time.LocalDate
import java.time.LocalTime
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.*
import site.knotcloud.persona.data.*

class MainActivity : ComponentActivity() {
  private val persona by viewModels<PersonaViewModel> { PersonaViewModel.factory(applicationContext) }
  private var share by mutableStateOf<Intent?>(null)

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    receive(intent)
  }

  private fun receive(incoming: Intent) {
    when (incoming.action) {
      Intent.ACTION_VIEW -> {
        setIntent(Intent(this, MainActivity::class.java))
        if (incoming.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
          persona.openPairingLink(incoming.dataString.orEmpty())
        }
      }
      Intent.ACTION_SEND -> {
        setIntent(Intent(this, MainActivity::class.java))
        share = incoming
      }
    }
  }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    enableEdgeToEdge()
    try {
      if (state == null) receive(intent)
      else if (intent.action == Intent.ACTION_VIEW || intent.action == Intent.ACTION_SEND) setIntent(Intent(this, MainActivity::class.java))
      setContent {
        PersonaTheme {
          val context = LocalContext.current
          val calendarRepo = remember { CalendarRepository.get(context) }
          val appContext = context.applicationContext
          val calendar: CalendarViewModel = viewModel(factory = remember(calendarRepo) {
            object : androidx.lifecycle.ViewModelProvider.Factory {
              @Suppress("UNCHECKED_CAST")
              override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
                CalendarViewModel(calendarRepo) { SyncWorker.enqueue(appContext) } as T
            }
          })
          val account = persona.state.collectAsState().value.calendarKey
          val recipient = remember(share) { account }
          key(account) {
            PersonaApp(persona, calendar, share.takeIf { recipient == account })
          }
          PairingDialogs(persona.pairing)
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

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun PersonaApp(persona: PersonaViewModel, calendar: CalendarViewModel, share: Intent? = null) {
  val personaState by persona.state.collectAsState()
  val nav = rememberNavController()
  val currentRoute = nav.currentBackStackEntryAsState().value?.destination?.route ?: "today"
  val editor = persona.quickAdd
  val add: (AddMode) -> Unit = { editor.open(it, calendar.state.value.page.date) }
  val lifecycle = LocalLifecycleOwner.current.lifecycle
  val today by produceState(LocalDate.now(), lifecycle) {
    lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
      while (true) {
        value = LocalDate.now()
        delay(minOf(60_000L, 86_400_000L - LocalTime.now().toNanoOfDay() / 1_000_000))
      }
    }
  }
  val notices = remember { SnackbarHostState() }
  val update by persona.updates.state.collectAsState()
  val context = LocalContext.current.applicationContext

  LaunchedEffect(personaState.calendarKey) {
    val deviceId = personaState.calendarKey
    if (deviceId == null) SyncWorker.cancel(context)
    calendar.setDevice(deviceId)
    if (deviceId != null) persona.todos.refresh()
  }

  LaunchedEffect(share) {
    val text = share?.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
    if (!text.isNullOrBlank()) {
      snapshotFlow { editor.saving }.first { !it }
      editor.open(AddMode.Capture, calendar.state.value.page.date, text)
    }
  }

  LaunchedEffect(editor) {
    snapshotFlow { editor.receipt }.filterNotNull().collectLatest { message ->
      editor.clearReceipt()
      notices.showSnackbar(message, duration = SnackbarDuration.Short)
    }
  }

  Scaffold(
    snackbarHost = { SnackbarHost(notices) },
    containerColor = MaterialTheme.colorScheme.background,
    bottomBar = {
      if (!WindowInsets.isImeVisible) PersonaBottomBar(
        selectedRoute = currentRoute,
        hasUpdate = personaState.paired && update.release != null,
        onNavigate = { route ->
          nav.navigate(route) {
            popUpTo("today") { saveState = true }
            launchSingleTop = true
            restoreState = true
          }
        },
        onAdd = { add(AddMode.Event) },
      )
    },
  ) { padding ->
    NavHost(navController = nav, startDestination = "today", modifier = Modifier.padding(padding).consumeWindowInsets(padding).imePadding()) {
      composable("today") { TodayScreen(calendar, persona.todos, today, add) }
      composable("tools") { ToolsScreen() }
      composable("chat") { ChatScreen(persona, calendar) }
      composable("settings") { SettingsScreen(persona) }
    }
  }

  editor.draft?.let { QuickAddSheet(it, persona, calendar, today) }
}

@Composable
private fun PersonaBottomBar(selectedRoute: String, hasUpdate: Boolean, onNavigate: (String) -> Unit, onAdd: () -> Unit) {
  NavigationBar(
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
        onClick = onAdd,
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
        icon = {
          if (destination.route == "settings" && hasUpdate) {
            BadgedBox(badge = { Badge(containerColor = androidx.compose.ui.graphics.Color(0xFFD94242)) }) {
              Icon(destination.icon, contentDescription = "发现新版")
            }
          } else Icon(destination.icon, contentDescription = null)
        },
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

  Column(Modifier.fillMaxSize()) {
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
    "calendar" -> listOfNotNull(draft.schedule?.reviewLabel(), draft.tagId?.let { "标签 · $it" })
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
private fun SettingsScreen(viewModel: PersonaViewModel) {
  val state by viewModel.state.collectAsState()
  val context = LocalContext.current
  val error = state.error?.takeIf { state.operation == Operation.Connection }

  Column(
    modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    Text("Settings", style = MaterialTheme.typography.headlineMedium)
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
      Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(if (state.paired) Icons.Outlined.CloudDone else Icons.Outlined.Visibility, null)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
          Text(if (state.paired) "Persona 已连接" else "本地演示模式", style = MaterialTheme.typography.titleMedium)
          Text(if (state.paired) "设备 ${state.deviceId?.take(8)}" else "配对后同步工作台",
            style = MaterialTheme.typography.bodyMedium)
        }
      }
    }
    Card {
      ListItem(
        headlineContent = { Text("扫码快速配对") },
        supportingContent = { Text(state.pairingCodeHint) },
        leadingContent = { Icon(Icons.Outlined.QrCodeScanner, null) },
        modifier = Modifier.clickable(enabled = !state.busy, onClick = viewModel.pairing::scan),
      )
      HorizontalDivider()
      ListItem(
        headlineContent = { Text("输入配对码连接") },
        leadingContent = { Icon(Icons.Outlined.Link, null) },
        modifier = Modifier.clickable(enabled = !state.busy, onClick = viewModel.pairing::manual),
      )
      if (state.paired) {
        HorizontalDivider()
        ListItem(
          headlineContent = { Text("断开设备") },
          supportingContent = { Text("断开后清除本机凭据、缓存和提醒") },
          leadingContent = { Icon(Icons.Outlined.LinkOff, null) },
          modifier = Modifier.clickable(enabled = !state.busy, onClick = viewModel::disconnect),
        )
      }
      HorizontalDivider()
      ListItem(
        headlineContent = { Text("通知与提醒") },
        leadingContent = { Icon(Icons.Outlined.NotificationsNone, null) },
        trailingContent = { Icon(Icons.Outlined.ChevronRight, null) },
        modifier = Modifier.clickable {
          context.startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName))
        },
      )
    }
    if (state.busy && state.operation == Operation.Connection) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (error != null) Text(error, color = MaterialTheme.colorScheme.error)
    UpdateSettings(viewModel.updates, state.paired)
  }
}
