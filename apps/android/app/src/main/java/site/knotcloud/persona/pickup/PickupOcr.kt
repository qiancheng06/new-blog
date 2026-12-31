package site.knotcloud.persona.pickup

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Process
import android.util.AtomicFile
import com.googlecode.tesseract.android.TessBaseAPI
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File

private val ocrLock = Mutex()

// Never persist the URI, open file:// paths, download a model at runtime or write a screenshot.
internal suspend fun recognizePickup(context: Context, image: Uri): List<PickupCode> = withContext(Dispatchers.IO) {
  ocrLock.withLock {
    require(image.scheme == "content" && image.authority?.substringAfterLast('@') != "${context.packageName}.fileprovider")
    require(context.checkUriPermission(image, Process.myPid(), Process.myUid(),
      Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED)
    val bytes = requireNotNull(context.contentResolver.openInputStream(image)).use { input ->
      val buffer = ByteArray(32 * 1024)
      val out = ByteArrayOutputStream()
      while (true) {
        val count = input.read(buffer)
        if (count < 0) break
        require(out.size() + count <= 12 * 1024 * 1024)
        out.write(buffer, 0, count)
      }
      out.toByteArray()
    }
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    require(options.outWidth in 1..16384 && options.outHeight in 1..16384)
    options.inJustDecodeBounds = false
    options.inSampleSize = 1
    while ((options.outWidth / options.inSampleSize) * (options.outHeight / options.inSampleSize) > 4_000_000) {
      options.inSampleSize *= 2
    }
    val base = File(context.noBackupFilesDir, "pickup-ocr-v1")
    val model = AtomicFile(File(base, "tessdata/chi_sim.traineddata"))
    if (!model.baseFile.exists()) {
      val out = model.startWrite()
      try {
        context.assets.open("pickup/chi_sim.traineddata").use { it.copyTo(out) }
        model.finishWrite(out)
      } catch (e: Exception) {
        model.failWrite(out)
        throw e
      }
    }
    val engine = TessBaseAPI()
    try {
      check(engine.init(base.absolutePath, "chi_sim"))
      engine.pageSegMode = TessBaseAPI.PageSegMode.PSM_SPARSE_TEXT
      val bitmap = requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options))
      try {
        engine.setImage(bitmap)
        val raw = engine.getUTF8Text().orEmpty()
        val found = PickupParser.read(raw)
        if (found.isNotEmpty() || minOf(bitmap.width, bitmap.height) < 128) found
        else {
          // Large UI glyphs can be split into two characters. Keep the original safety context.
          val smaller = Bitmap.createScaledBitmap(bitmap, bitmap.width * 3 / 4, bitmap.height * 3 / 4, true)
          try {
            engine.setImage(smaller)
            PickupParser.read(raw + "；" + engine.getUTF8Text().orEmpty())
          } finally {
            smaller.recycle()
          }
        }
      } finally {
        bitmap.recycle()
      }
    } finally {
      engine.recycle()
    }
  }
}
