package site.knotcloud.persona.pickup

import kotlinx.serialization.Serializable
import site.knotcloud.persona.data.wordDay
import java.text.Normalizer
import java.time.Instant
import java.time.ZoneId
import java.util.UUID

internal const val MINUTE = 60_000L
internal const val SNOOZE = 15 * MINUTE
internal fun pickupDay(at: Long) = Instant.ofEpochMilli(at).atZone(ZoneId.of("Asia/Shanghai")).wordDay()

// Selectable delivery apps only. Never query installed applications or accept a wildcard.
internal val deliveryApps = linkedMapOf(
  "com.cainiao.wireless" to "菜鸟",
  "com.taobao.taobao" to "淘宝",
  "com.jingdong.app.mall" to "京东",
  "com.sf.activity" to "顺丰速运",
  "com.sankuai.meituan" to "美团",
  "com.sankuai.meituan.takeoutnew" to "美团外卖",
  "me.ele" to "饿了么",
)

@Serializable
internal data class PickupCode(val food: Boolean, val code: String, val place: String) {
  val label get() = if (food) "取餐" else "取件"
  val lifetime get() = if (food) 120 * MINUTE else 72 * 60 * MINUTE
  override fun toString() = "PickupCode(redacted)"
}

internal object PickupParser {
  private val unsafe = Regex(
    "验证码|动态码|安全码|校验码|登录|登陆|密码|口令|支付|付款|转账|收款|扣款|退款|银行卡|交易|余额|红包|优惠券|" +
      "聊天|私信|发来|发给你|群聊|消息记录|好友|对话|微信|短信|已取件|已取餐|已取消|已过期|已失效|已被取走|" +
      "预计|即将|尚未|未送达|派送中|配送中|制作中|otp|verification|password|https?://", RegexOption.IGNORE_CASE)
  private val location = Regex(
    """(?:已送达|已放在|已放至|已存入|已到达?|已入库至?|请前往|请到|请至|取件地点|取餐地点|取件地址|取餐地址|驿站名称|自提点|地点|地址)[:为]?([\p{IsHan}A-Za-z0-9()·-]{2,30}?)(?=请|凭|领取|取件|取餐|提取|自取|[，,。;；!！、:【】]|$)""")
  private val station = Regex("""[\p{IsHan}A-Za-z0-9()·-]{0,16}(?:驿站|快递柜|丰巢柜|外卖柜|取餐柜|自提柜|服务站|取餐点|自提点|取餐口|号窗口)""")
  private const val NUMBER = """(?:[A-Z0-9]{1,5}(?:-[A-Z0-9]{1,6}){1,3}|[A-Z0-9]{2,8})(?![0-9A-Z-])"""
  private val marked = Regex("""(取件码|取货码|提货码|提取码|取件号|取餐码|取餐号|取餐编号|自提码|取物码|凭)[:是为#【\[]*($NUMBER(?:[,、/]$NUMBER){0,9})""")
  private val parcel = Regex("快递|包裹|驿站|丰巢|自提柜|物流")
  private val meal = Regex("外卖|取餐|餐品|餐柜|餐厅|餐点")

