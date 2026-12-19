package site.knotcloud.persona.data

import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.*
import retrofit2.HttpException
import java.io.IOException
import java.net.SocketTimeoutException

internal fun HttpException.apiErrorCode(): String? = runCatching {
  Json.parseToJsonElement(response()!!.errorBody()!!.string()).jsonObject["error"]?.jsonPrimitive?.content
}.getOrNull()

fun Throwable.uncertainWrite() = this is IOException || this is SerializationException ||
  (this is HttpException && (code() == 408 || code() in 500..599))

fun Throwable.apiMessage(pairing: Boolean = false): String = when (this) {
  is CancellationException -> throw this
  is HttpException -> when (code()) {
    400, 422 -> "内容未通过校验，请检查后重试。"
    401 -> if (pairing) "配对码无效或已过期，请重新生成。" else "设备授权已失效，请断开后重新配对。"
    403 -> "服务拒绝访问，请检查网关授权。"
    404 -> "找不到对应的记录或接口。"
    409 -> "内容已变更，请刷新后重试。"
    429 -> "请求过于频繁，请稍后再试。"
    in 500..599 -> "服务端或模型响应异常或超时，请稍后重试。"
    else -> "请求失败（${code()}），请稍后重试。"
  }
  is SocketTimeoutException -> "请求超时，请稍后重试。"
  is SerializationException -> "服务返回的数据格式异常。"
  is IOException -> when (val reason = cause) {
    is HttpException, is SerializationException, is SocketTimeoutException -> reason.apiMessage()
    else -> "网络连接中断，请联网后重试。"
  }
  else -> "请求未完成，请稍后重试。"
}
