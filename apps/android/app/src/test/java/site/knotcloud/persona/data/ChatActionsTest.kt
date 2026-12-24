package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okio.Buffer
import org.junit.Assert.*
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.IOException
import java.net.SocketTimeoutException
import java.time.ZoneId
import java.util.UUID

class ChatActionsTest {
  private val json = createJson()
  private val response = """{"reply":"可以，先核对一下。","eventId":"e","actions":[
    {"actionId":"a1","sourceEventId":"e","kind":"todo","draft":{"title":"订票","dueDate":"2028-02-29","projectId":"p"}},
    {"actionId":"a2","sourceEventId":"e","kind":"calendar","draft":{"title":"假期","tagId":"personal",
      "schedule":{"kind":"allDay","startDate":"2028-02-29","endDate":"2028-03-01"}}},
    {"actionId":"a3","sourceEventId":"e","kind":"calendar","draft":{"title":"开会","tagId":"meeting",
      "schedule":{"kind":"timed","startsAt":"2028-02-28T16:00:00Z","endsAt":"2028-02-28T17:00:00Z"}}},
    {"actionId":"a4","sourceEventId":"e","kind":"memoryProposal","draft":{"key":"通勤","proposedValue":"地铁"}},
    {"actionId":"a5","sourceEventId":"e","kind":"new","draft":{}},
    {"actionId":"a6","sourceEventId":"e","kind":"todo","draft":{"title":42}},
    {"actionId":"a7","sourceEventId":"e","kind":"calendar","draft":{"title":"缺日期","tagId":"a","schedule":{"kind":"allDay"}}},
    {"actionId":"a1","sourceEventId":"e","kind":"todo","draft":{"title":"重复"}},
    null,3
  ]}"""
  private val action = json.decodeFromString<ChatResponse>(response).suggestions().first()

  @Test fun legacyDraftsAndResolvedTodosUseDifferentPermissionDefaults() {
    assertTrue(action.confirmable && action.dismissible)
    assertNull(action.terminalLabel)
    val old = json.decodeFromString<ChatSnapshot>("""{"owner":"a","turns":[
      {"createdAt":"now","userText":"test","status":"succeeded","actions":[
        {"actionId":"a","kind":"todo","draft":{"title":"订票"},"status":"confirmed"},
        {"actionId":"b","kind":"todo","draft":{"title":"买书"}}
      ]}]}""").turns.single()
    assertFalse(old.mine("a"))
    assertNull(old.origin.badge)
    assertEquals("已加入待办", old.actions.first().terminalLabel)
    assertTrue(old.actions.none { it.undoable || it.confirmable || it.dismissible || it.autoApplied || it.undone })
    val confirmed = json.decodeFromString<ChatResponse>("""{"eventId":"e","actions":[
      {"actionId":"t","sourceEventId":"e","kind":"todo","draft":{"title":"订票"},"status":"confirmed",
       "confirmedAt":"now","autoApplied":true,"result":{"kind":"todo","targetId":"ticket","autoApplied":true}}
    ]}""").suggestions().single()
    assertFalse(confirmed.canConfirm || confirmed.canDismiss || confirmed.undoable)
    assertTrue(confirmed.autoApplied && confirmed.result!!.autoApplied)
    assertEquals("now", confirmed.confirmedAt)
  }

  @Test fun undoneWinsOverEveryStatusAndOnlyAuthorizedConfirmedTodosOfferUndo() {
    for (automatic in listOf(false, true)) {
      val card = action.copy(status = "confirmed", canUndo = true, autoApplied = automatic)
      assertEquals("已加入待办", card.terminalLabel)
      assertFalse(card.confirmable || card.dismissible)
      assertTrue(card.showUndo(local = true, archived = false))
      assertFalse(card.showUndo(local = false, archived = false))
      assertFalse(card.showUndo(local = true, archived = true))
      assertFalse(card.copy(canUndo = false).undoable)
      for (status in listOf("confirmed", "dismissed", "pending", "expired")) {
        val undone = card.copy(status = status, undone = true)
        assertEquals("已撤销", undone.terminalLabel)
        assertFalse(undone.undoable || undone.pending || undone.confirmable || undone.dismissible)
      }
    }
    assertEquals("已忽略", action.copy(status = "dismissed").terminalLabel)
    assertEquals("已过期", action.copy(status = "expired").terminalLabel)
    assertFalse(action.copy(canUndo = true).undoable)
    val calendar = action.copy(kind = "calendar", status = "confirmed", canUndo = true, undone = true)
    assertEquals("已添加", calendar.terminalLabel)
    assertFalse(calendar.undoable)
    assertEquals("已提交待审", calendar.copy(kind = "memoryProposal").terminalLabel)
  }

