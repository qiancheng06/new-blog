package site.knotcloud.persona.data

import kotlinx.serialization.Serializable

@Serializable
data class CachedCalendarEvent(
  val id: String,
  val title: String,
  val notes: String,
  val tagId: String,
  val completed: Boolean,
  val start: String,
  val end: String,
  val timeZone: String,
  val version: Int,
  val updatedAt: String,
) {
  fun schedule(): Schedule = if ('T' in start) {
    Schedule("timed", startsAt = start, endsAt = end, timeZone = timeZone)
  } else {
    Schedule("allDay", startDate = start, endDate = end)
  }
}

fun CalendarEvent.cached() = CachedCalendarEvent(
  id, title, notes, tagId, completed,
  schedule.startsAt ?: schedule.startDate.orEmpty(),
  schedule.endsAt ?: schedule.endDate.orEmpty(),
  schedule.timeZone.orEmpty(), version, updatedAt,
)
