package site.knotcloud.persona.data

import okhttp3.Authenticator
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.Dns
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import retrofit2.Retrofit
import retrofit2.Invocation
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import site.knotcloud.persona.BuildConfig
import site.knotcloud.persona.video.VideoApi
import java.io.IOException
import java.net.InetAddress
import java.net.Proxy
import java.net.UnknownHostException
import retrofit2.HttpException
import java.util.concurrent.TimeUnit

interface SessionTokens {
  fun get(key: String): String?
  fun save(tokens: TokenResponse, baseUrl: String)
  fun clear()
}

class Session(private val tokens: SessionTokens) {
  private var cached: MobileClient? = null
  fun baseUrl() = requireNotNull(PairingQrParser.normalizeBase(tokens.get("baseUrl") ?: BuildConfig.API_BASE_URL))
  fun accessToken(): String? = tokens.get("accessToken")
  fun refreshToken(): String? = tokens.get("refreshToken")
  fun deviceId(): String? = tokens.get("deviceId")
  // Device IDs are unique within a server, not across unrelated installations.
  fun calendarKey(): String? = synchronized(Session::class.java) { deviceId()?.let { "$it@${baseUrl()}" } }
  fun isPaired(): Boolean = !deviceId().isNullOrBlank() && !accessToken().isNullOrBlank() && !refreshToken().isNullOrBlank()
  fun save(value: TokenResponse, base: String = baseUrl()) = synchronized(Session::class.java) {
    tokens.save(value, requireNotNull(PairingQrParser.normalizeBase(base)))
  }
  internal fun client(): MobileClient = synchronized(Session::class.java) {
    val device = RequestDevice(checkNotNull(deviceId()), baseUrl())
    cached?.takeIf { it.device == device } ?: MobileClient(this, device).also { cached = it }
  }
  fun clear() = synchronized(Session::class.java) { tokens.clear() }
  internal fun replaceIfCurrent(device: RequestDevice, expected: String, value: TokenResponse): Boolean = synchronized(Session::class.java) {
    if (!device.matches(this) || refreshToken() != expected || device.id != value.deviceId) return false
    save(value)
    true
  }
}

internal data class RequestDevice(val id: String, val base: String) {
  fun matches(session: Session) = session.deviceId() == id && session.baseUrl() == base
}

class TokenAuthenticator(private val session: Session, private val refreshApi: MobileApi) : Authenticator {
  // Worker and foreground clients share rotated credentials across OkHttp instances.
  override fun authenticate(route: okhttp3.Route?, response: Response): Request? = synchronized(TokenAuthenticator::class.java) {
    if (responseCount(response) >= 2) return null
    val device = response.request.tag(RequestDevice::class.java) ?: return null
    val refresh = synchronized(Session::class.java) {
      if (!device.matches(session)) return null
      val current = session.accessToken() ?: return null
      if (response.request.header("Authorization") != "Bearer $current") {
        return response.request.newBuilder().header("Authorization", "Bearer $current").build()
      }
      session.refreshToken() ?: return null
    }
    val refreshed = try {
      // Authenticator is blocking; call the suspend endpoint via runBlocking.
      kotlinx.coroutines.runBlocking { refreshApi.refresh(RefreshRequest(refresh, BuildConfig.VERSION_NAME)) }
    } catch (error: HttpException) {
      if (error.code() != 401 && error.code() != 403) throw IOException("Token refresh failed", error)
      null
    } catch (error: IOException) {
      throw error
    } catch (error: Exception) {
      throw IOException("Invalid token refresh response", error)
    } ?: return null
    if (!session.replaceIfCurrent(device, refresh, refreshed)) return null
    response.request.newBuilder().header("Authorization", "Bearer ${refreshed.accessToken}").build()
  }

  private fun responseCount(response: Response): Int {
    var count = 1
    var prior = response.priorResponse
    while (prior != null) { count += 1; prior = prior.priorResponse }
    return count
  }
}

fun createJson(): Json = Json { ignoreUnknownKeys = true; explicitNulls = false }

