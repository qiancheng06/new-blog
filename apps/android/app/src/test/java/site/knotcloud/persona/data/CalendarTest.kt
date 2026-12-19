package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.*
import org.junit.Test
import java.time.*

@OptIn(ExperimentalCoroutinesApi::class)
class CalendarTest {
  private val leap = LocalDate.of(2028, 2, 29)
  private val shanghai = ZoneId.of("Asia/Shanghai")

  @Test fun monthAnchorSurvivesLeapDayAndGridIncludesWholeWeeks() {
    val jan = CalendarPage(LocalDate.of(2028, 1, 31), month = true)
    val feb = jan.step(1)
    assertEquals(leap, feb.date)
    assertEquals(jan, feb.step(-1))
    assertEquals(LocalDate.of(2028, 3, 31), feb.step(1).date)
    assertEquals(LocalDate.of(2028, 3, 12), feb.select(leap.withDayOfMonth(12)).step(1).date)
    assertEquals(CalendarRange(jan.date, LocalDate.of(2028, 3, 5)), feb.visible)
    assertEquals(LocalDate.of(2027, 12, 31), jan.step(-1).date)
    assertEquals(LocalDate.of(2028, 1, 3), CalendarPage(LocalDate.of(2027, 12, 27)).step(1).date)
    assertEquals(Instant.parse("2028-02-29T00:00:00Z").toEpochMilli(), leap.pickerMillis())
    assertEquals(leap, pickerDate(leap.pickerMillis()))
  }

  @Test fun inclusiveEditorAndExclusiveWireDatesRoundTrip() {
    val value = eventSchedule(leap.minusDays(1), leap, true, LocalTime.NOON, LocalTime.NOON)!!
    assertEquals("2028-03-01", value.endDate)
    assertEquals(CalendarRange(leap.minusDays(1), leap), value.local(shanghai).days)
    assertEquals("2028-02-28 至 2028-02-29 全天", value.local(ZoneId.of("America/New_York")).label)
    val json = createJson()
    val body = json.parseToJsonElement(json.encodeToString(CalendarWrite("出差", "车票", "tag-v2", schedule = value))).jsonObject
    assertEquals("\"tag-v2\"", body["tagId"].toString())
    assertEquals(setOf("kind", "startDate", "endDate"), body["schedule"]!!.jsonObject.keys)
    assertEquals("""{"version":3,"completed":false}""", json.encodeToString(CalendarCompletion(3, false)))
  }

  @Test fun midnightEndAndLocalOffsetsDoNotLeakIntoAdjacentDays() {
    val day = Schedule("timed", startsAt = "2028-02-28T16:30:00Z", endsAt = "2028-03-01T00:00:00+08:00")
    assertEquals(CalendarRange(leap, leap), day.local(shanghai).days)
    assertEquals("2028-02-29 00:30 至 2028-03-01 00:00", day.local(shanghai).label)
    assertEquals(CalendarRange(leap, leap.plusDays(1)), day.copy(endsAt = "2028-02-29T16:00:01Z").local(shanghai).days)
    assertEquals(CalendarRange(leap.minusDays(1), leap), day.local(ZoneId.of("America/Los_Angeles")).days)
    assertEquals(CalendarRange(leap.minusDays(1), leap), CalendarRange(leap, leap).queryBounds(shanghai))
    val ny = ZoneId.of("America/New_York")
    val gap = LocalDate.of(2026, 3, 8)
    assertNull(eventSchedule(gap, gap, false, LocalTime.of(2, 30), LocalTime.of(4, 0), ny))
    assertNull(eventSchedule(leap, leap, false, LocalTime.NOON, LocalTime.NOON))
    val timed = eventSchedule(leap, leap.plusDays(1), false, LocalTime.NOON, LocalTime.MIDNIGHT, shanghai)!!
    assertEquals("2028-02-29T04:00:00Z", timed.startsAt)
    assertEquals("Asia/Shanghai", timed.timeZone)
  }

  private val saved = CachedCalendarEvent("e", "云端日程", "", "tag", false, "2028-02-29", "2028-03-01", "", 2, "")
  internal class Source : CalendarSource {
    override val cache = MutableStateFlow(CalendarSnapshot(CalendarRange.offline(), emptyList()))
    var syncs = 0
    var writes = 0
    var fetch: suspend (CalendarRange) -> CalendarSnapshot = { CalendarSnapshot(it, emptyList()) }
    var save: suspend () -> CachedCalendarEvent = { error("unexpected write") }
    override fun clear() { cache.value = cache.value.copy(events = emptyList()) }
    override suspend fun sync(deviceId: String) = Result.success(Unit).also { syncs++ }
    override suspend fun browse(deviceId: String, range: CalendarRange) = fetch(range)
    override suspend fun create(deviceId: String, value: CalendarWrite) = save().also { writes++ }
    override suspend fun complete(deviceId: String, event: CachedCalendarEvent) = save()
  }

