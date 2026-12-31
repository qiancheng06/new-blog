package site.knotcloud.persona.pickup

import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit

class QueuedNoticeTest {
  private val pin = "a0".repeat(32)
  private val bank = TrustedBankSource("test.bank", pin, setOf("changes"))
  private val finance = NoticeGate()
  private val pickup = NoticeGate()
  private var granted = true
  private var sources = listOf(bank)
  private var reads = 0
  private var calls = 0
  private var writes = 0

  private fun queued(
    signer: () -> String = { pin },
    duringRead: () -> Unit = {},
    beforeWrite: () -> Unit = {},
  ): () -> Unit {
    val ticket = finance.capture()
    return {
      finance.deliverBank(ticket, bank.packageName, "changes", "synthetic", 1L,
        { granted }, { sources }, signer, {
          reads++
          duringRead()
          "合成银行" to "消费28元"
        }) { event ->
          calls++
          beforeWrite()
          if (finance.current(event.generation)) writes++
        }
    }
  }

  private fun change(enabled: Boolean) {
    val token = finance.invalidate()
    sources = if (enabled) listOf(bank) else emptyList()
    assertTrue(finance.publish(token, enabled))
  }

  private fun counts(read: Int, delivered: Int, saved: Int) {
    assertEquals(listOf(read, delivered, saved), listOf(reads, calls, writes))
  }

  @Test fun oldBeforeCloseDuringCloseAndDuringReconfigurationCannotBorrowNewConsent() {
    val held = mutableListOf(queued())
    val pickupTicket = pickup.capture()
    change(false)
    held.add(queued())
    assertEquals(0L, finance.capture())
    change(true)
    held.add(queued())
    val oldAccount = finance.invalidate()
    held.add(queued())
    val newAccount = finance.invalidate()
    assertFalse(finance.publish(oldAccount, true))
    assertEquals(0L, finance.capture())
    assertTrue(finance.publish(newAccount, true))
    assertFalse(finance.publish(newAccount, true))
    held.add(queued())
    // The package, certificate, channel and notification key are identical after re-selection.
    sources = emptyList()
    change(true)
    held.forEach { it() }
    counts(0, 0, 0)
    assertTrue(pickup.current(pickupTicket))
    val fresh = queued()
    pickup.retire()
    assertFalse(pickup.current(pickupTicket))
    fresh()
    counts(1, 1, 1)
  }

  @Test fun revokedDisconnectedAndReplacedRoutesCannotResumeOldJobs() {
    val revoked = queued()
    granted = false
    revoked()
    val reconnect = queued()
    finance.retire()
    granted = true
    reconnect()
    val replaced = queued()
    change(true)
    replaced()
    counts(0, 0, 0)
    queued()()
    counts(1, 1, 1)
  }

  @Test fun invalidationWhileSignatureLookupIsBlockedStopsBodyRead() {
    val started = CountDownLatch(1)
    val resume = CountDownLatch(1)
    val callback = queued(signer = {
      started.countDown()
      check(resume.await(5, TimeUnit.SECONDS))
      pin
    })
    val task = FutureTask { callback() }
    Thread(task).start()
    try {
      assertTrue(started.await(5, TimeUnit.SECONDS))
      change(false)
      change(true)
    } finally {
      resume.countDown()
    }
    task.get(5, TimeUnit.SECONDS)
    counts(0, 0, 0)
  }

  @Test fun rechecksSourcesBeforeReadingAndEpochBeforeDeliveryAndStorage() {
    queued(signer = { sources = emptyList(); pin })()
    counts(0, 0, 0)
    change(true)
    queued(duringRead = { change(false); change(true) })()
    counts(1, 0, 0)
    // A callback already in progress must recheck its original ticket under the ledger write lock.
    queued(beforeWrite = { change(true) })()
    counts(2, 1, 0)
    queued()()
    counts(3, 2, 1)
  }

  @Test fun pickupAlsoRejectsStaleTicketsButSurvivesFinanceSwitches() {
    val pkg = "com.cainiao.wireless"
    var book = PickupBook(enabled = true, pins = mapOf(pkg to pin))
    fun post(ticket: Long, signer: () -> String = { pin }) {
      book = book.receive(pkg, true, 1L, 1L, signer, { granted && pickup.current(ticket) }) {
        reads++
        "包裹已到东门驿站，取件码 1234"
      }
    }
    val old = pickup.capture()
    pickup.retire()
    val whileDisabled = pickup.capture()
    pickup.retire()
    post(old)
    post(whileDisabled)
    post(pickup.capture()) { pickup.retire(); pin }
    assertEquals(0, reads)
    assertTrue(book.items.isEmpty())
    val valid = pickup.capture()
    change(false)
    change(true)
    post(valid)
    assertEquals(1, reads)
    assertEquals("1234", book.items.single().value.code)
  }
}
