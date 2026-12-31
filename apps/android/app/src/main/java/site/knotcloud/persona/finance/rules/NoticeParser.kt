package site.knotcloud.persona.finance.rules

import java.security.MessageDigest

internal object NoticeParser {
  private val packageId = Regex("""[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+""")
  private val chatApps = setOf("com.tencent.mm", "com.eg.android.alipaygphone")
  private val unsafe = Regex(
    "验证码|动态码|校验码|密码|口令|勿泄露|聊天|消息|转发|优惠|营销|领券|累计|汇总|合计|账单|失败|待支付|待付款|未支付|撤销|隐藏|模糊|" +
      "otp|verification|password|passcode|\\bchat\\b|message|offer|summary|pending|failed|declined|cancelled",
    RegexOption.IGNORE_CASE,
  )
  private val titlePattern = Regex(
    """(?:【[一-鿿]{1,12}银行】|[一-鿿]{1,12}银行)? *(?:账户|银行卡|信用卡)?""" +
      """(?:动账|交易|余额变动|账户变动|资金变动|消费|支付|退款|还款|转账)?(?:提醒|通知|提示)?""" +
      """|(?:bank |card )?(?:transaction |purchase |refund |payment )?(?:alert|notification)""",
    RegexOption.IGNORE_CASE,
  )
  private val spaces = Regex("""[ \t\u3000\u00a0]+""")
  private val separators = Regex(""" *[,;。\r\n]+ *(?=余额|账户余额|可用余额|可用额度|商户|交易流水号|退款流水号|原订单号|订单号|balance|merchant|transaction id|refund id|order id)""", RegexOption.IGNORE_CASE)
  private const val NUMBER = """(?:0|[1-9][0-9]{0,11}|[1-9][0-9]{0,2}(?:,[0-9]{3}){1,3})(?:\.[0-9]{1,2})?"""
  private const val UNIT = """(?:人民币|CNY|RMB|¥)"""
  private const val LABEL = """ *:? *"""
  private val balance = Regex(
    """(?:余额|账户余额|可用余额|可用额度|balance)$LABEL$UNIT? *$NUMBER *(?:元|CNY|RMB)?""",
    RegexOption.IGNORE_CASE,
  )
  private val store = Regex(
    """(?:商户(?:名称)?|merchant)$LABEL([一-鿿]{1,16}(?:店|超市|餐厅|咖啡|书屋|商场|商行)|[A-Za-z ]{1,20} (?:shop|mart|cafe|store|market|books))""",
    RegexOption.IGNORE_CASE,
  )
  private val reference = Regex(
    """(交易流水号|退款流水号|transaction id|refund id)$LABEL([a-zA-Z0-9]{8,48})""",
    RegexOption.IGNORE_CASE,
  )
  private val order = Regex("""(?:原订单号|订单号|order id)$LABEL[a-zA-Z0-9]{1,48}""", RegexOption.IGNORE_CASE)

  // The entire posting must match. A balance, an unbound number or a second action cannot fill a gap.
  private const val CARD = """(?:借记卡|储蓄卡|信用卡|银行卡|卡|账户)"""
  private const val TIME = """(?:于 *(?:(?:[0-9]{4}年)?[0-9]{1,2}月[0-9]{1,2}日 *)?[0-9]{1,2}:[0-9]{2}(?::[0-9]{2})? *)?"""
  private val actions = buildMap<String, Pair<Kind, Direction>> {
    fun register(kind: Kind, direction: Direction, vararg verbs: String) {
      for (verb in verbs) put(verb, kind to direction)
    }
    register(Kind.PURCHASE, Direction.OUT, "消费", "消费支出", "刷卡消费", "pos消费", "支付", "付款",
      "快捷支付", "purchase", "payment", "paid")
    register(Kind.REFUND, Direction.IN, "退款", "收到退款", "退款到账", "退款入账", "消费退款",
      "refund", "refund received")
    register(Kind.REPAYMENT, Direction.IN, "还款入账", "收到还款", "信用卡还款入账", "repayment received")
    register(Kind.REPAYMENT, Direction.OUT, "还款支出", "信用卡还款支出", "偿还信用卡", "repayment sent")
    register(Kind.TRANSFER, Direction.IN, "转入", "转账收入", "收到转账", "transfer in", "transfer received")
    register(Kind.TRANSFER, Direction.OUT, "转出", "转账支出", "transfer out", "transfer sent")
  }
  private val posting = Regex(
    """(?:您的?|your )? *(?:$CARD *)?(?:(?:尾号(?:为)?|卡号后四位|\*{4}|card ending(?: in)?)$LABEL([0-9]{4}) *(?:的?$CARD)? *,? *)?""" +
      """$TIME(?:(?:通过|via )? *(微信支付|微信|支付宝|wechat pay|alipay) *)?(?:已|成功)?""" +
      """(${actions.keys.joinToString("|")}) *(?:成功|完成)? *(?:金额|of|amount)?$LABEL""" +
      """($UNIT)? *($NUMBER) *(元|CNY|RMB)? *(成功|已到账|到账|已入账|completed)?""",
    RegexOption.IGNORE_CASE,
  )

