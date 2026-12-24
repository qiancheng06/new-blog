package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response
import java.time.*

@OptIn(ExperimentalCoroutinesApi::class)
class StudyTest {
  private val zone = ZoneId.of("Asia/Shanghai")
  private val monday = LocalDate.parse("2027-03-01")
  private val dates = StudyDates(monday, monday, zone, zone)
  private val json = createJson()
  private val subject = StudySubject("s1", "math1", "数学一", "#4A6349", 900, "讲", 36, 0, false)
  private val block = StudyBlock("b", "s1", "数学一", monday.toString(),
    "2027-03-01T08:00:00+08:00", "2027-03-01T09:00:00+08:00", 60, "scheduled", "manual")
  private val course = StudyCourse("demo:2027-02-26", "demo", "控制原理", "教室 101", monday.toString(),
    "2027-03-01T10:00:00+08:00", "2027-03-01T11:40:00+08:00", 2, true, "#4A6349")
  private val overview = StudyOverview(
    StudyPlan("p", "2028 考研", 2028, "2027-12-18", "foundation", 360), 292,
    listOf(subject), listOf(block), listOf(course), StudyWeek("2027-03-01", "2027-03-07", 1, 0, 60, 0), 0,
  )
  private val progressBody = """{"configured":true,"status":"ok","source":"env",
    "progress":{"finished":41,"total":100,"remaining":59,"completionPercent":41,"studyTimeMs":386109,"studyMinutes":6},
    "fetchedAt":"2026-12-24T09:54:55.177Z","cached":true,"stale":false,"errorMessage":null}"""
  private val overlap = """{"error":"overlap","conflicts":[{"type":"course","id":"demo:2027-03-01",
    "startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00"}]}"""
  private fun error(code: Int, body: String = "{}") = HttpException(Response.error<Unit>(code, body.toResponseBody()))

  @Test fun mobileWireUsesPairedBaseAndMinimalWrites() = runBlocking {
    MockWebServer().use { server ->
      val api = Session(AppUpdatesTest.TestTokens().apply { base = "http://localhost:${server.port}/edge/" }).client().api
      fun respond(body: String, code: Int = 200) { server.enqueue(MockResponse().setResponseCode(code).setBody(body)) }
      fun check(method: String, path: String, body: String = "") {
        val request = server.takeRequest()
        assertEquals("/edge/api/mobile/v1/study/$path", request.path)
        assertEquals("Bearer test-access", request.getHeader("Authorization"))
        assertEquals(method, request.method)
        if (method != "GET") assertEquals("Never reuse a possibly expired socket for a study write", 0, request.sequenceNumber)
        assertEquals(body, request.body.readUtf8())
      }
      respond(json.encodeToString(overview))
      assertEquals(overview, api.studyOverview("2027-03-01"))
      check("GET", "overview?date=2027-03-01")
      respond(progressBody)
      assertEquals(41, api.maimemo().progress!!.finished)
      check("GET", "maimemo")
      respond(progressBody)
      api.maimemo(1)
      check("GET", "maimemo?refresh=1")
      respond("""{"plan":${json.encodeToString(overview.plan)},"ignored":null}""")
      api.patchPlan(StageChange("reinforcement"))
      check("PATCH", "plan", """{"stage":"reinforcement"}""")
      respond("""{"subject":{"id":"s1","planId":"p","key":"math1","name":"数学一","color":"#4A6349",
        "weeklyTargetMinutes":900,"unitLabel":"讲","totalUnits":36,"completedUnits":1,"archived":false}}""")
      assertEquals(1, api.patchSubject("s1", UnitChange(1)).subject.completedUnits)
      check("PATCH", "subjects/s1", """{"completedUnits":1}""")
      respond("""{"blocks":[${json.encodeToString(block)}],"courses":[${json.encodeToString(course)}],"freeSlots":[]}""")
      assertEquals(course, api.studyBlocks("2027-03-01", "2027-03-01").courses.single())
      check("GET", "blocks?startDate=2027-03-01&endDate=2027-03-01")
      respond(json.encodeToString(BlockResponse(block)), 201)
      api.createBlock(BlockDraft(monday, "s1").request(zone)!!)
      check("POST", "blocks", """{"subjectId":"s1","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00"}""")
      respond(json.encodeToString(BlockResponse(block)))
      api.patchBlock("b", BlockWrite(status = "done", incrementUnits = 1))
      check("PATCH", "blocks/b", """{"status":"done","incrementUnits":1}""")
      respond("""{"deleted":true,"id":"b"}""")
      assertTrue(api.deleteBlock("b").deleted)
      check("DELETE", "blocks/b")
      respond("""{"dryRun":true,"replaceAuto":false,"startDate":"2027-03-01","endDate":"2027-03-07",
        "blocks":[{"id":null,"subjectId":"s1","title":"数学一","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00",
        "endsAt":"2027-03-01T09:00:00+08:00","durationMinutes":60,"status":"scheduled","notes":"","source":"auto",
        "completedAt":null,"createdAt":null,"updatedAt":null}],"generatedMinutes":60,"weeks":[]}""")
      assertNull(api.generate(dates.preview(true)).blocks.single().id)
      check("POST", "schedule/generate", """{"startDate":"2027-03-01","endDate":"2027-03-07","dryRun":true}""")
    }
  }

