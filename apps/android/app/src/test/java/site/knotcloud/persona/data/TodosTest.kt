package site.knotcloud.persona.data

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.*
import kotlinx.serialization.encodeToString
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response
import java.io.IOException

fun httpError(status: Int) = HttpException(Response.error<Unit>(status, """{"error":"not found"}""".toResponseBody()))

@OptIn(ExperimentalCoroutinesApi::class)
class TodosTest {
  private val json = createJson()
  private val page = json.decodeFromString<TodoPage>("""{
    "items":[{"id":"t1","title":"答复","status":"open","due_date":"2028-02-29","project_id":null}],
    "total":1,"offset":0,"limit":100
  }""")
  private open inner class Api : TodoApi {
    override suspend fun todos(limit: Int, offset: Int) = page
    override suspend fun changeTodo(id: String, value: TodoChange): TodoResponse = throw httpError(404)
    override suspend fun createTodo(value: TodoCreate) = TodoResponse("event", Todo("t2", value.title, "open"))
  }

  @Test fun oldServerRecoversAndOnlyCollection404IsHidden() = runTest {
    var error: Exception? = httpError(404)
    val api = object : Api() {
      override suspend fun todos(limit: Int, offset: Int): TodoPage = error?.let { throw it } ?: page
    }
    val todos = Todos(this) { api }
    todos.refresh()
    runCurrent()
    assertFalse(todos.state.value.available)
    assertNull(todos.state.value.error)
    error = IOException()
    todos.refresh()
    runCurrent()
    assertNotNull(todos.state.value.error)
    error = null
    todos.refresh()
    runCurrent()
    assertTrue(todos.state.value.available)
    val item = todos.state.value.items.single()
    assertEquals("2028-02-29", item.dueDate)
    todos.toggle(item)
    runCurrent()
    assertTrue(todos.state.value.available)
    assertNotNull(todos.state.value.error)
    assertEquals("open", todos.state.value.items.single().status)
    todos.clear()
    assertTrue(todos.state.value.items.isEmpty())
  }

  @Test fun pagedResultsAndAcknowledgedWrites() = runTest {
    var creates = 0
    val api = object : Api() {
      override suspend fun todos(limit: Int, offset: Int): TodoPage = when (offset) {
        0 -> page.copy(total = 2, limit = 1)
        1 -> TodoPage(listOf(Todo("other", "工作", "waiting")), 2, 1, 1)
        else -> error("unexpected offset")
      }
      override suspend fun createTodo(value: TodoCreate): TodoResponse {
        creates++
        assertEquals("""{"title":"买票","dueDate":"2028-03-01"}""", json.encodeToString(value))
        return super.createTodo(value)
      }
      override suspend fun changeTodo(id: String, value: TodoChange): TodoResponse {
        assertEquals("t2", id)
        assertEquals("done", value.status)
        assertTrue(value.reason.isNotBlank())
        return json.decodeFromString("""{"eventId":"event2","todo":{"id":"t2","title":"买票","status":"done"}}""")
      }
    }
    val todos = Todos(this) { api }
    todos.refresh("other")
    runCurrent()
    assertEquals(listOf("other", "t1"), todos.state.value.items.map { it.id })
    todos.edit(true)
    repeat(2) { todos.create(TodoCreate("买票", "2028-03-01")) }
    runCurrent()
    assertEquals(1, creates)
    todos.toggle(todos.state.value.items.first())
    runCurrent()
    assertEquals("done", todos.state.value.items.first().status)
  }

  @Test fun timeoutAfterCreateOnlyReadsBackUntilReview() = runTest {
    var writes = 0
    var reads = 0
    val api = object : Api() {
      override suspend fun todos(limit: Int, offset: Int): TodoPage {
        assertEquals(20, limit)
        reads++
        return if (writes == 0) TodoPage(emptyList(), 0, limit, offset) else page
      }
      override suspend fun createTodo(value: TodoCreate): TodoResponse {
        writes++
        throw java.net.SocketTimeoutException()
      }
    }
    val todos = Todos(this) { api }
    todos.refresh()
    runCurrent()
    todos.edit(true)
    todos.create(TodoCreate("答复"))
    runCurrent()
    assertEquals(2, reads)
    assertEquals("答复", todos.state.value.items.single().title)
    assertTrue(todos.state.value.needsReview)
    todos.edit(true)
    todos.create(TodoCreate("答复"))
    runCurrent()
    assertEquals(1, writes)
    todos.reviewed()
    assertFalse(todos.state.value.needsReview)
  }
}
