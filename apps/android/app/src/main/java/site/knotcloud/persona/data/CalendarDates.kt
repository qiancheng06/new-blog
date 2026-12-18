package site.knotcloud.persona.data

import java.time.*
import java.time.format.DateTimeFormatter

// Calendar queries include both boundary dates. Timed events are queried in UTC.
data class CalendarRange(val first: LocalDate, val last: LocalDate) {
  operator fun contains(other: CalendarRange) = other.first >= first && other.last <= last
  fun intersects(other: CalendarRange) = first <= other.last && last >= other.first

  fun queryBounds(zone: ZoneId): CalendarRange {
    val utcStart = first.atStartOfDay(zone).withZoneSameInstant(ZoneOffset.UTC)
    val utcEnd = last.plusDays(1).atStartOfDay(zone).minusNanos(1).withZoneSameInstant(ZoneOffset.UTC)
    return CalendarRange(minOf(first, utcStart.toLocalDate()), maxOf(last, utcEnd.toLocalDate()))
  }

  companion object {
    fun offline(today: LocalDate = LocalDate.now()) = CalendarRange(today.minusDays(30), today.plusDays(90))
  }
}

data class CalendarPage(
  val date: LocalDate = LocalDate.now(),
  val month: Boolean = false,
  private val preferredDay: Int = date.dayOfMonth,
) {
  val visible: CalendarRange get() {
    val start = if (month) date.withDayOfMonth(1) else date
    val monday = start.minusDays(start.dayOfWeek.value - 1L)
    val end = if (month) YearMonth.from(date).atEndOfMonth() else date
    return CalendarRange(monday, end.plusDays(7L - end.dayOfWeek.value))
  }

  val buffered: CalendarRange get() {
    val anchor = YearMonth.from(date)
    return CalendarRange(anchor.minusMonths(1).atDay(1), anchor.plusMonths(1).atEndOfMonth())
  }

  fun select(target: LocalDate) = CalendarPage(target, month)
  fun step(delta: Int): CalendarPage {
    if (!month) return select(date.plusWeeks(delta.toLong()))
    val target = YearMonth.from(date).plusMonths(delta.toLong())
    return copy(date = target.atDay(minOf(preferredDay, target.lengthOfMonth())))
  }
}

// Material DatePicker represents a civil date at UTC midnight, even west of UTC.
fun LocalDate.pickerMillis() = atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
fun pickerDate(millis: Long): LocalDate = Instant.ofEpochMilli(millis).atZone(ZoneOffset.UTC).toLocalDate()

data class LocalSchedule(val days: CalendarRange, val label: String)

private val clockFormat = DateTimeFormatter.ofPattern("HH:mm")

fun Schedule.reviewLabel(zone: ZoneId = ZoneId.systemDefault()): String {
  val device = local(zone).label
  if (kind != "timed" || timeZone == null) return device
  val origin = runCatching { ZoneId.of(timeZone) }.getOrNull() ?: return device
  val original = local(origin).label
  return if (device == original) "$device · $timeZone" else "本地 $device\n$timeZone · $original"
}

fun Schedule.local(zone: ZoneId = ZoneId.systemDefault()): LocalSchedule {
  if (kind == "allDay") {
    val first = LocalDate.parse(startDate)
    val last = LocalDate.parse(endDate).minusDays(1)
    require(last >= first)
    return LocalSchedule(CalendarRange(first, last), if (first == last) "$first 全天" else "$first 至 $last 全天")
  }
  require(kind == "timed")
  val start = OffsetDateTime.parse(startsAt).atZoneSameInstant(zone)
  val end = OffsetDateTime.parse(endsAt).atZoneSameInstant(zone)
  require(end.isAfter(start))
  val first = start.toLocalDate()
  val endLabel = if (first == end.toLocalDate()) end.format(clockFormat) else "${end.toLocalDate()} ${end.format(clockFormat)}"
  return LocalSchedule(
    CalendarRange(first, end.minusNanos(1).toLocalDate()),
    "$first ${start.format(clockFormat)} 至 $endLabel",
  )
}

fun eventSchedule(
  first: LocalDate, last: LocalDate, allDay: Boolean,
  from: LocalTime, to: LocalTime, zone: ZoneId = ZoneId.systemDefault(),
): Schedule? {
  if (last < first) return null
  if (allDay) return Schedule("allDay", startDate = first.toString(), endDate = last.plusDays(1).toString())
  val start = first.atTime(from).atZone(zone)
  val end = last.atTime(to).atZone(zone)
  if (!end.isAfter(start) || start.toLocalTime() != from || end.toLocalTime() != to) return null
  return Schedule("timed", startsAt = start.toInstant().toString(), endsAt = end.toInstant().toString(), timeZone = zone.id)
}
