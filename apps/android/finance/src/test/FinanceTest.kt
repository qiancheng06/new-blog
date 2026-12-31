package site.knotcloud.persona.finance

import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import site.knotcloud.persona.finance.rules.*
import site.knotcloud.persona.pickup.BankNotice

class FinanceTest {
  @get:Rule val temp = TemporaryFolder()
  private val card = Account("青禾银行", "日常卡", "1234")
  private val app = BankApp(card.bank, "demo.qinghe", "a".repeat(64), true)
  private val ownerA = "device-a@demo.invalid"
  private val ownerB = "device-b@demo.invalid"
  private var current: String? = ownerA
  private var grant = true
  private var signature = app.certificate
  private var checkAccess = {}
  private var failSave = false
  private val access = object : FinanceAccess {
    override fun now() = 1700000000000L
    override fun owner() = current
    override fun granted(): Boolean { checkAccess(); return grant }
    override fun signature(packageName: String) = signature
  }
  private val storageKeys = mutableMapOf<String, SecretKey>()
  private val keys = object : FinanceKeys {
    override fun get(name: String, create: Boolean): SecretKey {
      check(!failSave)
      return storageKeys.getOrPut(name) {
        check(create)
        KeyGenerator.getInstance("AES").generateKey()
      }
    }
    override fun delete(name: String) { storageKeys.remove(name) }
  }
  private fun store() = FinanceStore(temp.root, keys)
  private fun open() = FinanceRoute(access, store()).also { assertTrue(it.refresh()) }
  private fun configured(keep: Boolean = false) = open().also { route ->
    assertTrue(route.update(ownerA) { add(card).select(app).copy(enabled = true, keepReview = keep) })
  }
  private fun notice(text: String = "尾号1234微信支付消费12.30元", key: String = "opaque-private-key",
    time: Long = 1800000000000, pkg: String = app.packageName) =
    BankNotice(pkg, "channel", key, time, "动账提醒", text)

  @Test fun independentOptInPermissionAndSignerGates() {
    val route = open()
    assertTrue(route.trustedSources().isEmpty())
    assertTrue(route.update(ownerA) { add(card).select(app) })
    route.accept(notice())
    assertTrue(route.state.value.book.entries.isEmpty())
    assertTrue(route.update(ownerA) { copy(enabled = true) })
    grant = false
    assertTrue(route.trustedSources().isEmpty())
    route.accept(notice())
    assertTrue(route.state.value.book.entries.isEmpty())
    grant = true
    assertTrue(route.trustedSources().isEmpty())
    assertTrue(route.update(ownerA) { copy(enabled = true) })
    signature = "b".repeat(64)
    route.accept(notice())
    assertTrue(route.trustedSources().isEmpty())
    signature = app.certificate
    assertEquals(app.packageName, route.trustedSources().single().packageName)
    route.accept(notice(pkg = "demo.unselected"))
    assertTrue(route.state.value.book.entries.isEmpty())
    route.accept(notice())
    assertTrue(route.state.value.book.entries.single().temporary)
    route.clearObservation()
    assertTrue(route.state.value.book.entries.isEmpty())
    route.accept(notice())
    assertTrue(route.update(ownerA) { select(app.copy(enabled = false)) })
    assertTrue(route.state.value.book.entries.isEmpty())
    assertTrue(route.trustedSources().isEmpty())
  }

  @Test fun revocationBeforeCommitPreventsWrite() {
    val route = configured(true)
    var checks = 0
    checkAccess = { if (++checks == 3) grant = false }
    route.accept(notice())
    assertFalse(grant)
    assertTrue(open().state.value.book.entries.isEmpty())
  }

  @Test fun optOutFailureDoesNotReopenOldSettings() {
    val route = configured()
    failSave = true
    assertFalse(route.update(ownerA) { copy(enabled = false) })
    failSave = false
    assertTrue(route.refresh())
    assertTrue(route.trustedSources().isEmpty())
    assertTrue(route.update(ownerA) { copy(enabled = false) })
    assertTrue(open().trustedSources().isEmpty())
  }

  @Test fun sameNotificationKeyCanRepresentNewPurchases() {
    val route = configured(true)
    route.accept(notice())
    route.accept(notice("尾号1234微信支付消费98.00元", time = 1800003600000))
    assertEquals(2, route.state.value.book.entries.count { it.account == card.id })
  }

