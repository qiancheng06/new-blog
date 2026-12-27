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
  @Test fun weakWordAnalysisRequiresCompleteBatchCountsAndPreservesZero() {
    val data = createJson().decodeFromString<Diagnosis>(
      """{"status":"ok","batches":[{"vague":0,"forget":1},{"vague":0,"forget":3}]}""")
    assertEquals("各批次合计 · 模糊 0 词 · 忘记 4 词", data.weakSummary)
    assertNull(data.copy(batches = listOf(WordBatch(vague = 3))).weakSummary)
    assertNull(data.copy(batches = listOf(null)).weakSummary)
    assertNull(data.copy(batches = emptyList()).weakSummary)
  }

  private val zone = ZoneId.of("Asia/Shanghai")
  private val monday = LocalDate.parse("2027-03-01")
  private val dates = StudyDates(monday, monday, zone, zone)
  private val json = createJson()
  private val subject = StudySubject("s1", "math1", "数学一", "#4A6349", 900, false)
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

  @Test fun lexiconAcrossStudyResponsesAndTracks() {
    val breakdown = """{"highschool3500":{"lexiconTotal":3674,"todayTotal":3,"todayFinished":1,
      "todayKnown":2,"todayTrueNew":1,"cumulativeMastered":2},"kaoyanCore":{"lexiconTotal":2470,
      "todayTotal":2,"todayFinished":1,"todayKnown":0,"todayTrueNew":1,"cumulativeMastered":1},
      "extended":{"todayTotal":2,"todayFinished":1}}"""
    val today = """{"lexiconBreakdown":$breakdown,"tracks":[{"todayTotal":3,"completedWords":1,
      "knownCount":0,"trueNewCount":2,"cumulativeMastered":6,"lexiconTotal":800}]}"""
    val plan = json.decodeFromString<VocabPlan>("""{"todayPlan":$today}""").todayPlan!!
    val overviewBody = json.encodeToString(overview).dropLast(1) + ""","vocabPlan":$today}"""
    assertEquals(plan, json.decodeFromString<StudyOverview>(overviewBody).vocabPlan)
    val diagnosis = json.decodeFromString<Diagnosis>("""{"status":"ok","lexiconBreakdown":$breakdown}""")
    val stats = plan.lexiconBreakdown!!
    assertEquals(stats, diagnosis.lexiconBreakdown)
    assertEquals(LexiconStats(3674, 2, 3, 1, 2, 1), stats.highschool3500)
    assertEquals(0, stats.kaoyanCore!!.todayKnown)
    assertEquals(1, stats.extended!!.todayFinished)
    assertEquals(VocabTrack(todayTotal = 3, completedWords = 1, knownCount = 0, trueNewCount = 2,
      cumulativeMastered = 6, lexiconTotal = 800), plan.tracks!!.single())
    assertEquals("词表分轨：高中 2/3674（今日 3） · 考研核心 1/2470（今日 2） · 拓展 2", stats.line)
  }

  @Test fun lexiconLineUsesOnlyAvailableCounts() {
    val stats = json.decodeFromString<LexiconBreakdown>("""{"highschool3500":{"cumulativeMastered":0,
      "lexiconTotal":901,"todayTotal":0},"kaoyanCore":{"todayTotal":4,"lexiconTotal":null},
      "extended":{"todayTotal":0}}""")
    assertEquals("词表分轨：高中 0/901（今日 0） · 考研核心 今日 4 · 拓展 0", stats.line)
    assertEquals("词表分轨：高中 已掌握 5 · 考研核心 共 77",
      LexiconBreakdown(LexiconStats(cumulativeMastered = 5), LexiconStats(lexiconTotal = 77)).line)
    assertNull(json.decodeFromString<LexiconBreakdown>(
      """{"highschool3500":null,"kaoyanCore":{},"extended":{"todayFinished":1}}""").line)
  }

  @Test fun lexiconMissingOrNullOnOlderServers() {
    for (fields in listOf("", ""","lexiconBreakdown":null""")) {
      val today = """{"tracks":[{"todayTotal":null,"knownCount":null}]$fields}"""
      val plan = json.decodeFromString<VocabPlan>("""{"todayPlan":$today}""").todayPlan!!
      assertNull(plan.lexiconBreakdown)
      assertEquals(VocabTrack(), plan.tracks!!.single())
      val body = json.encodeToString(overview).dropLast(1) + ""","vocabPlan":$today}"""
      assertNull(json.decodeFromString<StudyOverview>(body).vocabPlan!!.lexiconBreakdown)
      assertNull(json.decodeFromString<Diagnosis>("""{"status":"ok"$fields}""").lexiconBreakdown)
    }
  }
  @Test fun vocabModesUseServerDecisionAndSeparateDisabled() {
    for ((mode, label) in mapOf("normal_dual_track" to "双轨推进", "sunday_review_only" to "周日纯复习",
      "avalanche_protect" to "雪崩保护", "goal_completed" to "今日已达标", "unconfigured" to "未配置")) {
      assertEquals(label, VocabToday(mode = mode).modeLabel())
    }
    val missing = VocabToday(mode = "unconfigured")
    assertEquals("已停用", missing.modeLabel(VocabConfig(enabled = false)))
    assertEquals("已停用", missing.copy(enabled = false).modeLabel())
    assertEquals("已停用", missing.copy(dataStatus = "disabled").modeLabel())
    assertEquals(listOf("自动完成", "进行中", "待开始", "已暂停"),
      listOf("auto_done", "in_progress", "pending", "paused_by_risk").map { VocabTrack(status = it).label })
  }

  @Test fun vocabWarningSelectsOneUsefulLine() {
    val fallback = "数据不完整，仅供参考"
    assertNull(VocabToday().warning)
    assertNull(VocabToday(degraded = false, partial = false, dataStatus = "ok").warning)
    assertEquals(fallback, VocabToday(degraded = true).warning)
    assertEquals(fallback, VocabToday(partial = true).warning)
    assertEquals(fallback, VocabToday(dataStatus = "partial").warning)
    val both = json.decodeFromString<VocabToday>("""{"partial":true,"degraded":true}""")
    assertEquals(fallback, both.warning)
    assertNull(both.copy(headline = fallback).advice)
    assertEquals("控速", both.copy(headline = "墨墨数据暂处于降级状态，请刷新确认；控速").advice)
    val risk = VocabRisk(title = " 复习\n积压 ", reasons = listOf("复习积压", "复习积压"), action = "暂停新词")
    assertEquals("复习 积压", VocabToday(riskBanner = risk).warning)
    assertEquals("复习 积压", both.copy(riskBanner = risk).warning)
    assertEquals("暂停新词", both.copy(riskBanner = risk.copy(title = " ")).warning)
    assertEquals("过量", both.copy(riskBanner = VocabRisk(reasons = listOf(null, "", "过量"))).warning)
    assertEquals(fallback, both.copy(riskBanner = VocabRisk()).warning)
  }

  @Test fun weekTargetOnlyFallsBackForMissingOrNull() {
    val week = json.encodeToString(overview.weekSummary)
    assertEquals(60, json.decodeFromString<StudyWeek>(week).targetMinutes)
    fun target(value: String) = json.decodeFromString<StudyWeek>(
      week.dropLast(1) + ""","activeTargetMinutes":$value}""").targetMinutes
    assertEquals(60, target("null"))
    assertEquals(900, target("900"))
    assertEquals(0, target("0"))
  }

  @Test fun maimemoCountsAreOptionalAndIndependentOfPlanCounts() {
    val old = json.decodeFromString<VocabToday>("""{"autoCompletion":{"finishedWords":7}}""").autoCompletion!!
    assertNull(old.maimemoTotalWords)
    assertNull(old.maimemoFinishedWords)
    val progress = json.decodeFromString<VocabToday>("""{"autoCompletion":{"finishedWords":7,
      "totalPlannedWords":30,"maimemoTotalWords":120,"maimemoFinishedWords":0}}""").autoCompletion!!
    assertEquals(120, progress.maimemoTotalWords)
    assertEquals(0, progress.maimemoFinishedWords)
    assertEquals(7, progress.finishedWords)
    assertEquals(30, progress.totalPlannedWords)
  }

  @Test fun vocabChangesAreStrictAndPartial() {
    val config = VocabConfig(true, "custom", 90)
    for (input in listOf("", "19", "201", "90", "1.5")) assertNull(config.change("custom", input))
    assertNull(config.change("1B", "90"))
    for (cap in listOf(20, 200)) {
      assertEquals("""{"trueNewDailyCap":$cap}""", json.encodeToString(config.change("custom", "$cap")!!))
    }
    assertEquals("""{"phase":"1A_screening_and_start"}""",
      json.encodeToString(config.change("1A_screening_and_start", "90")!!))
  }

  @Test fun vocabWireAndNullableProgress() = runBlocking {
    MockWebServer().use { server ->
      val api = Session(AppUpdatesTest.TestTokens().apply { base = "http://localhost:${server.port}/" }).client().api
      fun reply(body: String) { server.enqueue(MockResponse().setBody(body)) }
      fun check(route: String, body: String = "") {
        val request = server.takeRequest()
        assertEquals("Bearer test-access", request.getHeader("Authorization"))
        assertEquals("/api/mobile/v1/study/$route", request.path)
        assertEquals(if (body.isEmpty()) "GET" else "PUT", request.method)
        assertEquals(body, request.body.readUtf8())
      }
      reply("""{"config":{"phase":"custom","trueNewDailyCap":90,"examTrackNewTarget":42},
        "todayPlan":{"autoCompletion":{"percent":null,"trueNewCount":0},"tracks":[null],"riskBanner":null}}""")
      val result = api.vocabPlan()
      check("vocab-plan")
      assertNull(result.todayPlan!!.autoCompletion!!.percent)
      assertEquals(0, result.todayPlan.autoCompletion.trueNewCount)
      val change = result.config!!.change("1B_maintain_and_boost", "80")!!
      val body = """{"phase":"1B_maintain_and_boost","trueNewDailyCap":80}"""
      reply("""{"config":$body,"todayPlan":{"headline":"服务端回执","tracks":[{"status":"pending"}],
        "riskBanner":{"title":"注意","reasons":[null,"复习"]}}}""")
      val receipt = api.updateVocabPlan(change)
      check("vocab-plan", body)
      assertEquals("服务端回执", receipt.todayPlan!!.headline)
      assertEquals(80, receipt.config!!.trueNewDailyCap)
      assertEquals("复习", receipt.todayPlan.riskBanner!!.reasons!!.last())
      reply(json.encodeToString(overview).dropLast(1) + ""","vocabPlan":{"checkedInToday":true,"mode":"normal_dual_track"}}""")
      assertEquals(true, api.studyOverview().vocabPlan!!.checkedInToday)
      check("overview")
      reply("""{"subjectId":"s1","nodes":[{"id":"a","title":"模拟","autoTrackedBy":"maimemo",
        "autoProgress":{"percent":45},"children":[{"id":"c","parentId":"a","title":"章节",
        "autoTrackedBy":"maimemo","autoProgress":null}]},{"id":"b","title":"词汇双轨","autoTrackedBy":null}]}""")
      val nodes = api.outline("s1").roots
      check("outline?subjectId=s1")
      assertTrue(nodes.first().tracked)
      assertEquals(45, nodes.first().autoProgress!!.percent)
      assertTrue(nodes.first().chapters.single().tracked)
      assertNull(nodes.first().chapters.single().autoProgress)
      assertFalse(nodes.last().tracked)
      assertFalse(OutlineNode(autoTrackedBy = "other").tracked)
      reply("""{"config":null,"todayPlan":null}""")
      assertEquals(VocabPlan(), api.vocabPlan(1))
      check("vocab-plan?refresh=1")
    }
  }

  @Test fun missingVocabRouteDoesNotDisableStudy() = runTest {
    val study = Study(this, Api())
    study.show(dates)
    runCurrent()
    study.openDetails()
    runCurrent()
    assertTrue(study.state.value.ready)
    assertNull(study.state.value.vocabError)
    assertNull(study.state.value.vocab)
  }

  @Test fun vocabWriteFailureRereadsWithoutReplayingOrLosingStudy() = runTest {
    var attempts = 0
    var fetches = 0
    val api = object : Api() {
      override suspend fun vocabPlan(refresh: Int?): VocabPlan {
        fetches++
        return VocabPlan(VocabConfig(true, "custom", 90), VocabToday())
      }
      override suspend fun updateVocabPlan(change: VocabChange): VocabPlan {
        attempts++
        throw error(if (attempts == 1) 503 else 404)
      }
    }
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    study.openDetails()
    runCurrent()
    for (attempt in 1..2) {
      study.saveVocab(VocabChange(trueNewDailyCap = 80))
      runCurrent()
      assertEquals(attempt, attempts)
      assertEquals(attempt + 1, fetches)
      assertTrue(study.state.value.ready)
      assertNotNull(study.state.value.vocabError)
      assertEquals(90, study.state.value.vocab!!.config!!.trueNewDailyCap)
    }
  }

  @Test fun vocabReceiptAndDeviceReset() = runTest {
    val sample = VocabPlan(VocabConfig(true, "custom", 90), VocabToday(mode = "normal_dual_track"))
    val api = object : Api() {
      override suspend fun vocabPlan(refresh: Int?) = sample
      override suspend fun updateVocabPlan(change: VocabChange) = sample.copy(config = sample.config!!.copy(trueNewDailyCap = 83))
    }
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    study.openDetails()
    runCurrent()
    study.saveVocab(VocabChange(trueNewDailyCap = 83))
    runCurrent()
    assertEquals(83, study.state.value.vocab!!.config!!.trueNewDailyCap)
    study.readVocab()
    study.clear()
    runCurrent()
    assertEquals(StudyState(), study.state.value)
  }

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
      respond(json.encodeToString(overview))
      api.studyOverview()
      check("GET", "overview")
      respond("""{"subjectId":"s1","nodes":[]}""")
      api.outline("s1")
      check("GET", "outline?subjectId=s1")
      respond("{}", 201)
      api.addNode(NodeChange(subjectId = "s1", parentId = "m", title = "章节"))
      check("POST", "outline/nodes", """{"subjectId":"s1","parentId":"m","title":"章节"}""")
      respond("{}")
      api.patchNode("n", NodeChange(reviewDone = false))
      check("PATCH", "outline/nodes/n", """{"reviewDone":false}""")
      respond("{}")
      api.deleteNode("n")
      check("DELETE", "outline/nodes/n")
      respond("""{"status":"unconfigured"}""")
      api.diagnosis(1)
      check("GET", "maimemo/diagnosis?refresh=1")
      respond(progressBody)
      assertEquals(41, api.maimemo().progress!!.finished)
      check("GET", "maimemo")
      respond(progressBody)
      api.maimemo(1)
      check("GET", "maimemo?refresh=1")
      val saved = json.encodeToString(block.copy(status = "skipped"))
      val replacement = json.encodeToString(block.copy(id = "new"))
      val receipt = """{"block":$saved,"replacement":$replacement}"""
      respond(receipt)
      assertEquals("new", api.carryBlock("b", CarryRequest("reschedule", "2027-03-01")).replacement?.id)
      check("POST", "blocks/b/carryover", """{"action":"reschedule","targetDate":"2027-03-01"}""")
      for ((action, status) in listOf("complete" to "done", "dismiss" to "skipped")) {
        respond(json.encodeToString(BlockResponse(block.copy(status = status))))
        val result = api.carryBlock("b", CarryRequest(action))
        assertEquals(status, result.block.status)
        assertNull(result.replacement)
        check("POST", "blocks/b/carryover", """{"action":"$action"}""")
      }
      respond("""{"targetDate":"2027-03-01","rescheduledCount":1,"unplacedCount":1,
        "rescheduled":[$receipt],"unplaced":[{"id":"c","reason":"空档不足"}]}""")
      val partial = api.carryBatch(BatchRequest("2027-03-01", listOf("b", "c")))
      assertEquals("空档不足", partial.unplaced.single().reason)
      assertEquals("new", partial.rescheduled.single().replacement?.id)
      check("POST", "carryover/reschedule", """{"targetDate":"2027-03-01","blockIds":["b","c"]}""")
      respond("""{"plan":${json.encodeToString(overview.plan)},"ignored":null}""")
      api.patchPlan(StageChange("reinforcement"))
      check("PATCH", "plan", """{"stage":"reinforcement"}""")
      val custom = listOf(StudyStage("x", "复盘", "2027-01-01"))
      val updated = overview.plan.copy(stages = custom, stageId = "x", autoStage = true)
      respond("""{"plan":${json.encodeToString(updated)}}""")
      assertEquals(updated, api.patchPlan(StageChange(stages = custom, autoStage = true)).plan)
      check("PATCH", "plan", """{"stages":[{"id":"x","name":"复盘","startDate":"2027-01-01"}],"autoStage":true}""")
      respond("""{"plan":${json.encodeToString(updated)}}""")
      api.patchPlan(StageChange(stageId = "x"))
      check("PATCH", "plan", """{"stageId":"x"}""")
      respond("""{"subject":{"id":"s1","planId":"p","key":"math1","name":"数学一","color":"#4A6349",
        "weeklyTargetMinutes":900,"activationState":"active","archived":false}}""")
      assertEquals("active", api.patchSubject("s1", ActivationChange("active")).subject.activationState)
      check("PATCH", "subjects/s1", """{"activationState":"active"}""")
      respond("""{"blocks":[${json.encodeToString(block)}],"courses":[${json.encodeToString(course)}],"freeSlots":[]}""")
      assertEquals(course, api.studyBlocks("2027-03-01", "2027-03-01").courses.single())
      check("GET", "blocks?startDate=2027-03-01&endDate=2027-03-01")
      respond(json.encodeToString(BlockResponse(block)), 201)
      api.createBlock(BlockDraft(monday, "s1").request(zone)!!)
      check("POST", "blocks", """{"subjectId":"s1","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00"}""")
      respond(json.encodeToString(BlockResponse(block)))
      api.patchBlock("b", BlockWrite(status = "done"))
      check("PATCH", "blocks/b", """{"status":"done"}""")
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
    val early = BlockDraft(monday, "s1", from = LocalTime.of(2, 30), to = LocalTime.of(3, 30)).request(zone)
    assertEquals("2027-03-01", early?.date)
    assertEquals("2027-03-02T02:30:00+08:00", early?.startsAt)
    // The 02:30 slot of the March 13 study day falls in the March 14 DST gap.
    assertNull(BlockDraft(LocalDate.parse("2027-03-13"), "s1", from = LocalTime.of(2, 30)).request(ZoneId.of("America/New_York")))
  }

  private open inner class Api : StudyApi {
    override suspend fun vocabPlan(refresh: Int?): VocabPlan = throw error(404)
    override suspend fun updateVocabPlan(change: VocabChange): VocabPlan = throw error(404)
    override suspend fun diagnosis(refresh: Int?): Diagnosis = throw error(404)
    override suspend fun outline(subjectId: String): Outline = throw error(404)
    override suspend fun addNode(request: NodeChange): Unit = throw error(404)
    override suspend fun patchNode(id: String, request: NodeChange): Unit = throw error(404)
    override suspend fun deleteNode(id: String): Unit = throw error(404)
    val requests = mutableListOf<GenerateRequest>()
    val changes = mutableListOf<BlockWrite>()
    override suspend fun maimemo(refresh: Int?): MaimemoResponse = throw error(404)
    override suspend fun carryBlock(id: String, request: CarryRequest): CarryReceipt = throw error(404)
    override suspend fun carryBatch(request: BatchRequest): BatchReceipt = throw error(404)
    var reads = 0
    var current = block
    var plan = overview.plan
    var math = subject

    override suspend fun studyOverview(date: String?): StudyOverview {
      reads++
      return overview.copy(plan = plan, todayBlocks = listOf(current),
        subjects = listOf(math.copy(weekDoneMinutes = if (current.status == "done") 60 else 0)))
    }

    override suspend fun studyBlocks(startDate: String, endDate: String) = StudyDay(listOf(current), listOf(course))
    override suspend fun patchPlan(change: StageChange): PlanResponse {
      plan = plan.copy(stage = change.stage ?: plan.stage, stageId = change.stageId, stages = change.stages ?: plan.stages)
      return PlanResponse(plan)
    }
    override suspend fun patchSubject(id: String, change: ActivationChange): SubjectResponse {
      math = math.copy(activationState = change.activationState)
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

  private val pending = json.decodeFromString<BlockCarryover>("""{
    "windowDays":7,"unfinishedCount":2,"unfinishedMinutes":100,"bySubject":[],
    "blocks":[{"id":"a","date":"2027-02-28","subjectId":"s1","subjectName":"数学一","title":"极限",
      "durationMinutes":60,"dayOffset":1,"status":"scheduled","notes":null},
      {"id":"c","date":"2027-02-27","subjectName":"数学一","title":"积分","durationMinutes":40}]}""")

  @Test fun emptyOrLegacyOverviewHasNoCarryoverCard() {
    assertNull(overview.pending)
    assertNull(overview.copy(carryover = pending.copy(unfinishedCount = 0)).pending)
    assertNull(overview.copy(carryover = pending.copy(blocks = emptyList())).pending)
    assertNull(overview.copy(carryover = pending.copy(unfinishedMinutes = null)).pending)
    assertEquals("待弹性补学 · 2 项（100 分）", overview.copy(carryover = pending).pending?.summary)
  }

  @Test fun carryActionsSerializeAndRefreshBothLists() = runTest {
    for (action in CarryAction.entries) {
      val writes = mutableListOf<CarryRequest>()
      val api = object : Api() {
        override suspend fun studyOverview(date: String?) = super.studyOverview(date)
          .copy(carryover = pending.takeIf { writes.isEmpty() })
        override suspend fun carryBlock(id: String, request: CarryRequest): CarryReceipt {
          assertEquals("a", id)
          writes.add(request)
          current = block.copy(id = "updated")
          return CarryReceipt(block)
        }
      }
      val study = Study(this, api)
      study.show(dates)
      runCurrent()
      repeat(2) { study.carry(pending.blocks.first(), action) }
      study.refresh()
      runCurrent()
      assertEquals(CarryRequest(action.wire, if (action == CarryAction.Reschedule) "2027-03-01" else null), writes.single())
      assertEquals(2, api.reads)
      assertEquals("updated", study.state.value.day!!.blocks.single().id)
      assertNull(study.state.value.overview!!.pending)
      assertTrue(study.state.value.ready)
    }
  }

  @Test fun batchKeepsUnplacedReasonAndReloadsTodayOnce() = runTest {
    val api = object : Api() {
      override suspend fun studyOverview(date: String?) = super.studyOverview(date).copy(
        carryover = if (reads == 1) pending else BlockCarryover(1, 40, pending.blocks.drop(1)))
      override suspend fun carryBatch(request: BatchRequest): BatchReceipt {
        assertEquals(BatchRequest("2027-03-01", listOf("a", "c")), request)
        current = block.copy(id = "new")
        return BatchReceipt("2027-03-01", 1, 1, listOf(CarryReceipt(block, current)), listOf(Unplaced("c", "空档不足")))
      }
    }
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    study.carryAll()
    study.carry(pending.blocks.first(), CarryAction.Complete)
    runCurrent()
    assertEquals(2, api.reads)
    val state = study.state.value
    assertEquals("已顺延 1 项，未安排 1 项\n积分：空档不足", state.message)
    assertEquals("new", state.day!!.blocks.single().id)
    assertEquals(1, state.overview!!.pending!!.unfinishedCount)
  }

  @Test fun carryErrorsKeepMainPlanAndRefreshWithoutReplay() = runTest {
    for ((failure, expected) in listOf(
      error(404, """{"error":"not found"}""") to "暂不支持",
      error(409, overlap) to "冲突",
      error(409, """{"error":"目标日可用空档不足，请改选日期或手动调整时间"}""") to "空档不足",
      error(409, """{"error":"只能处理已过期且未完成的学习块"}""") to "重复操作",
      java.io.IOException() to "结果未知",
    )) {
      val api = object : Api() {
        override suspend fun studyOverview(date: String?) = super.studyOverview(date).copy(carryover = pending)
        override suspend fun carryBlock(id: String, request: CarryRequest): CarryReceipt = throw failure
      }
      val study = Study(this, api)
      study.show(dates)
      runCurrent()
      study.carry(pending.blocks.first(), CarryAction.Reschedule)
      runCurrent()
      assertTrue(study.state.value.message!!.contains(expected))
      assertTrue(study.state.value.ready)
      assertEquals(2, api.reads)
      study.carryAll()
      runCurrent()
      assertTrue(study.state.value.ready)
      assertTrue(study.state.value.message!!.contains("暂不支持"))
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

  @Test fun coldWordHintAndDedicatedProgressMergeInEitherOrder() = runTest {
    val cold = json.decodeFromString<StudyOverview>(json.encodeToString(overview).dropLast(1) +
      ""","maimemo":{"carryover":{"yesterdayDate":"2027-02-28","yesterdayRemaining":59,"recentRemainingTotal":64}}}""")
    assertNull(cold.pending)
    val gate = CompletableDeferred<Unit>()
    val api = object : Api() {
      var remaining = 0
      override suspend fun studyOverview(date: String?): StudyOverview {
        if (remaining > 0) gate.await()
        return cold
      }
      override suspend fun maimemo(refresh: Int?): MaimemoResponse {
        if (refresh == null) delay(10)
        return json.decodeFromString(progressBody.dropLast(1) + ""","carryover":{"yesterdayRemaining":$remaining}}""")
      }
    }
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    assertTrue(study.state.value.showMaimemo)
    assertNull(study.state.value.maimemo)
    assertEquals("昨日余 59 词可弹性补学", study.state.value.wordHint)
    delay(11)
    assertNull(study.state.value.wordHint)
    assertTrue(study.state.value.maimemo!!.text.contains("41/100"))
    api.remaining = 12
    study.refresh()
    runCurrent()
    gate.complete(Unit)
    runCurrent()
    assertEquals("昨日余 12 词可弹性补学", study.state.value.wordHint)
    api.remaining = 0
    study.retryProgress()
    runCurrent()
    assertNull(study.state.value.wordHint)
  }

  @Test fun retryWithoutWordFieldsDropsOldDedicatedHintAndSupersedesSlowRead() = runTest {
    val gate = CompletableDeferred<Unit>()
    val api = object : Api() {
      var calls = 0
      override suspend fun maimemo(refresh: Int?): MaimemoResponse {
        val progress = json.decodeFromString<MaimemoResponse>(progressBody)
        return when (++calls) {
          1 -> progress.copy(carryover = WordCarryover(59))
          2 -> withContext(NonCancellable) {
            gate.await()
            progress.copy(carryover = WordCarryover(25))
          }
          else -> progress
        }
      }
    }
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    assertEquals("昨日余 59 词可弹性补学", study.state.value.wordHint)
    repeat(2) { study.retryProgress(); runCurrent() }
    gate.complete(Unit)
    runCurrent()
    assertNull(study.state.value.wordHint)
    assertTrue(study.state.value.maimemo!!.text.contains("41/100"))
  }

  @Test fun rhythmUsesThreeAmBoundaryAndNeverAddsTimeBoxes() {
    val midnight = monday.atTime(2, 59).atZone(zone)
    val sunday = referenceRhythm(midnight.wordDay())
    assertEquals("周日纯复习 · 3 段共 95 分钟", sunday.first())
    assertEquals(4, sunday.size)
    assertTrue(sunday.last().startsWith("次日 00:30–00:40"))
    for (offset in 0L..5L) {
      val weekday = referenceRhythm(midnight.plusMinutes(1).plusDays(offset).wordDay())
      assertEquals("周一至周六 · 5 段共 185 分钟", weekday.first())
      assertEquals(sunday.drop(1), weekday.drop(3))
      assertTrue(weekday[3].endsWith("25 分"))
    }
    assertEquals(60, overview.plannedMinutes)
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
      assertEquals("${ok.display().text} · 过期缓存（可能非今日） 12-24 17:54", ok.copy(status = status, stale = true).display(zone).text)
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
    study.stage(StageChange("sprint"))
    runCurrent()
    study.activate(subject, "active")
    study.activate(subject, "active")
    runCurrent()
    assertEquals("sprint", study.state.value.overview!!.plan.stage)
    assertEquals("active", study.state.value.overview!!.subjects.single().activationState)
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
      override suspend fun studyOverview(date: String?): StudyOverview {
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

  @Test fun threeStepsAndMissingNodesStayIndependent() {
    val tree = json.decodeFromString<Outline>("""{"subjectId":"s1","nodes":[null,{},{
      "id":"a","title":"模块","lectureDone":true,"children":[null,{"id":"n","parentId":"a","title":"章",
      "lectureDone":false,"practiceDone":true,"reviewDone":true,"needsReview":true}]}]}""")
    val root = tree.roots.single()
    assertEquals(true, root.lectureDone)
    assertNull(root.reviewDone)
    val child = root.chapters.single()
    assertEquals(listOf(false, true, true, true),
      listOf(child.lectureDone, child.practiceDone, child.reviewDone, child.needsReview))
    assertTrue(json.decodeFromString<Outline>("""{"subjectId":"s1","nodes":null}""").roots.isEmpty())
  }

  @Test fun diagnosisDiscardsOnConflictAndOnlyReReadsOnce() = runTest {
    val calls = mutableListOf<Int?>()
    var invalidated = false
    val api = object : Api() {
      override suspend fun diagnosis(refresh: Int?): Diagnosis {
        if (calls.isNotEmpty()) assertTrue(invalidated)
        calls.add(refresh)
        throw error(409, """{"error":"configuration_changed"}""")
      }
    }
    assertEquals("error", api.fetchDiagnosis(true) { invalidated = true }?.status)
    assertEquals(listOf(1, null), calls)
    assertNull(Api().fetchDiagnosis(false) { fail() })
  }

  @Test fun diagnosisUnknownRatesStaleAndUnconfiguredAreNeverSafe() {
    val value = json.decodeFromString<Diagnosis>("""{"status":"ok","summary":{"total":0},
      "forecast":{"riskLevel":"safe","next3Days":[{"date":"2028-01-02"}]}}""")
    assertNull(value.summary?.knownRate)
    assertNull(value.summary?.trueNewCount)
    assertNull(value.forecast?.next3Days?.first()?.due)
    assertEquals(0, value.summary?.total)
    assertEquals("安全", value.risk)
    assertEquals("控速警戒", value.copy(partial = true).risk)
    assertEquals("雪崩红线", value.copy(forecast = Forecast("avalanche_risk")).risk)
    assertNull(value.copy(stale = true).risk)
    for (status in listOf("error", "unauthorized", "rate_limited", "unconfigured", "stale")) {
      assertNull(value.copy(status = status).risk)
      assertNotNull(value.copy(status = status).notice)
    }
    assertTrue(json.decodeFromString<Diagnosis>("""{"configured":false,"status":"unconfigured"}""").unconfigured)
  }

  @Test fun serverDateOverridesClockAndSelectionWhileWeekTracksShanghaiCutoff() = runTest {
    val boundary = LocalDate.parse("2029-01-01").atTime(3, 0).atZone(zone)
    assertEquals("2028-12-31", boundary.minusNanos(1).wordDay().toString())
    assertEquals("2029-01-01", boundary.wordDay().toString())
    val api = object : Api() {
      override suspend fun studyOverview(date: String?): StudyOverview {
        assertNull(date)
        return super.studyOverview(date).copy(currentStudyDate = "2028-12-31", dayCutoffHour = 3,
          subjects = listOf(subject.copy(activationState = "planned"),
            subject.copy(id = "english", activationState = "active")))
      }
    }
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    val state = study.state.value
    assertEquals("english", state.focus?.id)
    assertEquals(monday, state.current?.selected)
    assertEquals("2028-12-25", state.current?.preview(true)?.startDate)
    assertEquals("2028-12-31", state.current?.preview(true)?.endDate)
    assertEquals(monday, dates.resolved(overview).today)
    study.show(dates)
    runCurrent()
    assertEquals(1, api.reads)
  }

  @Test fun diagnosis409ThenUnconfiguredClearsVisibleSnapshotAndDoesNotLoop() = runTest {
    var calls = 0
    val api = object : Api() {
      override suspend fun diagnosis(refresh: Int?): Diagnosis = when (++calls) {
        1 -> Diagnosis("ok", summary = WordSummary(total = 45))
        2 -> throw error(409, """{"error":"configuration_changed"}""")
        else -> { delay(10); Diagnosis("unconfigured", configured = false) }
      }
    }
    val study = Study(this, api)
    study.show(dates)
    runCurrent()
    study.openDetails()
    study.openDetails()
    runCurrent()
    assertEquals(45, study.state.value.diagnosis?.summary?.total)
    study.diagnose(true)
    runCurrent()
    assertNull(study.state.value.diagnosis)
    delay(11)
    assertTrue(study.state.value.diagnosis!!.unconfigured)
    assertEquals(3, calls)
    study.clear()
    assertEquals(StudyState(), study.state.value)
  }

  @Test fun oldServerEarlyMorningUsesPreviousStudyDateAndRefreshesAtThree() = runTest {
    val calls = mutableListOf<String?>()
    val study = Study(this, object : Api() {
      override suspend fun studyOverview(date: String?): StudyOverview {
        calls.add(date)
        return super.studyOverview(date)
      }
    })
    val early = dates.copy(today = monday.minusDays(1))
    study.show(early)
    runCurrent()
    assertEquals(monday.minusWeeks(1), study.state.value.current?.monday)
    study.show(dates)
    runCurrent()
    assertEquals(monday, study.state.value.current?.monday)
    assertEquals(listOf(null, "2027-02-28", null), calls)
  }
}
