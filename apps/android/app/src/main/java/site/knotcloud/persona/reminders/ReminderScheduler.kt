package site.knotcloud.persona.reminders

import android.app.*
import android.content.*
import android.net.Uri
import android.os.Build
import site.knotcloud.persona.data.ReminderItem
import java.util.UUID

internal object ReminderScheduler {
  const val OPEN = "site.knotcloud.persona.OPEN_REMINDER"
  const val FIRE = "site.knotcloud.persona.FIRE_REMINDER"
  const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

  fun id(cache: ReminderCache, item: ReminderItem) =
    UUID.nameUUIDFromBytes((cache.owner + "\u0000" + item.deliveryKey).toByteArray()).toString()

  fun intent(context: Context, id: String, action: String) =
    Intent(context, ReminderReceiver::class.java).setAction(action).setData(Uri.parse("today://reminder/$id"))

  fun schedule(context: Context, cache: ReminderCache, item: ReminderItem) {
    val alarm = context.getSystemService(AlarmManager::class.java)
    val at = requireNotNull(item.at())
    val pending = PendingIntent.getBroadcast(context, 0, intent(context, id(cache, item), FIRE), FLAGS)
    try {
      if (Build.VERSION.SDK_INT < 31 || alarm.canScheduleExactAlarms()) {
        alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
        return
      }
    } catch (_: SecurityException) {
      // Access can be revoked between checking and scheduling.
    }
    alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
  }

  private fun remove(context: Context, id: String) {
    val pending = PendingIntent.getBroadcast(context, 0, intent(context, id, FIRE),
      PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
    if (pending != null) context.getSystemService(AlarmManager::class.java).cancel(pending)
    context.getSystemService(NotificationManager::class.java).cancel(id, 0)
  }

  fun cancel(context: Context, cache: ReminderCache) {
    cache.items.forEach { remove(context, id(cache, it)) }
  }

  // Remove alarms created by versions predating scoped delivery keys.
  fun cancelLegacy(context: Context, eventId: String) {
    val pending = PendingIntent.getBroadcast(context, eventId.hashCode(), Intent(context, ReminderReceiver::class.java),
      PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
    if (pending != null) context.getSystemService(AlarmManager::class.java).cancel(pending)
  }

  fun reconcile(context: Context, old: ReminderCache?, next: ReminderCache) {
    val now = System.currentTimeMillis()
    val keep = next.active().filter { !next.silent(now) }.map { id(next, it) }.toSet()
    old?.items?.map { id(old, it) }?.filterNot { it in keep }?.forEach { remove(context, it) }
    next.pending(now, boot = true).forEach { schedule(context, next, it) }
  }

  fun reschedule(context: Context) {
    val cache = ReminderStore(context).current() ?: return
    cache.pending(System.currentTimeMillis(), boot = true).forEach { schedule(context, cache, it) }
  }
}
