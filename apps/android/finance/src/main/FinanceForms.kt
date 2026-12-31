package site.knotcloud.persona.finance

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.finance.rules.*

@Composable
internal fun AddAccount(book: Ledger, close: () -> Unit, submit: (Account) -> Unit) {
  var bank by remember { mutableStateOf("") }
  var alias by remember { mutableStateOf("") }
  var tail by remember { mutableStateOf("") }
  val card = Account(bank.trim(), alias.trim(), tail)
  val duplicate = book.accounts.any { it.bank == card.bank && it.alias == card.alias }
  AlertDialog(onDismissRequest = close, title = { Text("添加卡片") },
    text = {
      Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Hint("只填银行、别名和可选的后四位。没有尾号时需手动归卡。")
        OutlinedTextField(bank, { bank = it.take(16) }, label = { Text("银行") }, singleLine = true)
        OutlinedTextField(alias, { alias = it.take(16) }, label = { Text("卡别名，如日常卡") }, singleLine = true)
        OutlinedTextField(tail, { if (it.length <= 4 && it.all { c -> c in '0'..'9' }) tail = it },
          label = { Text("后四位（可选）") }, singleLine = true,
          keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
        if (duplicate) Hint("同一银行请使用不同别名")
        else if (!card.valid) Hint("银行和别名需含文字，每项最多 4 个数字。")
      }
    },
    dismissButton = { TextButton(onClick = close) { Text("取消") } },
    confirmButton = { Button(onClick = { submit(card) }, enabled = card.valid && !duplicate) { Text("添加") } })
}

@Composable
internal fun EntryDetail(book: Ledger, row: Entry, add: () -> Unit, apply: (Edit) -> Unit) {
  var account by remember { mutableStateOf(row.account) }
  var category by remember { mutableStateOf(row.category) }
  var refund by remember { mutableStateOf(row.refundFor) }
  val m = row.movement
  val linked = book.entries.filter { it.refundFor == row.id || it.mergedInto == row.id }
  val candidates = book.entries.filter { row.samePayment(it) && (it.id in row.candidates || row.id in it.candidates) }
  Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp)) {
    Text(m.display, style = MaterialTheme.typography.headlineLarge)
    Text(listOfNotNull(m.type, m.merchant, m.time).joinToString(" · "))
    val bank = book.apps.find { it.packageName == m.bankId }?.bank ?: "未识别银行"
    Hint("来源 $bank · ${m.tail?.let { "尾号 $it" } ?: "无尾号"}")
    Hint("支付渠道 · " + when (m.channel) {
      Channel.WECHAT -> "微信支付"
      Channel.ALIPAY -> "支付宝"
      null -> "未注明"
    })
    if (!row.active) {
      row.mergedInto?.let { Hint("已并入 " + book.entry(it).summary(book)) }
      Button(onClick = { apply { restore(row.id) } }) {
        Text(if (row.stage == Stage.MERGED) "拆分并恢复到待核对" else "恢复到待核对")
      }
      return@Column
    }
    if (row.stage == Stage.REVIEW) {
      val reason = row.reasons.mapNotNull {
        when (it) {
          Review.PAYMENT_ONLY -> "只有支付渠道信息"
          Review.MISSING_TAIL -> "缺少卡尾号"
          Review.UNMATCHED_CARD -> "没有匹配的卡"
          Review.AMBIGUOUS_CARD -> "多张卡的尾号相同"
          Review.POSSIBLE_DUPLICATE -> if (book.hasCandidate(row)) "可能重复，请核实是否为同一笔" else null
          Review.CONFLICT -> "信息冲突"
          Review.REFUND -> "请核对退款与原消费"
          Review.NON_SPENDING -> "不计作消费"
        }
      }
      if (reason.isNotEmpty()) Hint(reason.joinToString(" · "))
    }
    HorizontalDivider()
    Text("资金卡", style = MaterialTheme.typography.titleMedium)
    book.accounts.forEach { a ->
      FilterChip(account == a.id, { account = a.id; refund = null }, { Text(a.label) },
        enabled = a.id == row.account || linked.none { it.refundFor == row.id })
    }
    TextButton(onClick = add) { Text("＋ 添加卡片") }
    Text("分类", style = MaterialTheme.typography.titleMedium)
    Category.entries.chunked(3).forEach { group ->
      Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        group.forEach { c -> FilterChip(category == c, { category = c }, { Text(c.label) }) }
      }
    }
    if (m.kind == Kind.REFUND) {
      Text("关联原消费（可选）", style = MaterialTheme.typography.titleMedium)
      val options = book.entries.filter { book.canRefund(row, it, account) }
      if (options.isEmpty()) Hint("该卡没有可关联的消费，可单独确认退款。")
      options.forEach { purchase ->
        FilterChip(refund == purchase.id, { refund = if (refund == purchase.id) null else purchase.id },
          { Text(purchase.summary(book)) })
      }
    }
    if (candidates.isNotEmpty() && linked.isEmpty()) {
      Text("疑似重复", style = MaterialTheme.typography.titleMedium)
      Hint("合并会保留下方记录的卡片和状态。若是两笔，请单独确认。")
      candidates.forEach { other ->
        OutlinedButton(onClick = { apply { merge(row.id, other.id) } }) {
          Text("合并到 " + other.summary(book) + if (other.stage == Stage.CONFIRMED) "（已确认）" else "（待核对）")
        }
      }
    }
    linked.forEach { item ->
      Hint((if (item.refundFor == row.id) "关联退款 · " else "已合入 · ") + item.summary(book))
    }
    Button(onClick = { val target = account ?: return@Button; apply { confirm(row.id, target, category, refund) } },
      modifier = Modifier.fillMaxWidth(), enabled = account != null) {
      Text(if (row.stage == Stage.CONFIRMED) "保存修改" else if (candidates.isEmpty()) "确认入账" else "作为另一笔确认")
    }
    if (row.stage == Stage.CONFIRMED) {
      OutlinedButton(onClick = { apply { restore(row.id) } }) { Text("撤销确认，退回待核对") }
    }
    if (linked.isEmpty()) TextButton(onClick = { apply { ignore(row.id) } }) { Text("忽略此笔") }
    else Hint("先拆分或解除退款关联，再忽略这笔记录。")
  }
}

