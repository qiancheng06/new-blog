package site.knotcloud.persona.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import okhttp3.Response
import site.knotcloud.persona.BuildConfig
import java.io.File
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.ConnectException
import java.net.ProtocolException
import java.net.UnknownHostException
import java.security.MessageDigest
import java.time.Instant
import javax.net.ssl.SSLException

internal const val APK_MIME = "application/vnd.android.package-archive"
private const val DOWNLOAD_PATH = "/api/mobile/v1/releases/android/download"
private const val INVALID_MANIFEST = "更新清单无效，请稍后重新检查。"
private val filePattern = Regex("""[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.apk""")
private val digestPattern = Regex("[0-9a-fA-F]{64}")

internal class UpdateFailure(val reason: String) : IOException(reason)

internal fun Throwable.updateMessage(): String = when (this) {
  is UpdateFailure -> reason
  is UnknownHostException -> "无法解析服务端地址，请检查网络或 DNS。"
  is ConnectException -> "无法连接到更新服务，请检查网络和服务地址。"
  is SSLException -> "无法建立安全连接，请检查服务端证书。"
  is EOFException, is ProtocolException -> "更新服务响应不完整或格式错误，请重试。"
  else -> apiMessage()
}

@Serializable
internal data class ReleaseDto(
  val available: Boolean,
  val platform: String,
  val appName: String? = null,
  val version: String? = null,
  val versionCode: Int? = null,
  val fileName: String? = null,
  val contentType: String? = null,
  val sizeBytes: Long? = null,
  val sha256: String? = null,
  val publishedAt: String? = null,
  val changelog: String? = null,
  val minSupportedVersionCode: Int? = null,
  val downloadPath: String? = null,
)

internal class AndroidRelease private constructor(
  val version: String,
  val versionCode: Int,
  val fileName: String,
  val sizeBytes: Long,
  val sha256: String,
  val changelog: String,
) {
  fun isNewerThan(code: Int) = versionCode > code

  companion object {
    fun from(dto: ReleaseDto): AndroidRelease? = with(dto) {
      if (platform != "android") throw UpdateFailure(INVALID_MANIFEST)
      if (!available) return null
      if (appName != "today" || downloadPath != DOWNLOAD_PATH || contentType != APK_MIME ||
        version.isNullOrBlank() || versionCode == null || versionCode <= 0 ||
        sizeBytes == null || sizeBytes <= 0 || sha256 == null || !digestPattern.matches(sha256) ||
        fileName == null || !filePattern.matches(fileName) || ".." in fileName ||
        publishedAt == null || runCatching { Instant.parse(publishedAt) }.isFailure ||
        (minSupportedVersionCode != null && minSupportedVersionCode !in 1..versionCode)
      ) throw UpdateFailure(INVALID_MANIFEST)
      AndroidRelease(version.trim(), versionCode, fileName, sizeBytes, sha256.lowercase(), changelog.orEmpty().trim())
    }
  }
}

internal class UpdateClient(private val session: Session, baseUrl: String = BuildConfig.API_BASE_URL) {
  private val base = baseUrl.toHttpUrl()
  // Both endpoints are GETs. Recover idle pooled sockets like the other Mobile reads.
  private val client = authenticatedClient(session, baseUrl).newBuilder().retryOnConnectionFailure(true).build()

  // Keep cancellation wired to the socket until the last byte has been consumed.
  private suspend fun <T> get(device: String, path: String, read: (Response) -> T): T =
    withContext(Dispatchers.IO) {
      if (!session.isPaired() || session.deviceId() != device) throw UpdateFailure("设备已断开。")
      val request = Request.Builder()
        .url(checkNotNull(base.resolve(path)))
        .tag(RequestDevice::class.java, RequestDevice(device))
        .header("Accept-Encoding", "identity")
        .build()
      val call = client.newCall(request)
      suspendCancellableCoroutine { continuation ->
        continuation.invokeOnCancellation { call.cancel() }
        continuation.resumeWith(runCatching {
          call.execute().use { response ->
            if (response.code != 200) throw UpdateFailure(when (response.code) {
              401 -> "设备授权已失效，请断开后重新配对。"
              403 -> "服务拒绝访问，请检查网关授权。"
              404 -> if (path == DOWNLOAD_PATH.drop(1)) "更新包已下架，请重新检查。"
                else "当前服务端暂不支持应用内更新"
              in 300..399 -> "更新服务返回重定向，已拒绝跳转。"
              else -> "更新请求失败（HTTP " + response.code + "），请稍后重试。"
            })
            read(response)
          }
        })
      }
    }

  suspend fun latest(device: String): AndroidRelease? =
    get(device, "api/mobile/v1/releases/latest?platform=android") { response ->
      val source = response.body!!.source()
      if (source.request(65537)) throw UpdateFailure(INVALID_MANIFEST)
      AndroidRelease.from(createJson().decodeFromString<ReleaseDto>(source.readUtf8()))
    }

  suspend fun download(device: String, release: AndroidRelease, partial: File, progress: (Long) -> Unit) =
    get(device, DOWNLOAD_PATH.drop(1)) { response ->
      val body = response.body!!
      if (response.headers("Content-Length").singleOrNull()?.toLongOrNull() != release.sizeBytes ||
        body.contentLength() != release.sizeBytes || response.header("Transfer-Encoding") != null ||
        response.headers("X-Release-Sha256").singleOrNull()?.lowercase() != release.sha256 ||
        response.headers("Content-Type").singleOrNull()?.substringBefore(';')?.trim() != APK_MIME
      ) throw UpdateFailure("更新包响应与清单不一致，请重新检查。")
      partial.outputStream().use { output -> release.verifyStream(body.byteStream(), output, progress) }
    }
}

internal fun AndroidRelease.verifyStream(input: InputStream, output: OutputStream? = null, progress: (Long) -> Unit = {}) {
  val digest = MessageDigest.getInstance("SHA-256")
  val buffer = ByteArray(32 * 1024)
  var total = 0L
  while (true) {
    val count = input.read(buffer)
    if (count == -1) break
    total += count
    if (total > sizeBytes) throw UpdateFailure("更新包超出清单大小。")
    output?.write(buffer, 0, count)
    digest.update(buffer, 0, count)
    progress(total)
  }
  if (total != sizeBytes) throw UpdateFailure("更新包下载不完整。")
  val actual = digest.digest().joinToString("") { "%02x".format(it) }
  if (actual != sha256) throw UpdateFailure("更新包 SHA-256 校验失败，请重新下载。")
}
