package site.knotcloud.persona.pickup

import android.app.Notification
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.security.MessageDigest

/** Provided by finance only after explicit selection against its trusted certificate catalogue. */
data class TrustedBankSource(
  val packageName: String, val certificateSha256: String, val channelIds: Set<String> = emptySet(),
)

/** Ephemeral. Consume synchronously, do not persist, log, copy to a worker, or forward. */
class BankNotice(
  val packageName: String, val channelId: String, val key: String, val postedAt: Long,
  val title: String, val text: String,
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
  granted: () -> Boolean, signer: () -> String?, read: () -> Pair<String, String>?,
): BankNotice? {
  if (!granted() || !allowedChannel(channel)) return null
  val source = sources.singleOrNull { it.packageName == pkg } ?: return null
  if (!source.usable() || (source.channelIds.isNotEmpty() && channel !in source.channelIds)) return null
  if (!source.certificateSha256.equals(signer(), true) || !granted()) return null
  val (title, text) = read() ?: return null
  if (text.isBlank() || privateText.containsMatchIn((title + text).filterNot(Char::isWhitespace))) return null
  return BankNotice(pkg, channel, key, posted, title, text)
}

internal fun keepListener(granted: Boolean, pickup: Boolean, finance: Boolean) = granted && (pickup || finance)

object PickupRoutes {
  @Volatile private var finance: FinanceNotificationRoute? = null

  /** Install once from Application.onCreate, also on cold service starts. No adapter = disabled. */
  @Synchronized fun installFinance(route: FinanceNotificationRoute) {
    check(finance == null || finance === route)
    finance = route
  }

  private fun banks(app: Context) = runCatching {
    finance?.sources(app).orEmpty().filter { it.usable() }
  }.getOrDefault(emptyList())

  @Synchronized internal fun reconcile(app: Context, pickup: Boolean, granted: Boolean) {
    val active = granted && banks(app).isNotEmpty()
    if (!active) runCatching { finance?.clearPending(app) }
    if (!keepListener(granted, pickup, active)) PickupListener.stopListening()
  }

  /** Called after finance saves a new selection/switch, including when returning from Android settings. */
  suspend fun financeChanged(context: Context) = withContext(Dispatchers.IO) {
    val app = context.applicationContext
    val enabled = synchronized(this@PickupRoutes) {
      runCatching { finance?.clearPending(app) }
      app.listenerGranted() && banks(app).isNotEmpty()
    }
    if (enabled) PickupListener.bind(app)
    else runCatching { PickupStore.update(app) }.onFailure { reconcile(app, false, app.listenerGranted()) }
    Unit
  }

  @Synchronized internal fun dispatchBank(
    app: Context, pkg: String, channel: String, key: String, posted: Long,
    connected: () -> Boolean, read: () -> Pair<String, String>?,
  ) {
    val route = finance ?: return
    fun live() = connected() && app.listenerGranted()
    if (!live()) {
      route.clearPending(app)
      return
    }
    val selected = banks(app)
    val event = bankNotice(selected, pkg, channel, key, posted, ::live, { app.signer(pkg) }, read) ?: return
    if (live() && selected == banks(app)) route.onNotification(app, event)
    else route.clearPending(app)
  }
}
