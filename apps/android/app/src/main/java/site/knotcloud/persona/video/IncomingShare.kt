package site.knotcloud.persona.video

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Process
import androidx.core.content.IntentCompat
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import java.io.ByteArrayOutputStream
import java.io.InputStream
import kotlinx.coroutines.*
import site.knotcloud.persona.pickup.secureDialog

internal sealed interface IncomingShare {
  class Text(val value: String) : IncomingShare
  class Image(val uri: Uri, val type: String) : IncomingShare
  class Pickup(val text: String? = null, val image: ByteArray? = null) : IncomingShare
  class Invalid : IncomingShare
}

private val imageTypes = setOf("image/png", "image/jpeg", "image/webp")

// The sender and every extra are untrusted. Never coerce a ClipData Uri to text.
internal fun Intent.readShare(): IncomingShare? {
  if (action != Intent.ACTION_SEND || flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return null
  return try {
    val clip = clipData
    require(data == null && (clip == null || clip.itemCount == 1))
    val item = clip?.getItemAt(0)
    require(item?.intent == null)
    val mime = type
    if (mime == "text/plain") {
      require(item?.uri == null && !hasExtra(Intent.EXTRA_STREAM))
      val text = requireNotNull(getCharSequenceExtra(Intent.EXTRA_TEXT) ?: item?.text)
      require(text.length in 1..8192 && text.isNotBlank())
      IncomingShare.Text(text.toString())
    } else {
      require(mime != null && mime in imageTypes && flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
      val uri = requireNotNull(IntentCompat.getParcelableExtra(this, Intent.EXTRA_STREAM, Uri::class.java))
      require(uri.scheme == "content" && !uri.authority.isNullOrBlank() && uri.userInfo == null)
      require(item == null || item.uri == uri)
      IncomingShare.Image(uri, mime)
    }
  } catch (_: RuntimeException) {
    IncomingShare.Invalid()
  }
}

private const val MAX_IMAGE_BYTES = 8 * 1024 * 1024

internal fun InputStream.boundedImage(): ByteArray {
  val buffer = ByteArray(8192)
  val bytes = ByteArrayOutputStream()
  while (true) {
    val n = read(buffer)
    if (n == -1) break
    require(n > 0 && n <= MAX_IMAGE_BYTES - bytes.size())
    bytes.write(buffer, 0, n)
  }
  require(bytes.size() > 0)
  return bytes.toByteArray()
}

// The pickup module receives only the checked bytes after explicit consent, never a reusable grant.
internal suspend fun IncomingShare.Image.readForPickup(context: Context): ByteArray = withContext(Dispatchers.IO) {
  val provider = requireNotNull(context.packageManager.resolveContentProvider(requireNotNull(uri.authority), 0))
  require(provider.applicationInfo.uid != Process.myUid())
  require(context.checkUriPermission(uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION)
    == PackageManager.PERMISSION_GRANTED)
  val resolver = context.contentResolver
  require(resolver.getType(uri) == type)
  val bytes = runInterruptible { requireNotNull(resolver.openInputStream(uri)).use { it.boundedImage() } }
  val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
  require(bounds.outMimeType == type && bounds.outWidth > 0 && bounds.outHeight > 0 &&
    bounds.outWidth.toLong() * bounds.outHeight <= 20_000_000L)
  bytes
}

@Composable
internal fun PickupConfirmation(image: IncomingShare.Image, accept: (ByteArray) -> Unit, close: () -> Unit) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var loading by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf(false) }
  val cancel = { scope.cancel(); close() }
  AlertDialog(properties = secureDialog, onDismissRequest = cancel, title = { Text("在本机识别取件截图？") },
    text = { Text(if (error) "图片不可读取，请重新分享有效截图。" else "只读取本次分享的一张图片，最大 8 MB。") },
    dismissButton = { TextButton(cancel) { Text("取消") } },
    confirmButton = {
      Button({
        loading = true
        scope.launch {
          val bytes = runCatching { image.readForPickup(context) }.getOrNull()
          ensureActive()
          loading = false
          if (bytes == null) error = true else {
            accept(bytes)
            close()
          }
        }
      }, enabled = !loading) { Text(if (loading) "读取中…" else "识别") }
    })
}