  @Test fun studyWritesRotateBearerOn401AndDoNotReplayUnknownOutcomes() = runBlocking {
    MockWebServer().use { server ->
      val api = Session(AppUpdatesTest.TestTokens().apply { base = "http://localhost:${server.port}/" }).client().api
      server.enqueue(MockResponse().setResponseCode(401))
      server.enqueue(MockResponse().setBody(json.encodeToString(TokenResponse("a", "fresh", "", "renewed", ""))))
      server.enqueue(MockResponse().setBody(json.encodeToString(BlockResponse(block))))
      api.patchBlock("b", BlockWrite(status = "done"))
      assertEquals("Bearer test-access", server.takeRequest().getHeader("Authorization"))
      assertEquals("/api/mobile/v1/token/refresh", server.takeRequest().path)
      assertEquals("Bearer fresh", server.takeRequest().getHeader("Authorization"))
      server.enqueue(MockResponse().setResponseCode(503).setHeader("Retry-After", "0"))
      server.enqueue(MockResponse().setBody(json.encodeToString(BlockResponse(block))))
      val failure = runCatching { api.createBlock(BlockDraft(monday, "s1").request(zone)!!) }.exceptionOrNull()
      assertEquals(503, (failure as HttpException).code())
      assertEquals(4, server.requestCount)
    }
  }

  @Test fun timelineKeepsAllDayAndCrossDayAndSortsByInstant() {
    fun event(id: String, start: String, end: String) =
      CachedCalendarEvent(id, id, "", "", false, start, end, zone.id, 2, "")
    val events = listOf(
      event("mid", "2027-03-01T01:10:00Z", "2027-03-01T01:20:00Z"),
      event("night", "2027-02-28T23:00:00+08:00", "2027-03-01T07:00:00+08:00"),
      event("until", "2027-02-28T22:00:00+08:00", "2027-03-01T00:00:00+08:00"),
      event("all", "2027-02-28", "2027-03-02"),
    ).map { it to it.schedule().local(zone) }
    val tomorrow = block.copy(id = "t", date = "2027-03-02",
      startsAt = "2027-03-02T08:00:00+08:00", endsAt = "2027-03-02T09:00:00+08:00")
    val result = agenda(monday, zone, events, StudyDay(listOf(tomorrow, block), listOf(course)))
    assertEquals(listOf("event-all", "event-night", "block-b", "event-mid", "course-demo:2027-02-26"), result.map { it.key })
    assertTrue(result.first().label.endsWith("全天"))
    assertTrue(result[1].label.contains("2027-02-28"))
    assertEquals("09:10 至 09:20", result[3].label)
    assertEquals("教室 101", (result.last() as AgendaItem.Course).course.location)
    assertEquals(CalendarRange(monday, monday.plusDays(1)), dates.copy(device = ZoneOffset.UTC).range)
    assertEquals("08:00–09:00", agenda(monday, ZoneOffset.UTC, emptyList(), StudyDay(listOf(block), emptyList())).single().label)
    assertNull(BlockDraft(monday, "s1", to = LocalTime.of(7, 30)).request(zone))
    assertNull(BlockDraft(LocalDate.parse("2027-03-14"), "s1", from = LocalTime.of(2, 30)).request(ZoneId.of("America/New_York")))
  }

