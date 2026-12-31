package site.knotcloud.persona.pickup

import android.app.Notification
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicLong

/** Provided by finance only after explicit selection against its trusted certificate catalogue. */
data class TrustedBankSource(
  val packageName: String, val certificateSha256: String, val channelIds: Set<String> = emptySet(),
)

/** Ephemeral. Consume synchronously, do not persist, log, copy to a worker, or forward. */
class BankNotice(
  val packageName: String, val channelId: String, val key: String, val postedAt: Long,
  val title: String, val text: String, val generation: Long = 0L,
)

interface FinanceNotificationRoute {
  /** Empty unless opted in. Only verified bank packages, never payment aggregators or messengers. */
  fun sources(context: Context): List<TrustedBankSource>
  fun onNotification(context: Context, event: BankNotice)
  fun clearPending(context: Context)
}

@Suppress("DEPRECATION")
internal fun Context.signer(pkg: String): String? = runCatching {
  val signatures = if (Build.VERSION.SDK_INT >= 28) {
    packageManager.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo?.apkContentsSigners
  } else packageManager.getPackageInfo(pkg, PackageManager.GET_SIGNATURES).signatures
  val cert = signatures?.singleOrNull() ?: return null
  MessageDigest.getInstance("SHA-256").digest(cert.toByteArray()).joinToString("") { "%02x".format(it) }
}.getOrNull()

private val denied = setOf("com.tencent.mm", "com.eg.android.AlipayGphone", "com.tencent.mobileqq",
  "com.android.mms", "com.google.android.apps.messaging", "com.samsung.android.messaging")
private val fingerprint = Regex("[a-fA-F0-9]{64}")
private val privateChannel = Regex("聊天|会话|私信|短信|验证码|chat|conversation|sms|otp|verification|private", RegexOption.IGNORE_CASE)
private val privateText = Regex("登录|密码|口令|验证码|校验码|动态码|安全码|聊天|私信|好友|发来|verification|otp|password", RegexOption.IGNORE_CASE)

internal fun TrustedBankSource.usable() = packageName.isNotBlank() && packageName !in denied &&
  packageName !in deliveryApps && fingerprint.matches(certificateSha256) && channelIds.none { it.isBlank() }

private fun allowedChannel(channel: String) = !privateChannel.containsMatchIn(channel)

internal fun eligibleNotice(
  ownUser: Boolean, delegated: Boolean, summary: Boolean, category: String?, channel: String,
) = ownUser && !delegated && !summary && category !in setOf(Notification.CATEGORY_MESSAGE, Notification.CATEGORY_CALL,
  Notification.CATEGORY_EMAIL, Notification.CATEGORY_SOCIAL) && allowedChannel(channel)

internal fun bankNotice(
  sources: List<TrustedBankSource>, pkg: String, channel: String, key: String, posted: Long,
  granted: () -> Boolean, signer: () -> String?, generation: Long = 0L, read: () -> Pair<String, String>?,
): BankNotice? {
  if (!granted() || !allowedChannel(channel)) return null
  val source = sources.singleOrNull { it.packageName == pkg } ?: return null
  if (!source.usable() || (source.channelIds.isNotEmpty() && channel !in source.channelIds)) return null
  if (!source.certificateSha256.equals(signer(), true) || !granted()) return null
  val (title, text) = read() ?: return null
  if (text.isBlank() || privateText.containsMatchIn((title + text).filterNot(Char::isWhitespace))) return null
  return BankNotice(pkg, channel, key, posted, title, text, generation)
}

internal fun keepListener(granted: Boolean, pickup: Boolean, finance: Boolean) = granted && (pickup || finance)

// A negative value is a change in progress. Neither it nor zero is a usable event ticket.
// Publishing consumes the exact change token, so a delayed completion cannot reopen a later switch.
internal class NoticeGate {
  private val epoch = AtomicLong(1L)
  fun capture() = epoch.get().coerceAtLeast(0L)
  fun current(ticket: Long) = ticket > 0 && epoch.get() == ticket
  fun invalidate() = epoch.updateAndGet { -kotlin.math.abs(it) - 1 }
  fun pending(token: Long) = token < 0 && epoch.get() == token
  fun publish(token: Long, enabled: Boolean) =
    token < 0 && epoch.compareAndSet(token, if (enabled) -token else token - 1)

