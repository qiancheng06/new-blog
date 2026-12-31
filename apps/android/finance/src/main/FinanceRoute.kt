package site.knotcloud.persona.finance

import android.content.Context
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import site.knotcloud.persona.data.Session
import site.knotcloud.persona.data.TokenStore
import site.knotcloud.persona.pickup.BankNotice
import site.knotcloud.persona.pickup.FinanceNotificationRoute
import site.knotcloud.persona.pickup.PickupRoutes
import site.knotcloud.persona.pickup.TrustedBankSource
import site.knotcloud.persona.pickup.listenerGranted
import site.knotcloud.persona.pickup.signer

// Narrow visibility only. These package names are candidates, never proof of identity.
// Check the exact, current signer against the user's explicit first-use pin on every delivery.
internal val bankPackages = mapOf(
  "工商银行" to "com.icbc",
  "建设银行" to "com.chinamworld.main",
  "招商银行" to "cmb.pb",
  "中国银行" to "com.chinamworld.bocmbci",
  "农业银行" to "com.android.bankabc",
)

internal interface FinanceAccess {
  fun now(): Long = System.currentTimeMillis()
  fun owner(): String?
  fun granted(): Boolean
  fun signature(packageName: String): String?
}

private class AndroidAccess(private val context: Context) : FinanceAccess {
  private val session = Session(TokenStore(context))
  override fun owner() = session.takeIf { it.isPaired() }?.calendarKey()
  override fun granted() = context.listenerGranted()
  override fun signature(packageName: String) =
    if (packageName in bankPackages.values) context.signer(packageName) else null
}

internal data class FinanceState(val owner: String? = null, val book: Ledger = Ledger(),
  val granted: Boolean = false, val failed: Boolean = false)

// One instance shared by the settings screen and PickupRoutes. No local queue or raw event cache.
internal class FinanceRoute(private val access: FinanceAccess, private val store: FinanceStore) : FinanceNotificationRoute {
  constructor(context: Context) : this(AndroidAccess(context.applicationContext), FinanceStore(context.applicationContext))

  private val generation = AtomicLong()
  private val changing = AtomicLong()
  private val mutable = MutableStateFlow(FinanceState())
  val state = mutable.asStateFlow()
  private val lock = Session::class.java
  // A failed opt-out write must never silently re-enable the prior disk settings.
  private val paused = mutableSetOf<String>()

  private fun current(): FinanceState {
    val owner = access.owner() ?: return FinanceState().also { mutable.value = it }
    val old = mutable.value
    val allowed = access.granted()
    val ledger = if (old.owner == owner && !old.failed) old.book else store.read(owner)
    val valid = when {
      owner in paused -> ledger.saved().copy(enabled = false)
      !allowed && ledger.enabled -> {
        generation.incrementAndGet()
        paused.add(owner)
        val off = ledger.saved().copy(enabled = false)
        check(store.save(owner, off) { access.owner() == owner })
        paused.remove(owner)
        off
      }
      !allowed -> ledger.saved()
      ledger.entries.none { it.temporary } -> ledger
      else -> {
        val trusted = active(FinanceState(owner, ledger, true)).map { it.packageName }
        ledger.copy(entries = ledger.entries.filter { !it.temporary || it.movement.bankId in trusted })
      }
    }
    return FinanceState(owner, valid, allowed).also { mutable.value = it }
  }

  private inline fun <T> guarded(failure: T, block: () -> T): T = synchronized(lock) {
    try {
      block()
    } catch (_: Exception) {
      // Fail closed. Never propagate a parser or serialization error with sensitive input.
      mutable.value = FinanceState(failed = true)
      failure
    }
  }

  private fun active(state: FinanceState) = if (!state.granted || !state.book.enabled) emptyList()
    else state.book.apps.filter { it.enabled && access.signature(it.packageName) == it.certificate }

  override fun sources(context: Context) = trustedSources()
  internal fun trustedSources() = guarded(emptyList()) {
    active(current()).map { TrustedBankSource(it.packageName, it.certificate) }
  }