  fun read(raw: String): List<PickupCode> {
    if (raw.length !in 1..8192) return emptyList()
    val text = Normalizer.normalize(raw, Normalizer.Form.NFKC).uppercase()
      .replace(Regex("""[\s\p{Z}\u200B-\u200F\uFEFF]+"""), "").replace('—', '-').replace('–', '-')
    if (unsafe.containsMatchIn(text)) return emptyList()
    val matches = marked.findAll(text).toList()
    return matches.flatMapIndexed { i, hit ->
      val marker = hit.groupValues[1]
      val before = text.substring(matches.getOrNull(i - 1)?.range?.last?.plus(1) ?: 0, hit.range.first)
        .substringAfterLast(';')
      val after = text.substring(hit.range.last + 1, matches.getOrNull(i + 1)?.range?.first ?: text.length)
        .substringBefore(';')
      val context = before + after
      val food = when {
        marker.startsWith("取餐") -> true
        marker.startsWith("取件") || marker == "取货码" || marker == "提货码" -> false
        meal.containsMatchIn(context) -> true
        parcel.containsMatchIn(context) -> false
        else -> return@flatMapIndexed emptyList()
      }
      if (marker == "凭" && !Regex("取件|取餐|领取|自提").containsMatchIn(after)) return@flatMapIndexed emptyList()
      fun place(part: String) = location.findAll(part).lastOrNull()?.groupValues?.get(1)
        ?.takeUnless { it in setOf("驿站", "通知", "入库", "送达") || it.all(Char::isDigit) }
        ?: station.findAll(part).lastOrNull()?.value
      val where = place(before) ?: place(after) ?: ""
      hit.groupValues[2].split(',', '、', '/').mapNotNull { number ->
        if (number.count(Char::isDigit) < (if (food) 1 else 2) ||
          number.length > 16 || (number.all(Char::isDigit) && number.length > 8)) null
        else PickupCode(food, number, where)
      }
    }.distinct().take(20)
  }
}

@Serializable
internal data class Pickup(
  val value: PickupCode,
  val source: String?, // null only for a user-confirmed share
  val arrived: Long,
  val id: String = UUID.randomUUID().toString(),
  val due: Long = arrived,
  val delivered: Boolean = false,
  val completed: Long? = null,
) {
  val expires get() = arrived + value.lifetime
}

@Serializable
internal data class PickupBook(
  val enabled: Boolean = false,
  val pins: Map<String, String> = emptyMap(),
  val reminders: Boolean = false,
  val items: List<Pickup> = emptyList(),
) {
  val sources get() = pins.keys
  fun accepts(source: String, granted: Boolean) = enabled && granted && source in sources && source in deliveryApps

  fun refresh(now: Long, granted: Boolean) = copy(
    enabled = enabled && granted && sources.any { it in deliveryApps },
    items = items.filter { it.expires > now && (it.source == null || accepts(it.source, granted)) },
  )

  fun receive(
    source: String, granted: Boolean, posted: Long, now: Long, signer: () -> String?,
    live: () -> Boolean = { true }, read: () -> String,
  ): PickupBook {
    if (!accepts(source, granted) || posted <= 0 || posted > now + MINUTE || !live()) return this
    if (pins.getValue(source) != signer() || !live()) return this
    val codes = PickupParser.read(read())
    return if (live()) merge(codes, source, minOf(now, posted), now) else this
  }

  fun merge(codes: List<PickupCode>, source: String?, arrived: Long, now: Long): PickupBook {
    val next = items.toMutableList()
    for (value in codes) {
      if (arrived + value.lifetime <= now) continue
      val duplicate = next.indexOfFirst {
        it.value.food == value.food && it.value.code == value.code &&
          (it.value.place == value.place || it.value.place.isBlank() || value.place.isBlank())
      }
      if (duplicate < 0) {
        next.add(Pickup(value, source, arrived))
      } else {
        val old = next[duplicate]
        // Never retain an automatically read location by attaching it to a manual record.
        if (source == null && old.source != null) next[duplicate] = old.copy(value = value, source = null)
        else if (source == old.source && old.value.place.isBlank() && value.place.isNotBlank()) {
          next[duplicate] = old.copy(value = value)
        }
      }
    }
    return copy(items = next.takeLast(128))
  }

  fun change(id: String, finish: Boolean, now: Long) = copy(items = items.map {
    when {
      it.id != id || it.completed != null || now >= it.expires -> it
      finish -> it.copy(completed = now)
      else -> it.copy(due = now + SNOOZE, delivered = false)
    }
  })

  fun notifyDue(now: Long, silent: Boolean, post: () -> Boolean): PickupBook {
    if (!reminders || silent) return this
    val due = items.filter { it.completed == null && !it.delivered && now in it.due until it.expires }
    if (due.isEmpty() || !post()) return this
    return copy(items = items.map { if (it in due) it.copy(delivered = true) else it })
  }
}