  fun retire() {
    epoch.updateAndGet { if (it > 0) it + 1 else it - 1 }
  }
}

internal fun NoticeGate.deliverBank(
  generation: Long, pkg: String, channel: String, key: String, posted: Long,
  granted: () -> Boolean, sources: () -> List<TrustedBankSource>, signer: () -> String?,
  read: () -> Pair<String, String>?, deliver: (BankNotice) -> Unit,
) {
  if (!current(generation) || !granted()) return
  val selected = sources().singleOrNull { it.packageName == pkg } ?: return
  val source = selected.copy(channelIds = selected.channelIds.toSet())
  // sources(), the signer query and Android permission checks can all block. Check the
  // ticket last, including after extras, before invoking the account-bound callback.
  fun live() = sources().singleOrNull { it.packageName == pkg } == source && granted() && current(generation)
  val event = bankNotice(listOf(source), pkg, channel, key, posted, ::live, signer, generation, read) ?: return
  if (live()) deliver(event)
}

object PickupRoutes {
  @Volatile private var finance: FinanceNotificationRoute? = null
  private val gate = NoticeGate()

  fun invalidateFinance(): Long = gate.invalidate()
  fun captureFinance(): Long = if (finance == null) 0L else gate.capture()
  fun isFinanceCurrent(generation: Long) = gate.current(generation)

  internal fun disconnected() {
    gate.retire()
    PickupStore.access.retire()
  }

  internal fun hasAccess(app: Context): Boolean {
    if (app.listenerGranted()) return true
    disconnected()
    return false
  }

  /** Install from Application.onCreate, also on cold service starts. */
  fun installFinance(route: FinanceNotificationRoute) {
    if (finance === route) return
    val token = invalidateFinance()
    synchronized(this) {
      if (!gate.pending(token)) return
      finance = route
      gate.publish(token, true)
    }
  }

  private fun banks(app: Context) = runCatching {
    finance?.sources(app).orEmpty().filter { it.usable() }
  }.getOrDefault(emptyList())

  @Synchronized internal fun reconcile(app: Context, pickup: Boolean, granted: Boolean) {
    if (!granted) {
      if (app.listenerGranted()) return // A delayed disconnect cannot clear a newly granted session.
      disconnected()
    }
    val active = granted && banks(app).isNotEmpty()
    if (!active) runCatching { finance?.clearPending(app) }
    if (!keepListener(granted, pickup, active)) PickupListener.stopListening()
  }

  /** Pair with invalidateFinance() before changing accounts, consent or trusted sources. */
  suspend fun financeChanged(context: Context, generation: Long) = withContext(Dispatchers.IO) {
    val app = context.applicationContext
    val enabled = synchronized(this@PickupRoutes) {
      if (!gate.pending(generation)) return@withContext
      runCatching { finance?.clearPending(app) }
      val active = app.listenerGranted() && banks(app).isNotEmpty()
      if (!gate.publish(generation, active)) return@withContext
      active
    }
    if (enabled) {
      if (isFinanceCurrent(-generation)) PickupListener.bind(app)
    } else runCatching { PickupStore.update(app) }.onFailure { reconcile(app, false, app.listenerGranted()) }
    Unit
  }

  @Synchronized internal fun dispatchBank(
    app: Context, pkg: String, channel: String, key: String, posted: Long,
    generation: Long, connected: () -> Boolean, read: () -> Pair<String, String>?,
  ) {
    val route = finance ?: return
    gate.deliverBank(generation, pkg, channel, key, posted, { connected() && hasAccess(app) },
      { banks(app) }, { app.signer(pkg) }, read) { route.onNotification(app, it) }
  }
}