  @Test fun undoUsesBearerAndOnlyOneStableIndependentUuidAcrossNetworkRetries() = runBlocking {
    MockWebServer().use { server ->
      val session = Session(AppUpdatesTest.TestTokens().apply { base = "http://localhost:${server.port}/edge/" })
      val api = session.client().api
      val card = action.copy(status = "confirmed", canUndo = true, result = ActionResult("todo", "t"))
      val cards = ActionCards()
      var confirmKey = ""
      cards.confirm(action, { _, request ->
        confirmKey = request.requestId
        Confirmation("audit", "todo", "t", false)
      }) {}
      server.enqueue(MockResponse().setResponseCode(503))
      server.enqueue(MockResponse().setBody("""{"eventId":"u","kind":"todo","targetId":"t","undone":true,"duplicate":true}"""))
      cards.undo(card, api::undo) { fail() }
      assertNotNull(cards.state.value.getValue("a1").undoError)
      cards.undo(card, api::undo) { assertTrue(it.duplicate) }
      cards.undo(card, api::undo) { fail() }
      assertEquals(2, server.requestCount)
      val sent = List(2) {
        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/edge/api/mobile/v1/chat/actions/a1/undo", request.path)
        assertEquals("Bearer test-access", request.getHeader("Authorization"))
        json.parseToJsonElement(request.body.readUtf8()).jsonObject
      }
      assertEquals(sent.first(), sent.last())
      assertEquals(setOf("requestId"), sent.first().keys)
      val key = sent.first().getValue("requestId").jsonPrimitive.content
      assertEquals(key, UUID.fromString(key).toString())
      assertNotEquals(confirmKey, key)
      var restoredKey = ""
      ActionCards().undo(card, { _, request -> restoredKey = request.requestId; throw IOException() }) { fail() }
      assertEquals(key, restoredKey)
    }
  }

  @Test fun mismatchedUndoReceiptsNeverClaimSuccess() = runTest {
    val card = action.copy(status = "confirmed", canUndo = true, result = ActionResult("todo", "t"))
    val valid = UndoReceipt("audit", "todo", "t", false, true)
    for (invalid in listOf(valid.copy(undone = false), valid.copy(targetId = "other"), valid.copy(kind = "calendar"))) {
      val cards = ActionCards()
      cards.undo(card, { _, _ -> invalid }) { fail() }
      assertNotNull(cards.state.value.getValue("a1").undoError)
      assertNull(cards.state.value.getValue("a1").undo)
    }
  }

  @Test fun directModeBelongsOnlyToMemoryConfirmAndRetriesKeepTheirKey() = runTest {
    val actions = json.decodeFromString<ChatResponse>(response).suggestions()
    for (card in actions) {
      for (direct in listOf(true, false)) {
        val expected = if (card.kind == "memoryProposal") direct else null
        val attempts = mutableListOf<ConfirmRequest>()
        repeat(2) {
          ActionCards().confirm(card, { _, body ->
            attempts += body
            throw IOException()
          }, direct) { fail() }
        }
        assertEquals(attempts.first(), attempts.last())
        val body = json.encodeToJsonElement(attempts.first()).jsonObject
        assertTrue(body.getValue("requestId").jsonPrimitive.content.isNotBlank())
        if (expected == null) assertEquals(setOf("requestId"), body.keys)
        else assertEquals(JsonPrimitive(expected), body["directApply"])
      }
      ActionCards().dismiss(card, { _, body ->
        assertEquals(setOf("requestId"), json.encodeToJsonElement(body).jsonObject.keys)
        throw IOException()
      }) { fail() }
    }
  }

