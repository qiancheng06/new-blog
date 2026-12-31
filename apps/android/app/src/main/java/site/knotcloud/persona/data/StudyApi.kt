package site.knotcloud.persona.data

import kotlinx.serialization.Serializable
import retrofit2.http.*

interface StudyApi {
  @GET("api/mobile/v1/study/overview")
  suspend fun studyOverview(@Query("date") date: String? = null): StudyOverview

  @GET("api/mobile/v1/study/vocab-plan")
  suspend fun vocabPlan(@Query("refresh") refresh: Int? = null): VocabPlan

  @PUT("api/mobile/v1/study/vocab-plan")
  suspend fun updateVocabPlan(@Body change: VocabChange): VocabPlan

  @GET("api/mobile/v1/study/maimemo/diagnosis")
  suspend fun diagnosis(@Query("refresh") refresh: Int? = null): Diagnosis

  @GET("api/mobile/v1/study/outline")
  suspend fun outline(@Query("subjectId") subjectId: String): Outline

  @POST("api/mobile/v1/study/outline/nodes")
  suspend fun addNode(@Body request: NodeChange)

  @PATCH("api/mobile/v1/study/outline/nodes/{id}")
  suspend fun patchNode(@Path("id") id: String, @Body request: NodeChange)

  @DELETE("api/mobile/v1/study/outline/nodes/{id}")
  suspend fun deleteNode(@Path("id") id: String)

  @GET("api/mobile/v1/study/maimemo")
  suspend fun maimemo(@Query("refresh") refresh: Int? = null): MaimemoResponse

  @POST("api/mobile/v1/study/blocks/{id}/carryover")
  suspend fun carryBlock(@Path("id") id: String, @Body request: CarryRequest): CarryReceipt

  @POST("api/mobile/v1/study/carryover/reschedule")
  suspend fun carryBatch(@Body request: BatchRequest): BatchReceipt

  @PATCH("api/mobile/v1/study/plan")
  suspend fun patchPlan(@Body change: StageChange): PlanResponse

  @PATCH("api/mobile/v1/study/subjects/{id}")
  suspend fun patchSubject(@Path("id") id: String, @Body change: ActivationChange): SubjectResponse

  @GET("api/mobile/v1/study/blocks")
  suspend fun studyBlocks(@Query("startDate") startDate: String, @Query("endDate") endDate: String): StudyDay

  @POST("api/mobile/v1/study/blocks")
  suspend fun createBlock(@Body value: BlockWrite): BlockResponse

  @PATCH("api/mobile/v1/study/blocks/{id}")
  suspend fun patchBlock(@Path("id") id: String, @Body value: BlockWrite): BlockResponse

  @DELETE("api/mobile/v1/study/blocks/{id}")
  suspend fun deleteBlock(@Path("id") id: String): DeletedBlock

  @POST("api/mobile/v1/study/schedule/generate")
  suspend fun generate(@Body request: GenerateRequest): GeneratedSchedule
}

@Serializable data class StudyStage(val id: String, val name: String, val startDate: String? = null)

@Serializable data class StudyPlan(
  val id: String, val title: String, val examYear: Int, val examDate: String, val stage: String,
  val dailyTargetMinutes: Int, val targetSchool: String? = null, val targetMajor: String? = null,
  val stages: List<StudyStage>? = null, val stageId: String? = null, val autoStage: Boolean = false,
)

@Serializable data class StudySubject(
  val id: String, val key: String, val name: String, val color: String, val weeklyTargetMinutes: Int,
  val archived: Boolean = false,
  val activationState: String? = null, val totalNodes: Int? = null,
  val lectureDoneCount: Int? = null, val practiceDoneCount: Int? = null, val reviewDoneCount: Int? = null,
  val needsReviewCount: Int? = null, val weightedProgressPercent: Int? = null,
  // The PATCH receipt omits the statistics returned by overview.
  val weekDoneMinutes: Int = 0, val weekScheduledMinutes: Int = 0, val totalDoneMinutes: Int = 0,
)

@Serializable data class StudyBlock(
  val id: String?, val subjectId: String, val title: String, val date: String,
  val startsAt: String, val endsAt: String, val durationMinutes: Int, val status: String, val source: String,
  val completedAt: String? = null, val createdAt: String? = null, val updatedAt: String? = null,
  val dayOffset: Int = 0,
)

@Serializable data class StudyCourse(
  val occurrenceId: String, val courseId: String, val name: String, val location: String, val date: String,
  val startsAt: String, val endsAt: String, val weekNumber: Int, val overridden: Boolean, val color: String,
)

@Serializable data class StudyDay(val blocks: List<StudyBlock>, val courses: List<StudyCourse>)

