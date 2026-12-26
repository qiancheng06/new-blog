package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test
import site.knotcloud.persona.useRail

class AdaptiveTest {
  @Test fun breakpointUsesFullAvailableWidth() {
    assertFalse(useRail(599.9f))
    assertTrue(useRail(600f))
    assertTrue(useRail(900f))
  }

  @Test fun companionStudyLabelsSurvivePostAndSync() {
    val refs = """[{"tier":"study","id":"maimemo-diagnosis","label":"墨墨背词诊断"},
      {"tier":"study","id":"maimemo-diagnosis","label":"重复"},
      {"tier":"study","id":"study-plan","label":"28 考研进度"}]"""
    val post = createJson().decodeFromString<ChatResponse>("""{"injectedMemories":$refs}""")
    val turn = createJson().decodeFromString<ChatTurn>("""{"createdAt":"2028-02-01T00:00:00Z",
      "status":"succeeded","userText":"复习","injectedMemories":$refs}""")
    assertEquals(post.injectedMemories, turn.injectedMemories)
    assertEquals(listOf("考研 · 墨墨背词诊断", "考研 · 28 考研进度"), post.injectedMemories.map { it.displayLabel })
  }

  @Test fun projectUserWritesNeverSpecifyAuthorAndRevertSendsEmptyObject() = runBlocking {
    MockWebServer().use { server ->
      val api = Session(AppUpdatesTest.TestTokens().apply { base = "http://localhost:${server.port}/" }).client().api
      val entry = """{"id":"e","summary":"检查","authorType":"bot","authorName":"测试"}"""
      val project = """{"id":"p","name":"计划","stage":"联调","progressPercent":0,"latestProgress":$entry}"""
      fun respond(body: String) { server.enqueue(MockResponse().setBody(body)) }
      fun check(path: String, body: String = "") {
        val request = server.takeRequest()
        assertEquals("/api/mobile/v1/projects$path", request.path)
        assertEquals("Bearer test-access", request.getHeader("Authorization"))
        assertEquals(body, request.body.readUtf8())
      }
      respond("""{"items":[$project,{"id":"p2","name":"旧服务"}],"total":2}""")
      val items = api.projects(0).items
      check("?offset=0&limit=50")
      assertEquals(0, items.first().progressPercent)
      assertEquals("Bot · 测试", items.first().latestProgress?.badge)
      assertNull(items.last().progressPercent)
      respond("""{"total":1,"items":[$entry]}""")
      assertEquals(items.first().latestProgress, api.timeline("p", 0).items.single())
      check("/p/progress?offset=0")
      respond("""{"project":$project}""")
      api.append("p", ProgressChange("通过", progressPercent = 90))
      check("/p/progress", """{"summary":"通过","progressPercent":90}""")
      respond("""{"project":$project}""")
      api.revert("p", "e")
      check("/p/progress/e/revert", "{}")
    }
  }

  @Test fun projectReadCannotRestoreDisconnectedState() = runTest {
    val api = object : ProjectApi {
      override suspend fun orca(id: String): OrcaOverview = error("unexpected")
      override suspend fun command(id: String, request: OrcaRequest): OrcaReceipt = error("unexpected")
      override suspend fun projects(offset: Int, limit: Int): ProjectPage = withContext(NonCancellable) {
        delay(10)
        ProjectPage(listOf(Project("p", "旧项目")), 1)
      }
      override suspend fun timeline(id: String, offset: Int): ProgressPage = error("unexpected")
      override suspend fun append(id: String, change: ProgressChange): ProgressReceipt = error("unexpected")
      override suspend fun revert(id: String, entry: String, body: kotlinx.serialization.json.JsonObject): ProgressReceipt =
        error("unexpected")
    }
    val projects = Projects(this, api)
    projects.list()
    yield()
    projects.clear()
    delay(20)
    projects.list()
    assertEquals(ProjectsState(), projects.state.value)
  }
}