  @Test fun directConflictAllowsReviewButNeverAutoSubmitsOrRaces() = runTest {
    val memory = json.decodeFromString<ChatResponse>(response).suggestions().last()
    val cards = ActionCards()
    val gate = CompletableDeferred<Unit>()
    val direct = launch(start = CoroutineStart.UNDISPATCHED) {
      cards.confirm(memory, { _, _ -> gate.await(); throw httpError(409) }, true) { fail() }
    }
    cards.confirm(memory, { _, _ -> fail(); error("in flight") }, false) { fail() }
    gate.complete(Unit)
    direct.join()
    assertTrue(cards.state.value.getValue("a4").directBlocked)
    cards.confirm(memory, { _, request ->
      assertEquals(false, request.directApply)
      Confirmation("audit", memory.kind, "p", true)
    }, false) { assertTrue(it.duplicate) }
    assertNotNull(cards.state.value.getValue("a4").result)
  }

  @Test fun optionalReferencesAreTrimmedFilteredAndDeduplicatedInBothRepliesAndHistory() {
    val fields = """"injectedMemories":[null, 7, {}, {"tier":"profile","id":"a","label":" 工作 "},
      {"tier":"profile","id":"a","label":"重复"},{"tier":"topic","id":"a","label":"话题"},
      {"tier":"timeline","id":"b","label":"时间线"},{"tier":"profile","id":"b","label":" "},
      {"tier":"conversation","id":"a","label":"上周"},{"tier":"study","id":"a","label":"进度"},
      {"tier":"workspace","id":"a","label":"周报"},{"tier":"other","id":"b","label":"未知"},{"tier":"topic","id":0,"label":"无效"}]"""
    val expected = listOf(MemoryReference("profile", "a", "工作"), MemoryReference("topic", "a", "话题"),
      MemoryReference("timeline", "b", "时间线"), MemoryReference("conversation", "a", "上周"),
      MemoryReference("study", "a", "进度"), MemoryReference("workspace", "a", "周报"))
    assertEquals(listOf("画像 · 工作", "主题 · 话题", "时间线 · 时间线", "对话 · 上周", "考研 · 进度", "工作台 · 周报"),
      expected.map { it.displayLabel })
    val reply = json.decodeFromString<ChatResponse>("""{"reply":"ok",$fields}""")
    assertEquals(expected, reply.injectedMemories)
    val turn = json.decodeFromString<ChatTurn>("""{"createdAt":"now","status":"succeeded","userText":"x",
      "origin":{"channel":"web","label":"Workspace"},$fields}""")
    assertEquals(expected, turn.injectedMemories)
    assertEquals(turn, json.decodeFromString<ChatTurn>(json.encodeToString(turn)))
    for (value in listOf("null", "[]", "{}", "false", "[{}]")) {
      assertTrue(json.decodeFromString<ChatResponse>("""{"reply":"ok","injectedMemories":$value}""").injectedMemories.isEmpty())
    }
    assertTrue(ChatResponse("ok").injectedMemories.isEmpty())
  }

  @Test fun legacyOrMalformedActionsDoNotHideReplies() {
    for (optional in listOf("", ""","actions":null""", ""","actions":{}""", ""","actions":[false]""")) {
      val reply = json.decodeFromString<ChatResponse>("""{"reply":"收到","eventId":"old"$optional}""")
      assertTrue(reply.suggestions().isEmpty())
      assertEquals("收到", reply.reply)
    }
    val actions = json.decodeFromString<ChatResponse>(response).suggestions()
    assertEquals(listOf("a1", "a2", "a3", "a4"), actions.map { it.actionId })
    assertEquals("p", actions[0].draft.projectId)
    assertEquals("2028-02-29 全天", actions[1].draft.schedule!!.local().label)
    assertEquals("2028-02-29 00:00 至 01:00", actions[2].draft.schedule!!.local(ZoneId.of("Asia/Shanghai")).label)
    assertEquals("地铁", actions[3].draft.proposedValue)
  }

