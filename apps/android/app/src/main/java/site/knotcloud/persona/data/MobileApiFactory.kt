package site.knotcloud.persona.data

import okhttp3.Authenticator
import okhttp3.Call
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import site.knotcloud.persona.BuildConfig
import java.io.IOException
import retrofit2.HttpException
import java.util.concurrent.TimeUnit

interface SessionTokens {
  fun get(key: String): String?
  fun save(tokens: TokenResponse)
  fun clear()
}

class Session(private val tokens: SessionTokens) {
  fun accessToken(): String? = tokens.get("accessToken")
  fun refreshToken(): String? = tokens.get("refreshToken")
  fun deviceId(): String? = tokens.get("deviceId")
  fun isPaired(): Boolean = !deviceId().isNullOrBlank() && !accessToken().isNullOrBlank() && !refreshToken().isNullOrBlank()
  fun save(value: TokenResponse) = synchronized(Session::class.java) { tokens.save(value) }
  fun clear() = synchronized(Session::class.java) { tokens.clear() }
  fun replaceIfCurrent(expected: String, value: TokenResponse): Boolean = synchronized(Session::class.java) {
    if (refreshToken() != expected || deviceId() != value.deviceId) return false
    save(value)
    true
  }
}

internal data class RequestDevice(val id: String)

class TokenAuthenticator(private val session: Session, private val refreshApi: MobileApi) : Authenticator {
  // Worker and foreground clients share rotated credentials across OkHttp instances.
  override fun authenticate(route: okhttp3.Route?, response: Response): Request? = synchronized(TokenAuthenticator::class.java) {
    if (responseCount(response) >= 2) return null
    val device = response.request.tag(RequestDevice::class.java) ?: return null
    if (device.id != session.deviceId()) return null
    val current = session.accessToken() ?: return null
    if (response.request.header("Authorization") != "Bearer $current") {
      return response.request.newBuilder().header("Authorization", "Bearer $current").build()
    }
    val refresh = session.refreshToken() ?: return null
    val refreshed = try {
      // Authenticator is blocking; call the suspend endpoint via runBlocking.
      kotlinx.coroutines.runBlocking { refreshApi.refresh(RefreshRequest(refresh)) }
    } catch (error: HttpException) {
      if (error.code() != 401 && error.code() != 403) throw IOException("Token refresh failed", error)
      null
    } catch (error: IOException) {
      throw error
    } catch (error: Exception) {
      throw IOException("Invalid token refresh response", error)
    } ?: return null
    if (!session.replaceIfCurrent(refresh, refreshed)) return null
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

internal fun authenticatedClient(session: Session, baseUrl: String): OkHttpClient {
  val json = createJson()
  val contentType = "application/json".toMediaType()
  val auth = Interceptor { chain ->
    val original = chain.request()
    val request = synchronized(Session::class.java) {
      val expected = original.tag(RequestDevice::class.java)
      val device = session.deviceId()
      val token = session.accessToken()
      if (expected != null && (device != expected.id || token.isNullOrBlank())) {
        throw IOException("Device session changed")
      }
      original.newBuilder().apply {
        device?.let { tag(RequestDevice::class.java, RequestDevice(it)) }
        token?.let { header("Authorization", "Bearer $it") }
      }.build()
    }
    chain.proceed(request)
  }
  val refreshApi = Retrofit.Builder()
    .baseUrl(baseUrl)
    .client(clientBuilder().build())
    .addConverterFactory(json.asConverterFactory(contentType))
    .build()
    .create(MobileApi::class.java)
  return clientBuilder().addInterceptor(auth).authenticator(TokenAuthenticator(session, refreshApi)).build()
}

fun createMobileApi(session: Session): MobileApi {
  val writes = authenticatedClient(session, BuildConfig.API_BASE_URL)
  // Share the pool, authenticator and timeouts, but let GETs recover stale sockets.
  val reads = writes.newBuilder().retryOnConnectionFailure(true).build()
  return Retrofit.Builder()
    .baseUrl(BuildConfig.API_BASE_URL)
    .callFactory(Call.Factory { request ->
      (if (request.method == "GET") reads else writes).newCall(request)
    })
    .addConverterFactory(createJson().asConverterFactory("application/json".toMediaType()))
    .build()
    .create(MobileApi::class.java)
}

fun createPairingApi(): MobileApi {
  val json = createJson()
  return Retrofit.Builder()
    .baseUrl(BuildConfig.API_BASE_URL)
    .client(clientBuilder().build())
    .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
    .build()
    .create(MobileApi::class.java)
}
