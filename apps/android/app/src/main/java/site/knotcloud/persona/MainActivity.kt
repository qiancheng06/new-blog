package site.knotcloud.persona

import android.content.Intent
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.result.contract.ActivityResultContracts
import site.knotcloud.persona.reminders.*
import android.content.res.Configuration
import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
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
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import java.time.Instant
import java.time.ZoneId
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.*
import site.knotcloud.persona.data.*
import site.knotcloud.persona.video.*
import site.knotcloud.persona.knowledge.*
import site.knotcloud.persona.pickup.*
import site.knotcloud.persona.finance.FinanceScreen
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
  private val persona by viewModels<PersonaViewModel> { PersonaViewModel.factory(applicationContext) }
  private var reminder by mutableStateOf<Intent?>(null)
  private val notifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
    if (granted && persona.state.value.paired) SyncWorker.enqueue(applicationContext)
  }

  private fun requestNotifications() {
    if (Build.VERSION.SDK_INT < 33 ||
        checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
    val prefs = getSharedPreferences("today_permissions", MODE_PRIVATE)
    if (prefs.getBoolean("asked", false)) return
    prefs.edit().putBoolean("asked", true).apply()
    notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    receive(intent)
  }

  private fun receive(incoming: Intent) {
    when (incoming.action) {
      ReminderScheduler.OPEN, OPEN_PICKUPS -> {
        setIntent(Intent(this, MainActivity::class.java))
        if (incoming.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0)
          reminder = if (incoming.action == OPEN_PICKUPS) Intent(OPEN_PICKUPS) else incoming
      }
      Intent.ACTION_VIEW -> {
        setIntent(Intent(this, MainActivity::class.java))
        if (incoming.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
          persona.openPairingLink(incoming.dataString.orEmpty())
        }
      }
      Intent.ACTION_SEND -> {
        setIntent(Intent(this, MainActivity::class.java))
        incoming.readShare()?.let {
          if (!persona.receiveShare(it)) android.widget.Toast.makeText(this,
            "请先处理当前操作，再重新分享。", android.widget.Toast.LENGTH_SHORT).show()
        }
      }
    }
  }

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    if (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES) {
      val darkBar = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
      enableEdgeToEdge(statusBarStyle = darkBar, navigationBarStyle = darkBar)
    } else {
      enableEdgeToEdge()
    }
    try {
      // A notification may restart a reclaimed task with saved navigation state.
      if (state == null || intent.action == ReminderScheduler.OPEN || intent.action == OPEN_PICKUPS) receive(intent)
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
          LaunchedEffect(account) { if (account != null) requestNotifications() }
          key(account) {
            PersonaApp(persona, calendar, reminder = reminder) { reminder = null }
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
internal fun PersonaApp(persona: PersonaViewModel, calendar: CalendarViewModel,
  reminder: Intent? = null, handled: () -> Unit = {}) {
  val personaState by persona.state.collectAsState()
  val nav = rememberNavController()
  val currentRoute = nav.currentBackStackEntryAsState().value?.destination?.route ?: "today"
  val editor = persona.quickAdd
  val add: (AddMode) -> Unit = { editor.open(it, calendar.state.value.page.date) }
  val lifecycle = LocalLifecycleOwner.current.lifecycle
  val now by produceState(Instant.now(), lifecycle) {
    lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
      while (true) {
        value = Instant.now()
        delay(60_000L - value.toEpochMilli() % 60_000L)
      }
    }
  }
  val today = now.atZone(ZoneId.systemDefault()).toLocalDate()
  val notices = remember { SnackbarHostState() }
  val update by persona.updates.state.collectAsState()
  val context = LocalContext.current.applicationContext
  val finance = (context as PersonaApplication).finance
  val scope = rememberCoroutineScope()
  LifecycleResumeEffect(context) {
    // Reconcile revoked listener access even if neither lazily composed panel is visible.
    val refresh = scope.launch { runCatching { PickupStore.update(context) } }
    onPauseOrDispose { refresh.cancel() }
  }

  key(personaState.calendarKey) {
    LifecycleEventEffect(Lifecycle.Event.ON_START) {
      persona.conversations.refresh()
      if (personaState.paired) SyncWorker.enqueue(context)
    }
  }

  LaunchedEffect(personaState.calendarKey) {
    val deviceId = personaState.calendarKey
    if (deviceId == null) SyncWorker.cancel(context)
    calendar.setDevice(deviceId)
    if (deviceId != null) persona.todos.refresh()
  }

  val videos = persona.videos
  val knowledge = persona.knowledge
  val library by knowledge.state.collectAsState()
  val share = persona.share
  val link = remember(share) { (share as? IncomingShare.Text)?.value?.let(::parseVideoLink) }
  LaunchedEffect(share) {
    if (share == null) return@LaunchedEffect
    if (link != null) {
      snapshotFlow { editor.draft }.first { it == null }
      knowledge.state.first { !it.open }
      videos.state.first { !it.open || (!it.writing && (it.draft == null || it.link?.key == link.key)) }
      if (persona.share !== share) return@LaunchedEffect
      videos.open(link)
      persona.consumeShare(share)
    } else if (share is IncomingShare.Invalid) {
      notices.showSnackbar("请分享 8192 字以内的纯文本，或一张可读取的 PNG、JPEG、WebP 图片。")
      persona.consumeShare(share)
    }
  }

  LaunchedEffect(editor) {
    snapshotFlow { editor.receipt }.filterNotNull().collectLatest { message ->
      editor.clearReceipt()
      notices.showSnackbar(message, duration = SnackbarDuration.Short)
    }
  }

  val navigate: (String) -> Unit = { route ->
    if (nav.currentDestination?.route == "ledger/{privacy}") nav.popBackStack()
    if (route != nav.currentDestination?.route) nav.navigate(route) {
      popUpTo("today") { saveState = true }
      launchSingleTop = true
      restoreState = true
    }
  }
  var target by remember { mutableStateOf<String?>(null) }
  LaunchedEffect(reminder) {
    if (reminder?.action == OPEN_PICKUPS) {
      target = "pickups"
      navigate("settings")
      handled()
      return@LaunchedEffect
    }
    val id = reminder?.data?.lastPathSegment ?: return@LaunchedEffect
    val cache = ReminderStore(context).current()
    if (cache != null && cache.owner == personaState.calendarKey) {
      val item = cache.active().firstOrNull { ReminderScheduler.id(cache, it) == id && it.deliveryKey in cache.delivered }
      val route = item?.let { destination(it.targetRoute) }
      if (route != null) {
        target = route
        navigate(if (route == "projects") "settings" else "today")
      }
    }
    handled()
  }
  val hasUpdate = personaState.paired && update.release != null
  val ledger = currentRoute == "ledger/{privacy}"
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = useRail(maxWidth.value)
    Scaffold(
      snackbarHost = { SnackbarHost(notices) },
      bottomBar = {
        if (!ledger && !wide && !WindowInsets.isImeVisible) PersonaBottomBar(currentRoute, hasUpdate, navigate) { add(AddMode.Event) }
      },
    ) { padding ->
      Row(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding()) {
        if (!ledger && wide) PersonaRail(currentRoute, hasUpdate, navigate) { add(AddMode.Event) }
        NavHost(navController = nav, startDestination = "today", modifier = Modifier.weight(1f)) {
          composable("today") {
            key(personaState.calendarKey) {
              TodayScreen(calendar, persona.todos, persona.study, now, add, { videos.open() }, wide,
                target?.takeUnless { it == "projects" || it == "pickups" }, { target = null }) { ChatScreen(persona, calendar, true) }
            }
          }
          composable("tools") {
            ToolsScreen(personaState.paired, { knowledge.open() }) { nav.navigate("ledger/false") { launchSingleTop = true } }
          }
          composable("ledger/{privacy}") { entry ->
            FinanceScreen(finance, personaState.calendarKey, { nav.popBackStack() },
              privacy = entry.arguments?.getString("privacy") == "true")
          }
          composable("chat") { ChatScreen(persona, calendar) }
          composable("settings") {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
              Box(Modifier.widthIn(max = 720.dp)) {
                SettingsScreen(persona, target, { nav.navigate("ledger/true") { launchSingleTop = true } }) { target = null }
              }
            }
          }
        }
      }
    }
  }

  editor.draft?.let { draft ->
    QuickAddSheet(draft, persona, calendar, today,
      if (share == null) { text -> persona.receiveShare(IncomingShare.Pickup(text = text)) } else null)
  }
  VideoSheet(videos, now, personaState.paired) { draft, id ->
    knowledge.open(ArchiveDraft(draft.url, id, draft.title))
  }
  if (library.open) key(knowledge) { KnowledgeWindow(knowledge, library, now, personaState.paired) }
  val videoState by videos.state.collectAsState()
  if (share != null && link == null && editor.draft == null && !videoState.open && !library.open) key(share) {
    val close = { persona.consumeShare(share) }
    when (share) {
      is IncomingShare.Text -> AlertDialog(properties = secureDialog, onDismissRequest = close,
        title = { Text("处理分享文字") },
        text = {
          Column(Modifier.verticalScroll(rememberScrollState())) {
            Text("取件与取餐仅在本机识别。选随手记后，可在编辑页确认保存到工作台。")
            remember(share) { sharedArticle(share.value) }?.let { url ->
              OutlinedButton({
                if (persona.share === share) {
                  knowledge.open(ArchiveDraft(url))
                  close()
                }
              }, Modifier.fillMaxWidth().padding(top = 12.dp)) { Text("预览网页 · 存入知识库") }
            }
          }
        },
        confirmButton = {
          TextButton({ persona.toPickup(share, IncomingShare.Pickup(text = share.value)) }) { Text("取件与取餐") }
        },
        dismissButton = {
          Row {
            TextButton(close) { Text("取消") }
            TextButton({
              if (persona.share === share) {
                editor.open(AddMode.Capture, calendar.state.value.page.date, share.value)
                close()
              }
            }) { Text("随手记") }
          }
        })
      is IncomingShare.Image -> PickupConfirmation(share, {
        persona.toPickup(share, IncomingShare.Pickup(image = it))
      }, close)
      is IncomingShare.Pickup -> PickupImport(share.text, share.image, close)
      is IncomingShare.Invalid -> Unit
    }
  }
}

