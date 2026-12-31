package site.knotcloud.persona.finance.rules

import java.security.MessageDigest
import kotlinx.serialization.Serializable
import kotlin.math.abs

// Small synthetic grammar for exercising the UI before integration. No production sources.
enum class Source { VERIFIED_BANK, VERIFIED_PAYMENT, UNKNOWN }
enum class Direction { OUT, IN }
enum class Kind { PURCHASE, REFUND, REPAYMENT, TRANSFER }
enum class Channel { WECHAT, ALIPAY }
enum class Review { PAYMENT_ONLY, MISSING_TAIL, UNMATCHED_CARD, AMBIGUOUS_CARD, POSSIBLE_DUPLICATE, CONFLICT, REFUND, NON_SPENDING }

@Serializable
data class Movement(
  val source: Source, val bankId: String?, val tail: String?, val direction: Direction, val kind: Kind,
  val amountFen: Long, val currency: String, val channel: Channel?, val merchant: String?, val postedAt: Long,
  val eventHash: String, val referenceHash: String?,
)
data class Card(val id: String, val bankId: String, val tail: String)
data class Prior(val id: String, val movement: Movement)
data class Advice(val cardId: String?, val duplicateId: String?, val candidateIds: Set<String>, val reasons: Set<Review>)

object FinanceRules {
  fun parse(source: Source, packageName: String, key: String, postedAt: Long, title: String, text: String): Movement? {
    if (source != Source.VERIFIED_BANK || !packageName.startsWith("demo.") || title != "动账提醒") return null
    val (tail, channel, action, amount) = Regex("""(?:尾号([0-9]{4}))?(微信支付|支付宝)?(消费|退款到账)([0-9]{1,8}[.][0-9]{2})元""")
      .matchEntire(text)?.destructured ?: return null
    val refund = action == "退款到账"
    val hash = MessageDigest.getInstance("SHA-256").digest("$packageName/$postedAt/$key/$text".toByteArray())
      .joinToString("") { "%02x".format(it) }
    return Movement(source, packageName, tail.ifEmpty { null }, if (refund) Direction.IN else Direction.OUT,
      if (refund) Kind.REFUND else Kind.PURCHASE, amount.replace(".", "").toLong(), "CNY",
      when (channel) { "微信支付" -> Channel.WECHAT; "支付宝" -> Channel.ALIPAY; else -> null }, null, postedAt, hash, null)
  }

  fun reconcile(movement: Movement, accounts: List<Card>, history: List<Prior>): Advice {
    val matches = accounts.filter { it.bankId == movement.bankId && it.tail == movement.tail }
    val same = history.firstOrNull { it.movement.eventHash == movement.eventHash }
    val near = history.filter { (_, m) ->
      m.direction == movement.direction && m.amountFen == movement.amountFen && abs(m.postedAt - movement.postedAt) < 60000
    }.map { it.id }.toSet()
    val reasons = buildSet {
      if (movement.kind == Kind.REFUND) add(Review.REFUND)
      if (movement.tail == null) add(Review.MISSING_TAIL)
      else if (matches.isEmpty()) add(Review.UNMATCHED_CARD)
      else if (matches.size > 1) add(Review.AMBIGUOUS_CARD)
      if (near.isNotEmpty()) add(Review.POSSIBLE_DUPLICATE)
    }
    return Advice(matches.singleOrNull()?.id, same?.id, near, reasons)
  }
}
