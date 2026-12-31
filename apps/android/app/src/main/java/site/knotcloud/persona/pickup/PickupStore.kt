package site.knotcloud.persona.pickup

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import site.knotcloud.persona.reminders.ReminderStore
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal fun Context.listenerGranted(): Boolean = runCatching {
  val component = ComponentName(this, PickupListener::class.java)
  if (Build.VERSION.SDK_INT >= 27) {
    getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(component)
  } else {
    Settings.Secure.getString(contentResolver, "enabled_notification_listeners").orEmpty()
      .split(':').any { ComponentName.unflattenFromString(it) == component }
  }
}.getOrDefault(false)

private const val KEY = "today-pickup-v1"
private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

private fun pickupKey(): SecretKey {
  (keyStore().getKey(KEY, null) as? SecretKey)?.let { return it }
  return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
    init(KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
  }.generateKey()
}

internal fun seal(book: PickupBook, key: SecretKey): ByteArray {
  val cipher = Cipher.getInstance("AES/GCM/NoPadding")
  cipher.init(Cipher.ENCRYPT_MODE, key)
  return cipher.iv + cipher.doFinal(Json.encodeToString(book).toByteArray())
}

internal fun unseal(data: ByteArray, key: SecretKey): PickupBook {
  val cipher = Cipher.getInstance("AES/GCM/NoPadding")
  cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, data, 0, 12))
  return Json.decodeFromString(cipher.doFinal(data, 12, data.size - 12).decodeToString())
}

internal data class PickupView(
  val book: PickupBook, val granted: Boolean, val canNotify: Boolean, val silent: Boolean,
)

// All entry points live in the app process. Serialize input, edits, revocation and worker delivery.
internal object PickupStore {
  val access = NoticeGate()
  val revision = MutableStateFlow(0L)
  private fun prefs(app: Context) = app.getSharedPreferences(KEY, Context.MODE_PRIVATE)

  suspend fun update(
    context: Context,
    change: (PickupBook, Long, Boolean) -> PickupBook = { book, _, _ -> book },
  ): PickupView = checkNotNull(transaction(context, { true }, change))

  suspend fun receive(
    app: Context, source: String, posted: Long, generation: Long,
    connected: () -> Boolean, read: () -> Pair<String, String>?,
  ) {
    fun live() = connected() && PickupRoutes.hasAccess(app) && access.current(generation)
    transaction(app, ::live) { book, now, granted ->
      book.receive(source, granted, posted, now, { app.signer(source) }, ::live) {
        read()?.let { (title, body) -> "$title。$body" }.orEmpty()
      }
    }
  }

  private suspend fun transaction(
    context: Context, live: () -> Boolean, change: (PickupBook, Long, Boolean) -> PickupBook,
  ): PickupView? = withContext(Dispatchers.IO) {
    val app = context.applicationContext
    synchronized(this@PickupStore) {
      if (!live()) return@synchronized null
      val saved = prefs(app).getString("book", null)?.let {
        unseal(Base64.decode(it, Base64.NO_WRAP), pickupKey())
      } ?: PickupBook()
      val now = System.currentTimeMillis()
      val granted = app.listenerGranted()
      val current = saved.refresh(now, granted)
      val edited = change(current, now, granted)
      val permitted = app.listenerGranted()
      var next = edited.refresh(now, permitted)
      val canNotify = app.pickupNotificationsAllowed()
      val silent = next.reminders && runCatching {
        ReminderStore(app).current()?.silent(now) == true
      }.getOrDefault(true)
      fun commit(value: PickupBook) {
        val bytes = Base64.encodeToString(seal(value, pickupKey()), Base64.NO_WRAP)
        if (!live()) return
        check(prefs(app).edit().putString("book", bytes).commit())
        revision.value++
      }
      if (!live()) return@synchronized null
      if (next != saved) commit(next)
      if (saved.enabled != next.enabled || saved.pins != next.pins) access.retire()
      if (!live()) return@synchronized null
      PickupRoutes.reconcile(app, next.enabled, permitted)
      if (!next.reminders || silent || !canNotify ||
        next.items.none { it.completed == null && it.delivered }) app.cancelPickup()
      val delivered = next.notifyDue(now, silent || !canNotify) { live() && app.postPickup() }
      if (next != delivered) {
        commit(delivered)
        next = delivered
      }
      app.schedulePickup(next, now)
      PickupView(next, permitted, canNotify, silent)
    }
  }

  // Works even if the keystore was invalidated or the ciphertext is damaged.
  suspend fun clear(context: Context) {
    access.retire()
    withContext(Dispatchers.IO) {
      val app = context.applicationContext
      synchronized(this@PickupStore) {
        access.retire()
        PickupRoutes.reconcile(app, false, app.listenerGranted())
        app.cancelPickup()
        app.schedulePickup(PickupBook(), System.currentTimeMillis())
        check(prefs(app).edit().clear().commit())
        revision.value++
        keyStore().deleteEntry(KEY)
      }
    }
  }
}