  private open inner class Api : StudyApi {
    val requests = mutableListOf<GenerateRequest>()
    val changes = mutableListOf<BlockWrite>()
    override suspend fun maimemo(refresh: Int?): MaimemoResponse = throw error(404)
    var reads = 0
    var current = block
    var plan = overview.plan
    var math = subject

    override suspend fun studyOverview(date: String): StudyOverview {
      reads++
      return overview.copy(plan = plan, todayBlocks = listOf(current),
        subjects = listOf(math.copy(weekDoneMinutes = if (current.status == "done") 60 else 0)))
    }

    override suspend fun studyBlocks(startDate: String, endDate: String) = StudyDay(listOf(current), listOf(course))
    override suspend fun patchPlan(change: StageChange): PlanResponse {
      plan = plan.copy(stage = change.stage)
      return PlanResponse(plan)
    }
    override suspend fun patchSubject(id: String, change: UnitChange): SubjectResponse {
      math = math.copy(completedUnits = change.completedUnits)
      return SubjectResponse(math)
    }
    override suspend fun createBlock(value: BlockWrite): BlockResponse {
      changes.add(value)
      return BlockResponse(current)
    }
    override suspend fun patchBlock(id: String, value: BlockWrite): BlockResponse {
      changes.add(value)
      current = current.copy(status = value.status ?: current.status)
      return BlockResponse(current)
    }
    override suspend fun deleteBlock(id: String) = DeletedBlock(id, true)
    override suspend fun generate(request: GenerateRequest): GeneratedSchedule {
      requests.add(request)
      return GeneratedSchedule(request.dryRun, request.startDate, request.endDate,
        listOf(block.copy(id = if (request.dryRun) null else "created")), 60)
    }
  }

  @Test fun learningDateAndServerOrderSurviveMidnightAndDurationsComeFromPlan() {
    val date = LocalDate.parse("2026-12-24")
    fun slot(start: String, end: String, minutes: Int, offset: Int = 0): StudyBlock {
      val day = date.plusDays(offset.toLong())
      return block.copy(id = start, date = date.toString(), startsAt = "${day}T$start:00+08:00",
        endsAt = "${day}T$end:00+08:00", durationMinutes = minutes, dayOffset = offset)
    }
    val review = listOf(slot("19:30", "20:00", 25), slot("21:30", "22:30", 60), slot("00:30", "00:40", 10, 1))
    val all = listOf(slot("14:30", "15:30", 60), slot("10:00", "10:30", 30)) + review
    val day = StudyDay(all, emptyList())
    val items = agenda(date, ZoneOffset.UTC, emptyList(), day)
    assertEquals(all, items.map { (it as AgendaItem.Block).block })
    assertEquals("次日 00:30–00:40", items.last().label)
    assertTrue(agenda(date.plusDays(1), zone, emptyList(), day).isEmpty())
    assertEquals(185, overview.copy(todayBlocks = all).plannedMinutes)
    assertEquals(95, overview.copy(todayBlocks = review).plannedMinutes)
    assertNull(BlockDraft.edit(review.last()).request(zone)!!.startsAt)
  }

  @Test fun coldOverviewAndSlowProgressAllowCompletionAndManualRefresh() = runTest {
    val calls = mutableListOf<Int?>()
    val gate = CompletableDeferred<Unit>()
    val api = object : Api() {
      override suspend fun maimemo(refresh: Int?): MaimemoResponse {
        calls.add(refresh)
        gate.await()
        return json.decodeFromString(progressBody)
      }
      override suspend fun studyBlocks(startDate: String, endDate: String): StudyDay = error("redundant day read")
    }
    val old = json.encodeToString(overview)
    assertFalse(old.contains("dayOffset"))
    assertEquals(0, json.decodeFromString<StudyOverview>(old).todayBlocks.single().dayOffset)
    assertEquals(overview, json.decodeFromString<StudyOverview>(old.dropLast(1) + ""","maimemo":null}"""))
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    assertTrue(study.state.value.ready)
    assertNull(study.state.value.maimemo)
    study.status(block, "done")
    runCurrent()
    assertEquals("done", study.state.value.overview!!.todayBlocks.single().status)
    assertEquals(listOf<Int?>(null), calls)
    gate.complete(Unit)
    runCurrent()
    assertEquals("墨墨 · 41/100 词 · 41% · 已学 6 分钟", study.state.value.maimemo!!.text)
    study.refresh()
    runCurrent()
    assertEquals(listOf(null, 1), calls)
  }

