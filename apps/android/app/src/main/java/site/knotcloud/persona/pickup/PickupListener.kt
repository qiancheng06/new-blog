package site.knotcloud.persona.pickup

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.Process
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicReference

class PickupListener : NotificationListenerService() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  companion object {
    private class Connection(val service: PickupListener)
    private val connected = AtomicReference<Connection?>()

    internal fun bind(context: Context) {
      if (connected.get() == null && context.listenerGranted()) requestRebind(ComponentName(context, PickupListener::class.java))
    }

    internal fun stopListening() {
      val previous = connected.getAndSet(null) ?: return
      PickupRoutes.disconnected()
      runCatching { previous.service.requestUnbind() }
    }
  }

  override fun onListenerConnected() {
    val connection = Connection(this)
    if (connected.getAndSet(connection) != null) PickupRoutes.disconnected()
    val app = applicationContext
    scope.launch {
      if (connected.get() !== connection) return@launch
      runCatching { PickupStore.update(app) }.onFailure { PickupRoutes.reconcile(app, false, app.listenerGranted()) }
    }
  }

  private fun disconnect() {
    val previous = connected.get() ?: return
    if (previous.service !== this || !connected.compareAndSet(previous, null)) return
    PickupRoutes.disconnected()
    val app = applicationContext
    // The service may be destroyed immediately after revocation. Retain only the app, never the event.
    CoroutineScope(Dispatchers.IO).launch {
      if (!app.listenerGranted()) {
        PickupRoutes.reconcile(app, false, false)
        runCatching { PickupStore.update(app) }
      }
    }
  }

  override fun onListenerDisconnected() = disconnect()

  override fun onDestroy() {
    disconnect()
    scope.cancel()
    super.onDestroy()
  }

  override fun onNotificationPosted(event: StatusBarNotification) {
    val connection = connected.get() ?: return
    if (connection.service !== this) return
    val source = event.packageName
    val pickup = source in deliveryApps
    val generation = if (pickup) PickupStore.access.capture() else PickupRoutes.captureFinance()
    if (generation == 0L) return
    val n = event.notification
    if (!eligibleNotice(event.user == Process.myUserHandle(), Build.VERSION.SDK_INT >= 29 && source != event.opPkg,
        n.flags and Notification.FLAG_GROUP_SUMMARY != 0, n.category, n.channelId.orEmpty())) return
    val app = applicationContext
    if (!PickupRoutes.hasAccess(app)) return
    fun live() = connected.get() === connection
    scope.launch {
      // The two branches are disjoint. Body access is lazy and follows the live permission,
      // business switch, exact package, channel and current signing certificate checks.
      runCatching {
        if (pickup) {
          PickupStore.receive(app, source, event.postTime, generation, ::live) { n.parts() }
        } else {
          PickupRoutes.dispatchBank(app, source, n.channelId.orEmpty(), event.key, event.postTime,
            generation, ::live) { n.parts() }
        }
      }
    }
  }
}

private fun Notification.parts(): Pair<String, String>? {
  if (extras.containsKey(Notification.EXTRA_MESSAGES) || extras.containsKey(Notification.EXTRA_MESSAGING_PERSON)) return null
  val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
  val parts = listOfNotNull(extras.getCharSequence(Notification.EXTRA_TEXT),
    extras.getCharSequence(Notification.EXTRA_BIG_TEXT)) + extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES).orEmpty()
  if (title.length + parts.sumOf { it.length.toLong() } > 8191) return null
  return title to parts.map { it.toString() }.distinct().joinToString("。")
}
