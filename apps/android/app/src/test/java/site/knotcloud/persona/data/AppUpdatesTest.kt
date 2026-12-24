package site.knotcloud.persona.data

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import okio.Buffer
import okio.ByteString.Companion.toByteString
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.concurrent.TimeUnit

class AppUpdatesTest {
  @get:Rule val temp = TemporaryFolder()
  private val bytes = ByteArray(128 * 1024) { (it % 251).toByte() }
  private val sha = bytes.toByteString().sha256().hex()
  private val manifest = """
    {"available":true,"platform":"android","appName":"today","version":"1.0.9","versionCode":10009,
     "fileName":"today-android-v1.0.9.apk","contentType":"application/vnd.android.package-archive",
     "sizeBytes":${bytes.size},"sha256":"${sha.uppercase()}","publishedAt":"2026-12-19T00:00:00Z",
     "minSupportedVersionCode":1,"changelog":"  本次更新  ","downloadPath":"/api/mobile/v1/releases/android/download"}
  """
  private val dto = createJson().decodeFromString<ReleaseDto>(manifest)

  internal class TestTokens : SessionTokens {
    var base: String? = null
    var current: TokenResponse? = TokenResponse("a", "test-access", "", "test-refresh", "")
    override fun get(key: String) = when (key) {
      "deviceId" -> current?.deviceId
      "baseUrl" -> base
      "accessToken" -> current?.accessToken
      "refreshToken" -> current?.refreshToken
      else -> null
    }
    override fun save(tokens: TokenResponse, baseUrl: String) { current = tokens; base = baseUrl }
    override fun clear() { current = null; base = null }
  }

  private val tokens = TestTokens()
  private val session = Session(tokens)
  private var allowed = false
  private var launches = 0
  private var permissionRequests = 0
  private var packageChecks = 0
  private val installer = object : ApkInstaller {
    override fun verifyPackage(file: File, release: AndroidRelease) {
      packageChecks++
      assertArrayEquals(bytes, file.readBytes())
    }
    override fun allowed() = allowed
    override fun requestPermission() { permissionRequests++ }
    override fun open(file: File) { launches++ }
  }

  private fun apk(data: ByteArray = bytes) = MockResponse().setBody(Buffer().write(data))
    .setHeader("X-Release-Sha256", sha).setHeader("Content-Type", APK_MIME)

  private fun fixture(block: suspend AppUpdates.(MockWebServer) -> Unit) = runBlocking {
    MockWebServer().use { server ->
      tokens.base = "http://localhost:${server.port}/persona-api/"
      val client = UpdateClient(session)
      val updates = AppUpdates(this, session, client, temp.root, installer)
      withTimeout(15000) { updates.block(server) }
    }
  }

  private suspend fun AppUpdates.done() = state.first { !it.busy }
  private suspend fun AppUpdates.findRelease(server: MockWebServer) {
    server.enqueue(MockResponse().setBody(manifest))
    bind("a")
    bind("a")
    check()
    assertEquals(10009, done().release?.versionCode)
    assertEquals(1, server.requestCount)
  }

  @Test fun normalizedAndComparedByCodeOnly() {
    val release = AndroidRelease.from(dto)!!
    assertEquals(sha, release.sha256)
    assertEquals("本次更新", release.changelog)
    assertTrue(release.isNewerThan(10008))
    assertFalse(release.isNewerThan(10009))
    assertFalse(release.isNewerThan(10010))
    assertNull(AndroidRelease.from(createJson().decodeFromString("""{"available":false,"platform":"android"}""")))
    listOf("../a.apk", "a/b.apk", "a\\b.apk", "/a.apk", "%2e%2e.apk", "a.apk?", "a.exe", "..apk", "a..b.apk").forEach {
      assertThrows(UpdateFailure::class.java) { AndroidRelease.from(dto.copy(fileName = it)) }
    }
    listOf(dto.copy(versionCode = 0), dto.copy(platform = "windows"), dto.copy(appName = "unknown"),
      dto.copy(appName = "Today"),
      dto.copy(sizeBytes = 0), dto.copy(sha256 = "f".repeat(63)), dto.copy(sha256 = "z".repeat(64)),
      dto.copy(downloadPath = "https://example.invalid/app.apk"), dto.copy(contentType = "text/html")).forEach {
      assertThrows(UpdateFailure::class.java) { AndroidRelease.from(it) }
    }
    release.verifyStream(bytes.inputStream())
    listOf(bytes + 0, bytes.copyOf(bytes.size - 1), ByteArray(bytes.size)).forEach {
      assertThrows(UpdateFailure::class.java) { release.verifyStream(it.inputStream()) }
    }
  }

  @Test fun unpairedSilentCooldownAndManualResults() = fixture { server ->
    bind(null)
    check()
    assertEquals(0, server.requestCount)
    server.enqueue(MockResponse().setResponseCode(500))
    bind("a")
    assertNull(done().message)
    bind("a")
    assertEquals(1, server.requestCount)
    listOf(
      MockResponse().setBody("""{"available":false,"platform":"android"}""") to "服务端暂未上架更新包",
      MockResponse().setResponseCode(404) to "当前服务端暂不支持应用内更新",
      MockResponse().setBody(manifest.replace("10009", "1")) to "已是最新版本",
      MockResponse().setResponseCode(403) to "服务拒绝访问，请检查网关授权。",
    ).forEach { (response, expected) ->
      server.enqueue(response)
      check()
      assertEquals(expected, done().message)
      assertNull(state.value.release)
    }
  }

