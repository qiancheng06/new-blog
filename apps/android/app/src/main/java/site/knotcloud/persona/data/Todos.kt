package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.HttpException
import retrofit2.http.*
import java.time.LocalDate

@Serializable data class Todo(
  val id: String,
  val title: String,
  val status: String,
  @SerialName("due_date") val dueDate: String? = null,
  @SerialName("project_id") val projectId: String? = null,
  @SerialName("project_name") val projectName: String? = null,
)

@Serializable data class TodoPage(val items: List<Todo>, val total: Int, val limit: Int, val offset: Int)
@Serializable data class TodoCreate(val title: String, val dueDate: String? = null, val projectId: String? = null)
@Serializable data class TodoChange(val status: String, val reason: String)
@Serializable data class TodoResponse(val eventId: String, val todo: Todo)

interface TodoApi {
  @GET("api/mobile/v1/todos")
  suspend fun todos(@Query("limit") limit: Int, @Query("offset") offset: Int): TodoPage
  @POST("api/mobile/v1/todos")
  suspend fun createTodo(@Body value: TodoCreate): TodoResponse
  @PATCH("api/mobile/v1/todos/{id}")
  suspend fun changeTodo(@Path("id") id: String, @Body value: TodoChange): TodoResponse
}

data class TodoState(
  val available: Boolean = false,
  val loading: Boolean = false,
  val writing: Boolean = false,
  val items: List<Todo> = emptyList(),
  val error: String? = null,
  val unsupported: Boolean = false,
  val reviewTitle: String? = null,
) {
  val needsReview get() = reviewTitle != null
}

internal data class TodoGroups(val active: List<Todo>, val completed: List<Todo>)

internal fun List<Todo>.groups(): TodoGroups {
  // ISO civil dates sort chronologically. This places all overdue dates first, then
  // today, future dates and undated items. Equal dates retain the server order.
  val active = filter { it.status == "open" || it.status == "waiting" }
    .sortedWith(compareBy(nullsLast()) { it.dueDate })
  return TodoGroups(active, filter { it.status == "done" })
}

internal enum class DueKind { Overdue, Today, Other }

internal fun Todo.dueKind(today: LocalDate) = when {
  dueDate == null -> null
  status == "done" -> DueKind.Other
  dueDate < today.toString() -> DueKind.Overdue
  dueDate == today.toString() -> DueKind.Today
  else -> DueKind.Other
}

class Todos(private val scope: CoroutineScope, private val apiProvider: () -> TodoApi?) {
  private val ui = MutableStateFlow(TodoState())
  val state = ui.asStateFlow()
  private var readJob: Job? = null
  private var writeJob: Job? = null

  fun clear() {
    readJob?.cancel()
    writeJob?.cancel()
    ui.value = TodoState()
  }

  fun refresh(focus: String? = null, fromChat: Boolean = false) {
    val api = apiProvider() ?: return
    readJob?.cancel()
    ui.value = ui.value.copy(loading = true, error = null)
    readJob = scope.launch {
      // Coalesce bursts across conversations. Cancel the old read before waiting so it cannot publish.
      if (fromChat) delay(150)
      // Read after an in-flight PATCH, so an older GET cannot undo the acknowledged state.
      writeJob?.join()
      val items = mutableListOf<Todo>()
      val result = runCatching {
        do {
          val page = api.todos(limit = 20, offset = items.size)
          ensureActive()
          check(page.offset == items.size)
          check(page.items.isNotEmpty() || items.size >= page.total)
          items.addAll(page.items)
        } while (page.items.isNotEmpty() && items.size < page.total)
      }
      ensureActive()
      val error = result.exceptionOrNull()
      ui.value = when {
        // Only a missing collection endpoint on an old server disables this feature.
        items.isEmpty() && (error as? HttpException)?.code() == 404 ->
          TodoState(unsupported = true, reviewTitle = ui.value.reviewTitle)
        error != null -> ui.value.copy(loading = false, unsupported = false, error = error.apiMessage())
        else -> ui.value.copy(available = true, loading = false, unsupported = false,
          items = items.distinctBy { it.id }.filter { it.status != "cancelled" }.sortedBy { it.id != focus })
      }
    }
  }

  fun reviewed() {
    if (ui.value.available && !ui.value.loading && ui.value.error == null) ui.value = ui.value.copy(reviewTitle = null)
  }

  fun create(value: TodoCreate, onResult: (Throwable?) -> Unit) {
    write(value.title, onResult) { it.createTodo(value) }
  }

  fun toggle(todo: Todo) {
    val change = if (todo.status == "done") TodoChange("open", "手机端重新打开待办")
      else TodoChange("done", "手机端勾选完成")
    write(todo.title) { it.changeTodo(todo.id, change) }
  }

  private fun write(title: String, onCreate: ((Throwable?) -> Unit)? = null, request: suspend (TodoApi) -> TodoResponse) {
    val api = apiProvider()
    if (api == null || !ui.value.available || ui.value.loading || ui.value.writing || ui.value.needsReview) {
      onCreate?.invoke(IllegalStateException())
      return
    }
    ui.value = ui.value.copy(writing = true, error = null)
    writeJob = scope.launch {
      val result = runCatching { request(api).todo }
      ensureActive()
      ui.value = ui.value.copy(writing = false)
      result.onSuccess { item ->
        val previous = ui.value.items
        val items = if (onCreate != null) listOf(item) + previous.filterNot { it.id == item.id }
          else previous.map { if (it.id == item.id) item else it }
        ui.value = ui.value.copy(items = items)
        if (onCreate != null) refresh(item.id)
      }.onFailure { error ->
        if (error.uncertainWrite()) {
          // No idempotency key exists for todo writes. Only replay the collection GET.
          ui.value = ui.value.copy(reviewTitle = title)
          refresh()
        } else if (onCreate == null) ui.value = ui.value.copy(error = error.apiMessage())
      }
      onCreate?.invoke(result.exceptionOrNull())
    }
  }
}