  @Test fun observationIsVolatileConfirmationEncryptedPerOwnerAndErasable() {
    val route = configured()
    route.accept(notice())
    val observed = route.state.value.book.entries.single()
    assertEquals(Stage.REVIEW, observed.stage)
    assertTrue(open().state.value.book.entries.isEmpty())
    assertTrue(route.update(ownerA) { confirm(observed.id, card.id, Category.MEALS) })
    val restarted = open()
    val book = restarted.state.value.book
    assertEquals(Category.MEALS, book.confirmed(card.id).single().category)
    val json = Json.encodeToString(book)
    listOf("动账提醒", "微信支付消费", "opaque-private-key").forEach { assertFalse(json.contains(it)) }
    val file = temp.root.listFiles()!!.single()
    assertFalse(file.name.contains("device-a"))
    assertFalse(file.readBytes().decodeToString().contains(card.alias))
    current = ownerB
    assertTrue(restarted.trustedSources().isEmpty())
    assertFalse(restarted.update(ownerA) { copy(enabled = false) })
    assertFalse(restarted.erase(ownerA))
    assertTrue(restarted.state.value.book.accounts.isEmpty())
    assertTrue(restarted.update(ownerB) { add(Account("南山银行", "出行卡")) })
    current = null
    assertTrue(restarted.trustedSources().isEmpty())
    current = ownerA
    assertTrue(restarted.erase(ownerA))
    assertFalse(file.exists())
    assertEquals(Ledger(), open().state.value.book)
    current = ownerB
    assertEquals("出行卡", open().state.value.book.accounts.single().alias)
  }

  @Test fun corruptedCiphertextFailsClosedAndAllowsExplicitClear() {
    val route = configured()
    val file = temp.root.listFiles()!!.single()
    file.appendBytes(byteArrayOf(1))
    val restarted = FinanceRoute(access, store())
    assertFalse(restarted.refresh())
    assertTrue(restarted.trustedSources().isEmpty())
    assertTrue(restarted.state.value.failed)
    assertTrue(route.erase(ownerA))
    assertTrue(restarted.refresh())
  }

  @Test fun onlyExplicitUniquePurchaseGetsSuggestionAndNeverBooksSilently() {
    val route = configured(true)
    route.accept(notice("尾号1234余额9999.00元"))
    route.accept(notice("尾号1234消费"))
    assertTrue(route.state.value.book.entries.isEmpty())
    route.accept(notice("微信支付消费26.50元", key = "missing"))
    route.accept(notice("尾号1234微信支付退款到账12.30元", key = "refund", time = 1799996000000))
    route.accept(notice("尾号5555微信支付消费35.00元", key = "unknown"))
    assertTrue(route.state.value.book.entries.all { it.stage == Stage.REVIEW })
    route.accept(notice())
    route.accept(notice())
    val first = open().state.value.book
    assertEquals(4, first.entries.size)
    assertTrue(first.confirmed(card.id).isEmpty())
    assertEquals(1230L, first.entries.single { it.account == card.id }.movement.amountFen)
    assertTrue(route.update(ownerA) { add(Account(card.bank, "另一张卡", card.tail)) })
    route.accept(notice("尾号1234微信支付消费98.00元", key = "ambiguous"))
    val last = route.state.value.book.entries.first()
    assertEquals(Stage.REVIEW, last.stage)
    assertNull(last.account)
  }

  @Test fun exampleMergeSplitIgnoreUndoReassignAndRefund() {
    val book = exampleLedger()
    val daily = book.accounts.first()
    val travel = book.accounts.last()
    assertEquals(3, book.entries.count { it.stage == Stage.REVIEW })
    val candidate = book.entries.single { it.stage == Stage.REVIEW && book.hasCandidate(it) }
    val original = book.confirmed(daily.id).single()
    val merged = book.merge(candidate.id, original.id)
    assertEquals(1, merged.confirmed(daily.id).size)
    assertEquals(Stage.MERGED, merged.entry(candidate.id).stage)
    val split = merged.restore(candidate.id)
    assertEquals(Stage.REVIEW, split.entry(candidate.id).stage)
    val ignored = split.ignore(candidate.id)
    assertFalse(ignored.hasCandidate(original))
    val loose = ignored.entries.single { it.movement.tail == null }
    val assigned = ignored.confirm(loose.id, daily.id, Category.SHOP)
    assertEquals(2, assigned.confirmed(daily.id).size)
    val corrected = assigned.confirm(loose.id, travel.id, Category.TRAVEL)
    assertEquals(1, corrected.confirmed(daily.id).size)
    assertEquals(2, corrected.confirmed(travel.id).size)
    val undo = corrected.restore(loose.id).restore(candidate.id)
    val refund = undo.entries.single { it.movement.kind == Kind.REFUND }
    val purchase = undo.confirmed(travel.id).single()
    val linked = undo.confirm(refund.id, travel.id, Category.TRAVEL, purchase.id)
    assertEquals(purchase.id, linked.entry(refund.id).refundFor)
    assertNull(linked.restore(purchase.id).entry(refund.id).refundFor)
    assertEquals(Stage.REVIEW, linked.entry(candidate.id).stage)
    assertEquals(3, book.entries.count { it.stage == Stage.REVIEW })
  }

  @Test fun badCardDataCannotBecomeAccount() {
    assertFalse(Account("青禾银行", "1234567890123456").valid)
    assertFalse(Account("青禾银行", "日常卡", "12345").valid)
    assertTrue(Account("青禾银行", "日常卡").valid)
  }
}