internal fun useRail(widthDp: Float) = widthDp >= 600f

@Composable
private fun PersonaRail(route: String, update: Boolean, navigate: (String) -> Unit, add: () -> Unit) {
  val colors = MaterialTheme.colorScheme
  NavigationRail(containerColor = colors.surface, windowInsets = WindowInsets(0)) {
    Column(Modifier.verticalScroll(rememberScrollState()).padding(vertical = 12.dp),
      horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
      Surface(shape = CircleShape, color = colors.primaryContainer) {
        Icon(Icons.Outlined.Spa, "Today", Modifier.padding(10.dp).size(26.dp), tint = colors.primary)
      }
      destinations.forEachIndexed { index, item ->
        if (index == 2) FloatingActionButton(add, shape = CircleShape, containerColor = colors.primary) {
          Icon(Icons.Outlined.Add, "快速记录")
        }
        NavigationRailItem(route == item.route, { navigate(item.route) }, icon = {
          if (update && item.route == "settings") BadgedBox(badge = { Badge() }) {
            Icon(item.icon, "发现新版")
          } else Icon(item.icon, null)
        }, label = { Text(item.label) }, colors = NavigationRailItemDefaults.colors(
          indicatorColor = colors.primary, selectedIconColor = colors.onPrimary, selectedTextColor = colors.primary))
      }
    }
  }
}

