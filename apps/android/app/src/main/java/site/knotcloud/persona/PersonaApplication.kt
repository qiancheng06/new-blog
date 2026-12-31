package site.knotcloud.persona

import android.app.Application
import site.knotcloud.persona.finance.FinanceRoute
import site.knotcloud.persona.pickup.PickupRoutes

class PersonaApplication : Application() {
  internal lateinit var finance: FinanceRoute
    private set

  override fun onCreate() {
    super.onCreate()
    finance = FinanceRoute(applicationContext)
    PickupRoutes.installFinance(finance)
  }

  internal suspend fun changeAccount(change: suspend () -> Unit) {
    val token = finance.invalidate()
    try {
      change()
    } finally {
      // Session.save and Session.clear have released the session monitor by now.
      finance.gateChanged(this, token)
    }
  }
}
