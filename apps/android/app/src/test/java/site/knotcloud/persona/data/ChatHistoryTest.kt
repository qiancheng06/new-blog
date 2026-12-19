package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException

class ChatHistoryTest {
  @get:Rule val folder = TemporaryFolder()
  private val file get() = File(folder.root, "chat.json")
  private val owner = "a@https://fixture.invalid/edge/"
  private val web = ChatOrigin("web", label = "Workspace")
  private val mine = ChatOrigin("mobile", "a", "Android")
  private val pending = ChatAction("card", kind = "todo", draft = ActionDraft(title = "test"),
    canConfirm = true, canDismiss = true, expiresAt = "2027-01-02T00:00:00Z")
  private fun turn(seq: Long, id: String = "job$seq") = ChatTurn(
    jobId = id, sourceEventId = "event$id", syncSeq = seq, createdAt = "2027-01-01T00:00:00Z",
    status = "succeeded", origin = web, userText = "test", replyText = "reply",
  )
  private fun first(vararg turns: ChatTurn, latest: Long = turns.maxOfOrNull { it.syncSeq!! } ?: 0L, before: String? = null) =
    ChatPage(turns.toList(), latest, before != null, before)
  private fun delta(latest: Long, vararg turns: ChatTurn, more: Boolean = false) =
    ChatPage(turns.toList(), latest, hasMoreAfter = more, nextAfterSeq = if (more) turns.last().syncSeq else latest)

  private class Client : ChatApi {
    val reads = mutableListOf<Pair<Long?, String?>>()
    var page: suspend () -> ChatPage = { error("unexpected read") }
    var post: suspend (ChatRequest) -> ChatResponse = { error("unexpected post") }
    var confirmation = Confirmation("audit", "todo", "target", false)
    override suspend fun syncChat(afterSeq: Long?, before: String?, conversationId: String?): ChatPage {
      reads += afterSeq to before
      return page()
    }
    override suspend fun chat(value: ChatRequest) = post(value)
    override suspend fun confirm(actionId: String, value: ConfirmRequest) = confirmation
    override suspend fun dismiss(actionId: String, value: ConfirmRequest) =
      Dismissal("audit", actionId, "dismissed", "2027-01-01T00:01:00Z", false)
  }

  private val client = Client()
  private fun CoroutineScope.history() = ChatHistory(this, "a", owner, client, file)
  private suspend fun CoroutineScope.idle() {
    withTimeout(5000) { this@idle.coroutineContext.job.children.filter { it != coroutineContext.job }.toList().joinAll() }
  }
  private val ChatHistory.saved get() = state.value.snapshot

  @Test fun memoryOutcomesFollowFirstReceiptAndSurviveSyncRestartAndLegacyProjection() = runBlocking {
    val card = pending.copy(kind = "memoryProposal", draft = ActionDraft(key = "style", proposedValue = "short"))
    for ((request, actual) in listOf(true to null, false to true, true to true, false to false)) {
      val chat = history()
      val old = turn(1).copy(origin = mine, actions = listOf(card))
      client.page = { first(old, before = "cursor") }
      chat.refresh()
      idle()
      chat.setArchived(true)
      chat.resolve(card, true, request) { fail() }
      idle()
      assertTrue(chat.cards.state.value.isEmpty())
      chat.setArchived(false)
      val flag = actual?.let { ""","directApply":$it""" }.orEmpty()
      client.confirmation = createJson().decodeFromString(
        """{"kind":"memoryProposal","eventId":"e","targetId":"target","duplicate":${request != actual}$flag}""")
      client.page = { throw IOException() }
      chat.resolve(card, true, request)
      idle()
      val expected = if (actual == true) "已直接记住" else "已提交待审"
      assertEquals(expected, chat.saved.turns.single().actions.single().memoryOutcome)
      val restored = history()
      idle()
      assertEquals(1L, restored.saved.watermark)
      assertEquals(expected, restored.saved.turns.single().actions.single().memoryOutcome)
      val synced = card.copy(status = "confirmed", result = ActionResult(card.kind, "target"))
      client.page = { delta(2, old.copy(syncSeq = 2, actions = listOf(synced))) }
      restored.refresh()
      idle()
      assertEquals("cursor", restored.saved.nextBeforeCursor)
      assertEquals(2L, restored.saved.watermark)
      assertEquals(expected, restored.saved.turns.single().actions.single().memoryOutcome)
      restored.clear()
    }
    val synced = createJson().decodeFromString<ActionResult>("""{"kind":"memoryProposal","targetId":"p","directApply":true}""")
    assertEquals("已直接记住", card.copy(status = "confirmed", result = synced).memoryOutcome)
    assertNull(card.copy(status = "expired", result = synced).memoryOutcome)
  }

