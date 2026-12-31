package site.knotcloud.persona.finance.rules

import org.junit.Assert.*
import org.junit.Test
import java.time.Instant

class ReconciliationTest {
  private val bank = "test.demo.bank"
  private val cards = listOf(Card("a", bank, "0123"), Card("b", bank, "5678"), Card("c", "other.bank", "0123"))
  private val monthEnd = Instant.parse("2026-12-31T15:59:59Z").toEpochMilli()
  private val buy = "尾号0123消费38元"

  private fun event(
    body: String = buy, time: Long = monthEnd, key: String = "key",
    app: String = bank, source: Source = Source.VERIFIED_BANK,
  ) = requireNotNull(FinanceRules.parse(source, app, key, time, "交易提醒", body)) { body }

  private fun check(m: Movement, vararg old: Movement): Advice =
    FinanceRules.reconcile(m, cards, old.mapIndexed { index, movement -> Prior("p$index", movement) })

  @Test fun bankAndTailMustIdentifyOneCard() {
    assertEquals(Advice("a", null, emptySet(), emptySet()), check(event()))
    assertEquals("c", check(event(app = "other.bank")).cardId)
    assertEquals(Advice(null, null, emptySet(), setOf(Review.MISSING_TAIL)), check(event("消费38元")))
    assertEquals(Advice(null, null, emptySet(), setOf(Review.UNMATCHED_CARD)), check(event("尾号0000消费38元")))
    val conflict = FinanceRules.reconcile(event(), cards + Card("d", bank, "0123"), emptyList())
    assertNull(conflict.cardId)
    assertEquals(setOf(Review.AMBIGUOUS_CARD), conflict.reasons)
  }

  @Test fun replayIsIdempotentButKeyReuseAloneIsNotAnIdentity() {
    val purchase = event()
    repeat(3) { assertEquals("p0", check(event(), purchase).duplicateId) }
    val changed = check(event("尾号0123消费39元"), purchase)
    assertNull(changed.duplicateId)
    assertTrue(Review.CONFLICT in changed.reasons)
    val differentOrder = check(event("$buy，订单号：B0002"), event("$buy，订单号：A0001"))
    assertNull(differentOrder.duplicateId)
    assertEquals(setOf("p0"), differentOrder.candidateIds)
    val reused = check(event("尾号0123消费39元", monthEnd + 1), purchase)
    assertNull(reused.duplicateId)
    assertTrue(reused.reasons.isEmpty())
    val later = check(event(time = monthEnd + 300_001), purchase)
    assertTrue(later.reasons.isEmpty())
    assertNull(later.duplicateId)
  }

  @Test fun nearAmountsOnlyCreateCandidatesEvenAcrossMidnightAndMonthEnd() {
    val old = event()
    val updated = event(time = monthEnd + 2_000)
    val other = event(key = "other", time = monthEnd + 300_000)
    val advice = check(other, old, updated)
    assertNull(advice.duplicateId)
    assertEquals(setOf("p0", "p1"), advice.candidateIds)
    assertEquals(setOf(Review.POSSIBLE_DUPLICATE), advice.reasons)
    assertEquals(setOf("p0"), check(old, updated).candidateIds)
  }

  @Test fun bankReferenceSurvivesUpdatedKeyTimestampAndBalanceButConflictsDoNotMerge() {
    val ref = "，交易流水号：SAMPLE0009"
    val original = event(buy + ref + "，余额100元")
    val updated = event(buy + ref + "，商户：示例商店，余额88元", monthEnd + 86400000, "new")
    assertEquals("p0", check(updated, original).duplicateId)
    for (body in listOf("尾号5678消费38元", "尾号0123消费39元", "消费38元", "尾号0123转入38元")) {
      val mismatch = check(event(body + ref, monthEnd + 2_000), original)
      assertNull(mismatch.duplicateId)
      assertTrue(Review.CONFLICT in mismatch.reasons)
    }
    val multiple = check(updated, original, original)
    assertNull(multiple.duplicateId)
    assertEquals(setOf("p0", "p1"), multiple.candidateIds)
    val otherBank = event(buy + ref, monthEnd + 500, app = "other.bank")
    assertNull(check(otherBank, original).duplicateId)
    assertNotEquals(original.referenceHash, otherBank.referenceHash)
  }

  @Test fun trustedServiceIsSupplementaryInEitherArrivalOrder() {
    val body = "$buy，交易流水号：MOCK00001"
    val primary = event(body)
    val service = event(body, app = "test.demo.cashier", source = Source.VERIFIED_PAYMENT)
    assertNull(service.referenceHash)
    val supplement = check(service, primary)
    assertNull(supplement.cardId)
    assertNull(supplement.duplicateId)
    assertTrue(Review.PAYMENT_ONLY in supplement.reasons)
    assertEquals(setOf("p0"), supplement.candidateIds)
    val reverse = check(primary, service)
    assertEquals("a", reverse.cardId)
    assertNull(reverse.duplicateId)
    assertTrue(Review.POSSIBLE_DUPLICATE in reverse.reasons)
  }

  @Test fun partialRefundsRemainSeparateAndRequireReviewAcrossMonths() {
    val order = "，原订单号：ORDER0001"
    val original = event(buy + "，订单号：ORDER0001")
    val refund = "尾号0123退款10元$order"
    val first = event(refund, monthEnd + 2_000)
    val second = event(refund, monthEnd + 5_000)
    val third = event("尾号0123退款18元$order", monthEnd + 86_400_000)
    val history = mutableListOf(original)
    for (next in listOf(first, second, third)) {
      val review = check(next, *history.toTypedArray())
      assertNull(review.duplicateId)
      assertTrue(Review.REFUND in review.reasons)
      assertNull(next.referenceHash)
      history += next
    }
    assertEquals(setOf("p1"), check(second, original, first).candidateIds)
    assertEquals("p1", check(first, *history.toTypedArray()).duplicateId)
    val withRefundId = event("$refund，退款流水号：REFUND0001", monthEnd + 6_000)
    assertEquals("p0", check(event("$refund，退款流水号：REFUND0001", monthEnd + 7_000), withRefundId).duplicateId)
    assertNull(event("$refund，交易流水号：PAYMENT0001").referenceHash)
  }

  @Test fun bothTransferAndCardRepaymentLegsStayOutOfSpending() {
    for ((outbound, inbound) in listOf("转出" to "转入", "还款支出" to "还款入账")) {
      val out = event("尾号0123${outbound}88元")
      val incoming = event("尾号5678${inbound}88元", monthEnd + 1)
      assertTrue(Review.NON_SPENDING in check(out).reasons)
      val leg = check(incoming, out)
      assertTrue(Review.NON_SPENDING in leg.reasons)
      assertEquals("b", leg.cardId)
      assertEquals(setOf("p0"), leg.candidateIds)
      assertNull(leg.duplicateId)
    }
  }
}