private fun Entry.summary(book: Ledger) =
  listOf(movement.time, movement.display, book.account(account)?.alias ?: "未归卡").joinToString(" · ")

@Composable
private fun Toggle(text: String, checked: Boolean, enabled: Boolean = true, change: (Boolean) -> Unit) {
  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
    Text(text, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
    Switch(checked = checked, enabled = enabled, onCheckedChange = change)
  }
}

@Composable
internal fun Privacy(book: Ledger, granted: Boolean, installed: List<BankApp>, demo: Boolean,
  change: (Edit) -> Unit, clear: () -> Unit, requestAccess: () -> Unit) {
  var pin by remember { mutableStateOf<BankApp?>(null) }
  Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
    Text("本机通知记账", style = MaterialTheme.typography.titleLarge)
    Hint("系统通知访问权范围很广，可能包含其他应用的敏感信息。取件授权不等于同意记账。账本仅接收你在下方单独确认的银行应用，不读取聊天或短信。")
    Toggle("允许通知记账", book.enabled && granted, enabled = granted) { change { copy(enabled = it) } }
    if (demo) Hint("示例使用模拟权限和虚构来源，不会修改系统设置。")
    else {
      Text(if (granted) "系统通知访问已授权" else "未授权 · 已暂停接收")
      if (!granted) OutlinedButton(onClick = requestAccess) { Text("查看系统通知访问设置") }
    }
    Toggle("保存待核对记录", book.keepReview) { change { copy(keepReview = it) } }
    Hint("默认仅观察，最多暂存 100 笔。保存后可跨重启核对。明确消费且唯一匹配时才建议卡片，所有交易均需你确认。付款后不弹窗。")
    Hint("关闭记账、撤销权限或更换来源将清除暂存记录。已保存的账本在本机加密，不备份、不上传，不保留通知原文。")
    HorizontalDivider()
    Text("银行来源", style = MaterialTheme.typography.titleMedium)
    Hint("先添加卡片，再核对应用与银行。绑定本机签名不能证明应用来自官方。签名变化时停收，请重新核对。")
    if (installed.isEmpty() && book.apps.isEmpty()) Hint("未找到支持的银行应用。仍可使用示例。")
    (installed + book.apps).distinctBy { it.packageName }.forEach { app ->
      val previous = book.apps.find { it.packageName == app.packageName }
      val present = installed.any { it.packageName == app.packageName }
      val trusted = present && previous?.certificate == app.certificate
      Text(app.bank + " · " + app.packageName)
      if (!present) Hint("应用不可用，已停收")
      else if (previous != null && !trusted) Hint("签名已变化，已停收")
      if (previous?.enabled == true) Toggle("已关联 ${previous.bank}", true) {
        change { select(previous.copy(enabled = false)) }
      }
      if (present && (!trusted || previous?.enabled != true)) {
        book.accounts.map { it.bank }.distinct().forEach { bank ->
          OutlinedButton(onClick = { pin = app.copy(bank = bank, enabled = true) }) { Text("关联到 $bank") }
        }
      }
    }
    ClearButton(clear)
  }
  pin?.let { app ->
    AlertDialog(onDismissRequest = { pin = null }, title = { Text("信任此银行应用？") },
      text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Text("将 ${app.packageName} 的交易归到「${app.bank}」，替换该银行原有来源。")
          Hint("首次绑定请确认应用由官方安装。应用名称不能证明身份。此后只接受相同签名。")
          Hint("签名 SHA-256\n${app.certificate.chunked(8).joinToString(" ")}")
        }
      },
      confirmButton = { TextButton(onClick = { change { select(app) }; pin = null }) { Text("确认并启用") } },
      dismissButton = { TextButton(onClick = { pin = null }) { Text("取消") } })
  }
}

@Composable
internal fun ClearButton(clear: () -> Unit) {
  var ask by remember { mutableStateOf(false) }
  TextButton(onClick = { ask = true }) { Text("清除本机账本", color = MaterialTheme.colorScheme.error) }
  if (ask) AlertDialog(onDismissRequest = { ask = false }, title = { Text("清除账本并停收？") },
    text = { Text("删除当前账本的卡片、交易和来源设置，无法撤销。取件设置不受影响。") },
    confirmButton = { TextButton(onClick = { clear(); ask = false }) { Text("清除") } },
    dismissButton = { TextButton(onClick = { ask = false }) { Text("取消") } })
}
