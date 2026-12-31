package site.knotcloud.persona.data

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test
import retrofit2.HttpException
import site.knotcloud.persona.reminders.*
import java.time.Instant

class ReminderTest {
  private val key = "calendar:a/b:2026-12-27T10:00:00+08:00"
  private val now = Instant.parse("2026-12-27T01:00:00Z")
  private val item = ReminderItem(key, "$key@$now", "合成提醒", now.toString(), "/calendar")
  private val later = item.copy(deliveryKey = "$key@later", effectiveFireAt = now.plusSeconds(900).toString())
  private val json = createJson()

  @Test fun projectionAndActionsUsePairedDeviceAndSingleEncoding() = runBlocking {
    MockWebServer().use { server ->
      val tokens = AppUpdatesTest.TestTokens().apply { base = "http://localhost:${server.port}/prefix/" }
      val api = Session(tokens).client().api
      fun reply(body: String, status: Int = 200) { server.enqueue(MockResponse().setResponseCode(status).setBody(body)) }
      reply("{}", 401)
      reply(json.encodeToString(TokenResponse("a", "updated", "", "rotated", "")))
      reply(json.encodeToString(ReminderProjection(listOf(item), listOf(later), false)))
      assertEquals(item, api.projectionOrLegacy()!!.due.single())
      assertEquals("Bearer test-access", server.takeRequest().getHeader("Authorization"))
      assertEquals("/prefix/api/mobile/v1/token/refresh", server.takeRequest().path)
      val request = server.takeRequest()
      assertEquals("/prefix/api/mobile/v1/reminders?windowHours=48", request.path)
      assertEquals("Bearer updated", request.getHeader("Authorization"))
      for (action in listOf("dismiss", "snooze")) {
        reply(json.encodeToString(ActionReceipt(true, ActionState(key))))
        api.act(key, action)
        val post = server.takeRequest()
        assertEquals("POST", post.method)
        assertEquals("Bearer updated", post.getHeader("Authorization"))
        assertEquals("/prefix/api/mobile/v1/reminders/calendar%3Aa%2Fb%3A2026-12-27T10%3A00%3A00%2B08%3A00/action", post.path)
        assertEquals(if (action == "dismiss") """{"action":"dismiss"}""" else """{"action":"snooze","snoozeMinutes":15}""", post.body.readUtf8())
      }
      reply("""{"ok":true,"preferences":{"enabled":false},"muted":false,"mutedUntil":null}""")
      assertFalse(api.reminderPreferences(buildJsonObject { put("enabled", false); put("mutedUntil", JsonNull) }).preferences.enabled)
      val put = server.takeRequest()
      assertEquals("PUT", put.method)
      assertEquals("/prefix/api/mobile/v1/reminders/preferences", put.path)
      assertEquals("""{"enabled":false,"mutedUntil":null}""", put.body.readUtf8())
    }
  }

  @Test fun only404EnablesCalendarFallback() = runBlocking {
    MockWebServer().use { server ->
      val api = Session(AppUpdatesTest.TestTokens().apply { base = "http://localhost:${server.port}/" }).client().api
      server.enqueue(MockResponse().setResponseCode(404))
      val legacy = ReminderCache("a", listOf(item)).project(api.projectionOrLegacy())
      assertTrue(legacy.legacy)
      assertTrue(legacy.items.isEmpty())
      server.enqueue(MockResponse().setResponseCode(503))
      assertEquals(503, (runCatching { api.projectionOrLegacy() }.exceptionOrNull() as HttpException).code())
      val scheduled = CalendarEvent("1","title","","",false, Schedule("timed", startsAt = now.toString()),
        Reminder("before", 15), version = 1, createdAt = "", updatedAt = "")
      assertEquals(now.minusSeconds(900).toEpochMilli(), scheduled.legacyReminder()!!.at())
      assertNull(scheduled.copy(completed = true).legacyReminder())
      assertFalse(legacy.project(ReminderProjection(emptyList(), emptyList(), false)).legacy)
    }
  }

  @Test fun rebootDedupMuteRescheduleAndWithdrawal() {
    val cache = ReminderCache("dev@server", listOf(item, later, later))
    val restored = json.decodeFromString<ReminderCache>(json.encodeToString(cache))
    val time = now.toEpochMilli()
    assertEquals(listOf(later), restored.pending(time, boot = true))
    assertEquals(listOf(later), restored.record(item.deliveryKey).pending(time, boot = false))
    assertEquals(listOf(later), restored.copy(mutedUntil = now.plusSeconds(10).toString()).pending(time, false))
    assertTrue(restored.copy(enabled = false).pending(time, false).isEmpty())
    assertTrue(restored.project(ReminderProjection(emptyList(), emptyList(), false)).pending(time, false).isEmpty())
    assertEquals(later.deliveryKey, restored.acknowledge(item,
      ActionState(key, later.deliveryKey, later.effectiveFireAt), snooze = true).items.single().deliveryKey)
    assertNotEquals(ReminderScheduler.id(cache, item), ReminderScheduler.id(cache.copy(owner = "dev@other"), item))
    assertNull(destination("//outside.test"))
    assertEquals("today", destination("/"))
    assertEquals(listOf("calendar","todos","study","projects"),
      listOf("/calendar","/plan?tab=actions","/study","/plan?tab=projects").map(::destination))
    val full = (0..256).fold(restored) { state, i -> state.record("$i").record("$i") }
    assertEquals(256, full.delivered.size)
    assertFalse("0" in full.delivered)
  }
}
