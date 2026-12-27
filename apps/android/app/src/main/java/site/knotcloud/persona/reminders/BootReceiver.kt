package site.knotcloud.persona.reminders

import android.content.*
import site.knotcloud.persona.data.*

class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action !in setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_TIMEZONE_CHANGED,
        Intent.ACTION_MY_PACKAGE_REPLACED, "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED")) return
    if (!Session(TokenStore(context)).isPaired()) return
    ReminderScheduler.reschedule(context)
    SyncWorker.enqueue(context)
  }
}
