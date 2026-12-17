package site.knotcloud.persona.data

import android.content.Context
import android.content.SharedPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import site.knotcloud.persona.reminders.ReminderScheduler
import java.time.LocalDate

/** Lightweight JSON cache so the demo avoids Room/KSP on this Windows host. */
class CalendarRepository private constructor(private val context: Context) {
  companion object {
    private var instance: CalendarRepository? = null
    @Synchronized fun get(context: Context): CalendarRepository =
      instance ?: CalendarRepository(context.applicationContext).also { instance = it }
  }

  private val session = Session(TokenStore(context))
  private val api by lazy { createMobileApi(session) }
  private val prefs: SharedPreferences =
    context.getSharedPreferences("persona_calendar_cache", Context.MODE_PRIVATE)
  private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
  private val cacheFlow = MutableStateFlow(
    if (session.isPaired() && session.deviceId() == prefs.getString("deviceId", null)) readCache() else emptyList()
  )
  val events = cacheFlow.asStateFlow()

  fun clear() {
    readCache().forEach { ReminderScheduler.cancel(context, it.id) }
    prefs.edit().clear().apply()
    cacheFlow.value = emptyList()
  }

  suspend fun sync(deviceId: String): Result<List<CachedCalendarEvent>> =
    runCatching {
      check(session.isPaired() && session.deviceId() == deviceId)
      val today = LocalDate.now()
      val response = api.calendar(today.minusDays(30).toString(), today.plusDays(90).toString())
      val cached = response.events.map { event ->
        CachedCalendarEvent(
          id = event.id,
          title = event.title,
          notes = event.notes,
          tagId = event.tagId,
          completed = event.completed,
          start = event.schedule.startsAt ?: event.schedule.startDate.orEmpty(),
          end = event.schedule.endsAt ?: event.schedule.endDate.orEmpty(),
          timeZone = event.schedule.timeZone.orEmpty(),
          version = event.version,
          updatedAt = event.updatedAt,
        )
      }
      // Keep cache writes and disconnect on the same dispatcher. An in-flight
      // request from a previous pairing must not repopulate private data.
      withContext(Dispatchers.Main.immediate) {
        currentCoroutineContext().ensureActive()
        check(session.deviceId() == deviceId)
        readCache().forEach { ReminderScheduler.cancel(context, it.id) }
        prefs.edit().putString("deviceId", deviceId).putString("events", json.encodeToString(cached)).apply()
        cacheFlow.value = cached
        response.events.filterNot { it.completed }.forEach { ReminderScheduler.scheduleEvent(context, it) }
      }
      cached
    }

  private fun readCache(): List<CachedCalendarEvent> {
    val raw = prefs.getString("events", null) ?: return emptyList()
    return runCatching { json.decodeFromString<List<CachedCalendarEvent>>(raw) }.getOrDefault(emptyList())
  }

}
