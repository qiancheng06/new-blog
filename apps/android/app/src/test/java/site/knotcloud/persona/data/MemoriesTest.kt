package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class MemoriesTest {
  private val proposal = MemoryProposal("p1", "pending", "style", "\"short\"")
  private val row = MemoryProfile("f1", "style", "\"short\"", 0, "active")

  private open inner class Api : MemoryApi {
    override suspend fun pendingMemories(offset: Int, limit: Int) = MemoryPage(listOf(proposal), 1, limit, offset)
    override suspend fun activeProfile(offset: Int, limit: Int) = MemoryPage(listOf(row), 1, limit, offset)
    override suspend fun reviewMemory(id: String, value: MemoryReview) =
      ReviewReceipt("audit", proposal.copy(status = if (value.decision == "accept") "accepted" else "rejected"))
    override suspend fun saveProfile(value: ProfileWrite) = ProfileReceipt("saved", row)
    override suspend fun pinProfile(value: ProfilePin) = ProfileReceipt("pinned", row.copy(pinned = if (value.pinned) 1 else 0))
  }

  @Test fun wirePathsDecodingAndMinimalWrites() = runBlocking {
    MockWebServer().use { server ->
      val session = Session(AppUpdatesTest.TestTokens().apply { base = "http://localhost:${server.port}/edge/" })
      val api = session.client().api
      fun enqueue(body: String) { server.enqueue(MockResponse().setBody(body)) }
      fun checkRequest(path: String, body: String? = null) {
        val request = server.takeRequest()
        assertEquals("/edge/api/mobile/v1/memory/$path", request.path)
        assertEquals("Bearer test-access", request.getHeader("Authorization"))
        assertEquals(if (body == null) "GET" else "POST", request.method)
        assertEquals(body.orEmpty(), request.body.readUtf8())
      }
      val item = """{"id":"p1","status":"pending","proposal_key":"style","proposed_value":"\"short\"",
        "confidence":0.625,"source_text":"fixture"}"""
      enqueue("""{"items":[$item],"total":31,"limit":20,"offset":0}""")
      val page = api.pendingMemories(0)
      checkRequest("proposals?status=pending&offset=0&limit=20")
      assertEquals(31, page.total)
      assertEquals("62.5%", page.items.single().percent)
      assertEquals("short", memoryText(page.items.single().proposedValue))
      assertEquals("fixture", page.items.single().sourceText)
      assertEquals("style", page.items.single().key)
      val profile = """{"id":"f1","key":"style","value":"[\"short\"]","pinned":1,"state":"active"}"""
      enqueue("""{"items":[$profile],"total":1,"limit":20,"offset":0}""")
      val active = api.activeProfile(0).items.single()
      checkRequest("profile?state=active&offset=0&limit=20")
      assertEquals(1, active.pinned)
      assertEquals("""["short"]""", memoryText(active.value))
      enqueue("""{"eventId":"e","profile":$profile,"proposal":{"id":"p1","status":"accepted"}}""")
      assertEquals(active, api.reviewMemory("p1", MemoryReview("accept")).profile)
      checkRequest("proposals/p1/review", """{"decision":"accept"}""")
      enqueue("""{"eventId":"e","profile":null,"proposal":{"id":"p2","status":"rejected"}}""")
      assertNull(api.reviewMemory("p2", MemoryReview("reject")).profile)
      checkRequest("proposals/p2/review", """{"decision":"reject"}""")
      enqueue("""{"eventId":"e","profile":$profile}""")
      api.saveProfile(ProfileWrite("style", "short"))
      checkRequest("profile", """{"key":"style","value":"short"}""")
      enqueue("""{"eventId":"e","profile":$profile}""")
      api.pinProfile(ProfilePin("style", true))
      checkRequest("profile/pin", """{"key":"style","pinned":true}""")
    }
  }

  @Test fun missingFieldsAreNotGuessed() {
    assertNull(proposal.percent)
    assertNull(proposal.copy(confidence = 1.1).percent)
    assertEquals("0%", proposal.copy(confidence = 0.0).percent)
    assertEquals("100%", proposal.copy(confidence = 1.0).percent)
    for (bad in listOf(null, "null", "", "unquoted", "\"  \"")) assertNull(memoryText(bad))
    assertEquals("false", memoryText("false"))
    assertEquals("0", memoryText("0"))
    assertEquals("\"quoted\"", memoryText(""""\"quoted\"""""))
    assertTrue(ProfileDraft("写作-偏好.1", "简短").validKey)
    assertFalse(ProfileDraft("-bad", "x").validKey)
    assertFalse(ProfileDraft("ok", "\"".repeat(8000)).validValue)
  }

  @Test fun totalsAndSecondPageErrorsAreIndependentOfFirstPageAndReviewRefreshesBothLists() = runTest {
    var fail = true
    var reviewed = false
    var reviews = 0
    val api = object : Api() {
      override suspend fun pendingMemories(offset: Int, limit: Int): MemoryPage<MemoryProposal> {
        if (offset > 0 && fail) throw httpError(404)
        val item = if (offset > 0 || reviewed) proposal.copy(id = "p2") else proposal
        return MemoryPage(listOf(item), if (reviewed) 1 else 2, 1, offset)
      }
      override suspend fun activeProfile(offset: Int, limit: Int) =
        MemoryPage(if (reviewed) listOf(row) else emptyList(), if (reviewed) 1 else 0, limit, offset)
      override suspend fun reviewMemory(id: String, value: MemoryReview): ReviewReceipt {
        assertEquals("accept", value.decision)
        reviews++
        reviewed = true
        return super.reviewMemory(id, value).copy(profile = row)
      }
    }
    val store = Memories(this, api)
    val state = store.state
    store.refresh()
    runCurrent()
    assertEquals(2, state.value.pending.total)
    assertEquals(1, state.value.pending.items.size)
    store.morePending()
    runCurrent()
    assertNotNull(state.value.pending.error)
    assertTrue(state.value.pending.visible)
    fail = false
    store.morePending()
    runCurrent()
    assertEquals(2, state.value.pending.items.size)
    store.review(proposal, true)
    store.review(proposal, false)
    runCurrent()
    assertEquals(1, reviews)
    assertEquals(1, state.value.pending.total)
    assertEquals("p2", state.value.pending.items.single().id)
    assertEquals(row, state.value.profile.items.single())
  }

  @Test fun savedProfileCanRetryOnlyPinEvenIfFirstPinResponseWasLost() = runTest {
    val writes = mutableListOf<String>()
    val api = object : Api() {
      override suspend fun saveProfile(value: ProfileWrite): ProfileReceipt {
        assertEquals(ProfileWrite("style", "short"), value)
        writes += "create"
        return super.saveProfile(value)
      }
      override suspend fun pinProfile(value: ProfilePin): ProfileReceipt {
        assertEquals(ProfilePin("style", true), value)
        writes += "pin"
        if (writes.size == 2) throw IOException()
        return super.pinProfile(value)
      }
    }
    val store = Memories(this, api)
    store.edit(ProfileDraft(" style ", " short ", pin = true))
    store.save()
    store.save()
    runCurrent()
    assertTrue(store.state.value.notice!!.contains("已保存"))
    assertNull(store.state.value.editor)
    store.save()
    store.toggle(store.state.value.profile.items.single())
    runCurrent()
    assertEquals(listOf("create", "pin", "pin"), writes)
  }

  @Test fun missingCollectionsAndRoutesHideOnlyTheirCapability() = runTest {
    var proposals = false
    var profile = false
    var single = true
    val api = object : Api() {
      override suspend fun pendingMemories(offset: Int, limit: Int) =
        if (proposals) super.pendingMemories(offset, limit) else throw httpError(404)
      override suspend fun activeProfile(offset: Int, limit: Int) =
        if (profile) super.activeProfile(offset, limit) else throw httpError(404)
      override suspend fun reviewMemory(id: String, value: MemoryReview): ReviewReceipt {
        if (!single) throw httpError(404)
        throw HttpException(Response.error<Unit>(404,
          """{"error":"memory proposal not found"}""".toResponseBody()))
      }
      override suspend fun pinProfile(value: ProfilePin): ProfileReceipt = throw httpError(404)
    }
    val store = Memories(this, api)
    val state = store.state
    store.refresh()
    runCurrent()
    assertFalse(state.value.visible)
    proposals = true
    store.refresh()
    runCurrent()
    assertTrue(state.value.visible)
    assertFalse(state.value.profile.visible)
    profile = true
    store.review(proposal, false)
    runCurrent()
    assertTrue(state.value.canReview)
    assertTrue(state.value.visible)
    single = false
    store.review(proposal, false)
    runCurrent()
    assertFalse(state.value.canReview)
    store.toggle(row)
    runCurrent()
    assertFalse(state.value.canPin)
    assertTrue(state.value.canAdd)
    assertTrue(state.value.profile.visible)
  }

  @Test fun unpairedOrClearedOwnersCannotLoadOrContinueOldWrites() = runTest {
    val demo = Memories(this, null)
    demo.refresh()
    assertEquals(MemoryState(), demo.state.value)
    assertFalse(demo.state.value.visible)
    var pins = 0
    val gate = CompletableDeferred<Unit>()
    val api = object : Api() {
      override suspend fun saveProfile(value: ProfileWrite): ProfileReceipt {
        withContext(NonCancellable) { gate.await() }
        return super.saveProfile(value)
      }
      override suspend fun pinProfile(value: ProfilePin): ProfileReceipt {
        pins++
        return super.pinProfile(value)
      }
    }
    val old = Memories(this, api)
    old.edit(ProfileDraft("style", "short", pin = true))
    old.save()
    runCurrent()
    old.clear()
    gate.complete(Unit)
    old.refresh()
    runCurrent()
    assertEquals(0, pins)
    assertEquals(MemoryState(), old.state.value)
  }

  @Test fun supersededReadCannotRestoreOldDataAndProfilePagingLeavesBadgeIntact() = runTest {
    val gate = CompletableDeferred<Unit>()
    var first = true
    val api = object : Api() {
      override suspend fun activeProfile(offset: Int, limit: Int): MemoryPage<MemoryProfile> {
        if (first) {
          first = false
          withContext(NonCancellable) { gate.await() }
          return MemoryPage(listOf(row.copy(id = "stale")), 1, 1, 0)
        }
        return MemoryPage(listOf(row.copy(id = "row$offset")), 2, 1, offset)
      }
    }
    val store = Memories(this, api)
    store.refresh()
    runCurrent()
    assertFalse(store.state.value.visible)
    store.refresh()
    runCurrent()
    store.moreProfile()
    runCurrent()
    gate.complete(Unit)
    runCurrent()
    assertEquals(listOf("row0", "row1"), store.state.value.profile.items.map { it.id })
    assertEquals(1, store.state.value.pending.total)
    assertFalse(store.state.value.profile.more)
  }
}