@Composable
private fun PersonaBottomBar(selectedRoute: String, hasUpdate: Boolean, onNavigate: (String) -> Unit, onAdd: () -> Unit) {
  val colors = MaterialTheme.colorScheme
  val itemColors = if (isSystemInDarkTheme()) {
    NavigationBarItemDefaults.colors(
      indicatorColor = colors.primary, selectedIconColor = colors.onPrimary, selectedTextColor = colors.primary,
    )
  } else NavigationBarItemDefaults.colors()
  NavigationBar(
    containerColor = colors.surface,
    tonalElevation = 3.dp,
  ) {
    destinations.take(2).forEach { destination ->
      NavigationBarItem(
        colors = itemColors,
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
        colors = itemColors,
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
private fun ChatScreen(viewModel: PersonaViewModel, calendar: CalendarViewModel, embedded: Boolean = false) {
  val state by viewModel.state.collectAsState()
  val chats = viewModel.conversations
  key(chats) {
    val directory by chats.state.collectAsState()
    if (!embedded) LaunchedEffect(chats) { chats.refresh() }
    directory.history?.let { history ->
      key(history) {
        ConversationScreen(state, chats, directory, history) { action, direct ->
          viewModel.confirm(history, action, direct, calendar::confirmed)
        }
      }
    }
    if (directory.sheet) ConversationSheet(chats, directory)
  }
}

@Composable
private fun ConversationScreen(
  state: PersonaUiState, chats: Conversations, directory: ConversationState, history: ChatHistory,
  confirm: (ChatAction, Boolean) -> Unit,
) {
  val chat by history.state.collectAsState()
  val statuses by history.cards.state.collectAsState()
  val sending = chat.sendingId != null
  val scroll = rememberLazyListState()
  val turns = chat.snapshot.turns
  // Inspect the old layout before Compose anchors the previous item by key.
  val newest = turns.lastOrNull()?.key
  val follow = remember(newest) {
    scroll.firstVisibleItemIndex == 0 && scroll.firstVisibleItemScrollOffset == 0
  }
  LaunchedEffect(newest) { if (follow) scroll.scrollToItem(0) }

  // A landscape IME can leave less room than the header and composer together.
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val short = maxHeight < 190.dp
    Column(Modifier.fillMaxSize()) {
      if (!short) ConversationHeader(chats, directory, chat.refreshing, state.paired)
      if (!short) (chat.notice ?: directory.error)?.let { Text(it, Modifier.padding(horizontal = 18.dp), style = MaterialTheme.typography.bodySmall) }
      // The bottom is index zero. Older pages extend the far end, leaving the
      // visible turn and offset intact even when the history button disappears.
      LazyColumn(
        state = scroll, modifier = Modifier.weight(1f).fillMaxWidth(),
        reverseLayout = true,
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.Bottom),
      ) {
        if (turns.isEmpty()) item { ChatBubble(false, "今天想聊什么？") }
        items(turns.asReversed(), key = { it.key }) { turn ->
          val local = turn.mine(state.deviceId)
          Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (!local) turn.origin.badge?.let { badge ->
              Text(badge, Modifier.align(Alignment.End).padding(end = 8.dp),
                color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelSmall)
            }
            ChatBubble(true, turn.userText)
            turn.replyText?.let {
              ChatBubble(false, it)
              if (turn.status == "succeeded" && turn.injectedMemories.isNotEmpty()) {
                ReferenceChip(turn.injectedMemories)
              }
            }
            if (turn.status == "failed" && !(local && chat.sendingId != null && turn.clientRequestId == chat.sendingId)) {
              Row(verticalAlignment = Alignment.CenterVertically) {
                Text("消息处理失败", color = MaterialTheme.colorScheme.error)
                if (!chat.archived && turn.retryable(state.deviceId)) TextButton(onClick = { history.submit(turn) }, enabled = !state.busy && !sending) {
                  Text("重试")
                }
              }
            } else if (turn.status != "succeeded") {
              Text("正在思考…", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            turn.actions.forEach { action ->
              val status = statuses[action.actionId] ?: ActionStatus()
              ChatActionCard(action, status, local, chat.archived,
                confirm = { direct -> confirm(action, direct) },
                ignore = { history.resolve(action, confirm = false) },
                undo = { history.undo(action) })
            }
          }
        }
        if (chat.snapshot.hasMoreBefore) item(key = "history") {
          TextButton(onClick = history::earlier, enabled = !chat.loadingBefore, modifier = Modifier.fillMaxWidth()) {
            Text(if (chat.loadingBefore) "加载中…" else "加载更早记录")
          }
        }
      }
      if (chat.archived) Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Text("对话已归档，恢复后可操作", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        directory.index.current?.let { item ->
          TextButton(onClick = { chats.restore(item) }, enabled = !directory.writing) { Text("恢复对话") }
        }
      } else Row(
        modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        OutlinedTextField(
          value = chat.draft, onValueChange = history::draft, modifier = Modifier.weight(1f),
          placeholder = { Text("说点什么…") }, maxLines = if (short) 1 else 4, shape = RoundedCornerShape(24.dp), readOnly = sending,
        )
        Spacer(Modifier.width(8.dp))
        FilledIconButton(
          onClick = { history.submit() },
          enabled = chat.draft.isNotBlank() && !state.busy && !sending,
          modifier = Modifier.size(48.dp),
        ) { Icon(Icons.AutoMirrored.Outlined.Send, contentDescription = "发送") }
      }
    }
  }
}

@Composable
private fun ReferenceChip(references: List<MemoryReference>) {
  var expanded by remember(references) { mutableStateOf(false) }
  Column {
    SuggestionChip(
      onClick = { expanded = !expanded },
      label = { Text("本次引用 ${references.size}") },
      icon = { Icon(if (expanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, null, Modifier.size(18.dp)) },
      shape = CircleShape,
      modifier = Modifier.semantics { stateDescription = if (expanded) "已展开" else "已收起" },
    )
    if (expanded) references.forEach {
      Text("${it.displayLabel}", Modifier.padding(horizontal = 10.dp, vertical = 2.dp),
        color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
    }
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChatActionCard(
  action: ChatAction, status: ActionStatus, local: Boolean, archived: Boolean, confirm: (Boolean) -> Unit, ignore: () -> Unit,
  undo: () -> Unit,
) {
  val draft = action.draft
  val kind = when (action.kind) {
    "calendar" -> "日程"
    "todo" -> "待办"
    "memoryProposal" -> "记忆提案"
    else -> return
  }
  val details = when (action.kind) {
    "calendar" -> listOfNotNull(draft.schedule?.reviewLabel(), draft.tagId?.let { "标签 · $it" })
    "todo" -> listOfNotNull(draft.dueDate?.let { "截止 $it" }, draft.projectId?.let { "项目 · $it" })
    else -> listOfNotNull(draft.proposedValue)
  }
  OutlinedCard(Modifier.fillMaxWidth().padding(top = 6.dp)) {
    Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      val terminal = action.terminalLabel
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(kind, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
        if (terminal != null) Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer) {
          Text(terminal, Modifier.padding(horizontal = 10.dp, vertical = 4.dp), style = MaterialTheme.typography.labelMedium)
        }
      }
      Text(if (action.kind == "memoryProposal") draft.key.orEmpty() else draft.title.orEmpty(),
        style = MaterialTheme.typography.titleMedium)
      details.forEach { Text(it, style = MaterialTheme.typography.bodyMedium) }
      if (action.status == "confirmed" && action.kind == "calendar") Text("已加入日历", color = MaterialTheme.colorScheme.primary)
      if (action.todoConfirmed) {
        status.undoError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        if (action.showUndo(local, archived)) {
          TextButton(onClick = undo, enabled = !status.pending && status.undo == null, modifier = Modifier.align(Alignment.End)) {
            Text("撤销")
          }
        }
      }
      if (action.pending && !archived) {
        status.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        if (!local) Text("待原设备确认", style = MaterialTheme.typography.labelMedium)
        else if (!status.blocked) FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
          val enabled = !status.pending && status.result == null && status.dismissed == null
          if (action.dismissible) TextButton(onClick = ignore, enabled = enabled) { Text("忽略") }
          if (action.confirmable) {
            if (action.kind == "memoryProposal") {
              TextButton(onClick = { confirm(false) }, enabled = enabled) { Text("加入待审") }
              Button(onClick = { confirm(true) }, enabled = enabled && !status.directBlocked) { Text("直接记住") }
            } else Button(onClick = { confirm(false) }, enabled = enabled) { Text("确认添加") }
          }
        }
      }
    }
  }
}

@Composable
private fun ChatBubble(fromUser: Boolean, text: String) {
  Row(Modifier.fillMaxWidth(), horizontalArrangement = if (fromUser) Arrangement.End else Arrangement.Start) {
    Surface(
      shape = RoundedCornerShape(
        topStart = 20.dp, topEnd = 20.dp,
        bottomStart = if (fromUser) 20.dp else 6.dp,
        bottomEnd = if (fromUser) 6.dp else 20.dp,
      ),
      color = if (fromUser) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
      modifier = Modifier.fillMaxWidth(0.82f),
    ) {
      Text(
        text, modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
        color = if (fromUser) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
      )
    }
  }
}

@Composable
private fun SettingsScreen(viewModel: PersonaViewModel, target: String?, privacy: () -> Unit, handled: () -> Unit) {
  val state by viewModel.state.collectAsState()
  val context = LocalContext.current
  val error = state.error?.takeIf { state.operation == Operation.Connection }
  val scroll = rememberScrollState()
  LaunchedEffect(target) {
    if (target == "pickups") {
      scroll.scrollTo(0)
      handled()
    }
  }

  Column(
    modifier = Modifier.fillMaxSize().verticalScroll(scroll).padding(16.dp),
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
    PickupPanel(settings = true)
    if (state.paired) LedgerEntry("账本隐私", "银行来源、通知读取与本机数据", privacy)
    if (state.paired) key(viewModel.projects) { ProjectSettings(viewModel.projects, target == "projects", handled) }
    state.calendarKey?.let { ReminderSettingsCard(it) }
    if (state.paired) key(viewModel.memories) { MemorySettings(viewModel.memories) }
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