  @Test fun replyDuringOlderSyncStillFetchesReferencesWithoutSkippingHistory() = runBlocking {
    val chat = history()
    val gate = CompletableDeferred<ChatPage>()
    client.page = { gate.await() }
    chat.refresh()
    withTimeout(5000) { chat.state.first { it.refreshing } }
    client.post = { ChatResponse("reply", "eventjob2", jobId = "job2", syncSeq = 2) }
    chat.send("test")
    val reference = MemoryReference("profile", "id", "name")
    client.page = { delta(2, turn(2).copy(origin = mine, injectedMemories = listOf(reference))) }
    gate.complete(first(turn(1), before = "more"))
    idle()
    assertEquals(2L, chat.saved.watermark)
    assertEquals("more", chat.saved.nextBeforeCursor)
    assertEquals(listOf(reference), chat.saved.turns.last().injectedMemories)
    assertEquals(1L, client.reads.last().first)
    client.page = { delta(3, turn(2).copy(syncSeq = 3, origin = mine)) }
    chat.refresh()
    idle()
    assertTrue(chat.saved.turns.last().injectedMemories.isEmpty())
  }

  @Test fun emptyPageIsInitializedAndPartialRunReplaysFromCommittedZero() = runBlocking {
    val chat = history()
    client.page = { first() }
    chat.refresh()
    chat.refresh()
    idle()
    assertEquals(0L, chat.saved.watermark)
    assertEquals(1, client.reads.size)
    client.page = {
      if (client.reads.last().first == 0L) delta(9, turn(3), more = true) else throw IOException()
    }
    chat.refresh()
    idle()
    assertEquals(0L, chat.saved.watermark)
    val restored = history()
    client.page = {
      when (client.reads.last().first) {
        0L -> delta(9, turn(3), more = true)
        3L -> delta(11, turn(9), more = true)
        else -> delta(11, turn(11))
      }
    }
    restored.refresh()
    idle()
    assertEquals(listOf(null, 0L, 3L, 0L, 3L, 9L), client.reads.map { it.first })
    assertEquals(11L, restored.saved.watermark)
    assertEquals(3, restored.saved.turns.size)
  }

  @Test fun invalidDeltaAndCancellationCannotSkipMessages() = runBlocking {
    val chat = history()
    client.page = { first(turn(2), before = "older") }
    chat.refresh()
    idle()
    for (bad in listOf(
      delta(8, turn(4)).copy(hasMoreAfter = null), delta(8, turn(3), more = true).copy(nextAfterSeq = 2),
      delta(8), delta(8, turn(4), turn(3)), delta(8, turn(8).copy(jobId = null)),
      delta(8, turn(8)).copy(nextAfterSeq = 7), delta(8, turn(2), more = true),
    )) {
      client.page = { bad }
      chat.refresh()
      idle()
      assertEquals(2L, chat.saved.watermark)
      assertEquals("older", chat.saved.nextBeforeCursor)
      assertNotNull(chat.state.value.notice)
    }
    val started = CompletableDeferred<Unit>()
    val lifecycle = Job()
    val other = ChatHistory(CoroutineScope(coroutineContext + lifecycle), "a", owner, client, file)
    client.page = {
      if (client.reads.last().first == 2L) delta(8, turn(4), more = true)
      else { started.complete(Unit); awaitCancellation() }
    }
    other.refresh()
    withTimeout(5000) { started.await() }
    lifecycle.cancelAndJoin()
    val restored = history()
    idle()
    assertEquals(chat.saved, restored.saved)
  }

