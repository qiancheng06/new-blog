package site.knotcloud.persona.data

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.net.URI
import java.net.URLDecoder

internal const val INVALID_QR = "这不是 Today 配对二维码，请扫描工作台「系统 → 移动设备」生成的二维码"

internal class PairingPayload(val code: String, val api: String? = null)

internal object PairingQrParser {
  private val plainCode = Regex("[A-HJ-NP-Z2-9]{12}")
  private val linkCode = Regex("[A-Za-z0-9_-]{4,64}")
  private val label = Regex("[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?")
  private val segment = Regex("[a-zA-Z0-9._~-]+")
  private val authority = Regex("""(\[[0-9a-fA-F:]+]|[a-zA-Z0-9.-]+)(?::([1-9][0-9]{0,4}))?""")

  fun parse(text: String): PairingPayload? {
    if (text.length !in 1..2048) return null
    if (plainCode.matches(text)) return PairingPayload(text)
    return parseLink(text)
  }

  fun parseLink(text: String): PairingPayload? = runCatching {
    if (text.length !in 1..2048 || text.any { it !in '!'..'~' }) return null
    val uri = URI(text)
    if (uri.scheme != "today" || uri.rawAuthority != "pair" || uri.rawPath != "" || uri.rawFragment != null) return null
    val params = mutableMapOf<String, String>()
    for (field in (uri.rawQuery ?: return null).split('&')) {
      val name = field.substringBefore('=')
      val value = field.substringAfter('=', "")
      if (name !in setOf("v", "code", "api") || name in params || value.isEmpty() || '=' in value || '+' in value) return null
      val decoded = URLDecoder.decode(value, "UTF-8")
      if (decoded.any { it !in ' '..'~' }) return null
      params[name] = decoded
    }
    if (params.getOrDefault("v", "1") != "1") return null
    val code = params["code"]?.trim()?.takeIf(linkCode::matches) ?: return null
    val api = params["api"]?.let { normalizeBase(it) ?: return null }
    PairingPayload(code, api)
  }.getOrNull()

  // Validate the literal authority and path before OkHttp can repair ambiguous input.
  fun normalizeBase(raw: String): String? {
    if (raw.length !in 1..2048 || raw.any { it !in '!'..'~' }) return null
    val uri = runCatching { URI(raw) }.getOrNull() ?: return null
    val scheme = uri.scheme?.lowercase()
    if (scheme != "http" && scheme != "https" || uri.rawQuery != null || uri.rawFragment != null) return null
    val match = authority.matchEntire(uri.rawAuthority ?: return null) ?: return null
    val host = match.groupValues[1].lowercase()
    if (match.groups[2] != null && match.groupValues[2].toInt() !in 1..65535) return null
    if (!host.startsWith("[")) {
      val labels = host.split('.')
      if (host.length > 253 || labels.any { !label.matches(it) }) return null
      val ip = labels.mapNotNull { it.toIntOrNull()?.takeIf { n -> n in 0..255 && n.toString() == it } }
      val ipv4 = labels.size == 4 && ip.size == 4
      if (!ipv4 && labels.last().all(Char::isDigit)) return null
      if (scheme == "http" && host != "localhost" && host != "127.0.0.1" &&
        !(ipv4 && (ip[0] == 10 || ip[0] == 192 && ip[1] == 168 || ip[0] == 172 && ip[1] in 16..31))) return null
    } else if (scheme != "https") return null
    val path = uri.rawPath ?: return null
    if (path.isNotEmpty() && path != "/" && path.removePrefix("/").removeSuffix("/").split('/').any {
        !segment.matches(it) || it == "." || it == ".."
      }) return null
    return (if (raw.endsWith('/')) raw else "$raw/").toHttpUrlOrNull()?.toString()
  }
}
