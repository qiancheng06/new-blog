package site.knotcloud.persona.reminders

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import retrofit2.HttpException
import site.knotcloud.persona.data.*
import java.time.*

internal fun ReminderItem.at() = runCatching { Instant.parse(effectiveFireAt).toEpochMilli() }.getOrNull()
internal fun destination(route: String) = when (route) {
  "/" -> "today"
  "/calendar" -> "calendar"
  "/plan?tab=actions" -> "todos"
  "/study" -> "study"
  "/plan?tab=projects" -> "projects"
  else -> null
}

@Serializable
internal data class ReminderCache(
  val owner: String,
  val items: List<ReminderItem> = emptyList(),
  val delivered: List<String> = emptyList(),
  val legacy: Boolean = false,
  val enabled: Boolean = true,
  val mutedUntil: String? = null,
  val muted: Boolean = false,
) {
  fun silent(now: Long): Boolean = !enabled || (mutedUntil?.let {
    runCatching { Instant.parse(it).toEpochMilli() > now }.getOrDefault(true)
  } ?: muted)

  fun record(key: String) = copy(delivered = (delivered + key).distinct().takeLast(256))

  fun active() = items.filter { it.at() != null && destination(it.targetRoute) != null &&
    it.deliveryKey.isNotBlank() && it.status in listOf("active", "snoozed") &&
    (!it.muted || mutedUntil != null) }.distinctBy { it.deliveryKey }

  fun pending(now: Long, boot: Boolean): List<ReminderItem> = active().filter {
    val at = requireNotNull(it.at())
    it.deliveryKey !in delivered && (!boot || at > now) && !silent(maxOf(now, at))
  }

  fun project(response: ReminderProjection?) = if (response == null) {
    if (legacy) this else ReminderCache(owner, legacy = true, delivered = delivered)
  } else copy(items = response.due + response.upcoming, legacy = false,
    enabled = response.preferences.enabled, muted = response.muted, mutedUntil = response.mutedUntil)

  fun acknowledge(item: ReminderItem, state: ActionState, snooze: Boolean): ReminderCache {
    val next = items.filterNot { it.reminderKey == item.reminderKey }
    val fire = state.snoozedUntil ?: state.effectiveFireAt
    return copy(items = if (snooze && fire != null && state.deliveryKey != null && state.deliveryKey != item.deliveryKey)
      next + item.copy(deliveryKey = state.deliveryKey, effectiveFireAt = fire, status = "snoozed") else next)
  }
}

internal fun CalendarEvent.legacyReminder(): ReminderItem? = runCatching {
  if (completed) return null
  val instant = when (reminder.kind) {
    "before" -> OffsetDateTime.parse(schedule.startsAt).toInstant().minusSeconds(requireNotNull(reminder.minutes) * 60L)
    "allDayAt" -> LocalDateTime.of(LocalDate.parse(schedule.startDate), LocalTime.parse(reminder.time))
      .atZone(ZoneId.systemDefault()).toInstant()
    else -> return null
  }
  ReminderItem("legacy:$id", "legacy:$id@$instant", title, instant.toString(), "/calendar",
    sourceId = id, sourceKind = "calendar")
}.getOrNull()

// All receivers and WorkManager jobs run in this process. Serialize network
// projections with mutations, then re-check the owner at the commit boundary.
internal class ReminderStore(context: Context) {
  private val app = context.applicationContext
  private val prefs = app.getSharedPreferences("today_reminders", Context.MODE_PRIVATE)
  private val session = Session(TokenStore(app))
  private val json = createJson()

  companion object {
    private val sync = Mutex()
    private val lock = Any()
  }

  private fun read() = prefs.getString("cache", null)?.let { raw ->
    runCatching { json.decodeFromString<ReminderCache>(raw) }.getOrNull()
  }

  fun current(): ReminderCache? = synchronized(lock) {
    read()?.takeIf { it.owner == session.calendarKey() && session.isPaired() }
  }

  fun clear() = synchronized(lock) {
    read()?.let { ReminderScheduler.cancel(app, it) }
    prefs.edit().clear().apply()
  }

  private fun change(owner: String, transform: (ReminderCache) -> ReminderCache) = synchronized(lock) {
    check(owner == session.calendarKey() && session.isPaired())
    val old = read()
    val next = transform(old?.takeIf { it.owner == owner } ?: ReminderCache(owner))
    prefs.edit().putString("cache", json.encodeToString(next)).apply()
    ReminderScheduler.reconcile(app, old, next)
    // Deliver already-due items without waiting for idle alarm batching.
    var saved = next
    val now = System.currentTimeMillis()
    for (item in next.pending(now, boot = false)) {
      if (requireNotNull(item.at()) <= now && session.calendarKey() == owner &&
          ReminderReceiver.notify(app, ReminderScheduler.id(next, item), item, next.legacy)) {
        saved = saved.record(item.deliveryKey)
      }
    }
    if (saved !== next) prefs.edit().putString("cache", json.encodeToString(saved)).apply()
    saved
  }

  fun calendar(owner: String, events: List<CalendarEvent>, single: Boolean = false) {
    val old = current()?.takeIf { it.owner == owner } ?: return
    if (!old.legacy && !single) return
    change(owner) { cache ->
      val remaining = cache.items.filterNot { it.sourceKind == "calendar" && it.sourceId == events.firstOrNull()?.id }
      if (!cache.legacy) cache.copy(items = remaining)
      else {
        val now = System.currentTimeMillis()
        val future = events.mapNotNull { it.legacyReminder() }.filter { requireNotNull(it.at()) > now }
        cache.copy(items = if (single) remaining + future else future)
      }
    }
  }

  fun deliver(id: String) = synchronized(lock) {
    val cache = current() ?: return@synchronized
    val now = System.currentTimeMillis()
    val item = cache.pending(now, boot = false).firstOrNull { ReminderScheduler.id(cache, it) == id }
      ?: return@synchronized
    if (requireNotNull(item.at()) > now) {
      ReminderScheduler.schedule(app, cache, item)
    } else if (ReminderReceiver.notify(app, id, item, cache.legacy)) {
      prefs.edit().putString("cache", json.encodeToString(cache.record(item.deliveryKey))).apply()
    }
  }

  suspend fun refresh(owner: String, patch: JsonObject? = null, action: Pair<String, String>? = null) =
    withContext(Dispatchers.IO) {
      sync.withLock {
        val api = synchronized(Session::class.java) {
          check(session.calendarKey() == owner && session.isPaired())
          session.client().api
        }
        try {
          if (patch != null) {
            val settings = api.reminderPreferences(patch)
            check(settings.ok)
            change(owner) { it.copy(enabled = settings.preferences.enabled, muted = settings.muted,
              mutedUntil = settings.mutedUntil) }
          }
          if (action != null) {
            // Revalidate stale notification buttons before mutating a rescheduled reminder.
            val before = api.projectionOrLegacy()
            val fresh = change(owner) { it.project(before) }
            val item = fresh.active().firstOrNull { ReminderScheduler.id(fresh, it) == action.first }
            if (!fresh.legacy && item != null && item.deliveryKey in fresh.delivered) {
              val state = api.act(item.reminderKey, action.second)
              change(owner) { it.acknowledge(item, state, action.second == "snooze") }
            } else return@withLock fresh
          }
          val projection = api.projectionOrLegacy()
          change(owner) { it.project(projection) }
        } catch (e: HttpException) {
          if (e.code() in listOf(401, 403)) synchronized(lock) {
            if (current()?.owner == owner) clear()
          }
          throw e
        }
      }
    }
}
