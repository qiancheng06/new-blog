package site.knotcloud.persona.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import retrofit2.HttpException
import retrofit2.http.*

interface ReminderApi {
  @GET("api/mobile/v1/reminders")
  suspend fun reminders(@Query("windowHours") hours: Int = 48): ReminderProjection

  @POST("api/mobile/v1/reminders/{key}/action")
  suspend fun reminderAction(@Path(value = "key", encoded = true) encodedKey: String,
    @Body value: ReminderAction): ActionReceipt

  @PUT("api/mobile/v1/reminders/preferences")
  suspend fun reminderPreferences(@Body patch: JsonObject): ReminderSettings
}

@Serializable data class ReminderItem(
  val reminderKey: String, val deliveryKey: String, val title: String, val effectiveFireAt: String,
  val targetRoute: String, val body: String = "", val status: String = "active", val muted: Boolean = false,
  val sourceId: String? = null, val sourceKind: String? = null,
)
@Serializable data class ReminderOptions(val enabled: Boolean = true)
@Serializable data class ReminderProjection(
  val due: List<ReminderItem>, val upcoming: List<ReminderItem>, val muted: Boolean,
  val mutedUntil: String? = null, val preferences: ReminderOptions = ReminderOptions(),
  val unreadCount: Int = 0,
)
@Serializable data class ReminderAction(val action: String, val snoozeMinutes: Int? = null)
@Serializable data class ActionReceipt(val ok: Boolean, val state: ActionState)
@Serializable data class ActionState(val reminderKey: String, val deliveryKey: String? = null,
  val effectiveFireAt: String? = null, val snoozedUntil: String? = null)
@Serializable data class ReminderSettings(val ok: Boolean, val preferences: ReminderOptions,
  val muted: Boolean, val mutedUntil: String? = null)

internal suspend fun ReminderApi.projectionOrLegacy(): ReminderProjection? = try {
  reminders()
} catch (e: HttpException) {
  if (e.code() == 404) null else throw e
}

internal suspend fun ReminderApi.act(key: String, action: String): ActionState {
  require(action == "dismiss" || action == "snooze")
  require(key.contains(':'))
  val encoded = java.net.URLEncoder.encode(key, "UTF-8").replace("+", "%20")
  val result = reminderAction(encoded, ReminderAction(action, 15.takeIf { action == "snooze" }))
  check(result.ok && result.state.reminderKey == key)
  return result.state
}
