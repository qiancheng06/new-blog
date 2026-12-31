package site.knotcloud.persona.finance

import android.app.Application
import android.app.NotificationManager
import android.content.ComponentName
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.Signature
import android.content.pm.SigningInfo
import java.time.Instant
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadow.api.Shadow
import org.robolectric.shadows.ShadowSigningInfo
import site.knotcloud.persona.finance.rules.Review
import site.knotcloud.persona.pickup.*

/** Uses real PickupRoutes and FinanceRules. All Android identity and permission data live in Robolectric. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class FinanceDispatchTest {
  @get:Rule val temp = TemporaryFolder()

  @Test fun fromSyntheticSignedPackageToReviewAndClear() {
    val context = RuntimeEnvironment.getApplication()
    val app = bankPackages.values.first()
    val permission = shadowOf(context.getSystemService(NotificationManager::class.java))
    fun grant(value: Boolean) = permission.setNotificationListenerAccessGranted(
      ComponentName(context, PickupListener::class.java), value)
    fun install(seed: Byte) {
      val info = PackageInfo().apply {
        packageName = app
        applicationInfo = ApplicationInfo().apply { packageName = app }
        signingInfo = SigningInfo().also {
          Shadow.extract<ShadowSigningInfo>(it).setSignatures(arrayOf(Signature(ByteArray(32) { seed })))
        }
      }
      shadowOf(context.packageManager).installPackage(info)
    }
    val month = Instant.parse("2026-06-30T15:59:59Z").toEpochMilli()
    var clock = month - 30000
    var session = "synthetic-owner"
    val access = object : FinanceAccess {
      override fun now() = clock
      override fun owner() = session
      override fun granted() = context.listenerGranted()
      override fun signature(packageName: String) = context.signer(packageName)
    }
    val keys = object : FinanceKeys {
      private val key = KeyGenerator.getInstance("AES").generateKey()
      override fun get(name: String, create: Boolean): SecretKey = key
      override fun delete(name: String) = Unit
    }
    val route = FinanceRoute(access, FinanceStore(temp.root, keys))
    PickupRoutes.installFinance(route)
    fun book() = route.state.value.book
    fun update(edit: Edit) = assertTrue(route.update(access.owner(), edit))
    fun settings(edit: Edit) = assertTrue(runBlocking { route.changeSettings(context, access.owner(), edit) })
    var reads = 0
    fun send(time: Long, body: String = "尾号1234微信支付消费12.30元", channel: String = "account",
      token: Long = PickupRoutes.captureFinance()) {
      PickupRoutes.dispatchBank(context, app, channel, "same-slot", time, token, { true }) {
        reads++
        "动账提醒" to body
      }
    }

    grant(true)
    install(1)
    val selected = route.installed().single { it.packageName == app }.copy(enabled = true)
    val card = Account(selected.bank, "示例卡", "1234")
    settings { add(card).select(selected) }
    PickupRoutes.reconcile(context, pickup = true, granted = true)
    send(month)
    assertEquals(0, reads)
    settings { copy(enabled = true) }
    PickupRoutes.reconcile(context, pickup = true, granted = true)
    val delayed = PickupRoutes.captureFinance()
    assertNotEquals(0L, delayed)
    settings { copy(enabled = false) }
    PickupRoutes.reconcile(context, pickup = true, granted = true)
    val disabled = PickupRoutes.captureFinance()
    settings { copy(enabled = true) }
    send(month, token = delayed)
    send(month, token = disabled)
    assertEquals(0, reads)
    assertTrue(book().entries.isEmpty())
    val fresh = PickupRoutes.captureFinance()
    PickupRoutes.reconcile(context, pickup = false, granted = true)
    assertTrue(PickupRoutes.isFinanceCurrent(fresh))
    send(month, channel = "chat")
    install(2)
    send(month)
    assertEquals(0, reads)
    assertTrue(route.sources(context).isEmpty())
    val replacement = route.installed().single { it.packageName == app }
    assertNotEquals(selected.certificate, replacement.certificate)
    settings { select(replacement.copy(enabled = true)) }
    val queued = PickupRoutes.captureFinance()
    assertNotEquals(0L, queued)
    send(month)
    assertEquals(1, reads)
    assertTrue(book().entries.single().temporary)
    assertEquals(card.id, book().entries.single().account)
    assertTrue(book().confirmed(card.id).isEmpty())
    grant(false)
    PickupRoutes.reconcile(context, pickup = true, granted = false)
    send(month + 1)
    assertEquals(1, reads)
    assertTrue(book().entries.isEmpty())
    assertFalse(book().enabled)
    grant(true)
    send(month + 2)
    assertEquals(1, reads)
    clock = month - 500
    settings { copy(enabled = true, keepReview = true) }
    send(month, token = queued)
    assertEquals(1, reads)
    route.onNotification(context, BankNotice(app, "account", "slot", month, "动账提醒", "尾号1234微信支付消费12.30元", queued))
    send(month - 1000)
    assertTrue(book().entries.isEmpty())
    send(month)
    send(month)
    assertEquals(1, book().entries.size)
    val first = book().entries.single().id
    update { confirm(first, card.id, Category.MEALS) }
    send(month + 2000)
    val other = book().entries.first()
    assertTrue(Review.POSSIBLE_DUPLICATE in other.reasons)
    assertEquals(setOf(first), other.candidates)
    assertNull(other.account)
    update { merge(other.id, first) }
    update { restore(other.id) }
    send(month + 4000, "微信支付消费26.50元")
    assertTrue(Review.MISSING_TAIL in book().entries.first().reasons)
    send(month + 5000, "尾号1234余额999.00元")
    assertEquals(3, book().entries.size)
    assertEquals(1, book().confirmed(card.id).size)
    val previous = PickupRoutes.captureFinance()
    val stale = route.invalidate()
    val switching = route.invalidate()
    assertEquals(0L, PickupRoutes.captureFinance())
    session = "other-owner"
    assertFalse(runBlocking { route.gateChanged(context, stale) })
    assertEquals(0L, PickupRoutes.captureFinance())
    assertTrue(runBlocking { route.gateChanged(context, switching) })
    assertEquals(Ledger(), book())
    val returning = route.invalidate()
    session = "synthetic-owner"
    assertTrue(runBlocking { route.gateChanged(context, returning) })
    val count = reads
    send(month + 6000, token = previous)
    assertEquals(count, reads)
    assertEquals(1, book().confirmed(card.id).size)
    assertTrue(runBlocking { route.changeSettings(context, access.owner(), null) })
    assertTrue(route.sources(context).isEmpty())
    assertEquals(Ledger(), book())
    assertTrue(temp.root.listFiles()!!.isEmpty())
  }
}
