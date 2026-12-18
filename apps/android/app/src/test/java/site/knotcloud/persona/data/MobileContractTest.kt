package site.knotcloud.persona.data

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.encodeToString
import okhttp3.MediaType.Companion.toMediaType
import org.junit.Assert.*
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.time.ZoneId
import java.time.ZoneOffset

// Five Mobile v1 response examples from the server contract at aeadaed1.
class MobileContractTest {
  private val json = createJson()

  @Test fun timedClubMeetingAndConfirmation() {
    val chat = json.decodeFromString<ChatResponse>("""
    {
      "reply":"[mock companion] 帮我记录下周一晚上有社团大会",
      "eventId":"input1","replyEventId":"reply1","duplicate":false,
      "conversationJobId":"job1","conversationJobStatus":"succeeded",
      "actions":[{
        "actionId":"a1","sourceEventId":"input1","kind":"calendar",
        "draft":{"title":"社团大会","tagId":"personal","schedule":{
          "kind":"timed","startsAt":"2027-03-08T11:00:00.000Z",
          "endsAt":"2027-03-08T13:00:00.000Z","timeZone":"Asia/Shanghai"
        }}
      }]
    }
    """)
    val action = chat.suggestions().single()
    val schedule = action.draft.schedule!!
    assertEquals("a1", action.actionId)
    assertEquals("社团大会", action.draft.title)
    assertEquals("2027-03-08 19:00 至 21:00", schedule.local(ZoneId.of("Asia/Shanghai")).label)
    assertEquals(schedule.local(ZoneOffset.UTC), schedule.copy(
      startsAt = "2027-03-08T19:00:00+08:00", endsAt = "2027-03-08T21:00:00+08:00"
    ).local(ZoneOffset.UTC))
    val review = schedule.reviewLabel(ZoneOffset.UTC)
    assertTrue(review.contains("11:00 至 13:00") && review.contains("Asia/Shanghai · 2027-03-08 19:00 至 21:00"))
    val receipt = json.decodeFromString<Confirmation>("""{"eventId":"audit1","kind":"calendar","targetId":"calendar1","duplicate":false}""")
    assertEquals(Confirmation("audit1", "calendar", "calendar1", false), receipt)
    assertEquals("""{"requestId":"confirm-club"}""", json.encodeToString(ConfirmRequest("confirm-club")))
  }

  @Test fun todoCreationPageAndStateChange() {
    val created = json.decodeFromString<TodoResponse>("""
    {"eventId":"e1","todo":{
      "id":"t1","source_event_id":"e1","title":"交周报","due_date":"2027-03-02","status":"open",
      "project_id":"p1","project_event_id":null,"project_reason":"",
      "state_event_id":null,"state_reason":"","created_at":"2027-03-01 01:00:00",
      "updated_at":"2027-03-01 01:00:00","completed_at":null,"cancelled_at":null
    }}
    """)
    val page = json.decodeFromString<TodoPage>("""
    {"items":[{
      "id":"t1","source_event_id":"e1","title":"交周报","due_date":"2027-03-02","status":"open",
      "project_id":"p1","project_event_id":null,"project_reason":"",
      "state_event_id":null,"state_reason":"","created_at":"2027-03-01 01:00:00",
      "updated_at":"2027-03-01 01:00:00","completed_at":null,"cancelled_at":null
    }],"total":1,"limit":1,"offset":0}
    """)
    val updated = json.decodeFromString<TodoResponse>("""
    {"eventId":"e2","todo":{
      "id":"t1","source_event_id":"e1","title":"交周报","due_date":"2027-03-02","status":"waiting",
      "project_id":"p1","project_event_id":null,"project_reason":"",
      "state_event_id":"e2","state_reason":"等回信","created_at":"2027-03-01 01:00:00",
      "updated_at":"2027-03-01 01:05:00","completed_at":null,"cancelled_at":null
    }}
    """)
    assertEquals("e1", created.eventId)
    assertEquals(Todo("t1", "交周报", "open", "2027-03-02", "p1"), created.todo)
    assertEquals(created.todo, page.items.single())
    assertEquals(created.todo.copy(status = "waiting"), updated.todo)
    assertEquals("""{"title":"交周报","dueDate":"2027-03-02","projectId":"p1"}""",
      json.encodeToString(TodoCreate("交周报", "2027-03-02", "p1")))
    assertEquals("""{"status":"waiting","reason":"等回信"}""", json.encodeToString(TodoChange("waiting", "等回信")))
    val free = json.decodeFromString<Todo>("""{"id":"t","title":"买票","status":"open","due_date":null,"project_id":null,"project_name":null}""")
    assertNull(free.projectId)
    assertNull(free.dueDate)
  }

  @Test fun serviceUnavailableMustNotReplayCreate() {
    MockWebServer().use { server ->
      server.enqueue(MockResponse().setResponseCode(503).addHeader("Retry-After", "0"))
      server.enqueue(MockResponse().setResponseCode(409))
      val api = Retrofit.Builder().baseUrl(server.url("/persona-api/")).client(clientBuilder().build())
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(MobileApi::class.java)
      val error = assertThrows(HttpException::class.java) { runBlocking { api.createTodo(TodoCreate("买票")) } }
      assertEquals(503, error.code())
      assertEquals(1, server.requestCount)
      val request = server.takeRequest()
      assertEquals("POST /persona-api/api/mobile/v1/todos HTTP/1.1", request.requestLine)
      assertEquals("""{"title":"买票"}""", request.body.readUtf8())
    }
  }
}
