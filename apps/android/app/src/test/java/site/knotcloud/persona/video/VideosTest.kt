package site.knotcloud.persona.video

import kotlinx.coroutines.*
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test
import site.knotcloud.persona.data.httpError
import java.io.IOException
import java.time.Instant
import java.time.LocalDate

@OptIn(ExperimentalCoroutinesApi::class)
class VideosTest {
  private val now = Instant.parse("2027-01-01T19:00:00Z")
  private val link = checkNotNull(parseVideoLink("https://www.douyin.com/video/7134567890123456789"))
  private val item = VideoItem("7026f4c9-9a11-4b72-9193-f680d32f52f9", link.key, link.platform,
    link.url, "示例课程", "study", "pending", 1, now.minusSeconds(60).toString())

  private class Fake(var row: VideoItem? = null) : VideoApi {
    var reads = 0
    var offline = false
    var syncs = 0
    val posts = mutableListOf<JsonObject>()
    val patches = mutableListOf<JsonObject>()
    var create: suspend () -> VideoReceipt = { error("unexpected create") }
    var update: () -> VideoItem = { error("unexpected update") }
    fun bind(scope: CoroutineScope) = Videos(scope, this) { syncs++ }

    override suspend fun videos(): VideoPage {
      reads++
      if (offline) throw IOException()
      return VideoPage(listOfNotNull(row))
    }
    override suspend fun createVideo(value: JsonObject): VideoReceipt {
      posts += value
      return create()
    }
    override suspend fun updateVideo(id: String, value: JsonObject): VideoResponse {
      patches += value
      check(id == row?.id)
      return VideoResponse(update().also { row = it })
    }
  }

  @Test fun concurrentConfirmationAndRepeatedShareKeepOneServerRecord() = runTest {
    val api = Fake()
    val videos = api.bind(this)
    videos.open(link)
    runCurrent()
    val draft = item.draft().copy(remindAt = now.toString())
    videos.edit(draft)
    videos.confirm(now)
    runCurrent()
    assertTrue(api.posts.isEmpty())
    api.create = { VideoReceipt(item, false) } // Another device saved it after preview.
    videos.edit(draft.copy(remindAt = null))
    repeat(2) { videos.confirm(now) }
    runCurrent()
    assertEquals(1, api.posts.size)
    assertEquals(item, videos.state.value.items.single())
    assertEquals(item.draft(), videos.state.value.draft)
    assertEquals(1, api.syncs)
    videos.close()
    api.row = item
    videos.open(link)
    runCurrent()
    assertEquals(item, videos.state.value.editing)
    videos.confirm(now)
    runCurrent()
    assertEquals(1, api.posts.size)
    assertTrue(api.patches.isEmpty())
  }

  @Test fun completionUsesShanghaiStudyDayAndReplayClearsExpiredReminderOrReschedules() = runTest {
    val api = Fake(item)
    val videos = api.bind(this)
    videos.open(link)
    runCurrent()
    val done = item.copy(status = "done", revision = 2, completedAt = now.minusSeconds(1).toString())
    api.update = { done }
    videos.complete()
    runCurrent()
    assertEquals(Json.parseToJsonElement("""{"revision":1,"status":"done"}"""), api.patches.single())
    assertEquals(LocalDate.of(2027, 1, 1), videos.state.value.editing?.reviewDay())
    assertEquals(LocalDate.of(2027, 1, 2), done.copy(completedAt = now.toString()).reviewDay())
    api.update = { item.copy(revision = 3, remindAt = null) }
    videos.replay(now)
    runCurrent()
    assertEquals(Json.parseToJsonElement("""{"revision":2,"status":"pending","remindAt":null}"""), api.patches.last())

    api.update = { done.copy(revision = 4, remindAt = null) }
    videos.complete()
    runCurrent()
    val later = "2027-01-01T20:30:00Z"
    videos.edit(done.draft().copy(remindAt = later))
    api.update = { item.copy(revision = 5, remindAt = later) }
    videos.replay(now)
    runCurrent()
    assertEquals(Json.parseToJsonElement("""{"revision":4,"status":"pending","remindAt":"$later"}"""), api.patches.last())
    api.update = { item.copy(revision = 6, remindAt = "2027-01-01T20:45:00Z") }
    videos.postpone(now)
    runCurrent()
    assertEquals(Json.parseToJsonElement("""{"revision":5,"remindAt":"2027-01-01T20:45:00Z"}"""), api.patches.last())
    assertEquals(5, api.syncs)
  }

