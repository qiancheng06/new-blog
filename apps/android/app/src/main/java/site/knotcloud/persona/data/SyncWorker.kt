package site.knotcloud.persona.data

import android.content.Context
import androidx.work.*
import kotlinx.coroutines.CancellationException
import retrofit2.HttpException
import site.knotcloud.persona.reminders.ReminderStore
import java.util.concurrent.TimeUnit

class SyncWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
  override suspend fun doWork(): Result {
    val session = Session(TokenStore(applicationContext))
    if (!session.isPaired()) return Result.success()
    val deviceId = session.calendarKey() ?: return Result.success()
    val action = inputData.getString("action")?.let { inputData.getString("id").orEmpty() to it }
    val store = ReminderStore(applicationContext)
    try {
      store.refresh(deviceId, action = action)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      if (session.calendarKey() != deviceId) return Result.success()
      if (e is HttpException && e.code() in listOf(401, 403)) return Result.failure()
      // Never replay an ambiguous POST. Leave the notification actionable and read back.
      if (action != null) {
        enqueue(applicationContext)
        return Result.failure()
      }
      if (store.current()?.legacy != true) return Result.retry()
    }
    if (action != null || session.calendarKey() != deviceId) return Result.success()
    val result = CalendarRepository.get(applicationContext).sync(deviceId)
    if (session.calendarKey() != deviceId) return Result.success()
    if ((result.exceptionOrNull() as? HttpException)?.code() == 401) return Result.failure()
    return if (result.isSuccess) Result.success() else Result.retry()
  }

  companion object {
    private const val PERIODIC = "today-reminders"
    private const val ONCE = "persona-calendar-sync"
    private const val ACTION = "today-reminder-action"
    private val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    fun cancel(context: Context) {
      with(WorkManager.getInstance(context)) {
        cancelUniqueWork(ONCE)
        cancelUniqueWork(PERIODIC)
        cancelAllWorkByTag(ACTION)
      }
    }

    fun enqueue(context: Context) {
      val manager = WorkManager.getInstance(context)
      manager.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP,
        PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
          .setInitialDelay(15, TimeUnit.MINUTES).setConstraints(network).build())
      manager.enqueueUniqueWork(ONCE, ExistingWorkPolicy.REPLACE,
        OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(network).build())
    }

    fun action(context: Context, id: String, action: String) {
      val request = OneTimeWorkRequestBuilder<SyncWorker>().addTag(ACTION)
        .setConstraints(network).setInputData(workDataOf("id" to id, "action" to action)).build()
      WorkManager.getInstance(context).enqueueUniqueWork("$ACTION-$id", ExistingWorkPolicy.KEEP, request)
    }
  }
}
