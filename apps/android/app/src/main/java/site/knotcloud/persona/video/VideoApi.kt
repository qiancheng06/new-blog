package site.knotcloud.persona.video

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.http.*
import site.knotcloud.persona.data.wordDay
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

internal val shanghai = ZoneId.of("Asia/Shanghai")
internal fun Instant.shanghaiTime(): String = atZone(shanghai).format(DateTimeFormatter.ofPattern("MM-dd HH:mm"))

data class VideoDraft(
  val platform: String, val url: String, val title: String, val purpose: String, val remindAt: String?,
)

@Serializable data class VideoItem(
  val id: String, val videoKey: String, val platform: String, val url: String,
  val title: String, val purpose: String, val status: String, val revision: Int,
  val remindAt: String? = null, val completedAt: String? = null,
) {
  internal val done get() = status == "done"
  internal fun draft() = VideoDraft(platform, url, title, purpose, remindAt)
  internal fun reviewDay() = completedAt?.let { Instant.parse(it).atZone(shanghai).wordDay() }
  internal fun verifiedLink() = parseVideoLink(url)?.takeIf {
    it.url == url && it.platform == platform && it.key == videoKey
  }
}

@Serializable data class VideoPage(val items: List<VideoItem>)
@Serializable data class VideoReceipt(val item: VideoItem, val created: Boolean)
@Serializable data class VideoResponse(val item: VideoItem)

interface VideoApi {
  @GET("api/mobile/v1/life/videos") suspend fun videos(): VideoPage
  @POST("api/mobile/v1/life/videos") suspend fun createVideo(@Body value: JsonObject): VideoReceipt
  @PATCH("api/mobile/v1/life/videos/{id}")
  suspend fun updateVideo(@Path("id") id: String, @Body value: JsonObject): VideoResponse
}

// The shared serializer omits null fields. An explicit null cancels a reminder.
internal suspend fun VideoApi.saveVideo(draft: VideoDraft) = createVideo(buildJsonObject {
  put("platform", draft.platform)
  put("url", draft.url)
  put("title", draft.title.trim())
  put("purpose", draft.purpose)
  put("remindAt", draft.remindAt)
})

internal fun VideoItem.patch(draft: VideoDraft, status: String = this.status) = buildJsonObject {
  put("revision", revision)
  if (draft.title.trim() != title) put("title", draft.title.trim())
  if (draft.purpose != purpose) put("purpose", draft.purpose)
  if (status != this@patch.status) put("status", status)
  if (draft.remindAt != remindAt) put("remindAt", draft.remindAt)
}
