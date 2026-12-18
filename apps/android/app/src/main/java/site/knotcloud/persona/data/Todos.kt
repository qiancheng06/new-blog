package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.HttpException
import retrofit2.http.*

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
  val editing: Boolean = false,
  val needsReview: Boolean = false,
)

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

  fun refresh(focus: String? = null) {
    val api = apiProvider() ?: return
    readJob?.cancel()
    ui.value = ui.value.copy(loading = true, error = null)
    readJob = scope.launch {
      // Read after an in-flight PATCH, so an older GET cannot undo the acknowledged state.
      writeJob?.join()
      val items = mutableListOf<Todo>()
      val result = runCatching {
        do {
          val page = api.todos(limit = 20, offset = items.size)
          ensureActive()
          check(page.offset == items.size)
          items.addAll(page.items)
        } while (page.items.isNotEmpty() && items.size < page.total)
      }
      ensureActive()
      val error = result.exceptionOrNull()
      ui.value = when {
        // Only a missing collection endpoint on an old server disables this feature.
        items.isEmpty() && (error as? HttpException)?.code() == 404 -> TodoState()
        error != null -> ui.value.copy(loading = false, error = error.apiMessage())
        else -> ui.value.copy(available = true, loading = false,
          items = items.distinctBy { it.id }.filter { it.status != "cancelled" }.sortedBy { it.id != focus })
      }
    }
  }

  fun edit(open: Boolean) {
    if (!ui.value.writing && !ui.value.needsReview) ui.value = ui.value.copy(editing = open, error = null)
  }

  fun reviewed() {
    if (!ui.value.loading && ui.value.error == null) ui.value = ui.value.copy(needsReview = false)
  }

  fun create(value: TodoCreate) {
    if (ui.value.editing) write { it.createTodo(value) }
  }

  fun toggle(todo: Todo) {
    val change = if (todo.status == "done") TodoChange("open", "手机端重新打开待办")
      else TodoChange("done", "手机端勾选完成")
    write { it.changeTodo(todo.id, change) }
  }

  private fun write(request: suspend (TodoApi) -> TodoResponse) {
    val api = apiProvider() ?: return
    if (!ui.value.available || ui.value.loading || ui.value.writing || ui.value.needsReview) return
    ui.value = ui.value.copy(writing = true, error = null)
    writeJob = scope.launch {
      val result = runCatching { request(api).todo }
      ensureActive()
      ui.value = ui.value.copy(writing = false)
      result.onSuccess { item ->
        val previous = ui.value.items
        val items = if (ui.value.editing) listOf(item) + previous.filterNot { it.id == item.id }
          else previous.map { if (it.id == item.id) item else it }
        ui.value = ui.value.copy(items = items, editing = false)
      }.onFailure { error ->
        if (error.uncertainWrite()) {
          // No idempotency key exists for todo writes. Only replay the collection GET.
          ui.value = ui.value.copy(editing = false, needsReview = true)
          refresh()
        } else ui.value = ui.value.copy(error = error.apiMessage())
      }
    }
  }
}