@Serializable data class StudyWeek(
  val weekStart: String, val weekEnd: String, val scheduledBlocks: Int, val doneBlocks: Int,
  val scheduledMinutes: Int, val doneMinutes: Int, val activeTargetMinutes: Int? = null,
) {
  val targetMinutes get() = activeTargetMinutes ?: scheduledMinutes
}

@Serializable data class StudyOverview(
  val plan: StudyPlan, val daysUntilExam: Int, val subjects: List<StudySubject>,
  val todayBlocks: List<StudyBlock>, val todayCourses: List<StudyCourse>, val weekSummary: StudyWeek,
  val streakDays: Int, val currentStudyDate: String? = null, val dayCutoffHour: Int? = null,
  val vocabPlan: VocabToday? = null,
  val maimemo: OverviewMaimemo? = null, val carryover: BlockCarryover? = null,
) {
  val pending get() = carryover?.takeIf { it.unfinishedCount > 0 && it.unfinishedMinutes != null && it.blocks.isNotEmpty() }
  val plannedMinutes get() = todayBlocks.sumOf { it.durationMinutes }
  val capsule get() = "28 考研 · ${daysUntilExam} 天 · 今日 " +
    "${todayBlocks.count { it.status == "done" }}/${todayBlocks.count { it.status != "skipped" }} 块"
}

@Serializable data class BlockCarryover(
  val unfinishedCount: Int = 0, val unfinishedMinutes: Int? = null, val blocks: List<PendingBlock> = emptyList(),
) {
  val summary get() = "待弹性补学 · $unfinishedCount 项（$unfinishedMinutes 分）"
}

@Serializable data class PendingBlock(
  val id: String, val date: String, val subjectName: String, val title: String, val durationMinutes: Int,
  val dayOffset: Int = 0,
)

@Serializable data class CarryRequest(val action: String, val targetDate: String? = null)
@Serializable data class CarryReceipt(val block: StudyBlock, val replacement: StudyBlock? = null)
@Serializable data class BatchRequest(val targetDate: String? = null, val blockIds: List<String>? = null)
@Serializable data class Unplaced(val id: String, val reason: String)
@Serializable data class BatchReceipt(
  val targetDate: String, val rescheduledCount: Int, val unplacedCount: Int,
  val rescheduled: List<CarryReceipt>, val unplaced: List<Unplaced>,
)

@Serializable data class StageChange(
  val stage: String? = null, val stageId: String? = null,
  val stages: List<StudyStage>? = null, val autoStage: Boolean? = null,
)
@Serializable data class ActivationChange(val activationState: String)
@Serializable data class PlanResponse(val plan: StudyPlan)
@Serializable data class SubjectResponse(val subject: StudySubject)
@Serializable data class BlockResponse(val block: StudyBlock)
@Serializable data class DeletedBlock(val id: String, val deleted: Boolean)

@Serializable data class BlockWrite(
  val subjectId: String? = null, val title: String? = null, val date: String? = null,
  val startsAt: String? = null, val endsAt: String? = null, val status: String? = null,
  val allowOverlap: Boolean? = null,
)

@Serializable data class StudyConflict(val type: String, val id: String, val startsAt: String, val endsAt: String)
@Serializable data class StudyError(val conflicts: List<StudyConflict> = emptyList())

// dryRun has no default here. Even the preview must explicitly serialize true.
@Serializable data class GenerateRequest(val startDate: String, val endDate: String, val dryRun: Boolean)
@Serializable data class GeneratedSchedule(
  val dryRun: Boolean, val startDate: String, val endDate: String,
  val blocks: List<StudyBlock>, val generatedMinutes: Int,
)

@Serializable data class Outline(val subjectId: String, val nodes: List<OutlineNode?>? = null) {
  val roots get() = nodes.orEmpty().filterNotNull().filter { it.valid && it.parentId == null }
}

@Serializable data class OutlineNode(
  val id: String? = null, val title: String? = null, val parentId: String? = null,
  val lectureDone: Boolean? = null, val practiceDone: Boolean? = null, val reviewDone: Boolean? = null,
  val needsReview: Boolean? = null, val notes: String? = null, val children: List<OutlineNode?>? = null,
  val autoTrackedBy: String? = null, val autoProgress: AutoProgress? = null,
) {
  val tracked get() = autoTrackedBy == "maimemo"
  val valid get() = !id.isNullOrBlank() && !title.isNullOrBlank()
  val chapters get() = children.orEmpty().filterNotNull().filter { it.valid && it.parentId == id }
}

@Serializable data class NodeChange(
  val subjectId: String? = null, val parentId: String? = null, val title: String? = null,
  val lectureDone: Boolean? = null, val practiceDone: Boolean? = null, val reviewDone: Boolean? = null,
  val needsReview: Boolean? = null, val notes: String? = null,
)
