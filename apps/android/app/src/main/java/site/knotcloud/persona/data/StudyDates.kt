package site.knotcloud.persona.data

import java.time.*
import java.time.format.DateTimeFormatter

internal data class StudyDates(
  val today: LocalDate, val selected: LocalDate, val server: ZoneId, val device: ZoneId,
) {
  val monday get() = today.with(DayOfWeek.MONDAY)
  // Query the server dates that cover the device's visible day, including DST changes.
  val range get() = CalendarRange(
    maxOf(LocalDate.of(1900, 1, 1), selected.atStartOfDay(device).withZoneSameInstant(server).toLocalDate()),
    selected.plusDays(1).atStartOfDay(device).minusNanos(1).withZoneSameInstant(server).toLocalDate(),
  )

  fun preview(week: Boolean) = if (week) GenerateRequest(monday.toString(), monday.plusDays(6).toString(), true)
    else GenerateRequest(today.toString(), today.toString(), true)
}

internal sealed class AgendaItem(val key: String, val start: Instant?, val label: String) {
  class Event(val event: CachedCalendarEvent, label: String) :
    AgendaItem("event-${event.id}", event.schedule().startsAt?.instant(), label)
  class Course(val course: StudyCourse, start: Instant, label: String) :
    AgendaItem("course-${course.occurrenceId}", start, label)
  class Block(val block: StudyBlock, start: Instant, label: String) :
    AgendaItem("block-${block.id}", start, label)
}

private val clock = DateTimeFormatter.ofPattern("HH:mm")
private fun String.instant() = OffsetDateTime.parse(this).toInstant()

internal fun agenda(
  date: LocalDate, zone: ZoneId, events: List<Pair<CachedCalendarEvent, LocalSchedule>>, study: StudyDay?,
): List<AgendaItem> = buildList {
  for ((event, local) in events) {
    if (date in local.days.first..local.days.last) {
      val label = if (local.days.first == local.days.last) local.label.removePrefix("$date ") else local.label
      add(AgendaItem.Event(event, label))
    }
  }
  fun include(from: String, to: String, item: (Instant, String) -> AgendaItem) {
    val start = from.instant().atZone(zone)
    val end = to.instant().atZone(zone)
    if (date !in start.toLocalDate()..end.minusNanos(1).toLocalDate()) return
    val label = if (start.toLocalDate() == end.toLocalDate()) "${start.format(clock)} 至 ${end.format(clock)}"
      else Schedule("timed", startsAt = from, endsAt = to).local(zone).label
    add(item(start.toInstant(), label))
  }
  study?.courses?.forEach { c -> include(c.startsAt, c.endsAt) { start, label -> AgendaItem.Course(c, start, label) } }
  study?.blocks?.forEach { b -> include(b.startsAt, b.endsAt) { start, label -> AgendaItem.Block(b, start, label) } }
}.sortedBy { it.start }

internal data class BlockDraft(
  val date: LocalDate, val subjectId: String, val title: String = "",
  val from: LocalTime = LocalTime.of(8, 0), val to: LocalTime = LocalTime.of(9, 0),
  val original: StudyBlock? = null, val reopen: Boolean = false,
) {
  fun request(zone: ZoneId): BlockWrite? {
    val start = date.atTime(from).atZone(zone)
    val end = date.atTime(to).atZone(zone)
    if (start.toLocalTime() != from || end.toLocalTime() != to || !end.isAfter(start) ||
      subjectId.isBlank() || title.trim().length > 80) return null
    val format = DateTimeFormatter.ISO_OFFSET_DATE_TIME
    return BlockWrite(
      subjectId = subjectId.takeIf { original == null },
      title = title.trim().takeIf { it.isNotEmpty() && it != original?.title },
      date = date.toString(), startsAt = start.format(format), endsAt = end.format(format),
      status = "scheduled".takeIf { reopen },
    )
  }

  companion object {
    fun edit(block: StudyBlock, reopen: Boolean = false) = BlockDraft(
      LocalDate.parse(block.date), block.subjectId, block.title,
      OffsetDateTime.parse(block.startsAt).toLocalTime(), OffsetDateTime.parse(block.endsAt).toLocalTime(),
      block, reopen,
    )
  }
}

internal fun StudyConflict.description(zone: ZoneId): String {
  val kind = when (type) { "course" -> "课程"; "calendar" -> "日程"; else -> "学习块" }
  return "$kind · " + Schedule("timed", startsAt = startsAt, endsAt = endsAt).local(zone).label
}
