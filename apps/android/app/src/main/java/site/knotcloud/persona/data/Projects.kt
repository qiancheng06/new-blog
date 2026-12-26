package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import retrofit2.HttpException
import retrofit2.http.*

interface ProjectApi {
  @GET("api/mobile/v1/projects/{id}/orca")
  suspend fun orca(@Path("id") id: String): OrcaOverview

  @POST("api/mobile/v1/projects/{id}/orca/commands")
  suspend fun command(@Path("id") id: String, @Body request: OrcaRequest): OrcaReceipt

  @GET("api/mobile/v1/projects")
  suspend fun projects(@Query("offset") offset: Int, @Query("limit") limit: Int = 50): ProjectPage

  @GET("api/mobile/v1/projects/{id}/progress")
  suspend fun timeline(@Path("id") id: String, @Query("offset") offset: Int): ProgressPage

  @POST("api/mobile/v1/projects/{id}/progress")
  suspend fun append(@Path("id") id: String, @Body change: ProgressChange): ProgressReceipt

  @POST("api/mobile/v1/projects/{id}/progress/{entry}/revert")
  suspend fun revert(@Path("id") id: String, @Path("entry") entry: String,
    @Body body: JsonObject = JsonObject(emptyMap())): ProgressReceipt
}

@Serializable data class ProjectPage(val items: List<Project>, val total: Int)
@Serializable data class ProgressPage(val items: List<ProgressEntry>, val total: Int)
@Serializable data class Project(
  val id: String, val name: String, val stage: String? = null, val progressPercent: Int? = null,
  val latestProgress: ProgressEntry? = null, val orcaBinding: OrcaBinding? = null,
)
@Serializable data class ProgressEntry(
  val id: String, val summary: String, val authorType: String? = null, val authorName: String? = null,
  val createdAt: String? = null, val stage: String? = null, val progressPercent: Int? = null,
  val nextStep: String? = null,
) {
  val badge get() = when (authorType) {
    "bot" -> "Bot · ${authorName?.takeIf { it.isNotBlank() } ?: "未署名"}"
    "user" -> "用户"
    else -> null
  }
}
@Serializable data class ProgressChange(val summary: String, val stage: String? = null, val progressPercent: Int? = null)
@Serializable data class ProgressReceipt(val project: Project)

internal data class ProjectsState(
  val page: ProjectPage? = null, val selected: String? = null, val timeline: ProgressPage? = null,
  val busy: Boolean = false, val message: String? = null,
)

internal class Projects(private val scope: CoroutineScope, private var api: ProjectApi?) {
  val bridge = ProjectOrca(scope, api)
  private val ui = MutableStateFlow(ProjectsState())
  val state = ui.asStateFlow()
  private var job: Job? = null

  fun clear() {
    bridge.clear()
    api = null
    job?.cancel()
    ui.value = ProjectsState()
  }

  private fun run(write: Boolean = false, work: suspend ProjectApi.() -> Unit) {
    val client = api ?: return
    if (ui.value.busy) return
    ui.value = ui.value.copy(busy = true, message = null)
    job = scope.launch {
      try {
        client.work()
        ensureActive()
        ui.value = ui.value.copy(busy = false)
      } catch (error: Exception) {
        ensureActive()
        val message = when {
          write && error.uncertainWrite() -> "结果未确认，请刷新核对后再操作"
          (error as? HttpException)?.code() == 404 -> "服务暂不支持或记录已不存在"
          else -> error.apiMessage()
        }
        ui.value = ui.value.copy(busy = false, message = message,
          timeline = ui.value.timeline.takeUnless { write })
      }
    }
  }

  fun list(more: Boolean = false) = run {
    bridge.reset()
    val previous = if (more) ui.value.page?.items.orEmpty() else emptyList()
    val page = projects(previous.size)
    currentCoroutineContext().ensureActive()
    ui.value = ui.value.copy(page = page.copy(items = (previous + page.items).distinctBy { it.id }),
      selected = null, timeline = null)
  }

  fun select(id: String, more: Boolean = false) = run {
    if (!more) bridge.select(id)
    val previous = if (more && ui.value.selected == id) ui.value.timeline?.items.orEmpty() else emptyList()
    ui.value = ui.value.copy(selected = id, timeline = ui.value.timeline.takeIf { more })
    val page = timeline(id, previous.size)
    currentCoroutineContext().ensureActive()
    ui.value = ui.value.copy(timeline = page.copy(items = (previous + page.items).distinctBy { it.id }))
  }

  fun change(request: ProgressChange? = null, entry: String? = null) {
    val id = ui.value.selected ?: return
    if (ui.value.timeline == null) return
    run(write = true) {
      val project = if (request != null) append(id, request).project else revert(id, requireNotNull(entry)).project
      currentCoroutineContext().ensureActive()
      check(project.id == id)
      bridge.select(id)
      val page = ui.value.page ?: return@run
      ui.value = ui.value.copy(page = page.copy(items = page.items.map { if (it.id == id) project else it }))
      val result = timeline(id, 0)
      currentCoroutineContext().ensureActive()
      ui.value = ui.value.copy(timeline = result)
    }
  }
}
