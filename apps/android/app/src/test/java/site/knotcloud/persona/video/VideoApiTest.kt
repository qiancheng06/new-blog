package site.knotcloud.persona.video

import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.*
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.Assert.*
import org.junit.Test
import retrofit2.HttpException
import site.knotcloud.persona.data.AppUpdatesTest
import site.knotcloud.persona.data.Session

class VideoApiTest {
  private val path = "/persona-api/api/mobile/v1/life/videos"
  private val id = "7026f4c9-9a11-4b72-9193-f680d32f52f9"
  private val url = "https://www.bilibili.com/video/BV1Ab4xyZ789?p=3"
  private val draft = VideoDraft("bilibili", url, "示例课程", "study", null)
  private val payload = """{"platform":"bilibili","url":"$url","title":"示例课程","purpose":"study","remindAt":null}"""
  private fun item(revision: Int, title: String, at: String?) = """
    {"id":"$id","videoKey":"bilibili:BV1Ab4xyZ789:p3","status":"pending","revision":$revision,
     "platform":"bilibili","url":"$url","title":"$title","purpose":"study",
     "remindAt":${JsonPrimitive(at)},"completedAt":null}
  """

  private fun MockWebServer.api() = Session(AppUpdatesTest.TestTokens().apply {
    base = "http://localhost:$port/persona-api/"
  }).client().api

  private fun MockWebServer.reply(code: Int, body: String) {
    enqueue(MockResponse().setResponseCode(code).setBody(body))
  }

  private fun MockWebServer.expect(method: String, expected: String? = null) {
    val request = takeRequest()
    assertEquals(method, request.method)
    if (method != "GET") assertEquals("Video writes must start on a fresh connection", 0, request.sequenceNumber)
    assertEquals(if (method == "PATCH") "$path/$id" else path, request.path)
    assertEquals("Bearer test-access", request.getHeader("Authorization"))
    val body = request.body.readUtf8()
    if (expected == null) assertEquals("", body)
    else assertEquals(Json.parseToJsonElement(expected), Json.parseToJsonElement(body))
  }

  @Test fun explicitNoReminderAndDuplicateShareRoundTripUnderPairedPrefix() = runBlocking {
    MockWebServer().use { server ->
      val api = server.api()
      val item = item(1, "示例课程", null)
      server.reply(200, """{"items":[]}""")
      assertTrue(api.videos().items.isEmpty())
      server.expect("GET")
      server.reply(201, """{"item":$item,"created":true}""")
      val saved = api.saveVideo(draft)
      assertTrue(saved.created)
      assertEquals(id, saved.item.id)
      assertEquals(url, saved.item.verifiedLink()?.url)
      assertNull(saved.item.remindAt)
      server.expect("POST", payload)
      server.reply(200, """{"item":$item,"created":false}""")
      val duplicate = api.saveVideo(draft)
      assertFalse(duplicate.created)
      assertEquals(saved.item, duplicate.item)
      server.expect("POST", payload)
      server.reply(200, """{"items":[$item]}""")
      assertEquals(saved.item, api.videos().items.single())
      server.expect("GET")
      assertEquals(4, server.requestCount)
    }
  }

  @Test fun lostPatchResponseReadsBackCommittedRevisionWithoutReplaying() = runBlocking {
    MockWebServer().use { server ->
      var syncs = 0
      val videos = Videos(this, server.api()) { syncs++ }
      server.reply(200, """{"items":[${item(1, "示例课程", null)}]}""")
      videos.open(requireNotNull(parseVideoLink(url)))
      withTimeout(5000) { videos.state.first { !it.busy } }
      server.expect("GET")
      val at = "2027-01-02T11:00:00Z"
      server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST))
      server.reply(200, """{"items":[${item(2, "示例课程", at)}]}""")
      videos.postpone(java.time.Instant.parse("2027-01-02T10:45:00Z"))
      val state = withTimeout(5000) { videos.state.first { !it.busy } }
      assertEquals(2, state.editing?.revision)
      assertEquals(at, state.draft?.remindAt)
      server.expect("PATCH", """{"revision":1,"remindAt":"$at"}""")
      server.expect("GET")
      assertEquals(1, syncs)
      assertEquals(3, server.requestCount)
    }
  }

  @Test fun patchDistinguishesOmissionFromClearingAndDoesNotReplayConflict() = runBlocking {
    MockWebServer().use { server ->
      val api = server.api()
      val at = "2027-01-02T11:00:00.000Z"
      server.reply(200, """{"items":[${item(1, "示例课程", at)}]}""")
      val original = api.videos().items.single()
      server.expect("GET")
      server.reply(200, """{"item":${item(2, "课程三", at)}}""")
      val rename = original.patch(original.draft().copy(title = "课程三"))
      val renamed = api.updateVideo(id, rename).item
      assertEquals(at, renamed.remindAt)
      assertEquals(2, renamed.revision)
      server.expect("PATCH", """{"revision":1,"title":"课程三"}""")

      server.reply(409, """{"error":"revision_conflict"}""")
      val stale = original.patch(original.draft().copy(remindAt = null))
      val failure = runCatching { api.updateVideo(id, stale) }.exceptionOrNull()
      assertEquals(409, (failure as HttpException).code())
      server.expect("PATCH", """{"revision":1,"remindAt":null}""")
      assertEquals(3, server.requestCount)

      server.reply(200, """{"item":${item(3, "课程三", null)}}""")
      val clear = renamed.patch(renamed.draft().copy(remindAt = null))
      assertNull(api.updateVideo(id, clear).item.remindAt)
      server.expect("PATCH", """{"revision":2,"remindAt":null}""")
    }
  }

  @Test fun expiredPairingStopsAfterRejectedRefreshWithoutRepeatingShare() = runBlocking {
    MockWebServer().use { server ->
      val api = server.api()
      repeat(2) { server.reply(401, """{"error":"unauthorized"}""") }
      val failure = runCatching { api.saveVideo(draft) }.exceptionOrNull()
      assertEquals(401, (failure as HttpException).code())
      server.expect("POST", payload)
      val refresh = server.takeRequest()
      assertEquals("POST", refresh.method)
      assertEquals("/persona-api/api/mobile/v1/token/refresh", refresh.path)
      assertNull(refresh.getHeader("Authorization"))
      val body = Json.parseToJsonElement(refresh.body.readUtf8()).jsonObject
      assertEquals("test-refresh", body.getValue("refreshToken").jsonPrimitive.content)
      assertEquals(2, server.requestCount)
    }
  }
}
