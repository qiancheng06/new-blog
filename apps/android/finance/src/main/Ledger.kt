package site.knotcloud.persona.finance

import java.util.UUID
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import site.knotcloud.persona.finance.rules.*
import site.knotcloud.persona.pickup.BankNotice

private fun id() = UUID.randomUUID().toString()

@Serializable
internal data class Account(val bank: String, val alias: String, val tail: String = "", val id: String = id()) {
  val label get() = listOf(bank, alias, tail).filter(String::isNotEmpty).joinToString(" · ")
  val valid get() = listOf(bank, alias).all {
    it.length in 1..16 && it.matches(Regex("[\\p{L}0-9 ·-]+")) && it.any(Char::isLetter) &&
      it.count(Char::isDigit) <= 4
  } && (tail.isEmpty() || tail.matches(Regex("[0-9]{4}")))
}

@Serializable
internal data class BankApp(
  val bank: String, val packageName: String, val certificate: String, val enabled: Boolean = false,
)

internal enum class Stage { REVIEW, CONFIRMED, IGNORED, MERGED }
internal enum class Category(val label: String) {
  OTHER("其他"), MEALS("餐饮"), TRAVEL("出行"), SHOP("购物"), HOME("生活"), STUDY("学习"),
}

@Serializable
internal data class Entry(
  val movement: Movement,
  val account: String?,
  val stage: Stage,
  val reasons: Set<Review>,
  val candidates: Set<String>,
  val category: Category = Category.OTHER,
  val mergedInto: String? = null,
  val refundFor: String? = null,
  val id: String = id(),
  @Transient val temporary: Boolean = false,
) {
  val active get() = stage == Stage.REVIEW || stage == Stage.CONFIRMED
  fun samePayment(other: Entry) = other.id != id && other.active &&
    movement.currency == other.movement.currency && movement.amountFen == other.movement.amountFen &&
    movement.kind == other.movement.kind && movement.direction == other.movement.direction
}

@Serializable
internal data class Ledger(
  val enabled: Boolean = false,
  val keepReview: Boolean = false,
  val acceptAfter: Long = 0,
  val apps: List<BankApp> = emptyList(),
  val accounts: List<Account> = emptyList(),
  val entries: List<Entry> = emptyList(),
) {
  fun saved() = copy(entries = entries.filterNot { it.temporary })
  fun account(id: String?) = accounts.find { it.id == id }
  fun add(card: Account): Ledger {
    require(card.valid && accounts.none { it.id == card.id || it.bank == card.bank && it.alias == card.alias })
    return copy(accounts = accounts + card)
  }

  fun select(app: BankApp): Ledger {
    require(app.certificate.matches(Regex("[0-9a-f]{64}")) && accounts.any { it.bank == app.bank })
    // One explicit bank name per package. Replacing a pin is an explicit user action.
    return copy(apps = apps.filterNot { it.packageName == app.packageName || it.bank == app.bank } + app)
  }

  fun receive(event: BankNotice): Ledger {
    val app = apps.singleOrNull { it.enabled && it.packageName == event.packageName } ?: return this
    if (!enabled || event.postedAt <= acceptAfter) return this
    val m = FinanceRules.parse(Source.VERIFIED_BANK, event.packageName, event.key, event.postedAt,
      event.title, event.text) ?: return this
    if (m.amountFen <= 0 || m.bankId != app.packageName || m.source != Source.VERIFIED_BANK) return this
    val cards = accounts.filter { it.bank == app.bank && it.tail.isNotEmpty() }
      .map { Card(it.id, app.packageName, it.tail) }
    val advice = FinanceRules.reconcile(m, cards, entries.filter { it.active }.map { Prior(it.id, it.movement) })
    if (advice.duplicateId != null || entries.any { !it.active && it.movement == m }) return this
    val match = cards.singleOrNull { it.tail == m.tail }?.id?.takeIf { it == advice.cardId }
    // A user pin detects signer changes. It does not certify the bank, so never book silently.
    val suggest = match != null && advice.reasons.isEmpty() && advice.candidateIds.isEmpty() &&
      m.kind == Kind.PURCHASE && m.direction == Direction.OUT && m.currency == "CNY"
    val row = Entry(m, match.takeIf { suggest }, Stage.REVIEW, advice.reasons,
      advice.candidateIds, temporary = !keepReview)
    // Keep observation bounded even if the user never opens the page.
    val rows = listOf(row) + entries
    var observed = 0
    return copy(entries = rows.filter { !it.temporary || ++observed <= 100 })
  }

  private fun replace(row: Entry): Ledger = copy(entries = entries.map { if (it.id == row.id) row else it })
  fun entry(id: String) = entries.single { it.id == id }

  fun confirm(id: String, accountId: String, category: Category, refundFor: String? = null): Ledger {
    val row = entry(id)
    require(row.active && account(accountId) != null)
    if (refundFor != null) require(canRefund(row, entry(refundFor), accountId))
    require(entries.none { it.refundFor == id } || row.account == accountId)
    return replace(row.copy(account = accountId, category = category, stage = Stage.CONFIRMED,
      temporary = false, refundFor = refundFor))
  }

  fun canRefund(row: Entry, purchase: Entry, accountId: String?): Boolean {
    if (row.movement.kind != Kind.REFUND || purchase.movement.kind != Kind.PURCHASE ||
      purchase.stage != Stage.CONFIRMED || purchase.account != accountId ||
      purchase.movement.currency != row.movement.currency || purchase.movement.postedAt > row.movement.postedAt) return false
    val returned = entries.filter { it.id != row.id && it.refundFor == purchase.id }.sumOf { it.movement.amountFen }
    return row.movement.amountFen <= purchase.movement.amountFen - returned
  }

  fun merge(id: String, into: String): Ledger {
    val row = entry(id)
    val target = entry(into)
    require(row.active && row.samePayment(target) && entries.none { it.mergedInto == id || it.refundFor == id })
    return replace(target.copy(temporary = false)).replace(row.copy(stage = Stage.MERGED, mergedInto = into,
      temporary = false, refundFor = null))
  }

  fun ignore(id: String): Ledger {
    val row = entry(id)
    require(row.active && entries.none { it.mergedInto == id || it.refundFor == id })
    return replace(row.copy(stage = Stage.IGNORED, temporary = false, refundFor = null))
  }

  // Undo always requires review before money can be counted again.
  fun restore(id: String): Ledger {
    val row = entry(id)
    return copy(entries = entries.map {
      when {
        it == row -> row.copy(stage = Stage.REVIEW, mergedInto = null, refundFor = null)
        it.refundFor == id -> it.copy(refundFor = null)
        else -> it
      }
    })
  }

  fun confirmed(accountId: String) = entries.filter { it.stage == Stage.CONFIRMED && it.account == accountId }
  fun hasCandidate(row: Entry) = entries.any {
    it.active && (it.id in row.candidates || row.id in it.candidates)
  }
}