  @Test fun rotatedSessionPrefixProgressAndPermissionReturn() = fixture { server ->
    server.enqueue(MockResponse().setResponseCode(401))
    server.enqueue(MockResponse().setBody("""
      {"deviceId":"a","accessToken":"rotated","refreshToken":"next","accessExpiresAt":"","refreshExpiresAt":""}
    """))
    server.enqueue(MockResponse().setBody(manifest))
    bind("a")
    assertNotNull(done().release)
    val request = server.takeRequest()
    assertEquals("/persona-api/api/mobile/v1/releases/latest?platform=android", request.path)
    assertEquals("Bearer test-access", request.getHeader("Authorization"))
    assertEquals("/persona-api/api/mobile/v1/token/refresh", server.takeRequest().path)
    assertEquals("Bearer rotated", server.takeRequest().getHeader("Authorization"))
    server.enqueue(apk().throttleBody(16384, 30, TimeUnit.MILLISECONDS))
    install()
    install()
    state.first { it.downloaded in 1L until bytes.size.toLong() }
    assertEquals(UpdatePhase.Permission, done().phase)
    assertTrue(state.value.message.orEmpty().contains("允许 Today 安装"))
    val download = server.takeRequest()
    assertEquals("/persona-api/api/mobile/v1/releases/android/download", download.path)
    assertEquals("Bearer rotated", download.getHeader("Authorization"))
    requestPermission()
    assertEquals(1, permissionRequests)
    permissionReturned()
    assertEquals(0, launches)
    assertEquals(UpdatePhase.Permission, state.value.phase)
    allowed = true
    permissionReturned()
    assertEquals(UpdatePhase.Ready, state.value.phase)
    install()
    done()
    assertEquals(4, server.requestCount)
    assertEquals(2, packageChecks)
    assertEquals(1, launches)
  }

  @Test fun redirectsHeadersTruncationAndCorruptDataNeverReachInstaller() = fixture { server ->
    allowed = true
    findRelease(server)
    MockWebServer().use { other ->
      listOf(
        MockResponse().setResponseCode(307).setHeader("Location", other.url("/external")),
        MockResponse().setResponseCode(403).setBody("denied"),
        apk().setHeader("X-Release-Sha256", "0".repeat(64)),
        apk().removeHeader("X-Release-Sha256"),
        apk().setHeader("Content-Type", "text/html"),
        apk(bytes + 1),
        apk().setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY),
        apk(ByteArray(bytes.size)),
      ).forEach {
        server.enqueue(it)
        install()
        assertNotNull(done().message)
        assertEquals(0, temp.root.listFiles()!!.size)
      }
      assertTrue(state.value.message!!.contains("SHA-256"))
      assertEquals(0, other.requestCount)
      assertEquals(0, packageChecks)
      assertEquals(0, launches)
    }
  }

  @Test fun cancellationInterruptsBlockedReadAndDeletesPartial() = fixture { server ->
    allowed = true
    findRelease(server)
    server.enqueue(apk().throttleBody(8192, 4, TimeUnit.SECONDS))
    install()
    state.first { it.downloaded > 0 }
    delay(100)
    assertTrue(temp.root.listFiles()!!.single().extension == "part")
    cancel()
    assertEquals("已取消下载", withTimeout(1500) { done() }.message)
    assertEquals(0, temp.root.listFiles()!!.size)
    assertEquals(0, launches)
  }

  @Test fun permissionReturnRejectsReplacementAndExpiredCache() = fixture { server ->
    findRelease(server)
    repeat(2) { attempt ->
      allowed = false
      server.enqueue(apk())
      install()
      assertEquals(UpdatePhase.Permission, done().phase)
      val file = temp.root.listFiles()!!.single()
      if (attempt == 0) file.writeBytes(ByteArray(bytes.size)) else assertTrue(file.setLastModified(1000))
      allowed = true
      permissionReturned()
      install()
      assertNotNull(done().message)
      assertFalse(file.exists())
      assertEquals(0, launches)
    }
    assertEquals(3, server.requestCount)
  }

  @Test fun startupChecksCachedPackageAndCleansOldFiles() = fixture { server ->
    val cached = File(temp.root, dto.fileName!!).apply { writeBytes(bytes) }
    val stale = File(temp.root, "old.apk").apply { writeBytes(bytes); setLastModified(1000) }
    val partial = File(temp.root, "interrupted.part").apply { writeBytes(bytes) }
    findRelease(server)
    assertEquals(UpdatePhase.Permission, state.value.phase)
    assertEquals(1, packageChecks)
    assertTrue(cached.exists())
    assertFalse(stale.exists())
    assertFalse(partial.exists())
    session.save(TokenResponse("b", "b-access", "", "b-refresh", ""))
    server.enqueue(MockResponse().setBody(manifest))
    bind("b")
    assertEquals(UpdatePhase.Idle, done().phase)
    assertFalse(cached.exists())
    assertEquals(0, launches)
  }

  @Test fun disconnectDropsInFlightDownloadAndOldDeviceState() = fixture { server ->
    findRelease(server)
    server.enqueue(apk().throttleBody(8192, 2, TimeUnit.SECONDS))
    install()
    state.first { it.downloaded > 0 }
    session.clear()
    bind(null)
    withTimeout(1500) { while (temp.root.listFiles()!!.isNotEmpty()) delay(10) }
    assertEquals(UpdateState(), state.value)
    assertEquals(0, launches)
  }
}