  fun parse(
    source: Source, packageName: String, key: String, postedAt: Long, title: String, text: String,
  ): Movement? {
    if (source == Source.UNKNOWN || packageName.length > 255 || packageName.lowercase() in chatApps ||
      !packageId.matches(packageName) || key.isBlank() || key.length > 1024 || postedAt <= 0 ||
      title.length > 80 || text.length !in 1..512) return null
    val heading = normalize(title)
    val body = normalize(text).removeSuffix("。")
    if (!titlePattern.matches(heading) || unsafe.containsMatchIn(heading + " " + body)) return null

    val fields = body.split(separators)
    val match = posting.matchEntire(fields.first()) ?: return null
    val (tail, channelText, verb, prefix, number, suffix, result) = match.destructured
    if (prefix.isEmpty() && suffix.isEmpty()) return null
    if (prefix == "¥" && suffix.isEmpty() && verb.first().lowercaseChar() in 'a'..'z') return null
    val amount = number.replace(",", "").toBigDecimal().movePointRight(2).longValueExact()
    if (amount <= 0) return null

    val (kind, direction) = actions[verb.lowercase()] ?: return null
    if (direction == Direction.OUT && result.endsWith("账")) return null
    if (listOf("消费", "支付", "purchase", "payment").any { heading.contains(it, true) } && kind != Kind.PURCHASE ||
      (heading.contains("退款") || heading.contains("refund", true)) && kind != Kind.REFUND ||
      "还款" in heading && kind != Kind.REPAYMENT || "转账" in heading && kind != Kind.TRANSFER) return null
    val channel = when (channelText.lowercase()) {
      "微信", "微信支付", "wechat pay" -> Channel.WECHAT
      "支付宝", "alipay" -> Channel.ALIPAY
      else -> null
    }

    var merchant: String? = null
    var referenceHash: String? = null
    var seenBalance = false
    var seenReference = false
    for (field in fields.drop(1)) {
      val name = store.matchEntire(field)?.groupValues?.get(1)
      val ref = reference.matchEntire(field)
      when {
        name != null && merchant == null -> merchant = name
        !seenBalance && balance.matches(field) -> seenBalance = true
        order.matches(field) -> Unit // Orders can be paid or refunded in multiple instalments.
        ref != null && !seenReference -> {
          seenReference = true
          val refundId = ref.groupValues[1].startsWith("退款") || ref.groupValues[1].startsWith("refund", true)
          if (refundId && kind != Kind.REFUND) return null
          if (source == Source.VERIFIED_BANK && (kind != Kind.REFUND || refundId)) {
            referenceHash = hash("reference", packageName, ref.groupValues[2])
          }
        }
        else -> return null
      }
    }
    // A key and timestamp can collide. Require the same payload too for a delivery replay.
    val event = hash("event", source.name, packageName, key, postedAt.toString())
    return Movement(
      source, packageName.takeIf { source == Source.VERIFIED_BANK }, tail.ifEmpty { null },
      direction, kind, amount, "CNY", channel, merchant, postedAt,
      event + "." + hash(event, title, text), referenceHash,
    )
  }

  // Width only. Compatibility folding (e.g. superscripts into ordinary digits) would change amounts.
  private fun normalize(value: String): String = buildString {
    for (c in value) append(when (c) {
      in '！'..'～' -> c - 0xfee0
      '￥' -> '¥'
      else -> c
    })
  }.trim().replace(spaces, " ")

  private fun hash(vararg parts: String): String {
    val digest = MessageDigest.getInstance("SHA-256")
    for (part in parts) {
      digest.update(part.length.toString().toByteArray())
      digest.update(':'.code.toByte())
      digest.update(part.toByteArray())
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }
}
