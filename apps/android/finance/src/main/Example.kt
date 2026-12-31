package site.knotcloud.persona.finance

import site.knotcloud.persona.pickup.BankNotice

// Pure in-memory user journey. No installed-app lookup, listener, session or store.
internal fun exampleLedger(now: Long = System.currentTimeMillis()): Ledger {
  val daily = Account("青禾银行", "日常卡", "1234")
  val travel = Account("南山银行", "出行卡", "5678")
  val first = BankApp(daily.bank, "demo.qinghe", "a".repeat(64), true)
  val second = BankApp(travel.bank, "demo.nanshan", "b".repeat(64), true)
  var book = Ledger(enabled = true).add(daily).add(travel).select(first).select(second)
  fun notice(app: BankApp, age: Long, text: String, confirmed: Category? = null) {
    val next = book.receive(BankNotice(app.packageName, "demo", "sample-$age", now - age, "动账提醒", text))
    if (next === book) return
    book = if (confirmed == null) next else next.confirm(next.entries.first().id,
      next.entries.first().account ?: return, confirmed)
  }
  notice(second, 7200000, "尾号5678微信支付消费38.00元", Category.TRAVEL)
  notice(first, 3600000, "尾号1234微信支付消费12.30元", Category.MEALS)
  notice(first, 3599000, "尾号1234微信支付消费12.30元")
  notice(first, 1800000, "微信支付消费26.50元")
  notice(second, 600000, "尾号5678微信支付退款到账38.00元")
  return book
}