  override fun onNotification(context: Context, event: BankNotice) =
    accept(event) { PickupRoutes.isFinanceCurrent(event.generation) }

  internal fun accept(event: BankNotice, currentDelivery: () -> Boolean = { true }) {
    val epoch = generation.get()
    guarded(Unit) {
      if (changing.get() != 0L || !currentDelivery()) return@guarded
      val before = current()
      val owner = before.owner ?: return@guarded
      if (active(before).none { it.packageName == event.packageName }) return@guarded
      val next = before.book.receive(event)
      if (next === before.book) return@guarded
      fun allowed() = changing.get() == 0L && generation.get() == epoch && currentDelivery() &&
        access.owner() == owner && access.granted() &&
        active(before).any { it.packageName == event.packageName }
      if (allowed() && (!next.keepReview || store.save(owner, next, ::allowed))) {
        mutable.value = before.copy(book = next)
      } else clearObservation()
    }
  }

  override fun clearPending(context: Context) = clearObservation()
  internal fun clearObservation() {
    generation.incrementAndGet()
    guarded(Unit) {
      val old = current()
      mutable.value = old.copy(book = old.book.saved())
    }
  }

  internal fun refresh() = guarded(false) { current(); true }

  internal fun installed() = bankPackages.mapNotNull { (bank, pkg) ->
    access.signature(pkg)?.let { BankApp(bank, pkg, it) }
  }

  internal fun update(owner: String, change: Ledger.() -> Ledger): Boolean = guarded(false) {
    val before = current()
    if (before.owner != owner) return@guarded false
    val next = try { before.book.change() } catch (_: IllegalArgumentException) { return@guarded false }
      catch (_: NoSuchElementException) { return@guarded false }
    if (next.enabled && !before.granted) return@guarded false
    val settings = next.enabled != before.book.enabled || next.apps != before.book.apps || next.keepReview != before.book.keepReview
    if (settings) {
      generation.incrementAndGet()
      paused.add(owner)
    }
    val result = if (settings) next.saved().copy(acceptAfter = access.now()) else next
    val epoch = generation.get()
    val promoted = before.book.entries.filter { old ->
      old.temporary && result.entries.any { it.id == old.id && !it.temporary }
    }
    if (!store.save(owner, result) {
        access.owner() == owner && (promoted.isEmpty() ||
          generation.get() == epoch && access.granted() &&
            promoted.all { row -> active(before).any { it.packageName == row.movement.bankId } })
      }) {
      clearObservation()
      return@guarded false
    }
    paused.remove(owner)
    mutable.value = before.copy(book = result)
    true
  }

  internal fun erase(owner: String) = guarded(false) {
    if (access.owner() != owner) return@guarded false
    generation.incrementAndGet()
    paused.add(owner)
    store.clear(owner)
    paused.remove(owner)
    mutable.value = FinanceState(owner, granted = access.granted())
    true
  }

  // Call before scheduling any account or consent change. Never hold the session lock
  // when notifying PickupRoutes, whose callbacks can take the same lock.
  fun invalidate(): Long = synchronized(lock) {
    val token = PickupRoutes.invalidateFinance()
    changing.set(token)
    generation.incrementAndGet()
    token
  }

  suspend fun gateChanged(context: Context, token: Long) = withContext(NonCancellable + Dispatchers.IO) {
    if (changing.get() != token) return@withContext false
    clearObservation()
    runCatching {
      PickupRoutes.financeChanged(context.applicationContext, token)
      changing.compareAndSet(token, 0L) && refresh()
    }.getOrDefault(false)
  }

  suspend fun changeSettings(context: Context, owner: String, edit: Edit?): Boolean {
    val token = invalidate()
    return withContext(NonCancellable + Dispatchers.IO) {
      val saved = synchronized(lock) {
        changing.get() == token && if (edit == null) erase(owner) else update(owner, edit)
      }
      gateChanged(context, token) && saved
    }
  }
}