  @Test fun beforeAndReceiptCannotMoveWatermarkAndLateHistoryCannotRollbackCards() = runBlocking {
    val chat = history()
    val old = turn(4, "older").copy(createdAt = "2026-01-01T00:00:00Z", origin = mine, actions = listOf(pending))
    client.page = { first(turn(6), before = "cursor") }
    chat.refresh()
    idle()
    val gate = CompletableDeferred<ChatPage>()
    client.page = { gate.await() }
    chat.earlier()
    yield()
    client.page = { delta(10, old.copy(syncSeq = 10, actions = listOf(pending.copy(status = "expired")))) }
    chat.refresh()
    withTimeout(5000) { chat.state.first { it.snapshot.watermark == 10L } }
    assertEquals("cursor", chat.saved.nextBeforeCursor)
    gate.complete(first(old, latest = 14, before = "next"))
    idle()
    assertEquals("next", chat.saved.nextBeforeCursor)
    assertEquals(10L, chat.saved.watermark)
    assertEquals("expired", chat.saved.turns.first().actions.single().status)
    assertEquals(null to "cursor", client.reads[1])
    client.post = { ChatResponse("sent", "event", jobId = "receipt", syncSeq = 20) }
    client.page = { throw IOException() }
    chat.send("outgoing")
    idle()
    assertEquals(10L, chat.saved.watermark)
    assertEquals("next", chat.saved.nextBeforeCursor)
    assertEquals("sent", chat.saved.turns.single { it.jobId == "receipt" }.replyText)
  }

  @Test fun requestIdsOnlyReconcileOptimisticTurnsOnThisDeviceAndLatePostLoses() = runBlocking {
    val chat = history()
    val request = CompletableDeferred<ChatRequest>()
    val response = CompletableDeferred<ChatResponse>()
    client.post = { request.complete(it); response.await() }
    launch { chat.send("test") }
    val id = request.await().requestId
    val local = turn(8, "a").copy(clientRequestId = id, origin = mine,
      actions = listOf(pending.copy(status = "confirmed", result = ActionResult("todo", "target"))))
    client.page = { first(local, turn(9, "b").copy(clientRequestId = id),
      turn(10, "c").copy(clientRequestId = id, origin = mine.copy(deviceId = "b"))) }
    chat.refresh()
    withTimeout(5000) { chat.state.first { it.snapshot.watermark == 10L } }
    client.page = { delta(10) }
    response.complete(ChatResponse("late", "e", jobId = "a", syncSeq = 7))
    idle()
    assertEquals(listOf("a", "b", "c"), chat.saved.turns.map { it.jobId })
    assertEquals("target", chat.saved.turns.first().actions.single().result?.targetId)
    assertEquals("reply", chat.saved.turns.first().replyText)
    client.page = { delta(12, local.copy(syncSeq = 12, replyText = "updated")) }
    chat.refresh()
    idle()
    assertEquals("updated", chat.saved.turns.first().replyText)
  }

  @Test fun offlineRetryReusesKeyAndDemoNeverRequestsNetwork() = runBlocking {
    val chat = history()
    var sent: ChatRequest? = null
    client.post = { sent = it; throw IOException() }
    assertTrue(runCatching { chat.send("test") }.isFailure)
    val restored = history()
    idle()
    val retry = restored.saved.turns.single()
    assertTrue(retry.retryable("a"))
    assertFalse(retry.retryable("b"))
    client.post = { assertEquals(sent, it); ChatResponse("legacy", "e", conversationJobId = "old") }
    restored.send("test", retry)
    assertEquals("legacy", restored.saved.turns.single().replyText)
    assertNull(restored.saved.watermark)
    restored.clear()
    val demo = ChatHistory(this, null, null, null, file)
    demo.refresh()
    demo.send("test")
    idle()
    assertTrue(client.reads.isEmpty())
    assertFalse(file.exists())
    assertTrue(demo.saved.turns.single().replyText!!.contains("演示"))
  }