  @Test fun rescheduleCancelAndCompleteEachRefreshOnceDespiteDoubleTap() = runTest {
    val api = Fake(item)
    val videos = api.bind(this)
    videos.open(link)
    runCurrent()
    val later = now.plusSeconds(3600).toString()
    val moved = item.copy(revision = 2, remindAt = later)
    val cancelled = moved.copy(revision = 3, remindAt = null)
    for (next in listOf(moved, cancelled)) {
      api.update = { next }
      videos.edit(next.draft())
      repeat(2) { videos.confirm(now) }
      runCurrent()
    }
    api.update = { cancelled.copy(revision = 4, status = "done", completedAt = now.toString()) }
    repeat(2) { videos.complete() }
    runCurrent()
    assertEquals(listOf(
      """{"revision":1,"remindAt":"$later"}""",
      """{"revision":2,"remindAt":null}""",
      """{"revision":3,"status":"done"}""",
    ).map { Json.parseToJsonElement(it) }, api.patches)
    assertEquals(3, api.syncs)
    assertTrue(api.posts.isEmpty())
    assertEquals(now.toString(), videos.state.value.items.single().completedAt)
  }

  @Test fun conflictReloadsNewerRevisionWithoutRepeatingTheWrite() = runTest {
    val api = Fake(item)
    val videos = api.bind(this)
    videos.open(link)
    runCurrent()
    api.row = item.copy(revision = 2, title = "另一端修改")
    api.update = { throw httpError(409) }
    videos.postpone(now)
    runCurrent()
    assertEquals(Json.parseToJsonElement("""{"revision":1,"remindAt":"2027-01-01T19:15:00Z"}"""), api.patches.single())
    assertEquals(2, api.reads)
    assertEquals(api.row, videos.state.value.editing)
    assertEquals(api.row?.draft(), videos.state.value.draft)
  }

  @Test fun offlinePreviewAndLostReceiptRequireReadbackBeforeAnotherWrite() = runTest {
    val api = Fake().apply { offline = true }
    val videos = api.bind(this)
    videos.open(link)
    runCurrent()
    assertNotNull(videos.state.value.error)
    assertEquals(link, videos.state.value.link)
    videos.confirm(now)
    runCurrent()
    assertTrue(api.posts.isEmpty())
    api.offline = false
    videos.refresh()
    runCurrent()
    api.create = {
      api.row = item
      throw IOException()
    }
    videos.confirm(now)
    runCurrent()
    assertEquals(3, api.reads)
    assertEquals(item, videos.state.value.editing)
    assertEquals(1, api.posts.size)
  }

  @Test fun rejectedPairingBlocksFurtherWritesAndClearsList() = runTest {
    val api = Fake(item)
    val videos = api.bind(this)
    videos.open(link)
    runCurrent()
    api.update = { throw httpError(401) }
    videos.complete()
    runCurrent()
    assertTrue(videos.state.value.items.isEmpty())
    assertTrue(videos.state.value.error.orEmpty().contains("重新配对"))
    videos.complete()
    runCurrent()
    assertEquals(1, api.patches.size)
    assertEquals(0, api.syncs)
  }

  @Test fun disconnectDiscardsLateSuccessEvenIfTransportIgnoresCancellation() = runTest {
    val api = Fake()
    val videos = api.bind(this)
    val gate = CompletableDeferred<Unit>()
    api.create = {
      withContext(NonCancellable) { gate.await() }
      VideoReceipt(item, true)
    }
    videos.open(link)
    runCurrent()
    videos.confirm(now)
    runCurrent()
    assertEquals(1, api.posts.size)
    videos.clear()
    gate.complete(Unit)
    runCurrent()
    assertEquals(VideoState(), videos.state.value)
    assertEquals(0, api.syncs)
  }
}
