package site.knotcloud.persona.data

import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test
import site.knotcloud.persona.BuildConfig
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.IOException
import java.net.URLEncoder

class PairingTest {
  private val tokens = AppUpdatesTest.TestTokens()
  private val session = Session(tokens)
  private val code = "ABCD2345EFGH"
  private val link = "today://pair?code=$code"
  private val success = """
    {"deviceId":"a","accessToken":"new-access","refreshToken":"new-refresh",
    "accessExpiresAt":"2027-01-01T00:00:00Z","refreshExpiresAt":"2027-03-01T00:00:00Z"}
  """
  private fun url(base: String) = "$link&api=" + URLEncoder.encode(base, "UTF-8")
  private suspend fun Pairing.done() = withTimeout(10000) { step.first { it != PairingStep.Working } }

  @Test fun installedVersionSurvivesRotationAndRetry() = runBlocking {
    MockWebServer().use { server ->
      tokens.base = "http://localhost:${server.port}/gateway/"
      server.enqueue(MockResponse().setResponseCode(401))
      server.enqueue(MockResponse().setBody(success))
      server.enqueue(MockResponse().setBody("""{"items":[]}"""))
      session.client().api.captures()

      val first = server.takeRequest()
      val refresh = server.takeRequest()
      val retry = server.takeRequest()
      val version = BuildConfig.VERSION_NAME
      assertTrue(version.isNotBlank())
      for (request in listOf(first, refresh, retry)) {
        assertEquals(listOf(version), request.headers.values("X-Persona-App-Version"))
      }
      assertEquals("/gateway/api/mobile/v1/captures?limit=20&offset=0", first.path)
      assertEquals(first.path, retry.path)
      assertEquals("Bearer test-access", first.getHeader("Authorization"))
      assertEquals("Bearer new-access", retry.getHeader("Authorization"))
      assertEquals("/gateway/api/mobile/v1/token/refresh", refresh.path)
      assertNull(refresh.getHeader("Authorization"))
      val body = createJson().decodeFromString<JsonObject>(refresh.body.readUtf8())
      assertEquals("test-refresh", body.getValue("refreshToken").jsonPrimitive.content)
      assertEquals(version, body.getValue("appVersion").jsonPrimitive.content)
    }
  }

  @Test fun anyChangeRequiresExplicitConfirmationAndCancelDiscardsIt() = runBlocking {
    tokens.base = "https://api.example/edge/"
    val pairing = Pairing(this, session) { fail() }
    listOf("https://api.example/", "https://api.example/EDGE/", "https://other.example/edge/",
      "https://api.example:444/edge/", "http://192.168.1.1/edge/").forEach { base ->
      pairing.deepLink(url(base))
      val dialog = pairing.step.value as PairingStep.Confirm
      assertEquals(base, dialog.server)
      pairing.close()
      pairing.confirm(dialog)
      assertEquals(PairingStep.Closed, pairing.step.value)
      assertEquals("https://api.example/edge/", session.baseUrl())
      assertEquals("test-refresh", session.refreshToken())
    }
  }

  @Test fun changingAccountBracketsCleanupAndWriteEvenWhenCleanupFails() = runBlocking {
    MockWebServer().use { server ->
      tokens.base = "http://localhost:${server.port}/"
      val steps = mutableListOf<String>()
      var failCleanup = true
      val pairing = Pairing(this, session, beforeReplace = {
        steps += "clear"
        if (failCleanup) throw IOException()
      }, changeAccount = { change ->
        steps += "invalidate"
        try { change() } finally {
          assertFalse(Thread.holdsLock(Session::class.java))
          steps += "resume"
        }
      }) { steps += "bound" }
      server.enqueue(MockResponse().setBody(success))
      pairing.manual()
      pairing.submitManual(code)
      assertTrue(pairing.done() is PairingStep.Failed)
      assertEquals("test-access", session.accessToken())
      assertEquals(listOf("invalidate", "clear", "resume"), steps)
      steps.clear()
      failCleanup = false
      server.enqueue(MockResponse().setBody(success))
      pairing.manual()
      pairing.submitManual(code)
      assertEquals(PairingStep.Closed, pairing.done())
      assertEquals("new-access", session.accessToken())
      assertEquals(listOf("invalidate", "clear", "resume", "bound"), steps)
    }
  }

  @Test fun duplicateFramesAndIntentDoNotReplayThePair() = runBlocking {
    MockWebServer().use { server ->
      tokens.base = "http://localhost:${server.port}/persona-api/"
      server.enqueue(MockResponse().setBody(success))
      var paired = 0
      val pairing = Pairing(this, session) { paired++ }
      pairing.scan()
      val scanner = pairing.step.value as PairingStep.Scanner
      val payload = PairingQrParser.parse(code)!!
      repeat(5) { pairing.scanned(scanner, payload) }
      pairing.deepLink(link)
      assertEquals(PairingStep.Closed, pairing.done())
      pairing.scanned(scanner, payload)
      pairing.deepLink(link)
      assertEquals(PairingStep.Closed, pairing.step.value)
      assertEquals(1, paired)
      assertEquals(1, server.requestCount)
      assertEquals("/persona-api/api/mobile/v1/pair", server.takeRequest().path)
    }
  }