  @Test fun ambiguousFailureRecoveredBySyncDoesNotResubmitTheRetainedDraft() = runBlocking {
    val chat = history()
    client.post = { throw IOException() }
    assertTrue(runCatching { chat.send("test") }.isFailure)
    val id = chat.saved.turns.single().clientRequestId
    client.page = { first(turn(7).copy(origin = mine, clientRequestId = id)) }
    chat.refresh()
    idle()
    client.post = { error("late success must not be sent twice") }
    chat.send("test")
    assertEquals("reply", chat.saved.turns.single().replyText)
    assertEquals(7L, chat.saved.watermark)
  }

  @Test fun failedJobRetryAndLateCardResultUseActualWireFields() = runBlocking {
    MockWebServer().use { server ->
      val session = Session(AppUpdatesTest.TestTokens().apply { base = "http://localhost:${server.port}/edge/" })
      val chat = ChatHistory(this, "a", session.calendarKey(), session.client().api, file)
      server.enqueue(MockResponse().setBody("""{"turns":[],"latestSyncSeq":0,"hasMoreBefore":false}"""))
      chat.refresh()
      idle()
      server.takeRequest()
      server.enqueue(MockResponse().setResponseCode(500).setBody("""{"eventId":"e","sourceEventId":"e",
        "conversationJobId":"job","jobId":"job","replyEventId":null,"syncSeq":3}"""))
      server.enqueue(MockResponse().setResponseCode(503))
      assertTrue(runCatching { chat.send("test") }.isFailure)
      idle()
      val failed = chat.saved.turns.single()
      assertEquals("job", failed.jobId)
      assertEquals(3L, failed.syncSeq)
      assertEquals(0L, chat.saved.watermark)
      val body = server.takeRequest().body.readUtf8()
      assertEquals("/edge/api/mobile/v1/chat/sync?afterSeq=0", server.takeRequest().path)
      server.enqueue(MockResponse().setBody("""{"reply":"ok","sourceEventId":"e","jobId":"job","syncSeq":6}"""))
      server.enqueue(MockResponse().setBody("""{"turns":[{"jobId":"job","sourceEventId":"e","replyEventId":"r",
        "clientRequestId":"${failed.clientRequestId}","conversationId":"personal:main","syncSeq":7,
        "createdAt":"2027-01-01T00:00:00Z","updatedAt":"2027-01-01T00:01:00Z","status":"succeeded",
        "origin":{"channel":"mobile","deviceId":"a","label":"Android"},"userText":"test","replyText":"ok",
        "errorMessage":null,"actions":[{"kind":"memoryProposal","actionId":"m","status":"confirmed",
          "draft":{"key":"theme","proposedValue":"light"},"canConfirm":false,"canDismiss":false,
          "confirmedAt":"2027-01-01T00:01:00Z","expiresAt":"2027-01-02T00:00:00Z",
          "result":{"kind":"memoryProposal","targetId":"proposal"}}]}],
          "hasMoreAfter":false,"nextAfterSeq":7,"latestSyncSeq":7}"""))
      chat.send("test", failed)
      idle()
      assertEquals(body, server.takeRequest().body.readUtf8())
      assertEquals("/edge/api/mobile/v1/chat/sync?afterSeq=0", server.takeRequest().path)
      val result = chat.saved.turns.single().actions.single()
      assertEquals("proposal", result.result?.targetId)
      assertEquals("light", result.draft.proposedValue)
      assertEquals("2027-01-01T00:01:00Z", result.confirmedAt)
      assertEquals("2027-01-02T00:00:00Z", result.expiresAt)
      assertEquals(7L, chat.saved.watermark)
    }
  }

