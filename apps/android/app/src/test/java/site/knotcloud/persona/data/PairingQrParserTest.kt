package site.knotcloud.persona.data

import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import org.junit.Assert.*
import org.junit.Test
import java.net.URLEncoder
import java.nio.ByteBuffer

class PairingQrParserTest {
  private val plain = "ABCDEF234567"
  private val link = "today://pair?v=1&code=Ab9_-"
  private val prefix = "https://workbench.knotcloud.me/persona-api/"
  private fun withApi(api: String) = "$link&api=" + URLEncoder.encode(api, "UTF-8")
  private fun parse(text: String) = PairingQrParser.parse(text)

  @Test fun protocolAndSingleDecoding() {
    assertTrue(INVALID_QR.contains("Today 配对二维码"))
    assertNull(parse(link.replace("today:", "Today:")))
    assertEquals(plain, parse(plain)?.code)
    assertNull(PairingQrParser.parseLink(plain))
    assertNull(parse(plain)?.api)
    assertEquals("Ab9_-", parse(link)?.code)
    assertEquals("ABcd", parse("today://pair?code=%20%41Bcd%20")?.code)
    assertEquals("a".repeat(64), parse("today://pair?code=" + "a".repeat(64))?.code)
    assertEquals(prefix, parse(withApi("HTTPS://WORKBENCH.KNOTCLOUD.ME:443/persona-api"))?.api)
    assertEquals("https://a.b:8443/Mobile/v1.0/", parse(withApi("https://a.b:8443/Mobile/v1.0"))?.api)
    assertEquals("https://[::1]/", parse(withApi("https://[::1]:443"))?.api)
    assertEquals(prefix, parse("today://pair?api=https%3A%2F%2Fworkbench.knotcloud.me%2Fpersona-api%2F&code=ABCD")?.api)
  }

  @Test fun rejectsNonPairingAndMalformedParameters() {
    listOf("", "test", "HELLO", "news", "123456789012", "ABCDEF23456I", "ABCDEF23456O", "ABCDEF234560",
      plain.lowercase(), " $plain", "today://pair", "today://pair?v=1", "today://pair/?code=ABCD",
      "https://pair?code=ABCD", "today://pair.evil?code=ABCD", "today://pair:80?code=ABCD",
      "today://user@pair?code=ABCD", "today://pair/a?code=ABCD", "today:pair?code=ABCD",
      "today://pair?code=abc", "today://pair?code=" + "a".repeat(65),
      "today://pair?code=%2541Bcd", "today://pair?code=+abcd", "today://pair?code=ABCD%00",
      "today://pair?code=ABCD%0a", "today://pair?code=中文中文", "today://pair?code=abcd&v=2",
      "today://pair?code=abcd&v=01", "today://pair?code=abcd&v=", "today://pair?code=",
      "$link&code=EFGH", "$link&%63ode=EFGH", "$link&v=1", "$link&api=", "$link&x=1", "$link&",
      "$link&api=https://a&api=https://b", "$link&broken", "$link#", "$link#fragment", "$link?",
      "$link%", "$link%zz", "$link%ff", "$link%2F", "$link%40", "$link&api=https://a/" + "x".repeat(2048),
    ).forEachIndexed { index, text -> assertNull("input $index", parse(text)) }
  }

  @Test fun privateHttpOnlyForCanonicalIpv4AndLocalhost() {
    listOf("localhost", "127.0.0.1", "10.0.2.2", "10.0.0.0", "10.255.255.255",
      "192.168.0.1", "192.168.255.255", "172.16.0.0", "172.31.255.255").forEach {
      assertEquals("http://$it/edge/", parse(withApi("http://$it:80/edge"))?.api)
      assertEquals("http://$it:65535/", parse(withApi("http://$it:65535"))?.api)
    }
    listOf("example.org", "localhost.evil", "localhost.", "localhost@evil.net", "0.0.0.0", "127.0.0.2",
      "127.1", "[::1]", "2130706433", "0x7f000001", "10.0.0.01", "010.1.1.1", "10.0.1",
      "10.0.0.256", "10.0.1.1.evil", "10.example.org", "192.168.example.org", "192.169.0.0",
      "192.167.255.255", "172.15.255.255", "172.32.0.0", "172.16.bad.org", "8.8.8.8", "lan.today.invalid",
    ).forEach { assertNull(it, parse(withApi("http://$it/"))) }
  }

  @Test fun rejectsAmbiguousOrInvalidBases() {
    listOf("file:///tmp", "ftp://server", "//api", "https:///foo", "https:api", "/api", "https://",
      "https://user:pwd@server", "https://@server", "https://evil\\@safe", "https://host%40other",
      "https://a/?", "https://a/#", "https://a/#x", "https://a?a=1", "https://a:0", "https://a:",
      "https://a:65536", "https://a:+80", "https://a:00443", "https://a:abc", "https://a:443:443",
      "https://a./", "https://a..b", "https://-bad.org", "https://bad_name", "https://192.168.1.500",
      "https://a/..", "https://a/./api", "https://a/a//b", "https://a//", "https://a/%2e%2e/",
      "https://a/a%2Fb", "https://a/a\\b", "https://a/%5c", "https://a/b;c", "https://a/a b",
      " https://a/", "https://a/\n", "https%3A%2F%2Fa").forEach { assertNull(it, parse(withApi(it))) }
  }

  @Test fun offlineQrRoundTripWithPaddedAndRotatedLuminance() {
    val matrix = QRCodeWriter().encode(withApi(prefix), BarcodeFormat.QR_CODE, 340, 300)
    for (stride in listOf(1, 2)) {
      val row = matrix.width * stride + 13
      val pixels = ByteBuffer.allocate(row * matrix.height + 7).apply { position(7) }
      for (y in 0 until matrix.height) for (x in 0 until matrix.width) {
        pixels.put(7 + y * row + x * stride, if (matrix[x, y]) 0 else -1)
      }
      for (rotation in listOf(0, 90, 180, 270)) {
        val decoded = decodeQr(pixels, matrix.width, matrix.height, row, stride, rotation)
        val payload = parse(checkNotNull(decoded))
        assertEquals("Ab9_-", payload?.code)
        assertEquals(prefix, payload?.api)
      }
    }
  }
}