  @Test fun equivalentBaseAndManualUseTheCurrentServer() = runBlocking {
    MockWebServer().use { server ->
      tokens.base = "http://localhost:${server.port}/edge/"
      val pairing = Pairing(this, session) {}
      server.enqueue(MockResponse().setBody(success))
      pairing.deepLink(url(session.baseUrl().removeSuffix("/").replace("localhost", "LOCALHOST")))
      assertEquals(PairingStep.Closed, pairing.done())
      pairing.scan()
      val scanner = pairing.step.value as PairingStep.Scanner
      pairing.manual()
      pairing.scanned(scanner, PairingQrParser.parse(code)!!)
      assertEquals(PairingStep.Manual, pairing.step.value)
      server.enqueue(MockResponse().setBody(success))
      repeat(2) { pairing.submitManual(code.lowercase()) }
      assertEquals(PairingStep.Closed, pairing.done())
      assertEquals(2, server.requestCount)
      repeat(2) {
        val request = server.takeRequest()
        assertNull(request.getHeader("Authorization"))
        assertEquals("/edge/api/mobile/v1/pair", request.path)
      }
    }
  }

  @Test fun switchingIsAnonymousUntilSuccessAndClientsFollowTheSavedPrefix() = runBlocking {
    MockWebServer().use { old ->
      MockWebServer().use { target ->
        tokens.base = "http://127.0.0.1:${old.port}/old/"
        val previous = session.client()
        val otherSession = Session(tokens)
        val updates = UpdateClient(otherSession)
        val base = "http://localhost:${target.port}/gateway/"
        var paired = 0
        var cleared = 0
        val pairing = Pairing(this, session, beforeReplace = {
          assertEquals(previous.device.base, session.baseUrl())
          cleared++
        }) {
          assertEquals(1, cleared)
          paired++
        }
        pairing.deepLink(url(base))
        val first = pairing.step.value as PairingStep.Confirm
        pairing.close()
        pairing.confirm(first)
        assertEquals(0, target.requestCount)
        assertEquals(previous.device.base, session.baseUrl())
        listOf(
          MockResponse().setResponseCode(401),
          MockResponse().setResponseCode(307).setHeader("Location", old.url("/unexpected")),
          MockResponse().setBody(success.replace("new-access", "")),
          MockResponse().setBody(success),
        ).forEachIndexed { index, response ->
          target.enqueue(response)
          pairing.scan()
          pairing.scanned(pairing.step.value as PairingStep.Scanner, PairingQrParser.parse(url(base))!!)
          val dialog = pairing.step.value as PairingStep.Confirm
          assertEquals(index, target.requestCount)
          repeat(2) { pairing.confirm(dialog) }
          val step = pairing.done()
          val request = target.takeRequest()
          assertEquals("/gateway/api/mobile/v1/pair", request.path)
          assertEquals("localhost:${target.port}", request.getHeader("Host"))
          assertNull(request.getHeader("Authorization"))
          assertNull(request.getHeader("Cookie"))
          val body = createJson().decodeFromString<PairRequest>(request.body.readUtf8())
          assertEquals(code, body.code)
          assertEquals(BuildConfig.VERSION_NAME, body.appVersion)
          assertEquals(listOf(BuildConfig.VERSION_NAME), request.headers.values("X-Persona-App-Version"))
          if (index < 3) {
            assertTrue(step is PairingStep.Failed)
            if (index == 0) assertTrue((step as PairingStep.Failed).message.contains("已过期"))
            assertEquals(previous.device.base, session.baseUrl())
            assertEquals("test-access", session.accessToken())
            assertEquals("test-refresh", session.refreshToken())
            assertEquals(0, paired)
            assertEquals(0, cleared)
          }
        }
        assertEquals(1, paired)
        assertEquals(base, Session(tokens).baseUrl())
        assertEquals("new-refresh", Session(tokens).refreshToken())
        // Even a matching device ID must not authorize a stale client against the old server.
        assertTrue(runCatching { previous.api.captures() }.exceptionOrNull() is IOException)
        assertEquals(0, old.requestCount)
        target.enqueue(MockResponse().setBody("""{"items":[]}"""))
        session.client().api.captures()
        target.enqueue(MockResponse().setBody("""{"platform":"android","available":false}"""))
        updates.latest("a")
        listOf("captures?limit=20&offset=0", "releases/latest?platform=android").forEach { path ->
          val request = target.takeRequest()
          assertEquals("/gateway/api/mobile/v1/$path", request.path)
          assertEquals("Bearer new-access", request.getHeader("Authorization"))
        }
      }
    }
  }
}
