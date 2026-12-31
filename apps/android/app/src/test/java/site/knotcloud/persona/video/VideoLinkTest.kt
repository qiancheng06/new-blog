package site.knotcloud.persona.video

import org.junit.Assert.*
import org.junit.Test

class VideoLinkTest {
  private val bv = "BV1Ab4xyZ789"
  private val bili = "https://www.bilibili.com/video/$bv"
  private val id = "7134567890123456789"
  private val douyin = "https://www.douyin.com/video/$id"

  @Test fun bilibiliPreservesPartAndCaseButDropsTrackingAndOtherText() {
    val link = checkNotNull(parseVideoLink("【示例课程-哔哩哔哩】HTTPS://M.BILIBILI.COM/video/$bv/?spm_id_from=abc&p=3&t=5#tip。"))
    assertEquals("bilibili", link.platform)
    assertEquals("$bili?p=3", link.url)
    assertEquals("bilibili:$bv:p3", link.key)
    assertTrue(link.label.contains("P3"))
    assertEquals(link, parseVideoLink(link.url))
    assertEquals(parseVideoLink(bili), parseVideoLink("$bili/?p=1&share_session_id=test"))
    assertNotEquals(parseVideoLink(bili)?.key, link.key)
    assertNotEquals(parseVideoLink(bili.replace("Ab", "ab"))?.key, parseVideoLink(bili)?.key)
  }

  @Test fun douyinLongAndSharePagesHaveOneIdentity() {
    val link = checkNotNull(parseVideoLink("复制打开抖音，看看【示例】\n$douyin/?enter_from=share"))
    assertEquals("douyin", link.platform)
    assertEquals(douyin, link.url)
    assertEquals("douyin:$id", link.key)
    assertEquals(link, parseVideoLink("https://www.iesdouyin.com/share/video/$id/?region=CN"))
    assertEquals(link, parseVideoLink("https://www.douyin.com/user/demo?modal_id=$id"))
    assertEquals(link, parseVideoLink("https://www.douyin.com/?modal_id=$id"))
    assertEquals(link, parseVideoLink(link.url))
  }

  @Test fun shortLinksRemainOpaqueAndAreNotIdentifiedByQueryParameters() {
    val short = "https://v.douyin.com/Ab-9_y"
    val link = checkNotNull(parseVideoLink("3.15 复制打开抖音，看看【测试】 https://V.DOUYIN.COM/Ab-9_y/?modal_id=$id#demo 01/01"))
    assertEquals(short, link.url)
    assertEquals("short:$short", link.key)
    assertEquals(link, parseVideoLink(short))
    val part = checkNotNull(parseVideoLink("（https://B23.TV/Ab-9_y/?p=2&share_source=example#demo）"))
    assertEquals("https://b23.tv/Ab-9_y?p=2", part.url)
    assertEquals("short:https://b23.tv/Ab-9_y?p=2", part.key)
    assertEquals(part, parseVideoLink(part.url))
    assertNotEquals(link.key, part.key)
    assertNotEquals(parseVideoLink("https://b23.tv/Ab-9_y")?.key, part.key)
  }

  @Test fun rejectsNonHttpsSpoofsNestedAndMultipleLinks() {
    listOf(
      bv, "b23.tv/code", "http://b23.tv/code", "//b23.tv/code", "xhttps://b23.tv/code",
      "https://b23.tv.evil.invalid/code", "https://fake.b23.tv/code", "https://b23.tv./code",
      "https://b23.tv:443/code", "https://user@b23.tv/code", "https://@b23.tv/code",
      "https://b23.tv@other.invalid/code", "https://other.invalid\\@b23.tv/code",
      "https://%6223.tv/code", "https://b23。tv/code", "https://v.douyіn.com/code/",
      "https://other.invalid/?next=$bili", "intent://redirect/?next=$douyin",
      "$bili $douyin", "$bili，$bili", "$bili\nhttp://other.invalid",
      "https://b23.tv/a%2Fb", "https://b23.tv/a/b", "https://b23.tv/../code",
      "https://v.douyin.com/", "https://b23.tv/abc\u200Bdef", "https://b23.tv/abc\\other",
      "https://b23.tv/" + "a".repeat(65), "$bili?x=" + "a".repeat(2048), "a".repeat(8192) + " $bili",
    ).forEachIndexed { index, text -> assertNull("input $index", parseVideoLink(text)) }
  }

  @Test fun rejectsInvalidIdsAndAmbiguousParameters() {
    listOf(
      bili.dropLast(1), bili + "A", "$bili/extra", "$bili?p=0", "$bili?p=1&p=2",
      "$bili?p=3&%70=1", "$bili?p", "$bili?p=+2", "$bili?p=99999999999999",
      "$douyin/extra", douyin + "a", "https://www.douyin.com/video/00123",
      "https://www.douyin.com/redirect?modal_id=$id", "$douyin?modal_id=123",
      "https://www.douyin.com/?modal_id=$id&modal_id=$id",
    ).forEach { assertNull(it, parseVideoLink(it)) }
  }
}
