package site.knotcloud.persona.finance

import android.content.Intent
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.math.BigDecimal
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import site.knotcloud.persona.finance.rules.*

internal typealias Edit = Ledger.() -> Ledger

@Composable
internal fun FinanceScreen(route: FinanceRoute, owner: String?, onBack: () -> Unit, privacy: Boolean = false) {
  key(owner) { FinanceContent(route, owner, onBack, privacy) }
}

@Composable
private fun FinanceContent(route: FinanceRoute, owner: String?, onBack: () -> Unit, privacy: Boolean) {
  var demo by remember { mutableStateOf(owner == null) }
  if (demo) {
    FinanceExample { if (owner == null) onBack() else demo = false }
    return
  }
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val state by route.state.collectAsStateWithLifecycle()
  var error by remember { mutableStateOf(false) }
  var installed by remember { mutableStateOf<List<BankApp>>(emptyList()) }
  LifecycleResumeEffect(route) {
    val job = scope.launch {
      val wasGranted = route.state.value.granted
      withContext(Dispatchers.IO) { route.refresh() }
      if (wasGranted != route.state.value.granted) route.gateChanged(context, route.invalidate())
      installed = withContext(Dispatchers.IO) { route.installed() }
    }
    onPauseOrDispose { job.cancel() }
  }
  if (owner == null || state.owner != owner) {
    Column(Modifier.padding(20.dp)) {
      Text(if (state.failed) "无法安全打开账本，已停止接收。" else "正在核验本机账户…")
      TextButton(onClick = onBack) { Text("返回") }
      if (state.failed && owner != null) {
        ClearButton { scope.launch(start = CoroutineStart.UNDISPATCHED) { route.changeSettings(context, owner, null) } }
      }
    }
    return
  }
  fun apply(edit: Edit?, gate: Boolean) {
    scope.launch(start = CoroutineStart.UNDISPATCHED) {
      val ok = if (gate) route.changeSettings(context, owner, edit)
        else withContext(Dispatchers.IO) { route.update(owner, checkNotNull(edit)) }
      error = !ok
    }
  }
  FinancePanel(state.book, state.granted, installed, privacy, onBack, { demo = true },
    { apply(it, false) }, { apply(it, true) }, { apply(null, true) },
    { runCatching { context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
      .onFailure { error = true } })
  if (error) AlertDialog(onDismissRequest = { error = false }, title = { Text("操作未完成") },
    text = { Text("请检查当前权限、卡片或关联记录，再试一次。") },
    confirmButton = { TextButton(onClick = { error = false }) { Text("知道了") } })
}

@Composable
internal fun FinanceExample(onBack: () -> Unit) {
  var book by remember { mutableStateOf(exampleLedger()) }
  fun apply(edit: Edit) { book = book.edit() }
  FinancePanel(book, true, book.apps, false, onBack, null, ::apply,
    { change -> book = book.change().saved() }, { book = Ledger() }, {})
}

private enum class Page(val label: String) { REVIEW("待核对"), CARDS("分卡账本"), HISTORY("已处理"), PRIVACY("隐私") }
private enum class Filter(val label: String) { ALL("全部"), LOOSE("未归卡"), SAME("疑似重复") }

@Composable
internal fun FinancePanel(
  book: Ledger, granted: Boolean, installed: List<BankApp>, privacy: Boolean,
  back: () -> Unit, example: (() -> Unit)?, edit: (Edit) -> Unit, settings: (Edit) -> Unit,
  clear: () -> Unit, requestAccess: () -> Unit,
) {
  val demo = example == null
  var page by remember { mutableStateOf(if (privacy) Page.PRIVACY else Page.REVIEW) }
  var filter by remember { mutableStateOf(Filter.ALL) }
  var selected by remember { mutableStateOf<String?>(null) }
  var card by remember { mutableStateOf<String?>(null) }
  var adding by remember { mutableStateOf(false) }
  val row = book.entries.find { it.id == selected }
  val review = book.entries.filter { it.stage == Stage.REVIEW }
  val colors = MaterialTheme.colorScheme
  val cardDetail = book.account(card)
  fun goBack() {
    when {
      row != null -> selected = null
      cardDetail != null -> card = null
      else -> back()
    }
  }
  BackHandler { goBack() }
  if (adding) AddAccount(book, { adding = false }) { edit { add(it) }; adding = false }
  Box(Modifier.fillMaxSize().background(colors.background), contentAlignment = Alignment.TopCenter) {
    Column(Modifier.widthIn(max = 760.dp).fillMaxSize().safeDrawingPadding()) {
      Row(Modifier.fillMaxWidth().padding(end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { goBack() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "返回") }
        Text(when {
          row != null -> "核对明细"
          cardDetail != null -> "卡片明细"
          else -> "本机账本"
        }, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, color = colors.onBackground)
        if (demo) Text("示例 · 仅内存", color = colors.primary, style = MaterialTheme.typography.labelLarge)
        else TextButton(onClick = checkNotNull(example)) { Text("试用示例") }
      }
      if (row != null) {
        key(row.id) { EntryDetail(book, row, { adding = true }) { operation ->
          edit(operation)
          selected = null
        } }
        return@Column
      }
      if (cardDetail == null) {
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp),
          horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          Page.entries.forEach { p ->
            FilterChip(selected = page == p, onClick = { page = p }, label = {
              Text(if (p == Page.REVIEW) "待核对 ${review.size}" else p.label)
            })
          }
        }
      }
      key(page, cardDetail) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp),
          verticalArrangement = Arrangement.spacedBy(12.dp)) {
          when (page) {
            Page.REVIEW -> {
              item {
                Surface(shape = MaterialTheme.shapes.large, color = colors.primaryContainer) {
                  Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(if (review.isEmpty()) "没有待核对的记录" else "${review.size} 笔待核对",
                      style = MaterialTheme.typography.headlineMedium)
                    Text(when {
                      demo -> "这些交易都是虚构的。试着归卡或合并，退出示例即清空。"
                      !book.enabled -> "通知记账已关闭。可先建卡，或打开示例了解核对流程。"
                      !granted -> "未获通知访问权，已暂停接收。"
                      book.apps.none { it.enabled } -> "还没有选择银行来源。"
                      !book.keepReview -> "仅观察 · 暂存记录在停收或进程退出时清除。"
                      else -> "待核对会保存在本机，确认后才会入账。"
                    }, style = MaterialTheme.typography.bodyMedium)
                    Text("待核对不计入收支", fontWeight = FontWeight.SemiBold)
                  }
                }
              }
              if (book.accounts.isEmpty()) item {
                Button(onClick = { adding = true }) { Text("添加第一张卡") }
              }
              item {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  Filter.entries.forEach { f ->
                    val count = review.count { it.matches(book, f) }
                    FilterChip(filter == f, { filter = f }, { Text("${f.label} $count") })
                  }
                }
              }
              val rows = review.filter { it.matches(book, filter) }
              if (rows.isEmpty() && review.isNotEmpty()) item { Hint("此筛选下没有记录") }
              items(rows, key = { it.id }) { e -> EntryLine(book, e) { selected = e.id } }
            }
            Page.CARDS -> {
              item { Hint("仅汇总已确认的资金流入与流出，含退款、转账及还款。这里不显示银行余额。") }
              if (cardDetail == null) {
                items(book.accounts, key = { it.id }) { a -> AccountSummary(book, a) { card = a.id } }
                item { OutlinedButton(onClick = { adding = true }) { Text("＋ 添加卡片") } }
              } else {
                item { AccountSummary(book, cardDetail, null) }
                items(book.confirmed(cardDetail.id), key = { it.id }) { e -> EntryLine(book, e) { selected = e.id } }
              }
            }
            Page.HISTORY -> {
              item { Hint("点开记录可以修改、撤销、拆分或恢复。恢复后需重新确认。") }
              val rows = book.entries.filter { it.stage != Stage.REVIEW }
              if (rows.isEmpty()) item { Hint("暂无已处理记录") }
              items(rows, key = { it.id }) { e -> EntryLine(book, e) { selected = e.id } }
            }
            Page.PRIVACY -> item { Privacy(book, granted, installed, demo, settings, clear, requestAccess) }
          }
        }
      }
    }
  }
}

