package site.knotcloud.persona.video

import java.io.ByteArrayInputStream
import org.junit.Assert.*
import org.junit.Test

class IncomingShareTest {
  @Test fun enforcesBoundWhileReadingEvenWhenProviderDoesNotDeclareSize() {
    val limit = 8 * 1024 * 1024
    assertThrows(IllegalArgumentException::class.java) { ByteArrayInputStream(byteArrayOf()).boundedImage() }
    assertArrayEquals(byteArrayOf(4, 2), ByteArrayInputStream(byteArrayOf(4, 2)).boundedImage())
    assertThrows(IllegalArgumentException::class.java) { ByteArrayInputStream(ByteArray(limit + 1)).boundedImage() }
  }
}
