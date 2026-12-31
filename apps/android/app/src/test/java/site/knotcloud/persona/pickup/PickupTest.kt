package site.knotcloud.persona.pickup

import org.junit.Assert.*
import org.junit.Test
import site.knotcloud.persona.reminders.ReminderCache
import java.time.Instant
import javax.crypto.KeyGenerator

class PickupTest {
  private val now = Instant.parse("2026-12-31T18:59:00Z").toEpochMilli()
  private val source = "com.cainiao.wireless"
  private val ready = PickupBook(true, mapOf(source to "synthetic-cert"), true)
  private val parcel = "包裹已到达东门菜鸟驿站，取件码：3-12-4567"
  private val meal = "餐品已送达南门外卖柜。取餐号 A17"
  private fun PickupBook.post(text: String, posted: Long = now) = receive(source, true, posted, now, { "synthetic-cert" }) { text }

  @Test fun rejectsBeforeReadingBody() {
    for ((book, pkg, allowed) in listOf(
      Triple(PickupBook(), source, true), Triple(ready, source, false),
      Triple(ready, "me.ele", true), Triple(ready, "com.cainiao.wireless.other", true),
      Triple(ready.copy(pins = mapOf("com.tencent.mm" to "synthetic-cert")), "com.tencent.mm", true),
    )) {
      assertEquals(book, book.receive(pkg, allowed, now, now, { error("signer queried") }) { error("body accessed") })
    }
    assertEquals(ready, ready.receive(source, true, now, now, { "wrong-cert" }) { error("body accessed") })
    assertTrue(ready.post("").items.isEmpty())
    assertTrue(ready.post("快递已到，详情请打开应用").items.isEmpty())
  }

  @Test fun rejectsSensitiveAndUncertainText() {
    listOf("快递单号 123456", "包裹配送中，取件码 1234", "快递已到，验证码 1234", "提取码 1234",
      "取餐码 13800138000", "取件码ABC", "取餐码已过期", "已取件，取件码 5678",
      "取件码 4678 支 付成功", "登录 OTP $parcel", "私信：$meal", "好友发来 $meal",
      "快递 取件码 1234，校验码 5678", "取件码 1234" + "a".repeat(8192),
    ).forEach { assertTrue(it, PickupParser.read(it).isEmpty()) }
  }

  @Test fun recognizesBothKindsIncludingOcrSpaces() {
    assertEquals(PickupCode(false, "3-12-4567", "东门菜鸟驿站"), PickupParser.read(parcel).single())
    assertEquals(PickupCode(true, "A17", "南门外卖柜"), PickupParser.read(meal).single())
    assertEquals("12-302", PickupParser.read("取 件 码： １２ — ３ ０ ２").single().code)
    assertEquals("北门丰巢柜", PickupParser.read("取件码 3421，请到北门丰巢柜领取").single().place)
    assertEquals("A15", PickupParser.read("餐品已好，请凭A15取餐").single().code)
  }

  @Test fun mergedReplayPreservesTerminalAndPostponedItems() {
    val book = ready.post(parcel).post("$parcel、4-18-9988").post(parcel)
    assertEquals(2, book.items.size)
    val (first, second) = book.items
    val edited = book.change(first.id, true, now).change(second.id, false, now)
    assertEquals(edited, edited.post("$parcel、4-18-9988"))
    val imported = edited.merge(PickupParser.read(parcel), null, now, now)
    assertEquals(edited.items.map { it.completed }, imported.items.map { it.completed })
    assertEquals(edited.items.map { it.due }, imported.items.map { it.due })
    assertEquals(edited, edited.change(first.id, false, now))
    assertEquals(now, edited.items.first().completed)
    assertEquals(now + SNOOZE, edited.nextWake(now))
    assertEquals(edited, edited.notifyDue(now + SNOOZE - 1, false) { error("too early") })
    val fired = edited.notifyDue(now + SNOOZE, false) { true }
    assertTrue(fired.items.last().delivered)
    fired.notifyDue(now + SNOOZE + 1, false) { error("duplicate") }
    assertEquals(2, ready.post(meal).post(meal.replace("南门", "北门")).items.size)
  }

  @Test fun neverBorrowsAnotherLocationOrRetainsRevokedDetails() {
    val codes = PickupParser.read("取件码1234，取件地点东门驿站；取件码5678，取件地点西门驿站")
    assertEquals(listOf("东门驿站", "西门驿站"), codes.map { it.place })
    val shared = PickupParser.read("取件码1234")
    val early = ready.merge(shared, null, now, now).post("已到东门驿站，取件码1234")
    val late = ready.post("已到东门驿站，取件码1234").merge(shared, null, now, now)
    for (book in listOf(early, late)) assertEquals(shared.single(), book.refresh(now, false).items.single().value)
  }

  @Test fun strictExpiryAndStudyDay() {
    val old = now - 120 * MINUTE
    assertTrue(ready.post(meal, old).items.isEmpty())
    val book = ready.post(meal, old + 1).post(parcel, old)
    assertEquals(2, book.items.size)
    assertEquals(1, book.refresh(now + 1, true).items.size)
    assertTrue(book.refresh(now + 72 * 60 * MINUTE, true).items.isEmpty())
    assertEquals("2026-12-31", pickupDay(now).toString())
    assertEquals("2027-01-01", pickupDay(now + MINUTE).toString())
  }

  @Test fun revokeDropsAutomaticButRetainsExplicitImport() {
    val book = ready.post(parcel).merge(PickupParser.read(meal), null, now, now)
    for (next in listOf(book.refresh(now, false), book.copy(enabled = false).refresh(now, true),
      book.copy(pins = emptyMap()).refresh(now, true))) {
      assertFalse(next.enabled)
      assertTrue(next.items.single().value.food)
      next.refresh(now, true).receive(source, true, now, now, { "synthetic-cert" }) { error("unexpected restart") }
    }
    ready.post(parcel).refresh(now, false).notifyDue(now, false) { error("revoked") }
    assertNull(PickupBook().nextWake(now))
  }

  @Test fun respectsGlobalMuteAndRetriesDeniedDeliveryOnce() {
    val book = ready.post(parcel).post(meal)
    val mute = ReminderCache("synthetic", mutedUntil = Instant.ofEpochMilli(now + 1).toString())
    for (cache in listOf(mute, ReminderCache("synthetic", enabled = false), ReminderCache("synthetic", muted = true))) {
      assertEquals(book, book.notifyDue(now, cache.silent(now)) { error("muted") })
    }
    assertEquals(book, book.notifyDue(now, false) { false })
    assertTrue(book.nextWake(now)!! > now)
    var posts = 0
    val delivered = book.notifyDue(now + 1, mute.silent(now + 1)) { posts++; true }
    delivered.notifyDue(now + 2, false) { posts++; true }
    assertEquals(1, posts)
    assertTrue(delivered.items.all { it.delivered })
  }

  @Test fun privateStorageRoundTripAndTamperFailure() {
    val key = KeyGenerator.getInstance("AES").generateKey()
    val book = ready.post(parcel)
    val bytes = seal(book, key)
    assertFalse(bytes.decodeToString().contains("3-12-4567"))
    assertFalse(book.toString().contains("3-12-4567"))
    assertEquals(book, unseal(bytes, key))
    bytes[20] = bytes[20].inc()
    assertTrue(runCatching { unseal(bytes, key) }.isFailure)
  }
}
