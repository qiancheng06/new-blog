package site.knotcloud.persona.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import site.knotcloud.persona.reminders.ReminderScheduler
import site.knotcloud.persona.reminders.ReminderStore
import java.time.ZoneId

data class CalendarSnapshot(
  val range: CalendarRange,
  val events: List<CachedCalendarEvent>,
  val tags: List<CalendarTag> = emptyList(),
  val timeZone: String? = null,
) {
  fun withEvent(event: CachedCalendarEvent) = copy(
    events = events.filterNot { it.id == event.id } + event,
  )
}

interface CalendarSource {
  val cache: StateFlow<CalendarSnapshot>
  fun clear()
  suspend fun sync(deviceId: String): Result<Unit>
  suspend fun browse(deviceId: String, range: CalendarRange): CalendarSnapshot
  suspend fun create(deviceId: String, value: CalendarWrite): CachedCalendarEvent
  suspend fun complete(deviceId: String, event: CachedCalendarEvent): CachedCalendarEvent
}

class CalendarRepository private constructor(private val context: Context) : CalendarSource {
  companion object {
    private var instance: CalendarRepository? = null
    @Synchronized fun get(context: Context): CalendarRepository =
      instance ?: CalendarRepository(context.applicationContext).also { instance = it }
  }

  private val session = Session(TokenStore(context))
  private val api get() = session.client().api
  private val prefs = context.getSharedPreferences("persona_calendar_cache", Context.MODE_PRIVATE)
  private val reminders = ReminderStore(context)
  private val json = createJson()
  private val syncLock = Mutex()
  override val cache = MutableStateFlow(CalendarSnapshot(CalendarRange.offline(),
    if (session.isPaired() && session.calendarKey() == prefs.getString("deviceId", null)) readCache() else emptyList()
  ))

  override fun clear() {
    reminders.clear()
    readCache().forEach { ReminderScheduler.cancelLegacy(context, it.id) }
    prefs.edit().clear().apply()
    cache.value = CalendarSnapshot(CalendarRange.offline(), emptyList())
  }

  private suspend fun checkDevice(deviceId: String) {
    currentCoroutineContext().ensureActive()
    check(session.calendarKey() == deviceId && session.isPaired())
  }

  private suspend fun fetch(deviceId: String, range: CalendarRange): Pair<CalendarSnapshot, List<CalendarEvent>> {
    checkDevice(deviceId)
    val zone = ZoneId.systemDefault()
    val bounds = range.queryBounds(zone)
    val response = api.calendar(bounds.first.toString(), bounds.last.toString())
    checkDevice(deviceId)
    val events = response.events.filter { it.schedule.local(zone).days.intersects(range) }
    return CalendarSnapshot(range, events.map { it.cached() }, response.tags, response.timeZone) to events
  }

  // Browsing is read-only and never replaces the worker's default cache or alarms.
  override suspend fun browse(deviceId: String, range: CalendarRange) = fetch(deviceId, range).first

  override suspend fun sync(deviceId: String): Result<Unit> = runCatching {
    syncLock.withLock {
      val beforeRead = cache.value
      val (snapshot, events) = fetch(deviceId, CalendarRange.offline())
      withContext(Dispatchers.Main.immediate) {
        checkDevice(deviceId)
        // A foreground write can finish during a WorkManager GET. Its own refresh
        // follows this lock, and the older GET must not roll back the event or alarm.
        if (cache.value !== beforeRead) return@withContext
        readCache().forEach { ReminderScheduler.cancelLegacy(context, it.id) }
        persist(deviceId, snapshot)
        reminders.calendar(deviceId, events)
      }
    }
  }

  override suspend fun create(deviceId: String, value: CalendarWrite) =
    write(deviceId) { api.createEvent(value).event }

  override suspend fun complete(deviceId: String, event: CachedCalendarEvent) =
    write(deviceId) { api.updateEvent(event.id, CalendarCompletion(event.version, !event.completed)).event }

  private suspend fun write(deviceId: String, request: suspend () -> CalendarEvent): CachedCalendarEvent {
    checkDevice(deviceId)
    val saved = request()
    checkDevice(deviceId)
    val event = saved.cached()
    // Apply the acknowledged version immediately, even if the following GET fails.
    if (saved.schedule.local().days.intersects(cache.value.range)) {
      persist(deviceId, cache.value.withEvent(event))
      ReminderScheduler.cancelLegacy(context, saved.id)
    }
    reminders.calendar(deviceId, listOf(saved), single = true)
    SyncWorker.enqueue(context)
    return event
  }

  private fun persist(deviceId: String, snapshot: CalendarSnapshot) {
    prefs.edit().putString("deviceId", deviceId).putString("events", json.encodeToString(snapshot.events)).apply()
    cache.value = snapshot
  }

  private fun readCache(): List<CachedCalendarEvent> {
    val raw = prefs.getString("events", null) ?: return emptyList()
    return runCatching { json.decodeFromString<List<CachedCalendarEvent>>(raw) }.getOrDefault(emptyList())
  }
}