  @Test fun reopeningAndChangingServerOrDeviceNeverLeaksCachedOrLateData() = runBlocking {
    val chat = history()
    client.page = { first(turn(4), before = "cursor") }
    chat.refresh()
    idle()
    val restored = history()
    val gate = CompletableDeferred<ChatPage>()
    client.page = { gate.await() }
    restored.refresh()
    withTimeout(5000) { restored.state.first { it.refreshing } }
    assertEquals(chat.saved, restored.saved)
    restored.clear()
    assertFalse(file.exists())
    gate.complete(delta(8, turn(8)))
    idle()
    assertTrue(restored.saved.turns.isEmpty())
    assertFalse(file.exists())
    for ((id, key) in listOf("a" to "a@https://fixture.invalid/other/", "b" to "b@https://fixture.invalid/edge/")) {
      val original = history()
      client.page = { first(turn(4), before = "cursor") }
      original.refresh()
      idle()
      assertTrue(file.exists())
      val replaced = ChatHistory(this, id, key, client, file)
      idle()
      assertEquals(ChatSnapshot(key), replaced.saved)
      assertFalse(file.exists())
    }
  }

  @Test fun permissionsAreIndependentAndResolvedCardsSurviveOffline() = runBlocking {
    val chat = history()
    val actions = listOf(pending.copy(canDismiss = false), pending.copy(actionId = "other", canConfirm = false))
    client.page = { first(turn(1).copy(origin = mine, actions = actions)) }
    chat.refresh()
    idle()
    client.page = { throw IOException() }
    chat.resolve(actions.first(), false)
    chat.resolve(actions.last(), true) { fail() }
    idle()
    assertTrue(chat.cards.state.value.isEmpty())
    chat.resolve(actions.first(), true)
    chat.resolve(actions.last(), false)
    idle()
    val restored = history()
    idle()
    val saved = restored.saved.turns.single().actions
    assertEquals(listOf("confirmed", "dismissed"), saved.map { it.status })
    assertEquals("target", saved.first().result?.targetId)
    assertNotNull(saved.last().dismissedAt)
    assertEquals(1L, restored.saved.watermark)
    for (status in listOf("confirmed", "dismissed", "expired")) {
      val terminal = pending.copy(status = status)
      assertFalse(terminal.confirmable || terminal.dismissible)
    }
  }

  @Test fun mobilePrefixBearerLegacy404AndIdempotentDismissal() = runBlocking {
    MockWebServer().use { server ->
      val tokens = AppUpdatesTest.TestTokens().apply { base = "http://localhost:${server.port}/edge/" }
      val session = Session(tokens)
      val api = session.client().api
      val chat = ChatHistory(this, "a", session.calendarKey(), api, file)
      server.enqueue(MockResponse().setResponseCode(404))
      chat.refresh()
      idle()
      assertTrue(chat.state.value.notice!!.contains("仍可发送"))
      val sync = server.takeRequest()
      assertEquals("/edge/api/mobile/v1/chat/sync", sync.path)
      assertEquals("Bearer test-access", sync.getHeader("Authorization"))
      server.enqueue(MockResponse().setBody("""{"eventId":"e","reply":"legacy"}"""))
      chat.send("test")
      assertFalse(server.takeRequest().body.readUtf8().contains("conversationId"))
      assertEquals("legacy", chat.saved.turns.single().replyText)
      server.enqueue(MockResponse().setResponseCode(503))
      server.enqueue(MockResponse().setBody("""{"actionId":"card","eventId":"e","status":"dismissed",
        "dismissedAt":"2027-01-01T00:00:00Z","duplicate":true}"""))
      val cards = ActionCards()
      cards.dismiss(pending, api::dismiss) { fail() }
      assertNotNull(cards.state.value.getValue("card").error)
      cards.dismiss(pending, api::dismiss) { assertTrue(it.duplicate) }
      cards.dismiss(pending, api::dismiss) { fail() }
      val a = server.takeRequest()
      val b = server.takeRequest()
      assertEquals("/edge/api/mobile/v1/chat/actions/card/dismiss", a.path)
      assertEquals("POST", a.method)
      val body = a.body.readUtf8()
      assertEquals(body, b.body.readUtf8())
      assertTrue(Regex("""\{"requestId":"[\w-]+"\}""").matches(body))
      assertEquals(4, server.requestCount)
    }
  }
}
