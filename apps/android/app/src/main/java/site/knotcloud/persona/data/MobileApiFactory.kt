package site.knotcloud.persona.data

import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import site.knotcloud.persona.BuildConfig
import java.util.concurrent.TimeUnit

class Session(private val tokens: TokenStore) {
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

private data class RequestDevice(val id: String)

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
    } catch (_: Exception) {
      null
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

fun createMobileApi(session: Session, authenticatorEnabled: Boolean = true): MobileApi {
  val json = createJson()
  val contentType = "application/json".toMediaType()
  val auth = Interceptor { chain ->
    val request = chain.request().newBuilder().apply {
      session.deviceId()?.let { tag(RequestDevice::class.java, RequestDevice(it)) }
      session.accessToken()?.let { header("Authorization", "Bearer $it") }
    }.build()
    chain.proceed(request)
  }
  val clientBuilder = OkHttpClient.Builder()
    .addInterceptor(auth)
    .connectTimeout(20, TimeUnit.SECONDS)
    .readTimeout(40, TimeUnit.SECONDS)
    .writeTimeout(40, TimeUnit.SECONDS)
  if (authenticatorEnabled) {
    val refreshRetrofit = Retrofit.Builder()
      .baseUrl(BuildConfig.API_BASE_URL)
      .client(OkHttpClient.Builder().build())
      .addConverterFactory(json.asConverterFactory(contentType))
      .build()
      .create(MobileApi::class.java)
    clientBuilder.authenticator(TokenAuthenticator(session, refreshRetrofit))
  }
  return Retrofit.Builder()
    .baseUrl(BuildConfig.API_BASE_URL)
    .client(clientBuilder.build())
    .addConverterFactory(json.asConverterFactory(contentType))
    .build()
    .create(MobileApi::class.java)
}

fun createPairingApi(): MobileApi {
  val json = createJson()
  return Retrofit.Builder()
    .baseUrl(BuildConfig.API_BASE_URL)
    .client(OkHttpClient.Builder().build())
    .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
    .build()
    .create(MobileApi::class.java)
}