  @Test fun progressUsesSafeStatesAndPreservesStaleCounts() {
    val ok = json.decodeFromString<MaimemoResponse>(progressBody)
    assertEquals("墨墨未配置", ok.copy(configured = false).display().text)
    assertEquals("墨墨未配置", ok.copy(status = "unconfigured").display().text)
    for ((status, expected) in listOf("error" to "暂不可用", "rate_limited" to "频繁", "unauthorized" to "授权失效")) {
      val failure = json.decodeFromString<MaimemoResponse>(
        """{"configured":true,"status":"$status","errorMessage":"private detail"}""").display()
      assertTrue(failure.retry && failure.text.contains(expected))
      assertFalse(failure.text.contains("private") || failure.text.contains("0/0"))
      assertEquals("${ok.display().text} · 缓存 12-24 17:54", ok.copy(status = status, stale = true).display(zone).text)
    }
  }

  @Test fun progressExceptionIsIsolatedAndRetry404HidesOnlyProgress() = runTest {
    val api = object : Api() {
      override suspend fun maimemo(refresh: Int?): MaimemoResponse {
        if (refresh == 1) throw error(404)
        throw java.io.IOException("private detail")
      }
    }
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    assertEquals(MaimemoDisplay("墨墨进度暂不可用", true), study.state.value.maimemo)
    study.retryProgress()
    runCurrent()
    assertNull(study.state.value.maimemo)
    assertTrue(study.state.value.ready)
    assertEquals(1, api.reads)
  }

  @Test fun completionSkipReopenAndProgressRefreshWithoutDuplicatingWrites() = runTest {
    val api = Api()
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    for (status in listOf("done", "scheduled", "skipped", "scheduled")) {
      val old = study.state.value.day!!.blocks.single()
      study.status(old, status)
      study.status(old, status)
      runCurrent()
      val state = study.state.value
      assertEquals(status, state.day!!.blocks.single().status)
      assertEquals(if (status == "done") 60 else 0, state.overview!!.subjects.single().weekDoneMinutes)
      val counts = when (status) { "done" -> "1/1"; "skipped" -> "0/0"; else -> "0/1" }
      assertEquals("28 考研 · 292 天 · 今日 $counts 块", state.overview!!.capsule)
    }
    assertEquals(listOf("done", "scheduled", "skipped", "scheduled").map { BlockWrite(status = it) }, api.changes)
    study.stage("sprint")
    runCurrent()
    study.increment(subject)
    study.increment(subject)
    runCurrent()
    assertEquals("sprint", study.state.value.overview!!.plan.stage)
    assertEquals(1, study.state.value.overview!!.subjects.single().completedUnits)
    assertEquals(7, api.reads)
  }

  @Test fun conflictKeepsDraftAnyEditRevokesForceAndOnlyExplicitRetryOverrides() = runTest {
    val api = object : Api() {
      override suspend fun createBlock(value: BlockWrite): BlockResponse {
        val result = super.createBlock(value)
        if (value.allowOverlap != true) throw error(409, overlap)
        return result
      }
    }
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    val draft = BlockDraft(monday, "s1", "复习")
    study.edit(draft)
    study.save()
    runCurrent()
    assertEquals(draft, study.state.value.draft)
    assertEquals("课程 · 2027-03-01 08:00 至 09:00", study.state.value.conflicts.single().description(zone))
    val moved = draft.copy(from = LocalTime.of(8, 30))
    study.edit(moved)
    study.forceOverlap()
    runCurrent()
    assertEquals(1, api.changes.size)
    study.save()
    runCurrent()
    study.forceOverlap()
    study.forceOverlap()
    runCurrent()
    assertEquals(listOf(draft.request(zone), moved.request(zone), moved.request(zone)!!.copy(allowOverlap = true)), api.changes)
    assertNull(study.state.value.draft)
  }

