package site.knotcloud.persona.data

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.content.Context
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec

class TokenStore(context: Context) : SessionTokens {
  private val alias = "persona-mobile-token-key"
  private val keyStore get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  override fun save(tokens: TokenResponse, baseUrl: String) {
    val ks = keyStore
    if (!ks.containsAlias(alias)) {
      KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
        init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .build())
      }.generateKey()
    }
    val key = ks.getKey(alias, null)
    fun encrypt(value: String): String {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, key)
      val encrypted = cipher.doFinal(value.toByteArray())
      return Base64.encodeToString(cipher.iv + encrypted, Base64.NO_WRAP)
    }
    // Never expose credentials separately from the endpoint that issued them.
    preferences.edit()
      .putString("baseUrl", encrypt(baseUrl))
      .putString("deviceId", encrypt(tokens.deviceId))
      .putString("accessToken", encrypt(tokens.accessToken))
      .putString("refreshToken", encrypt(tokens.refreshToken))
      .putString("accessExpiresAt", encrypt(tokens.accessExpiresAt))
      .putString("refreshExpiresAt", encrypt(tokens.refreshExpiresAt))
      .apply()
  }
  override fun get(key: String): String? = preferences.getString(key, null)?.let { encoded -> val raw = Base64.decode(encoded, Base64.NO_WRAP); val cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.DECRYPT_MODE, keyStore.getKey(alias, null), GCMParameterSpec(128, raw.copyOfRange(0, 12))); String(cipher.doFinal(raw.copyOfRange(12, raw.size))) }
  override fun clear() { preferences.edit().clear().apply() }
  private val preferences = context.applicationContext.getSharedPreferences("persona_secure_tokens", Context.MODE_PRIVATE)
}