internal fun clientBuilder() = OkHttpClient.Builder()
  // Mobile routes (including token rotation) never forward credentials through redirects.
  .followRedirects(false)
  .followSslRedirects(false)
  // A lost response to a create cannot be safely replayed. Token refresh on 401
  // is still handled by the authenticator, after an explicit rejection.
  .retryOnConnectionFailure(false)
  .addNetworkInterceptor { chain ->
    val response = chain.proceed(chain.request())
    // OkHttp also replays 503 + Retry-After: 0 independently of connection retries.
    if (response.code == 503 && response.request.method != "GET") {
      response.newBuilder().removeHeader("Retry-After").build()
    } else response
  }
  .connectTimeout(20, TimeUnit.SECONDS)
  .readTimeout(55, TimeUnit.SECONDS)
  .writeTimeout(45, TimeUnit.SECONDS)

// Network Security Config supports exact hosts, not CIDRs. Only the reserved
// alias can use cleartext. Each client has a separate pool and a fixed, numeric
// LAN destination. Neither a system proxy nor DNS can reroute the request.
private fun transport(baseUrl: String): OkHttpClient.Builder {
  val base = requireNotNull(PairingQrParser.normalizeBase(baseUrl)).toHttpUrl()
  // Check the paired origin before the LAN alias rewrite, also for direct APK reads.
  val builder = clientBuilder().addInterceptor { chain ->
    val request = chain.request()
    val url = request.url
    if (url.scheme != base.scheme || url.host != base.host || url.port != base.port) {
      throw IOException("Unexpected destination")
    }
    chain.proceed(request.newBuilder().header("X-Persona-App-Version", BuildConfig.VERSION_NAME).build())
  }
  if (base.isHttps) return builder
  val alias = "lan.today.invalid"
  val address = if (base.host == "localhost") "127.0.0.1" else base.host
  val bytes = address.split('.').map { it.toInt().toByte() }.toByteArray()
  val host = if (base.port == 80) base.host else "${base.host}:${base.port}"
  return builder.proxy(Proxy.NO_PROXY).dns(object : Dns {
    override fun lookup(hostname: String): List<InetAddress> {
      if (hostname != alias) throw UnknownHostException()
      return listOf(InetAddress.getByAddress(bytes))
    }
  }).addInterceptor { chain ->
    val request = chain.request()
    val url = request.url
    chain.proceed(request.newBuilder().url(url.newBuilder().host(alias).build()).header("Host", host).build())
  }
}

internal class MobileClient(session: Session, val device: RequestDevice) {
  private val auth = Interceptor { chain ->
    val request = synchronized(Session::class.java) {
      if (!device.matches(session)) throw IOException("Device session changed")
      val token = session.accessToken() ?: throw IOException("No access token")
      chain.request().newBuilder().tag(RequestDevice::class.java, device)
        .header("Authorization", "Bearer $token").build()
    }
    chain.proceed(request)
  }
  private val writes = transport(device.base).addInterceptor(auth)
    .authenticator(TokenAuthenticator(session, createPairingApi(device.base))).build()
  val reads = writes.newBuilder().retryOnConnectionFailure(true).build()
  // A server can close an idle socket while the user reviews a preview or form.
  // Start these non-replayable writes on fresh connections and retain the device authenticator.
  private val freshWrites = writes.newBuilder().connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS)).build()
  val api: MobileApi = Retrofit.Builder()
    .baseUrl(device.base)
    .callFactory(Call.Factory { request ->
      val endpoint = request.tag(Invocation::class.java)?.method()?.declaringClass
      when {
        request.method == "GET" -> reads
        request.url.encodedPath.endsWith("/orca/commands") ||
          endpoint == StudyApi::class.java || endpoint == ReminderApi::class.java ||
          endpoint == VideoApi::class.java -> freshWrites
        else -> writes
      }.newCall(request)
    })
    .addConverterFactory(createJson().asConverterFactory("application/json".toMediaType()))
    .build()
    .create(MobileApi::class.java)
}

internal fun createPairingApi(baseUrl: String): MobileApi {
  val json = createJson()
  return Retrofit.Builder()
    .baseUrl(baseUrl)
    .client(transport(baseUrl).build())
    .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
    .build()
    .create(MobileApi::class.java)
}
