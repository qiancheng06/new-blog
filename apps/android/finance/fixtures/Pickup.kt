package site.knotcloud.persona.pickup

import android.content.Context

internal fun Context.listenerGranted() = false
internal fun Context.signer(pkg: String): String? = null

// Signatures only. No service, manifest, callbacks or Android permissions in the preview.
interface FinanceNotificationRoute {
  fun sources(context: Context): List<TrustedBankSource>
  fun onNotification(context: Context, event: BankNotice)
  fun clearPending(context: Context)
}

data class TrustedBankSource(val packageName: String, val certificateSha256: String, val channelIds: Set<String> = emptySet())
class BankNotice(val packageName: String, val channelId: String, val key: String, val postedAt: Long,
  val title: String, val text: String, val generation: Long = 0L)
object PickupRoutes {
  fun isFinanceCurrent(generation: Long) = false
  fun invalidateFinance() = 0L
  suspend fun financeChanged(context: Context, generation: Long) = Unit
}
