package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import kotlinx.serialization.encodeToString
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class ConversationsTest {
  @get:Rule val folder = TemporaryFolder()
  private val file get() = File(folder.root, "chat.json")
  private val id = "personal:12345678-1234-4321-aaaa-000000000000"
  private val json = createJson()
  private val time = "2026-12-02T10:00:00Z"
  private val main = ConversationSummary(PERSONAL, "主对话", "default", true, 0,
    createdAt = time, updatedAt = time, latestSyncSeq = 56)
  private val second = main.copy(conversationId = id, title = "新对话", isDefault = false, latestSyncSeq = 98)
  private val items = listOf(second, main)
  private fun list(rows: List<ConversationSummary> = items) =
    MockResponse().setBody(json.encodeToString(ConversationList(PERSONAL, rows)))
  private fun session(server: MockWebServer) = Session(AppUpdatesTest.TestTokens().apply {
    base = "http://localhost:${server.port}/persona-api/"
  })
  private fun CoroutineScope.chats(server: MockWebServer): Conversations {
    val session = session(server)
    return Conversations(this, "a", session.calendarKey(), session.client().api, file)
  }
  private val Conversations.history get() = checkNotNull(state.value.history)
  private val Conversations.snapshot get() = history.state.value.snapshot
  private suspend fun CoroutineScope.idle() {
    val parent = coroutineContext.job
    withTimeout(8000) {
      while (true) {
        val others = parent.children.filter { it != coroutineContext.job }.toList()
        if (others.isEmpty()) break
        others.joinAll()
      }
    }
  }

  private fun MockWebServer.respond(handler: (RecordedRequest) -> MockResponse) {
    dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest) = handler(request)
    }
  }
  private fun page(request: RecordedRequest): MockResponse {
    val url = request.requestUrl!!
    val conversation = url.queryParameter("conversationId") ?: PERSONAL
    val seq = if (conversation == PERSONAL) 2L else 5L
    val turn = ChatTurn("job$seq", "event", conversationId = conversation, syncSeq = seq, createdAt = time,
      status = "succeeded", userText = "input$seq", origin = ChatOrigin("web", label = "Workspace"))
    val page = when {
      url.queryParameter("afterSeq") != null -> ChatPage(emptyList(), seq, hasMoreAfter = false, nextAfterSeq = seq)
      url.queryParameter("before") != null -> ChatPage(emptyList(), 99, hasMoreBefore = false)
      else -> ChatPage(listOf(turn), seq, hasMoreBefore = true, nextBeforeCursor = "cursor$seq")
    }
    return MockResponse().setBody(json.encodeToString(page))
  }

  @Test fun chatRejectsInvalidIdsBeforeSerialization() {
    for (invalid in listOf("", " personal:main", id.substringAfter(":"), "workspace:main", "mobile:a",
      "personal:bad", id.replace("-4321", "-0321"), id.replace("-aaaa", "-7aaa"))) {
      assertThrows(IllegalArgumentException::class.java) { ChatRequest("test", "key", invalid) }
      assertThrows(IllegalArgumentException::class.java) { second.copy(conversationId = invalid) }
    }
  }

  @Test fun retryKeepsPostBodyAndImmediateReferencesWhenSyncFails() = runBlocking {
    MockWebServer().use { server ->
      val api = session(server).client().api
      for (conversation in listOf(PERSONAL, id)) {
        val history = ChatHistory(this, "a", "owner", api, file, conversation)
        server.enqueue(MockResponse().setResponseCode(503))
        assertTrue(runCatching { history.send("retry") }.isFailure)
        val original = server.takeRequest().body.readUtf8()
        val request = json.decodeFromString<ChatRequest>(original)
        assertEquals(conversation, request.conversationId)
        assertFalse(request.requestId.isNullOrBlank())
        server.enqueue(MockResponse().setBody("""{"jobId":"j","conversationId":"$conversation","reply":"ok",
          "syncSeq":8,"injectedMemories":[{"tier":"study","id":"s","label":"计划"}]}"""))
        server.enqueue(MockResponse().setResponseCode(503))
        history.send("retry", history.state.value.snapshot.turns.single())
        assertEquals(original, server.takeRequest().body.readUtf8())
        val snapshot = history.state.value.snapshot
        assertEquals("计划", snapshot.turns.single().injectedMemories.single().label)
        assertNull(snapshot.watermark)
        idle()
        assertTrue(server.takeRequest().path!!.contains("/chat/sync"))
        assertEquals(snapshot, history.state.value.snapshot)
        assertEquals(snapshot, json.decodeFromString<ChatSnapshot>(file.readText()))
        history.clear()
      }
    }
  }

  @Test fun titlesUseTrimmedUnicodeCodePoints() {
    assertNull(conversationTitle(" \n\u3000"))
    assertNull(conversationTitle("\uD800"))
    assertNull(conversationTitle("a\u0000b"))
    assertEquals("周", conversationTitle(" 周 "))
    assertEquals("🌱".repeat(60), conversationTitle(" " + "🌱".repeat(60) + "  "))
    assertNull(conversationTitle("🌱".repeat(61)))
  }

  @Test fun chatPostSyncAndUndoDriveTodayThroughCollectionReadsOnly() = runBlocking {
    MockWebServer().use { server ->
      val session = session(server)
      val api = session.client().api
      val todos = Todos(this) { api }
      val chats = Conversations(this, "a", session.calendarKey(), api, file) { todos.refresh(fromChat = true) }
      val writes = java.util.concurrent.CopyOnWriteArrayList<String>()
      val reads = AtomicInteger()
      val card = """{"kind":"todo","actionId":"c","sourceEventId":"e","draft":{"title":"交周报"},
        "status":"confirmed","autoApplied":true,"canConfirm":false,"canDismiss":false,"canUndo":true,
        "confirmedAt":"$time","result":{"kind":"todo","targetId":"t","autoApplied":true}}"""
      server.respond { request ->
        val path = request.requestUrl!!.encodedPath.substringAfter("/api/mobile/v1/")
        if (request.method != "GET") writes += path
        val cancelled = "chat/actions/c/undo" in writes
        val seq = if (cancelled) 2 else 1
        when ("${request.method} $path") {
          "GET chat/conversations" -> list()
          "POST chat" -> MockResponse().setBody("""{"eventId":"e","jobId":"j","syncSeq":1,"reply":"ok","actions":[$card]}""")
          "POST chat/actions/c/undo" -> MockResponse().setBody(
            """{"eventId":"u","kind":"todo","targetId":"t","duplicate":false,"undone":true}""")
          "GET chat/sync" -> {
            val action = json.decodeFromString<ChatAction>(card).let {
              if (cancelled) it.copy(status = "dismissed", undone = true, dismissedAt = time, canUndo = false) else it
            }
            val turn = ChatTurn("j", "e", syncSeq = seq.toLong(), createdAt = time, status = "succeeded",
              userText = "提醒我交周报", origin = ChatOrigin("mobile", "a", "Android"), actions = listOf(action))
            val page = if (cancelled) ChatPage(listOf(turn), 2, hasMoreAfter = false, nextAfterSeq = 2)
              else ChatPage(listOf(turn), 1, hasMoreBefore = false)
            MockResponse().setBody(json.encodeToString(page))
          }
          "GET todos" -> {
            reads.incrementAndGet()
            val todo = Todo("t", "交周报", if (cancelled) "cancelled" else "open")
            MockResponse().setBody(json.encodeToString(TodoPage(listOf(todo), 1, 20, 0)))
          }
          else -> MockResponse().setResponseCode(404)
        }
      }
      idle()
      chats.history.send("提醒我交周报")
      idle()
      assertEquals("交周报", todos.state.value.items.single().title)
      assertEquals(1, reads.get())
      chats.history.undo(chats.snapshot.turns.single().actions.single())
      idle()
      assertTrue(todos.state.value.items.isEmpty())
      assertEquals(2, reads.get())
      assertEquals(listOf("chat", "chat/actions/c/undo"), writes)
      assertEquals(time, chats.snapshot.turns.single().actions.single().dismissedAt)
    }
  }

  @Test fun prefixAuthEncodedSearchAndMutationEnvelopes() = runBlocking {
    MockWebServer().use { server ->
      val api = session(server).client().api
      server.enqueue(MockResponse().setBody("""{"defaultConversationId":"personal:main","items":[{
        "conversationId":"$id","title":"新对话","titleSource":"default","isDefault":false,"turnCount":0,
        "lastMessagePreview":null,"lastOrigin":null,"createdAt":"$time","updatedAt":"$time",
        "archivedAt":null,"latestSyncSeq":98}]}"""))
      val q = "周报 &+#/ 🌱"
      assertEquals(second, api.conversations(1, q = q).items.single())
      val request = server.takeRequest()
      assertEquals("/persona-api/api/mobile/v1/chat/conversations", request.requestUrl!!.encodedPath)
      assertEquals(q, request.requestUrl!!.queryParameter("q"))
      assertEquals("50", request.requestUrl!!.queryParameter("limit"))
      assertEquals("1", request.requestUrl!!.queryParameter("includeArchived"))
      assertEquals("Bearer test-access", request.getHeader("Authorization"))
      server.enqueue(MockResponse().setResponseCode(201).setBody(json.encodeToString(ConversationEnvelope(second))))
      assertEquals(second, api.createConversation().conversation)
      assertEquals("{}", server.takeRequest().body.readUtf8())
      server.enqueue(MockResponse().setBody("""{"ok":true,"conversationId":"$id","archivedAt":"$time"}"""))
      assertEquals(ArchiveReceipt(true, id, time), api.archiveConversation(id))
      assertEquals("DELETE", server.takeRequest().method)
      server.enqueue(MockResponse().setBody(json.encodeToString(ConversationEnvelope(second))))
      assertNull(api.updateConversation(id, ConversationChange(archived = false)).conversation.archivedAt)
      assertEquals("""{"archived":false}""", server.takeRequest().body.readUtf8())
    }
  }

  @Test fun createOnceProtectMainArchiveAndRestore() = runBlocking {
    MockWebServer().use { server ->
      val creates = AtomicInteger()
      val deletes = AtomicInteger()
      var item = second
      server.respond { request ->
        when {
          request.path!!.contains("/sync") -> page(request)
          request.method == "POST" -> {
            creates.incrementAndGet()
            MockResponse().setResponseCode(201).setBody(json.encodeToString(ConversationEnvelope(second)))
          }
          request.method == "DELETE" -> {
            deletes.incrementAndGet()
            item = item.copy(archivedAt = time)
            MockResponse().setBody(json.encodeToString(ArchiveReceipt(true, id, time)))
          }
          request.method == "PATCH" -> {
            item = item.copy(archivedAt = null)
            MockResponse().setBody(json.encodeToString(ConversationEnvelope(item)))
          }
          else -> list(listOf(item, main))
        }
      }
      val chats = chats(server)
      idle()
      chats.archive(main)
      chats.create()
      chats.create()
      idle()
      assertEquals(1, creates.get())
      assertEquals(id, chats.history.conversationId)
      chats.archive(second)
      idle()
      assertEquals(1, deletes.get())
      assertTrue(chats.history.state.value.archived)
      val count = server.requestCount
      chats.history.send("blocked")
      assertEquals(count, server.requestCount)
      chats.restore(chats.state.value.index.current!!)
      idle()
      assertFalse(chats.history.state.value.archived)
    }
  }

  @Test fun latePostStaysWithItsConversationAndOfflineRestartPreservesIndependentCursors() = runBlocking {
    MockWebServer().use { server ->
      val release = CountDownLatch(1)
      val posted = CompletableDeferred<String>()
      server.respond { request ->
        when {
          request.method == "POST" -> {
            posted.complete(request.body.readUtf8())
            release.await(5, TimeUnit.SECONDS)
            MockResponse().setBody("""{"jobId":"late","conversationId":"$id","reply":"reply","syncSeq":72,
              "injectedMemories":[{"tier":"conversation","id":"ref","label":"来源"}]}""")
          }
          request.path!!.contains("/sync") -> page(request)
          else -> list()
        }
      }
      val chats = chats(server)
      chats.refresh()
      idle()
      assertEquals(2L, chats.snapshot.watermark)
      chats.history.draft("main draft")
      chats.select(second)
      idle()
      assertEquals("", chats.history.state.value.draft)
      assertEquals(5L, chats.snapshot.watermark)
      chats.history.draft("second draft")
      chats.history.submit()
      assertTrue(withTimeout(5000) { posted.await() }.contains(""""conversationId":"$id""""))
      chats.select(main)
      assertNull(chats.history.state.value.sendingId)
      assertEquals("main draft", chats.history.state.value.draft)
      release.countDown()
      idle()
      assertEquals("input2", chats.snapshot.turns.single().userText)
      assertEquals("cursor2", chats.snapshot.nextBeforeCursor)
      chats.select(second)
      idle()
      assertEquals(5L, chats.snapshot.watermark)
      assertEquals("cursor5", chats.snapshot.nextBeforeCursor)
      assertEquals("reply", chats.snapshot.turns.last().replyText)
      assertTrue(chats.snapshot.turns.first().injectedMemories.isEmpty())
      assertEquals("来源", chats.snapshot.turns.last().injectedMemories.single().label)
      server.respond { MockResponse().setResponseCode(503) }
      val offline = chats(server)
      offline.refresh()
      idle()
      assertEquals(id, offline.history.conversationId)
      assertEquals(chats.snapshot, offline.snapshot)
      assertEquals(items, offline.state.value.visible)
      offline.select(main)
      idle()
      assertEquals("cursor2", offline.snapshot.nextBeforeCursor)
      assertEquals(2L, offline.snapshot.watermark)
      assertEquals(PERSONAL, offline.snapshot.turns.single().conversationId)
      offline.clear()
      assertTrue(folder.root.listFiles()!!.isEmpty())
    }
  }

  @Test fun cachedSecondaryCannotPostBeforeCapabilityCheckAndServerChangePurgesAllFiles() = runBlocking {
    MockWebServer().use { server ->
      server.respond { request -> if (request.path!!.contains("/sync")) page(request) else list() }
      val chats = chats(server)
      chats.refresh()
      idle()
      chats.select(second)
      idle()
      val offline = chats(server)
      idle()
      val count = server.requestCount
      assertTrue(runCatching { offline.history.send("before check") }.isFailure)
      assertEquals(count, server.requestCount)
      assertEquals(id, offline.snapshot.turns.last().conversationId)
      assertEquals(5L, offline.snapshot.watermark)
      val other = Conversations(this, "a", "a@http://localhost:${server.port}/other/", session(server).client().api, file)
      idle()
      assertTrue(other.state.value.index.items.isEmpty())
      assertEquals(PERSONAL, other.history.conversationId)
      assertNull(other.snapshot.watermark)
      assertFalse(folder.root.walkTopDown().any { it.isFile })
      other.clear()
    }
  }

  @Test fun secondaryRejectsCrossConversationPagesAndReceipts() = runBlocking {
    MockWebServer().use { server ->
      server.respond { request ->
        when {
          request.method == "POST" -> MockResponse().setBody(
            """{"jobId":"other","conversationId":"personal:main","reply":"wrong","syncSeq":77}""")
          request.path!!.contains("/sync") -> MockResponse().setBody(json.encodeToString(ChatPage(listOf(
            ChatTurn("other", "event", syncSeq = 1, createdAt = time, status = "succeeded",
              userText = "wrong", origin = ChatOrigin("web", label = "Workspace")),
          ), 1, hasMoreBefore = false)))
          else -> list()
        }
      }
      val chats = chats(server)
      idle()
      chats.select(second)
      idle()
      assertTrue(chats.snapshot.turns.isEmpty())
      assertTrue(runCatching { chats.history.send("test") }.isFailure)
      assertNull(chats.snapshot.watermark)
      assertNull(chats.snapshot.turns.single().replyText)
      assertEquals(id, chats.snapshot.turns.single().conversationId)
    }
  }

  @Test fun staleSearchCannotReplaceNewResultOrEvictBase() = runBlocking {
    MockWebServer().use { server ->
      val started = CompletableDeferred<Unit>()
      val release = CountDownLatch(1)
      server.respond { request ->
        when (request.requestUrl!!.queryParameter("q")) {
          "old" -> {
            started.complete(Unit)
            release.await(5, TimeUnit.SECONDS)
            list(listOf(main))
          }
          "new" -> list(listOf(second))
          else -> list()
        }
      }
      val chats = chats(server)
      idle()
      chats.openSheet()
      idle()
      chats.search("old")
      withTimeout(3000) { started.await() }
      chats.search("new")
      assertTrue(chats.state.value.visible.isEmpty())
      withTimeout(3000) { chats.state.first { it.results != null } }
      release.countDown()
      idle()
      assertEquals(listOf(second), chats.state.value.visible)
      chats.search("")
      assertEquals(items, chats.state.value.visible)
      val reopened = chats(server)
      idle()
      assertEquals(items, reopened.state.value.visible)
    }
  }

  @Test fun onlyMissingListEndpointEnablesLegacyMode() = runBlocking {
    MockWebServer().use { server ->
      var legacy = false
      val posts = AtomicInteger()
      server.respond { request ->
        when {
          request.method == "POST" -> {
            posts.incrementAndGet()
            MockResponse().setResponseCode(404).setBody("""{"error":"conversation_not_found"}""")
          }
          legacy -> MockResponse().setResponseCode(404)
          request.path!!.contains("/sync") -> MockResponse().setResponseCode(404)
            .setBody("""{"error":"conversation_not_found"}""")
          else -> list()
        }
      }
      val chats = chats(server)
      idle()
      chats.select(second)
      idle()
      assertTrue(runCatching { chats.history.send("missing") }.isFailure)
      assertEquals(1, posts.get())
      assertFalse(chats.state.value.legacy)
      assertEquals(id, chats.history.conversationId)
      legacy = true
      chats.refresh()
      idle()
      assertTrue(chats.state.value.legacy)
      assertEquals(PERSONAL, chats.history.conversationId)
      assertTrue(chats.snapshot.turns.isEmpty())
      assertEquals(1, posts.get())
    }
  }

  @Test fun onlyArchivedActionConflictsLockAndRefreshTheOwningConversation() = runBlocking {
    MockWebServer().use { server ->
      for (operation in listOf("confirm", "dismiss", "undo")) for (archived in listOf(false, true)) {
        val undo = operation == "undo"
        val card = ChatAction("c", kind = "todo", draft = ActionDraft(title = "周报"),
          status = if (undo) "confirmed" else "pending", canConfirm = !undo, canDismiss = !undo, canUndo = undo)
        val turn = ChatTurn("job", "source", conversationId = id, syncSeq = 1, createdAt = time,
          status = "succeeded", userText = "test", origin = ChatOrigin("mobile", "a"), actions = listOf(card))
        val reads = AtomicInteger()
        val writes = AtomicInteger()
        var item = second
        server.respond { request ->
          when {
            request.path!!.endsWith("/actions/c/$operation") -> {
              writes.incrementAndGet()
              if (archived) item = second.copy(archivedAt = time)
              val error = if (archived) "conversation_archived" else "action_conflict"
              MockResponse().setResponseCode(409).setBody("""{"error":"$error"}""")
            }
            request.path!!.contains("/sync") -> {
              reads.incrementAndGet()
              val page = if (writes.get() == 0) ChatPage(listOf(turn), 1, hasMoreBefore = false)
                else ChatPage(listOf(turn.copy(syncSeq = 2)), 2, hasMoreAfter = false, nextAfterSeq = 2)
              MockResponse().setBody(json.encodeToString(page))
            }
            request.method == "PATCH" -> {
              item = second
              MockResponse().setBody(json.encodeToString(ConversationEnvelope(item)))
            }
            else -> list(listOf(item, main))
          }
        }
        val chats = chats(server)
        idle()
        chats.select(second)
        idle()
        if (undo) chats.history.undo(card) else chats.history.resolve(card, operation == "confirm") { fail() }
        idle()
        assertEquals(1, writes.get())
        assertEquals(2, reads.get())
        assertEquals(2L, chats.snapshot.watermark)
        assertEquals(card, chats.snapshot.turns.single().actions.single())
        assertEquals(archived, chats.history.state.value.archived)
        val status = chats.history.cards.state.value["c"]
        if (archived) {
          assertNull(status)
          assertEquals(time, chats.state.value.index.current!!.archivedAt)
          chats.restore(chats.state.value.index.current!!)
          idle()
          assertFalse(chats.history.state.value.archived)
        } else {
          assertTrue(status!!.blocked)
          assertNotNull(if (undo) status.undoError else status.error)
        }
        chats.clear()
      }
    }
  }

  @Test fun conflictImmediatelyLocksRetryAndClearRejectsLateList() = runBlocking {
    MockWebServer().use { server ->
      val release = CountDownLatch(1)
      val started = CompletableDeferred<Unit>()
      val posts = AtomicInteger()
      server.respond { request ->
        when {
          request.method == "POST" -> {
            posts.incrementAndGet()
            MockResponse().setResponseCode(409).setBody("""{"error":"conversation_archived"}""")
          }
          request.path!!.contains("/sync") -> page(request)
          posts.get() == 0 -> list()
          else -> {
            started.complete(Unit)
            release.await(5, TimeUnit.SECONDS)
            list()
          }
        }
      }
      val chats = chats(server)
      idle()
      chats.select(second)
      idle()
      assertTrue(runCatching { chats.history.send("test") }.isFailure)
      withTimeout(3000) { started.await() }
      assertTrue(chats.history.state.value.archived)
      assertEquals("input5", chats.snapshot.turns.single().userText)
      chats.history.send("test")
      assertEquals(1, posts.get())
      chats.clear()
      release.countDown()
      idle()
      assertTrue(folder.root.listFiles()!!.isEmpty())
      assertNull(chats.state.value.history)
    }
  }
}
