package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test

class ProjectOrcaTest {
  private val receipt = """{"action":"request_sync","targetName":"Team","targetType":"group",
    "createdAt":"2026-12-26T08:00:00Z","payload":{},"status":"succeeded","resultSummary":"完成"}"""
  private val overview = """{"binding":{"targetType":"group","targetName":"Team","botNames":["A"]},
    "orcaStatus":{"connected":true,"status":"fresh","lastSyncAt":"2026-12-26T08:00:00Z"},
    "availableGroups":[{"name":"Team","botNames":["A","B"]}],"availableBots":[{"name":"A"},{"name":"B"}],
    "matchedItems":[{"number":7,"botName":"A","title":"核对","status":"needs_you","askQuestion":"继续吗？",
    "askOptions":["是","否"],"updatedAt":"2026-12-26T07:59:00Z"}],
    "recentCommands":[$receipt,${receipt.replace("Team", "Other")}]}"""
  private val unbound = """{"binding":null,"orcaStatus":{"connected":false,"status":"unsynced"},
    "matchedItems":[],"recentCommands":[$receipt]}"""

  private fun MockWebServer.api() = Session(AppUpdatesTest.TestTokens().apply {
    base = "http://localhost:$port/"
  }).client().api

  private fun MockWebServer.reply(body: String, code: Int = 200) {
    enqueue(MockResponse().setResponseCode(code).setBody(body))
  }

  private suspend fun ProjectOrca.ready() = withTimeout(5000) { state.first { !it.busy } }

  @Test fun pairedRequestsMatchBridgeContractAndReadBackAfterEachSubmission() = runBlocking {
    MockWebServer().use { server ->
      val bridge = ProjectOrca(this, server.api())
      fun checkRequest(body: String = "") {
        val request = server.takeRequest()
        val path = "/api/mobile/v1/projects/p/orca"
        assertEquals(if (body.isEmpty()) path else "$path/commands", request.path)
        assertEquals(if (body.isEmpty()) "GET" else "POST", request.method)
        assertEquals("Bearer test-access", request.getHeader("Authorization"))
        assertEquals(body, request.body.readUtf8())
      }
      server.reply(overview)
      bridge.select("p")
      val view = bridge.ready().overview!!
      checkRequest()
      assertEquals("Team", view.binding?.targetName)
      assertEquals("fresh", view.orcaStatus.status)
      assertEquals(listOf("A"), view.members)
      assertEquals("已投递", view.receipts.single().label)
      val task = view.matchedItems.single()
      assertEquals("继续吗？", task.askQuestion)
      assertEquals(listOf("是", "否"), task.askOptions)
      suspend fun submit(request: OrcaRequest, body: String) {
        server.reply(overview)
        server.reply("""{"eventId":"e","command":${receipt.replace("succeeded", "pending")}}""", 201)
        server.reply(overview)
        val before = bridge.ready().overview
        repeat(2) { bridge.submit("p", before!!, request) }
        val after = bridge.ready()
        assertEquals("已入队", after.message)
        assertTrue(after.overview!!.matchedItems.single().answerable)
        checkRequest()
        checkRequest(body)
        checkRequest()
      }
      submit(OrcaRequest.answer(task, "是"), """{"action":"answer_needs_you","payload":{"itemNumber":7,"answerText":"是"}}""")
      submit(OrcaRequest.dispatch("核对", "说明", "A"), """{"action":"dispatch_task","payload":{"subject":"核对","body":"说明","botName":"A"}}""")
      submit(OrcaRequest.dispatch("核对", "说明", null), """{"action":"dispatch_task","payload":{"subject":"核对","body":"说明"}}""")
      submit(OrcaRequest.sync(), """{"action":"request_sync","payload":{}}""")
      assertEquals(13, server.requestCount)
    }
  }

  @Test fun changedQuestionOrBindingStopsPostAndOldServiceLeavesTimelineAvailable() = runBlocking {
    MockWebServer().use { server ->
      val projects = Projects(this, server.api())
      val bridge = projects.bridge
      server.reply(overview)
      bridge.select("p")
      val old = bridge.ready().overview!!
      val task = old.matchedItems.single()
      server.reply(overview.replace("继续吗", "暂停吗"))
      bridge.submit("p", old, OrcaRequest.answer(task, "是"))
      assertTrue(bridge.ready().message!!.contains("未发送"))
      server.reply(overview.replace("Team", "New"))
      bridge.submit("p", bridge.state.value.overview!!, OrcaRequest.dispatch("a", "b", null))
      assertEquals("New", bridge.ready().overview!!.binding?.targetName)
      server.reply(unbound)
      bridge.submit("p", bridge.state.value.overview!!, OrcaRequest.sync())
      assertNull(bridge.ready().overview!!.binding)
      assertTrue(bridge.state.value.overview!!.receipts.isEmpty())
      assertEquals(4, server.requestCount)
      server.dispatcher = object : okhttp3.mockwebserver.Dispatcher() {
        override fun dispatch(request: okhttp3.mockwebserver.RecordedRequest) =
          if (request.path!!.endsWith("/orca")) MockResponse().setResponseCode(404)
          else MockResponse().setBody("""{"items":[{"id":"e","summary":"保留"}],"total":1}""")
      }
      projects.select("other")
      withTimeout(5000) { projects.state.first { !it.busy } }
      assertEquals("保留", projects.state.value.timeline?.items?.single()?.summary)
      assertNull(bridge.ready().overview)
      assertEquals("暂无 Orca 服务", bridge.state.value.message)
    }
  }
}
