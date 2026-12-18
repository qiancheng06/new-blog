package site.knotcloud.persona.data

import com.google.zxing.BinaryBitmap
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.nio.ByteBuffer

// Only luminance is needed. Camera buffers may contain padding between rows.
internal fun decodeQr(
  buffer: ByteBuffer, width: Int, height: Int, rowStride: Int, pixelStride: Int, rotation: Int,
): String? {
  val pixels = ByteArray(width * height)
  val start = buffer.position()
  for (y in 0 until height) {
    val row = start + y * rowStride
    for (x in 0 until width) {
      val index = when (rotation) {
        90 -> x * height + height - 1 - y
        180 -> (height - 1 - y) * width + width - 1 - x
        270 -> (width - 1 - x) * height + y
        else -> y * width + x
      }
      pixels[index] = buffer.get(row + x * pixelStride)
    }
  }
  val w = if (rotation % 180 == 0) width else height
  val h = if (rotation % 180 == 0) height else width
  val luma = PlanarYUVLuminanceSource(pixels, w, h, 0, 0, w, h, false)
  return try {
    QRCodeReader().decode(BinaryBitmap(HybridBinarizer(luma))).text
  } catch (_: ReaderException) {
    null
  }
}
