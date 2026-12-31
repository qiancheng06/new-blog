package site.knotcloud.persona.pickup

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.os.Process
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class PickupListener : NotificationListenerService() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  companion object {
    @Volatile private var connected: PickupListener? = null

    internal fun bind(context: Context) {
      if (context.listenerGranted()) requestRebind(ComponentName(context, PickupListener::class.java))
    }

    internal fun stopListening() {
      val service = connected ?: return
      connected = null
      runCatching { service.requestUnbind() }
    }
  }

  override fun onListenerConnected() {
    connected = this
    scope.launch {
      runCatching { PickupStore.update(applicationContext) }.onFailure { stopListening() }
    }
  }

  override fun onListenerDisconnected() {
    if (connected === this) connected = null
    scope.launch { runCatching { PickupStore.update(applicationContext) } }
  }

  override fun onDestroy() {
    if (connected === this) connected = null
    scope.cancel()
    super.onDestroy()
  }

  override fun onNotificationPosted(event: StatusBarNotification) {
    val source = event.packageName
    if (connected !== this || source !in deliveryApps || event.user != Process.myUserHandle()) return
    scope.launch {
      runCatching {
        PickupStore.update(applicationContext) { book, now, granted ->
          if (connected !== this@PickupListener) book
          else book.receive(source, granted, event.postTime, now) {
            // No extras, views, actions, history or active notification scans before admission.
            val n = event.notification
            if (n.category in setOf(Notification.CATEGORY_MESSAGE, Notification.CATEGORY_CALL,
                Notification.CATEGORY_EMAIL, Notification.CATEGORY_SOCIAL) ||
              n.flags and Notification.FLAG_GROUP_SUMMARY != 0 ||
              n.extras.containsKey(Notification.EXTRA_MESSAGES)) return@receive ""
            val parts = listOfNotNull(
              n.extras.getCharSequence(Notification.EXTRA_TITLE),
              n.extras.getCharSequence(Notification.EXTRA_TEXT),
              n.extras.getCharSequence(Notification.EXTRA_BIG_TEXT),
            ) + n.extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES).orEmpty()
            if (parts.sumOf { it.length.toLong() } > 8192) "" else parts.distinct().joinToString("。")
          }
        }
      }.onFailure { stopListening() }
    }
  }
}
