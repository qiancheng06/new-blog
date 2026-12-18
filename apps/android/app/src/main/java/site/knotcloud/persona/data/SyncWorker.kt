package site.knotcloud.persona.data

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkerParameters
import androidx.work.WorkManager

class SyncWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
  override suspend fun doWork(): Result {
    val session = Session(TokenStore(applicationContext))
    if (!session.isPaired()) return Result.success()
    val deviceId = session.calendarKey() ?: return Result.success()
    val result = CalendarRepository.get(applicationContext).sync(deviceId)
    if (session.calendarKey() != deviceId) return Result.success()
    if ((result.exceptionOrNull() as? retrofit2.HttpException)?.code() == 401) return Result.failure()
    return if (result.isSuccess) Result.success() else Result.retry()
  }

  companion object {
    fun cancel(context: Context) {
      WorkManager.getInstance(context).cancelUniqueWork("persona-calendar-sync")
    }

    fun enqueue(context: Context) {
      val work = OneTimeWorkRequestBuilder<SyncWorker>()
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .build()
      WorkManager.getInstance(context).enqueueUniqueWork("persona-calendar-sync", androidx.work.ExistingWorkPolicy.KEEP, work)
    }
  }
}