private fun Entry.matches(book: Ledger, filter: Filter) = when (filter) {
  Filter.ALL -> true
  Filter.LOOSE -> account == null
  Filter.SAME -> book.hasCandidate(this)
}

@Composable
internal fun Hint(text: String) = Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant,
  style = MaterialTheme.typography.bodyMedium)

internal fun money(amount: Long, currency: String) =
  (if (currency == "CNY") "¥" else "$currency ") + BigDecimal.valueOf(amount, 2).toPlainString()

internal val Movement.time get() = DateTimeFormatter.ofPattern("MM-dd HH:mm:ss")
  .format(Instant.ofEpochMilli(postedAt).atZone(ZoneId.systemDefault()))

internal val Movement.display get() = (if (direction == Direction.OUT) "−" else "+") + money(amountFen, currency)

internal val Movement.type get() = when (kind) {
  Kind.PURCHASE -> "消费"
  Kind.REFUND -> "退款"
  Kind.REPAYMENT -> "还款"
  Kind.TRANSFER -> "转账"
}

@Composable
private fun AccountSummary(book: Ledger, account: Account, open: (() -> Unit)?) {
  val entries = book.confirmed(account.id)
  Surface(modifier = if (open == null) Modifier else Modifier.clickable(onClick = open),
    color = MaterialTheme.colorScheme.surface, shape = MaterialTheme.shapes.large) {
    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.CreditCard, null, tint = MaterialTheme.colorScheme.primary)
        Text(account.label, Modifier.padding(start = 8.dp).weight(1f), style = MaterialTheme.typography.titleMedium)
        if (open != null) Text("明细 ›", color = MaterialTheme.colorScheme.primary)
      }
      if (entries.isEmpty()) Hint("还没有已确认的收支")
      entries.groupBy { it.movement.currency }.forEach { (currency, rows) ->
        Row(Modifier.fillMaxWidth()) {
          listOf(Direction.OUT, Direction.IN).forEach { direction ->
            val amount = rows.filter { it.movement.direction == direction }.sumOf { it.movement.amountFen }
            Column(Modifier.weight(1f)) {
              Hint(if (direction == Direction.OUT) "已确认支出" else "已确认收入")
              Text(money(amount, currency), style = MaterialTheme.typography.titleLarge)
            }
          }
        }
      }
    }
  }
}

@Composable
private fun EntryLine(book: Ledger, row: Entry, open: () -> Unit) {
  val m = row.movement
  val status = when (row.stage) {
    Stage.CONFIRMED -> row.category.label
    Stage.IGNORED -> "已忽略"
    Stage.MERGED -> "已合并"
    Stage.REVIEW -> when {
      book.hasCandidate(row) -> "疑似重复"
      row.account == null -> "未归卡"
      m.kind == Kind.REFUND -> "核对退款"
      else -> "待确认"
    }
  }
  Surface(onClick = open, color = MaterialTheme.colorScheme.surface, shape = MaterialTheme.shapes.large) {
    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text(m.merchant ?: m.type, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        Text(m.display, style = MaterialTheme.typography.titleLarge,
          color = if (m.direction == Direction.IN) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
      }
      val source = book.apps.find { it.packageName == m.bankId }?.bank ?: "银行通知"
      Hint(book.account(row.account)?.let { if (row.stage == Stage.REVIEW) "建议 · ${it.label}" else it.label }
        ?: "$source · ${m.tail?.let { "尾号 $it" } ?: "无尾号"}")
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text(status + if (row.temporary) " · 暂存" else "", Modifier.weight(1f),
          style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
        Hint(m.time)
      }
    }
  }
}
