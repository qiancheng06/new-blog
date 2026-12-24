package site.knotcloud.persona.data

import kotlinx.serialization.Serializable
import retrofit2.http.*

interface StudyApi {
  @GET("api/mobile/v1/study/overview")
  suspend fun studyOverview(@Query("date") date: String): StudyOverview

  @GET("api/mobile/v1/study/maimemo")
  suspend fun maimemo(@Query("refresh") refresh: Int? = null): MaimemoResponse

  @PATCH("api/mobile/v1/study/plan")
  suspend fun patchPlan(@Body change: StageChange): PlanResponse

  @PATCH("api/mobile/v1/study/subjects/{id}")
  suspend fun patchSubject(@Path("id") id: String, @Body change: UnitChange): SubjectResponse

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

@Serializable data class StudyPlan(
  val id: String, val title: String, val examYear: Int, val examDate: String, val stage: String,
  val dailyTargetMinutes: Int, val targetSchool: String? = null, val targetMajor: String? = null,
)

@Serializable data class StudySubject(
  val id: String, val key: String, val name: String, val color: String, val weeklyTargetMinutes: Int,
  val unitLabel: String, val totalUnits: Int, val completedUnits: Int, val archived: Boolean,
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
  val scheduledMinutes: Int, val doneMinutes: Int,
)

@Serializable data class StudyOverview(
  val plan: StudyPlan, val daysUntilExam: Int, val subjects: List<StudySubject>,
  val todayBlocks: List<StudyBlock>, val todayCourses: List<StudyCourse>, val weekSummary: StudyWeek,
  val streakDays: Int,
) {
  val plannedMinutes get() = todayBlocks.sumOf { it.durationMinutes }
  val capsule get() = "28 考研 · ${daysUntilExam} 天 · 今日 " +
    "${todayBlocks.count { it.status == "done" }}/${todayBlocks.count { it.status != "skipped" }} 块"
}

@Serializable data class StageChange(val stage: String)
@Serializable data class UnitChange(val completedUnits: Int)
@Serializable data class PlanResponse(val plan: StudyPlan)
@Serializable data class SubjectResponse(val subject: StudySubject)
@Serializable data class BlockResponse(val block: StudyBlock)
@Serializable data class DeletedBlock(val id: String, val deleted: Boolean)

@Serializable data class BlockWrite(
  val subjectId: String? = null, val title: String? = null, val date: String? = null,
  val startsAt: String? = null, val endsAt: String? = null, val status: String? = null,
  val incrementUnits: Int? = null, val allowOverlap: Boolean? = null,
)

@Serializable data class StudyConflict(val type: String, val id: String, val startsAt: String, val endsAt: String)
@Serializable data class StudyError(val conflicts: List<StudyConflict> = emptyList())

// dryRun has no default here. Even the preview must explicitly serialize true.
@Serializable data class GenerateRequest(val startDate: String, val endDate: String, val dryRun: Boolean)
@Serializable data class GeneratedSchedule(
  val dryRun: Boolean, val startDate: String, val endDate: String,
  val blocks: List<StudyBlock>, val generatedMinutes: Int,
)
