package site.knotcloud.persona.finance.rules

import kotlinx.serialization.Serializable
import kotlin.math.abs

/** Trust is assigned by the caller before reading the notice, never inferred from its text. */
enum class Source { VERIFIED_BANK, VERIFIED_PAYMENT, UNKNOWN }
enum class Direction { OUT, IN }
enum class Kind { PURCHASE, REFUND, REPAYMENT, TRANSFER }
enum class Channel { WECHAT, ALIPAY }
enum class Review {
  PAYMENT_ONLY, MISSING_TAIL, UNMATCHED_CARD, AMBIGUOUS_CARD, POSSIBLE_DUPLICATE,
  CONFLICT, REFUND, NON_SPENDING
}

@Serializable
data class Movement(
  val source: Source,
  val bankId: String?,
  val tail: String?,
  val direction: Direction,
  val kind: Kind,
  val amountFen: Long,
  val currency: String,
  val channel: Channel?,
  val merchant: String?,
  val postedAt: Long,
  val eventHash: String,
  val referenceHash: String?,
)

data class Card(val id: String, val bankId: String, val tail: String)
data class Prior(val id: String, val movement: Movement)
data class Advice(
  val cardId: String?,
  val duplicateId: String?,
  val candidateIds: Set<String>,
  val reasons: Set<Review>,
)

object FinanceRules {
  private const val NEAR_MS = 5 * 60_000L

  fun parse(
    source: Source, packageName: String, key: String, postedAt: Long, title: String, text: String,
  ): Movement? = NoticeParser.parse(source, packageName, key, postedAt, title, text)

  /** Supply confirmed and pending records, including prior months. Never confirms a candidate. */
  fun reconcile(movement: Movement, accounts: List<Card>, history: List<Prior>): Advice {
    val reasons = mutableSetOf<Review>()
    val cardId = when {
      movement.source != Source.VERIFIED_BANK -> { reasons += Review.PAYMENT_ONLY; null }
      movement.tail == null -> { reasons += Review.MISSING_TAIL; null }
      else -> {
        val matches = accounts.filter { it.bankId == movement.bankId && it.tail == movement.tail }
        when (matches.size) {
          0 -> reasons += Review.UNMATCHED_CARD
          1 -> Unit
          else -> reasons += Review.AMBIGUOUS_CARD
        }
        matches.singleOrNull()?.id
      }
    }
    when (movement.kind) {
      Kind.PURCHASE -> Unit
      Kind.REFUND -> reasons += Review.REFUND
      Kind.TRANSFER, Kind.REPAYMENT -> reasons += Review.NON_SPENDING
    }

    val duplicates = mutableSetOf<String>()
    val candidates = mutableSetOf<String>()
    for ((id, old) in history) {
      val sameEvent = movement.eventHash.substringBefore('.') == old.eventHash.substringBefore('.')
      val sameReference = movement.referenceHash != null && movement.referenceHash == old.referenceHash
      when {
        sameEvent && movement == old -> duplicates += id
        sameReference && movement.sameBankPosting(old) -> duplicates += id
        sameEvent || sameReference -> {
          reasons += Review.CONFLICT
          candidates += id
        }
        movement.amountFen == old.amountFen && movement.currency == old.currency &&
          abs(movement.postedAt - old.postedAt) <= NEAR_MS -> candidates += id
      }
    }
    if (duplicates.size == 1 && Review.CONFLICT !in reasons) {
      return Advice(cardId, duplicates.single(), emptySet(), emptySet())
    }
    if (duplicates.isNotEmpty()) {
      reasons += Review.CONFLICT
      candidates += duplicates
    }
    if (candidates.isNotEmpty()) reasons += Review.POSSIBLE_DUPLICATE
    return Advice(cardId, null, candidates.toSet(), reasons.toSet())
  }

  // A bank transaction reference identifies one posting, not both sides of a transfer or an order.
  private fun Movement.sameBankPosting(old: Movement): Boolean =
    source == Source.VERIFIED_BANK && old.source == source && bankId != null && bankId == old.bankId &&
      tail != null && tail == old.tail && direction == old.direction && kind == old.kind &&
      amountFen == old.amountFen && currency == old.currency &&
      (channel == null || old.channel == null || channel == old.channel) &&
      (merchant == null || old.merchant == null || merchant == old.merchant)
}
