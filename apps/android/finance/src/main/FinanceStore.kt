package site.knotcloud.persona.finance

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.io.FileOutputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

internal fun ByteArray.digest() = MessageDigest.getInstance("SHA-256").digest(this).joinToString("") { "%02x".format(it) }

internal interface FinanceKeys {
  fun get(name: String, create: Boolean): SecretKey
  fun delete(name: String)
}

private object DeviceKeys : FinanceKeys {
  private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  override fun get(name: String, create: Boolean): SecretKey {
    val ks = store()
    if (ks.containsAlias(name)) return ks.getKey(name, null) as SecretKey
    check(create)
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .build())
    }.generateKey()
  }

  override fun delete(name: String) = store().deleteEntry(name)
}

internal class FinanceStore(private val directory: File, private val keys: FinanceKeys) {
  constructor(context: Context) : this(File(context.noBackupFilesDir, "finance"), DeviceKeys)

  private fun name(owner: String) = "ledger-v1-" + owner.toByteArray().digest()

  fun read(owner: String): Ledger {
    val name = name(owner)
    val file = File(directory, name)
    if (!file.exists()) return Ledger()
    val data = file.readBytes()
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, keys.get(name, false), GCMParameterSpec(128, data, 0, 12))
    cipher.updateAAD(name.toByteArray())
    return Json.decodeFromString<Ledger>(cipher.doFinal(data, 12, data.size - 12).decodeToString())
  }

  fun save(owner: String, value: Ledger, stillAllowed: () -> Boolean): Boolean {
    val name = name(owner)
    directory.mkdirs()
    val temp = File(directory, "$name.tmp")
    val file = File(directory, name)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, keys.get(name, !file.exists()))
    check(cipher.iv.size == 12)
    cipher.updateAAD(name.toByteArray())
    val encrypted = cipher.doFinal(Json.encodeToString(value.saved()).toByteArray())
    try {
      FileOutputStream(temp).use {
        it.write(cipher.iv)
        it.write(encrypted)
        it.fd.sync()
      }
      if (!stillAllowed()) return false
      Files.move(temp.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
      return true
    } finally {
      temp.delete()
    }
  }

  fun clear(owner: String) {
    val name = name(owner)
    keys.delete(name)
    Files.deleteIfExists(File(directory, name).toPath())
    Files.deleteIfExists(File(directory, "$name.tmp").toPath())
  }
}