  @Test fun lateBrowseCannotReplaceNewerMonthOrDeviceCache() = runTest {
    Dispatchers.setMain(StandardTestDispatcher(testScheduler))
    try {
      val source = Source()
      val vm = CalendarViewModel(source)
      val initial = source.cache.value
      vm.setDevice("device")
      runCurrent()
      val far = CalendarPage(LocalDate.now().plusYears(3), true)
      source.fetch = {
        if (it == far.buffered) withContext(NonCancellable) { delay(500) }
        CalendarSnapshot(it, emptyList())
      }
      vm.show(far)
      runCurrent()
      vm.show(far.step(5))
      advanceUntilIdle()
      assertEquals(far.step(5).buffered, vm.state.value.extra?.range)
      assertEquals(1, source.syncs)
      assertSame(initial, source.cache.value)
      vm.show(CalendarPage())
      assertSame(initial, vm.state.value.snapshot(source.cache.value))
      vm.show(far)
      runCurrent()
      vm.setDevice(null)
      advanceUntilIdle()
      assertNull(vm.state.value.extra)
    } finally { Dispatchers.resetMain() }
  }

  @Test fun farWriteSurvivesFailedReadbackAndDoubleTap() = runTest {
    Dispatchers.setMain(StandardTestDispatcher(testScheduler))
    try {
      val source = Source()
      val vm = CalendarViewModel(source)
      vm.setDevice("device")
      val date = LocalDate.now().plusYears(2)
      val target = saved.copy(start = date.toString(), end = date.plusDays(1).toString())
      vm.show(CalendarPage(date))
      runCurrent()
      source.save = { target }
      source.fetch = { throw java.io.IOException() }
      val draft = CalendarWrite("出差", tagId = "tag", schedule = target.schedule())
      var acknowledged = 0
      repeat(2) { vm.create(draft) { if (it == null) acknowledged++ } }
      advanceUntilIdle()
      assertEquals(1, source.writes)
      assertNotNull(vm.state.value.error)
      assertEquals(1, acknowledged)
      assertEquals(listOf(target), vm.state.value.extra?.events)
      assertTrue(source.cache.value.events.isEmpty())
      source.fetch = { CalendarSnapshot(it, listOf(target)) }
      vm.refresh()
      advanceUntilIdle()
      assertNull(vm.state.value.error)
      assertEquals(1, source.writes)
    } finally { Dispatchers.resetMain() }
  }

  @Test fun uncertainCreateRequiresSuccessfulReadbackOfTargetAndReview() = runTest {
    Dispatchers.setMain(StandardTestDispatcher(testScheduler))
    try {
      val source = Source()
      val vm = CalendarViewModel(source)
      val day = LocalDate.now().plusYears(2)
      vm.setDevice("device")
      val value = CalendarWrite("出差", tagId = "tag", schedule = Schedule("allDay",
        startDate = day.toString(), endDate = day.plusDays(1).toString()))
      var attempts = 0
      source.save = { attempts++; throw java.net.SocketTimeoutException() }
      source.fetch = { throw java.io.IOException() }
      vm.create(value) { assertTrue(it is java.net.SocketTimeoutException) }
      advanceUntilIdle()
      assertEquals(day, vm.state.value.page.date)
      vm.reviewed()
      vm.create(value) {}
      advanceUntilIdle()
      assertEquals(day, vm.state.value.reviewDate)
      assertEquals(1, attempts)
      source.fetch = { CalendarSnapshot(it, emptyList()) }
      vm.refresh()
      advanceUntilIdle()
      vm.reviewed()
      assertNull(vm.state.value.reviewDate)
      assertEquals(1, attempts)
    } finally { Dispatchers.resetMain() }
  }

  @Test fun confirmationRefreshesAnAlreadyVisitedFutureRange() = runTest {
    Dispatchers.setMain(StandardTestDispatcher(testScheduler))
    try {
      val source = Source()
      val vm = CalendarViewModel(source)
      val date = LocalDate.now().plusYears(3)
      vm.setDevice("device")
      vm.show(CalendarPage(date))
      advanceUntilIdle()
      assertTrue(vm.state.value.extra!!.events.isEmpty())
      vm.show(CalendarPage())
      val target = saved.copy(start = date.toString(), end = date.plusDays(2).toString())
      source.fetch = { CalendarSnapshot(it, listOf(target)) }
      vm.confirmed(target.schedule())
      advanceUntilIdle()
      assertEquals(date, vm.state.value.page.date)
      assertEquals(target, vm.state.value.snapshot(source.cache.value).events.single())
      assertTrue(source.cache.value.events.isEmpty())
    } finally { Dispatchers.resetMain() }
  }
}
