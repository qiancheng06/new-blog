package site.knotcloud.persona.finance.rules

import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class NoticeParserTest {
  private fun parse(
    text: String, title: String = "动账提醒", source: Source = Source.VERIFIED_BANK,
    app: String = "test.demo.bank", key: String = "local-key", at: Long = 123456789L,
  ) = FinanceRules.parse(source, app, key, at, title, text)

  @Test fun trustedBankAndChannelHaveSeparateIdentities() {
    val m = requireNotNull(parse("您尾号０１２３的借记卡于01月01日12:34通过微信支付消费人民币１，２３４．５０元，商户：星云书店，余额8,765.50元。"))
    assertEquals("test.demo.bank", m.bankId)
    assertEquals("0123", m.tail)
    assertEquals(Channel.WECHAT, m.channel)
    assertEquals("星云书店", m.merchant)
    assertEquals(123450L, m.amountFen)
    assertEquals("CNY", m.currency)
    assertEquals(123456789L, m.postedAt)
    assertEquals(Kind.PURCHASE, m.kind)
    assertEquals(Direction.OUT, m.direction)
    val other = requireNotNull(parse("尾号1234支付宝消费￥8.1"))
    assertEquals(Channel.ALIPAY, other.channel)
    assertEquals(810L, other.amountFen)
    assertNull(other.merchant)
    assertNull(parse("微信支付消费12.30元")!!.tail)
  }

  @Test fun exactFenAcrossEnglishAndChineseFormats() {
    val en = requireNotNull(parse("Card ending in 0012 purchase of CNY 1,003.07, merchant: Moon Cafe, balance: CNY 200", "Card transaction alert"))
    assertEquals(100307L, en.amountFen)
    assertEquals("0012", en.tail)
    assertEquals("Moon Cafe", en.merchant)
    assertEquals(Channel.WECHAT, parse("Via WeChat Pay purchase CNY 12", "Bank alert")?.channel)
    for ((token, expected) in mapOf("0.01元" to 1L, "1元" to 100L, "RMB 99.9" to 9990L,
      "￥０．０９" to 9L, "999,999,999,999.99 CNY" to 99_999_999_999_999L)) {
      assertEquals(token, expected, parse("消费$token")?.amountFen)
    }
  }

  @Test fun positiveDirectionsAreExplicit() {
    for ((body, expected) in mapOf(
      "尾号1234微信支付消费12.30元" to (Kind.PURCHASE to Direction.OUT),
      "微信支付成功12.30元" to (Kind.PURCHASE to Direction.OUT),
      "尾号1234微信支付退款到账12.30元" to (Kind.REFUND to Direction.IN),
      "支付宝退款12.30元已到账" to (Kind.REFUND to Direction.IN),
      "Refund received CNY 12.30" to (Kind.REFUND to Direction.IN),
      "尾号1234信用卡还款支出12.30元" to (Kind.REPAYMENT to Direction.OUT),
      "尾号4321信用卡还款入账12.30元" to (Kind.REPAYMENT to Direction.IN),
      "尾号1234转账支出12.30元" to (Kind.TRANSFER to Direction.OUT),
      "尾号4321转入12.30元" to (Kind.TRANSFER to Direction.IN),
      "Transfer out RMB 12.30" to (Kind.TRANSFER to Direction.OUT),
    )) {
      val m = parse(body)
      assertEquals(body, expected, m?.let { it.kind to it.direction })
      assertEquals(1230L, m!!.amountFen)
    }
  }

  @Test fun sourceCannotBePromotedByText() {
    val text = "尾号1234消费12元"
    assertNull(parse(text, source = Source.UNKNOWN))
    for (app in listOf("com.tencent.mm", "com.eg.android.AlipayGphone")) {
      for (source in Source.entries) assertNull(parse(text, app = app, source = source))
    }
    assertNull(parse(text, key = " "))
    assertNull(parse(text, app = "模拟银行"))
    assertNull(parse(text, at = 0))
    val extra = requireNotNull(parse(text, source = Source.VERIFIED_PAYMENT))
    assertNull(extra.bankId)
    assertEquals(Source.VERIFIED_PAYMENT, extra.source)
  }

  @Test fun rejectsUncertainAmountsRatherThanRoundingOrSalvagingDigits() {
    for (amount in listOf("0元", "00.1元", "-1元", "+1元", "1.234元", "12.000元",
      "CNY 1,23", "人民币1,23.00元", "￥12,34,567.89", "12,3456元", "12..30元", "1 2元",
      "RMB 1.", ".2元", "1e3元", "1²元", "1万元", "1百元", "1美元", "USD 8", "JPY ¥3",
      "1", "12.3", "****元", "1*元", "约100元", "100元左右", "10-20元", "10元或20元",
      "9".repeat(99) + "元", "9".repeat(999) + "元")) {
      assertNull(amount, parse("尾号1234消费$amount"))
    }
    assertNull(parse("Purchase ¥500", "Transaction alert"))
  }

  @Test fun rejectsChatMarketingOtpSummariesAndUnsettledAmounts() {
    for (heading in listOf("验证码", "动态口令", "张三", "微信支付", "优惠活动", "本月汇总", "退款提醒",
      "Transaction declined", "Payment pending", "Verification code", "Group chat")) {
      assertNull(heading, parse("尾号1234消费12元", heading))
    }
    for (body in listOf("请勿泄露验证码123456，尾号1234消费12元", "朋友: 尾号1234消费12元",
      "转发：消费12元", "消费12元领券", "消费12元，商户：优惠活动店", "累计消费12元", "今日消费12元",
      "尾号1234消费2笔合计12元", "消费12元，消费3元", "消费金额已隐藏，账户余额12元",
      "消费，余额12元", "余额支付提醒12元", "余额12元", "消费可用额度12元", "消费12元，手续费2元",
      "消费12元失败", "消费12元待确认", "待支付12元", "支付12元未扣款", "消费12元已撤销", "拟消费12元",
      "退款12元处理中", "申请退款12元", "转账12元", "还款12元", "消费12元到账", "尾号1234转出12元至尾号5678",
      "Payment CNY 12 failed", "Purchase CNY 12 pending", "Purchase CNY 12, balance CNY 20, OTP 4321")) {
      assertNull(body, parse(body))
    }
  }

  @Test fun movementIsSerializableWithoutNoticeKeysOrReferenceValues() {
    val body = "尾号0123消费3元，交易流水号：SYNTHETIC0001，余额9.99元"
    val m = requireNotNull(parse(body))
    val json = Json.encodeToString(m)
    assertEquals(m, Json.decodeFromString<Movement>(json))
    for (secret in listOf(body, "动账提醒", "9.99", "local-key", "SYNTHETIC0001")) {
      assertFalse(json.contains(secret))
    }
    assertTrue(m.referenceHash!!.matches(Regex("[a-f0-9]{64}")))
    assertNull(parse("卡号0000111122223333消费3元"))
    assertNull(parse("消费3元，商户：0000111122223333店"))
    assertNull(parse("消费3元，商户：动态口令店"))
  }
}
