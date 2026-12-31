package site.knotcloud.persona.knowledge

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import kotlinx.serialization.json.*
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test
import site.knotcloud.persona.data.AppUpdatesTest
import site.knotcloud.persona.data.Session
import java.time.LocalDate

class KnowledgeTest {
  private val url = "https://example.org/read"
  private val root = "/persona-api/api/mobile/v1/knowledge"
  private fun card(rev: Int = 1) = """
    {"id":"a","revision":$rev,"url":"$url","videoId":null,"source":"web","title":"版本$rev",
     "content":"","note":"","summary":"","points":[],"tags":[],"categoryId":"c","status":"failed",
     "createdAt":"2026-03-01T18:59:59Z","updatedAt":"2026-03-01T19:00:00Z","future":true}
  """
  private fun MockWebServer.reply(body: String, code: Int = 200) {
    enqueue(MockResponse().setResponseCode(code).setBody(body))
  }
  private fun MockWebServer.library(scope: CoroutineScope) = Knowledge(scope, Session(AppUpdatesTest.TestTokens().apply {
    base = "http://localhost:$port/persona-api/"
  }).client().api)

  private fun MockWebServer.expect(method: String, path: String, body: String? = null) {
    val call = takeRequest()
    assertEquals("Bearer test-access", call.getHeader("Authorization"))
    assertEquals(method, call.method)
    assertEquals(root + path, call.path)
    if (body != null) assertEquals(Json.parseToJsonElement(body), Json.parseToJsonElement(call.body.readUtf8()))
  }
  private suspend fun Knowledge.done() = withTimeout(5000) { state.first { !it.busy } }

  @Test fun routesOnlySinglePublicLinks() {
    assertEquals(url, sharedArticle("取件 123 $url。"))
    for (text in listOf("12345", "$url $url", "https://v.douyin.com/Abc123/",
      "https://www.bilibili.com/video/BV1Ab4xyZ789", "https://a@example.org", "https://127.0.0.1")) {
      assertNull(text, sharedArticle(text))
    }
    assertEquals("""{"videoId":"vid"}""", ArchiveDraft(url, "vid").body(null, false).toString())
  }

  @Test fun previewDuplicateConflictAndExplicitRetry() = runBlocking {
    MockWebServer().use { server ->
      val model = server.library(this)
      server.reply("""{"items":[],"categories":[]}""")
      model.open(ArchiveDraft(url))
      assertTrue(model.done().canSave)
      server.expect("GET", "/items")
      server.reply("""{"created":false,"item":${card()}}""")
      model.save()
      val first = model.done().selected!!
      assertTrue(first.meta(emptyList()).endsWith("2026-03-01"))
      server.expect("POST", "/items", """{"url":"$url"}""")
      model.edit(first.draft().copy(note = "笔记", category = null))
      server.reply("{}", 409)
      server.reply("""{"item":${card(2)}}""")
      model.save()
      assertEquals(2, model.done().conflict!!.revision)
      server.expect("PATCH", "/items/a", """{"revision":1,"categoryId":null,"note":"笔记"}""")
      server.expect("GET", "/items/a")
      model.reconcile()
      assertEquals("版本2", model.done().draft!!.title)
      server.reply("""{"item":${card(3)}}""")
      model.save(extract = true)
      assertEquals(3, model.done().selected!!.revision)
      server.expect("PATCH", "/items/a", """{"revision":2,"categoryId":null,"note":"笔记","extract":true}""")
      server.reply("", 204)
      model.remove()
      assertNull(model.done().selected)
      server.expect("DELETE", "/items/a?revision=3")
    }
  }

  @Test fun categoryMarkdownAndUnconfirmedSave() = runBlocking {
    MockWebServer().use { server ->
      val model = server.library(this)
      server.reply("""{"items":[],"categories":[]}""")
      model.open(ArchiveDraft(url))
      model.done()
      server.expect("GET", "/items")
      server.reply("""{"category":{"id":"c","name":"资料","parentId":null}}""", 201)
      model.category(null, "资料", null)
      assertEquals("c", model.done().draft!!.category)
      server.expect("POST", "/categories", """{"name":"资料","parentId":null}""")
      server.reply("{}", 503)
      model.save()
      assertNotNull(model.done().draft)
      server.expect("POST", "/items", """{"url":"$url","categoryId":"c"}""")
      server.reply("""{"items":[],"categories":[{"id":"c","name":"资料","parentId":null}]}""")
      model.refresh()
      model.done()
      server.expect("GET", "/items")
      server.reply("""{"item":${card()},"created":true}""", 201)
      model.save()
      assertEquals("a", model.done().page.items.single().id)
      server.expect("POST", "/items", """{"url":"$url","categoryId":"c"}""")
      server.enqueue(MockResponse().setHeader("Content-Type", "text/markdown").setBody("# 标题"))
      model.showMarkdown()
      assertEquals("# 标题", model.done().markdown)
      server.expect("GET", "/items/a/markdown")
    }
  }

  @Test fun oldServerRetrySearchAskAndRebind() = runBlocking {
    MockWebServer().use { server ->
      val model = server.library(this)
      server.reply("{}", 404)
      model.open()
      assertFalse(model.done().loaded)
      server.expect("GET", "/items")
      server.reply("""{"items":[${card()}],"categories":[]}""")
      model.refresh(Filters("a b", "c", "t", LocalDate.parse("2026-03-01")))
      assertTrue(model.done().loaded)
      server.expect("GET", "/items?q=a%20b&categoryId=c&tag=t&date=2026-03-01")
      model.askMode(true)
      server.reply("""{"answer":"result","sources":[{"id":"a","title":"A","url":"$url","quote":"evidence"}]}""")
      model.ask("test")
      assertEquals("evidence", model.done().answer!!.sources.single().quote)
      server.expect("POST", "/ask", """{"question":"test"}""")
      server.enqueue(MockResponse().setBody("""{"item":${card()}}""").setBodyDelay(200, java.util.concurrent.TimeUnit.MILLISECONDS))
      model.select("a")
      withContext(Dispatchers.IO) { server.expect("GET", "/items/a") }
      model.clear()
      delay(300)
      assertEquals(Library(), model.state.value)
    }
  }
}
