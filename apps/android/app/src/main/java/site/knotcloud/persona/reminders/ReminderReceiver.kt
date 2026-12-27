package site.knotcloud.persona.reminders

import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import site.knotcloud.persona.MainActivity
import site.knotcloud.persona.data.ReminderItem
import site.knotcloud.persona.data.SyncWorker

class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.data?.lastPathSegment ?: return
    when (val action = intent.action) {
      ReminderScheduler.FIRE -> ReminderStore(context).deliver(id)
      "dismiss", "snooze" -> SyncWorker.action(context, id, action)
    }
  }

  companion object {
    internal fun notify(context: Context, id: String, item: ReminderItem, legacy: Boolean): Boolean {
      if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
          != PackageManager.PERMISSION_GRANTED) return false
      val manager = context.getSystemService(NotificationManager::class.java)
      if (!manager.areNotificationsEnabled()) return false
      manager.createNotificationChannel(NotificationChannel("calendar", "Today 提醒", NotificationManager.IMPORTANCE_HIGH))
      if (manager.getNotificationChannel("calendar")?.importance == NotificationManager.IMPORTANCE_NONE) return false
      val open = ReminderScheduler.intent(context, id, ReminderScheduler.OPEN).setClass(context, MainActivity::class.java)
      val notification = NotificationCompat.Builder(context, "calendar")
        .setSmallIcon(android.R.drawable.ic_popup_reminder)
        .setContentTitle(item.title).setContentText(item.body).setAutoCancel(true)
        .setContentIntent(PendingIntent.getActivity(context, 0, open, ReminderScheduler.FLAGS))
      if (!legacy) {
        fun button(action: String) = PendingIntent.getBroadcast(context, 0,
          ReminderScheduler.intent(context, id, action), ReminderScheduler.FLAGS)
        notification.addAction(0, "标已读", button("dismiss"))
        notification.addAction(0, "稍后 15 分钟", button("snooze"))
      }
      return try {
        manager.notify(id, 0, notification.build())
        true
      } catch (_: SecurityException) { false }
    }
  }
}
