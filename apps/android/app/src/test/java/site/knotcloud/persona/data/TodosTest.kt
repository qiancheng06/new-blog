package site.knotcloud.persona.data

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.coroutines.test.*
import kotlinx.serialization.encodeToString
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response
import java.io.IOException
import java.time.LocalDate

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

  @Test fun chatRefreshCoalescesCancelsStaleReadsAndStopsOnDisconnect() = runTest {
    val old = CompletableDeferred<TodoPage>()
    var reads = 0
    val api = object : Api() {
      override suspend fun todos(limit: Int, offset: Int): TodoPage {
        reads++
        if (reads == 1) return withContext(NonCancellable) { old.await() }
        return page.copy(items = listOf(page.items.single().copy(status = "cancelled")))
      }
    }
    val todos = Todos(this) { api }
    todos.refresh()
    runCurrent()
    repeat(8) { todos.refresh(fromChat = true) }
    advanceUntilIdle()
    assertEquals(2, reads)
    assertTrue(todos.state.value.available)
    assertTrue(todos.state.value.items.isEmpty())
    old.complete(page)
    advanceUntilIdle()
    assertTrue(todos.state.value.items.isEmpty())
    todos.refresh(fromChat = true)
    todos.clear()
    advanceUntilIdle()
    assertEquals(2, reads)
    assertEquals(TodoState(), todos.state.value)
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
    assertTrue(todos.state.value.unsupported)
    assertNull(todos.state.value.error)
    error = IOException()
    todos.refresh()
    runCurrent()
    assertNotNull(todos.state.value.error)
    assertFalse(todos.state.value.unsupported)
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
        0 -> if (creates == 0) page.copy(total = 2, limit = 1) else
          TodoPage(page.items + Todo("other", "工作", "waiting") + Todo("t2", "买票", "open", "2028-03-01"), 3, limit, 0)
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
    repeat(2) { todos.create(TodoCreate("买票", "2028-03-01")) {} }
    runCurrent()
    assertEquals(1, creates)
    assertEquals("2028-03-01", todos.state.value.items.first().dueDate)
    todos.toggle(todos.state.value.items.first())
    runCurrent()
    assertEquals("done", todos.state.value.items.first().status)
  }

  @Test fun allPagesGroupByStatusAndDateWithoutDependingOnSelectedDate() = runTest {
    val today = LocalDate.of(2026, 12, 19)
    val items = listOf(
      Todo("n", "收纳", "open"), Todo("a", "晚", "waiting", "2027-01-02"),
      Todo("b", "今天", "waiting", today.toString()), Todo("c", "已办", "done", "2026-12-08"),
      Todo("d", "昨天", "open", "2026-12-18"), Todo("e", "取消", "cancelled"),
      Todo("f", "也在今天", "open", today.toString()), Todo("g", "早", "waiting", "2026-12-16"),
    ) + (1..40).map { Todo("later$it", "以后", "waiting") }
    val api = object : Api() {
      override suspend fun todos(limit: Int, offset: Int) = TodoPage(items.drop(offset).take(limit), items.size, limit, offset)
      override suspend fun changeTodo(id: String, value: TodoChange) =
        TodoResponse("event", items.first { it.id == id }.copy(status = value.status))
    }
    val todos = Todos(this) { api }
    todos.refresh()
    runCurrent()
    val groups = todos.state.value.items.groups()
    assertEquals(listOf("g", "d", "b", "f", "a", "n"), groups.active.take(6).map { it.id })
    assertEquals(listOf(DueKind.Overdue, DueKind.Overdue, DueKind.Today, DueKind.Today, DueKind.Other, null),
      groups.active.take(6).map { it.dueKind(today) })
    assertEquals(46, groups.active.size)
    assertEquals("later40", groups.active.last().id)
    assertEquals("c", groups.completed.single().id)
    todos.toggle(groups.active.first())
    runCurrent()
    val after = todos.state.value.items.groups()
    assertEquals(45, after.active.size)
    assertEquals(2, after.completed.size)
    todos.toggle(after.completed.single { it.id == "g" })
    runCurrent()
    val reopened = todos.state.value.items.groups()
    assertEquals("g", reopened.active.first().id)
    assertEquals("open", reopened.active.first().status)
    assertEquals(groups.completed, reopened.completed)
  }

  @Test fun secondPage404DoesNotHideARealFailureOrReplaceLastCompleteList() = runTest {
    var more = false
    val api = object : Api() {
      override suspend fun todos(limit: Int, offset: Int): TodoPage {
        if (offset > 0) throw httpError(404)
        return if (more) page.copy(total = 2) else page
      }
    }
    val todos = Todos(this) { api }
    todos.refresh()
    runCurrent()
    more = true
    todos.refresh()
    runCurrent()
    assertTrue(todos.state.value.available)
    assertFalse(todos.state.value.unsupported)
    assertNotNull(todos.state.value.error)
    assertEquals(page.items, todos.state.value.items)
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
    todos.create(TodoCreate("答复")) {}
    runCurrent()
    assertEquals(2, reads)
    assertEquals("答复", todos.state.value.items.single().title)
    assertTrue(todos.state.value.needsReview)
    todos.create(TodoCreate("答复")) {}
    runCurrent()
    assertEquals(1, writes)
    todos.reviewed()
    assertFalse(todos.state.value.needsReview)
  }
}
