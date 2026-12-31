package site.knotcloud.persona.knowledge

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import okhttp3.ResponseBody
import retrofit2.http.*
import site.knotcloud.persona.video.parseVideoLink
import java.net.URI
import java.time.Instant
import java.time.LocalDate

private const val ROOT = "api/mobile/v1/knowledge"

interface KnowledgeApi {
  @GET("$ROOT/items") suspend fun knowledgeItems(
    @Query("q") q: String? = null, @Query("categoryId") category: String? = null,
    @Query("tag") tag: String? = null, @Query("date") date: String? = null,
  ): KnowledgePage
  @GET("$ROOT/items/{id}") suspend fun knowledgeItem(@Path("id") id: String): KnowledgeResult
  @POST("$ROOT/items") suspend fun archive(@Body body: JsonObject): ArchiveReceipt
  @PATCH("$ROOT/items/{id}") suspend fun revise(@Path("id") id: String, @Body body: JsonObject): KnowledgeResult
  @DELETE("$ROOT/items/{id}") suspend fun forget(@Path("id") id: String, @Query("revision") revision: Int)
  @GET("$ROOT/items/{id}/markdown") suspend fun markdown(@Path("id") id: String): ResponseBody
  @POST("$ROOT/categories") suspend fun addCategory(@Body body: JsonObject): CategoryResult
  @PATCH("$ROOT/categories/{id}") suspend fun changeCategory(@Path("id") id: String, @Body body: JsonObject): CategoryResult
  @DELETE("$ROOT/categories/{id}") suspend fun removeCategory(@Path("id") id: String)
  @POST("$ROOT/ask") suspend fun askKnowledge(@Body body: JsonObject): KnowledgeAnswer
}

@Serializable data class KnowledgePage(val items: List<KnowledgeCard>, val categories: List<Category>)
@Serializable data class Category(val id: String, val name: String, val parentId: String?)
@Serializable data class CategoryResult(val category: Category)
@Serializable data class KnowledgeResult(val item: KnowledgeCard)
@Serializable data class ArchiveReceipt(val item: KnowledgeCard, val created: Boolean)
@Serializable data class KnowledgeAnswer(val answer: String, val sources: List<Citation>)
@Serializable data class Citation(val id: String, val title: String, val url: String, val quote: String)
@Serializable data class KnowledgeCard(
  val id: String, val revision: Int, val url: String, val videoId: String?, val source: String,
  val title: String, val content: String, val note: String, val summary: String, val points: List<String>,
  val tags: List<String>, val categoryId: String?, val status: String, val createdAt: String, val updatedAt: String,
) {
  internal fun checked(expected: String = id) = apply {
    require(id.isNotBlank() && id == expected && revision > 0)
    Instant.parse(createdAt)
    Instant.parse(updatedAt)
  }
  internal fun draft() = ArchiveDraft(url, videoId, title, content, note, categoryId, tags.joinToString("，"))
}

internal data class Filters(
  val query: String = "", val category: String? = null, val tag: String = "", val day: LocalDate? = null,
)

internal data class ArchiveDraft(
  val url: String, val videoId: String? = null, val title: String = "", val content: String = "",
  val note: String = "", val category: String? = null, val tags: String = "",
) {
  fun body(previous: KnowledgeCard?, extract: Boolean) = buildJsonObject {
    if (previous == null) {
      if (videoId != null) put("videoId", videoId) else put("url", url)
      if (title.isNotBlank()) put("title", title.trim())
    } else {
      put("revision", previous.revision)
      if (title != previous.title) put("title", title.trim())
    }
    if (content != previous?.content.orEmpty()) put("content", content)
    if (note != previous?.note.orEmpty()) put("note", note)
    if (category != previous?.categoryId) put("categoryId", category)
    if (tags != previous?.tags.orEmpty().joinToString("，")) putJsonArray("tags") {
      tags.split(',', '，').map { it.trim() }.filter { it.isNotEmpty() }.distinct().forEach { add(it) }
    }
    if (extract) put("extract", true)
  }
}

// Do not let a lenient browser parser repair an ambiguous authority or interpret a custom scheme.
internal fun safeArticle(value: String): String? {
  if (value.length !in 1..2048 || value.any { it.isISOControl() || it.category == CharCategory.FORMAT }) return null
  val uri = runCatching { URI(value) }.getOrNull() ?: return null
  val host = uri.host?.lowercase() ?: return null
  if (!uri.scheme.equals("https", true) || !uri.rawAuthority.equals(host, true) ||
    '.' !in host || host.endsWith('.') || host.substringAfterLast('.').all { it.isDigit() } ||
    host.endsWith(".local") || host.endsWith(".localhost")) return null
  return value
}

internal fun sharedArticle(text: String): String? {
  if (text.length !in 1..8192 || parseVideoLink(text) != null) return null
  val start = Regex("https?://", RegexOption.IGNORE_CASE).findAll(text).singleOrNull()?.range?.first ?: return null
  val before = text.getOrNull(start - 1)
  if (before != null && !before.isWhitespace() && before !in "【】「」『』《》“”‘’（），。！？：、；[(<") return null
  val link = text.substring(start).takeWhile { !it.isWhitespace() && it !in "】」』》”’），。！？：、；]>" }
  return safeArticle(link.trimEnd('.', ',', '!', ';', '\'', ')'))
}
