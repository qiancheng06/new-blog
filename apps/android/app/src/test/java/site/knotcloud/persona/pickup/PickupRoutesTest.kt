package site.knotcloud.persona.pickup

import org.junit.Assert.*
import org.junit.Test

class PickupRoutesTest {
  private val pin = "1f".repeat(32)
  private val bank = TrustedBankSource("test.bank", pin, setOf("account-change"))

  @Test fun rejectsCrossProfileDelegationChatAndSummary() {
    assertTrue(eligibleNotice(true, false, false, null, "account-change"))
    assertFalse(eligibleNotice(false, false, false, null, "account-change"))
    assertFalse(eligibleNotice(true, true, false, null, "account-change"))
    assertFalse(eligibleNotice(true, false, true, null, "account-change"))
    assertFalse(eligibleNotice(true, false, false, "msg", "account-change"))
    assertFalse(eligibleNotice(true, false, false, null, "verification-code"))
  }

  @Test fun eitherOptInKeepsServiceButNeitherCanGrantSystemAccess() {
    for (pickup in listOf(true, false)) for (finance in listOf(true, false)) {
      assertFalse(keepListener(false, pickup, finance))
      assertEquals(pickup || finance, keepListener(true, pickup, finance))
    }
    assertFalse(PickupBook().enabled)
    assertFalse(PickupBook().reminders)
  }

  @Test fun deniesBeforeReadingExtras() {
    fun denied(sources: List<TrustedBankSource>, pkg: String = bank.packageName, channel: String = "account-change",
      signature: String? = pin, access: Boolean = true) {
      assertNull(bankNotice(sources, pkg, channel, "fake", 1L, { access }, { signature }) { error("body read") })
    }
    denied(emptyList())
    denied(listOf(bank), access = false)
    denied(listOf(bank), signature = null)
    denied(listOf(bank), signature = "0".repeat(64))
    denied(listOf(bank), pkg = "test.bank.fake")
    denied(listOf(bank), channel = "unknown")
    for (channel in listOf("chat", "verification", "sms", "OTP", "客服私信")) {
      denied(listOf(bank.copy(channelIds = emptySet())), channel = channel)
    }
    for (pkg in listOf("com.tencent.mm", "com.eg.android.AlipayGphone", "com.android.mms", "me.ele")) {
      denied(listOf(bank.copy(packageName = pkg)), pkg = pkg)
    }
    var granted = true
    assertNull(bankNotice(listOf(bank), bank.packageName, "account-change", "fake", 1L,
      { granted }, { granted = false; pin }) { error("revoked") })
  }

  @Test fun financeReceivesOnlyAnEphemeralObservation() {
    fun observe(text: String) = bankNotice(listOf(bank), "test.bank", "account-change", "fake", 7L,
      { true }, { pin }) { "模拟银行" to text }
    for (body in listOf("尾号1234消费28元", "消费28元", "尾号1234消费***元")) {
      val notice = requireNotNull(observe(body))
      assertEquals("fake", notice.key)
      assertEquals(7L, notice.postedAt)
      assertEquals(body, notice.text)
      assertFalse(notice.toString().contains(body))
      assertTrue(PickupParser.read(body).isEmpty())
    }
    assertNull(observe("动态验证码 123456，消费28元"))
    assertNull(observe("好友发来消息"))
  }
}
