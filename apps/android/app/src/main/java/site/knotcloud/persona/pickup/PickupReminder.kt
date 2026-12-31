package site.knotcloud.persona.pickup

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import site.knotcloud.persona.MainActivity
import site.knotcloud.persona.reminders.ReminderScheduler
import java.util.concurrent.TimeUnit

internal const val OPEN_PICKUPS = "site.knotcloud.persona.OPEN_PICKUPS"
private const val TAG = "today.local.pickup"
private const val CHANNEL = "calendar"

internal fun Context.pickupNotificationsAllowed(): Boolean {
  if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
    != PackageManager.PERMISSION_GRANTED) return false
  val manager = getSystemService(NotificationManager::class.java)
  return manager.areNotificationsEnabled() &&
    manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
}

internal fun Context.cancelPickup() = getSystemService(NotificationManager::class.java).cancel(TAG, 0)

// The shared ReminderReceiver's actions go to SyncWorker. Never give it local actions or data.
internal fun Context.postPickup(): Boolean = runCatching {
  val manager = getSystemService(NotificationManager::class.java)
  manager.createNotificationChannel(NotificationChannel(CHANNEL, "Today 提醒", NotificationManager.IMPORTANCE_HIGH))
  if (!pickupNotificationsAllowed()) return false
  val open = Intent(this, MainActivity::class.java).setAction(OPEN_PICKUPS)
  val notification = NotificationCompat.Builder(this, CHANNEL)
    .setSmallIcon(android.R.drawable.ic_popup_reminder)
    .setContentTitle("Today").setContentText("有待领取的物品，解锁后查看")
    .setVisibility(NotificationCompat.VISIBILITY_SECRET)
    .setContentIntent(PendingIntent.getActivity(this, 0, open, ReminderScheduler.FLAGS))
    .setAutoCancel(true).build()
  manager.notify(TAG, 0, notification)
  true
}.getOrDefault(false)

internal fun PickupBook.nextWake(now: Long): Long? = items.minOfOrNull {
  when {
    !reminders || it.completed != null || it.delivered -> it.expires
    it.due > now -> minOf(it.expires, it.due)
    // Notification permission, channel or quiet hours may change. Retry in a shared time slot.
    else -> minOf(it.expires, (now / SNOOZE + 1) * SNOOZE)
  }
}

internal fun Context.schedulePickup(book: PickupBook, now: Long) {
  val work = WorkManager.getInstance(this)
  val wake = book.nextWake(now)
  if (wake == null) {
    work.cancelAllWorkByTag(TAG)
    return
  }
  // A stale wakeup can only re-evaluate the current encrypted state. No payload in WorkManager.
  val tick = OneTimeWorkRequestBuilder<PickupWorker>()
    .addTag(TAG).setInitialDelay(wake - now, TimeUnit.MILLISECONDS).build()
  work.enqueueUniqueWork("$TAG.$wake", ExistingWorkPolicy.KEEP, tick)
}

class PickupWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
  override suspend fun doWork(): Result = try {
    PickupStore.update(applicationContext)
    Result.success()
  } catch (_: Exception) {
    if (runAttemptCount < 3) Result.retry() else Result.failure()
  }
}