  @Test fun retrofitSendsOnlyRequestIdAndReplayCannotReconfirm() = runTest {
    val requests = mutableListOf<String>()
    val paths = mutableListOf<String>()
    val client = OkHttpClient.Builder().addInterceptor { chain ->
      val request = chain.request()
      paths.add(request.method + " " + request.url.encodedPath)
      val chat = request.url.encodedPath.endsWith("/chat")
      if (!chat) requests.add(Buffer().apply { request.body!!.writeTo(this) }.readUtf8())
      val body = if (chat) response else """{"eventId":"confirmation","targetId":"target","kind":"todo","duplicate":true}"""
      Response.Builder().request(request).protocol(Protocol.HTTP_1_1).message("test")
        .code(if (!chat && requests.size == 1) 503 else 200).body(body.toResponseBody()).build()
    }.build()
    val api = Retrofit.Builder().baseUrl("https://fixture.invalid/persona-api/").client(client)
      .addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(MobileApi::class.java)
    val card = api.chat(ChatRequest("订票", "id", PERSONAL)).suggestions().first()
    val cards = ActionCards()
    var reads = 0
    cards.confirm(card, api::confirm) { fail() }
    assertTrue(cards.state.value.getValue("a1").error!!.contains("模型"))
    cards.confirm(card, api::confirm) {
      reads++
      assertEquals("target", it.targetId)
      assertTrue(it.duplicate)
      assertEquals(it, cards.state.value.getValue("a1").result)
    }
    cards.confirm(card, api::confirm) { fail() }
    assertEquals(1, reads)
    assertEquals(2, requests.size)
    assertEquals(requests.first(), requests.last())
    assertTrue(Regex("""\{"requestId":"[\w-]+"\}""").matches(requests.first()))
    assertEquals("POST /persona-api/api/mobile/v1/chat", paths.first())
    assertEquals("POST /persona-api/api/mobile/v1/chat/actions/a1/confirm", paths.last())
  }

  @Test fun doubleTapIgnoreAndDisconnectDoNotRace() = runTest {
    val cards = ActionCards()
    var writes = 0
    val gate = CompletableDeferred<Unit>()
    val send: suspend (String, ConfirmRequest) -> Confirmation = { _, _ ->
      writes++
      gate.await()
      Confirmation("e2", "todo", "t", false)
    }
    val pending = launch(start = CoroutineStart.UNDISPATCHED) { cards.confirm(action, send) { fail() } }
    cards.dismiss(action, { _, _ -> error("in flight") }) { fail() }
    cards.confirm(action, send) { fail() }
    cards.clear()
    gate.complete(Unit)
    pending.join()
    assertTrue(cards.state.value.isEmpty())
    cards.dismiss(action, { id, _ -> Dismissal("audit", id, "dismissed", "2028-02-29T00:00:00Z", false) }) {}
    cards.confirm(action, send) { fail() }
    assertEquals(1, writes)
    assertNotNull(cards.state.value.getValue("a1").dismissed)
  }

  @Test fun permanentErrorsAreLocalAndTransientErrorsRemainDistinct() = runTest {
    for ((status, label) in mapOf(404 to "不可用", 409 to "过期")) {
      val cards = ActionCards()
      cards.confirm(action, { _, _ -> throw httpError(status) }) { fail() }
      val value = cards.state.value.getValue("a1")
      assertTrue(value.blocked)
      assertTrue(value.error!!.contains(label))
    }
    assertTrue(httpError(401).apiMessage().contains("重新配对"))
    assertTrue(httpError(401).apiMessage(true).contains("配对码"))
    assertTrue(SocketTimeoutException().apiMessage().contains("超时"))
    assertTrue(IOException().apiMessage().contains("联网"))
    val dns = java.net.UnknownHostException().apply { initCause(IllegalStateException("platform DNS cause")) }
    assertEquals(IOException().apiMessage(), dns.apiMessage())
    assertTrue(IOException(httpError(502)).apiMessage().contains("服务端"))
  }
}