  @Test fun reopenOverlapCanMoveOrRetryButOther409CannotForce() = runTest {
    val api = object : Api() {
      override suspend fun patchBlock(id: String, value: BlockWrite): BlockResponse {
        changes.add(value)
        if (changes.size == 1) throw error(409, overlap)
        throw error(409, """{"error":"open study overview first"}""")
      }
    }
    api.current = block.copy(status = "skipped")
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    study.status(api.current, "scheduled")
    runCurrent()
    val draft = study.state.value.draft!!
    assertTrue(draft.reopen)
    study.edit(draft.copy(date = monday.plusDays(1)))
    study.save()
    runCurrent()
    study.forceOverlap()
    runCurrent()
    assertNotNull(study.state.value.message)
    assertTrue(study.state.value.conflicts.isEmpty())
    assertEquals(2, api.changes.size)
    assertEquals("2027-03-02", api.changes.last().date)
    assertEquals("scheduled", api.changes.last().status)
    assertNull(api.changes.last().allowOverlap)
  }

  @Test fun previewAlwaysBasedOnRealTodayCancelIsReadOnlyAndConfirmationIsSingleUse() = runTest {
    val api = Api()
    val study = Study(this, api)
    study.show(dates.copy(today = monday.plusDays(6), selected = monday.plusWeeks(2)))
    runCurrent()
    for (week in listOf(false, true)) {
      val request = GenerateRequest(if (week) "2027-03-01" else "2027-03-07", "2027-03-07", true)
      study.preview(week)
      runCurrent()
      assertEquals(60, study.state.value.preview!!.generatedMinutes)
      study.cancelPreview()
      study.confirm()
      runCurrent()
      assertEquals(listOf(request), api.requests)
      study.preview(week)
      study.preview(week)
      runCurrent()
      study.confirm()
      study.confirm()
      runCurrent()
      assertEquals(listOf(request, request, request.copy(dryRun = false)), api.requests)
      assertNull(study.state.value.preview)
      api.requests.clear()
    }
    assertEquals(3, api.reads)
  }

  @Test fun noConnectionAndOldServerAreSilentMissingRecordRefreshesOnly() = runTest {
    val demo = Study(this, null)
    demo.show(dates)
    demo.preview(true)
    assertEquals(StudyState(), demo.state.value)
    val api = object : Api() {
      var available = false
      override suspend fun studyOverview(date: String): StudyOverview {
        if (!available) throw error(404)
        return super.studyOverview(date)
      }
      override suspend fun deleteBlock(id: String): DeletedBlock = throw error(404, """{"error":"block not found"}""")
    }
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    assertEquals(StudyState(unsupported = true), study.state.value)
    api.available = true
    study.show(dates, refresh = true)
    runCurrent()
    study.delete(block)
    runCurrent()
    assertNotNull(study.state.value.message)
    assertTrue(study.state.value.ready)
    assertEquals(2, api.reads)
    val partial = Study(this, object : Api() {
      override suspend fun studyBlocks(startDate: String, endDate: String): StudyDay = throw error(404)
    })
    partial.show(dates.copy(selected = monday.plusDays(1)))
    runCurrent()
    assertEquals(StudyState(unsupported = true), partial.state.value)
    val missingRoute = Study(this, object : Api() {
      override suspend fun patchBlock(id: String, value: BlockWrite): BlockResponse =
        throw error(404, """{"error":"not found"}""")
    })
    missingRoute.show(dates)
    runCurrent()
    missingRoute.status(block, "done")
    runCurrent()
    assertEquals(StudyState(unsupported = true), missingRoute.state.value)
  }

  @Test fun lateDayAndDisconnectedResponsesDoNotReplaceCurrentData() = runTest {
    val api = object : Api() {
      override suspend fun studyBlocks(startDate: String, endDate: String): StudyDay {
        assertEquals(startDate, endDate)
        if (startDate == "2027-02-28") withContext(NonCancellable) { delay(100) }
        return StudyDay(listOf(block.copy(date = startDate)), emptyList())
      }
    }
    val study = Study(this, api)
    study.show(dates.copy(selected = monday.minusDays(1)))
    runCurrent()
    study.show(dates.copy(selected = monday.plusDays(1)))
    runCurrent()
    delay(150)
    assertEquals("2027-03-02", study.state.value.day!!.blocks.single().date)
    assertEquals("2027-03-01", study.state.value.overview!!.todayBlocks.single().date)
    study.show(dates.copy(selected = monday.minusDays(1)))
    runCurrent()
    assertNull(study.state.value.day)
    study.clear()
    study.show(dates)
    delay(150)
    assertEquals(StudyState(), study.state.value)
  }
}
