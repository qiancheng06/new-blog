package site.knotcloud.persona.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import site.knotcloud.persona.BuildConfig
import java.security.MessageDigest
import javax.net.ssl.SSLException

internal sealed interface PairingStep {
  object Closed : PairingStep
  class Scanner : PairingStep
  object Manual : PairingStep
  class Confirm(val server: String, val code: String) : PairingStep
  object Working : PairingStep
  class Failed(val message: String) : PairingStep
}

internal typealias AccountChange = suspend (suspend () -> Unit) -> Unit

// All transitions run on the main thread. Only a live scanner or dialog may submit.
internal class Pairing(
  private val scope: CoroutineScope,
  private val session: Session,
  private val beforeReplace: suspend () -> Unit = {},
  private val changeAccount: AccountChange = { it() },
  private val onPaired: () -> Unit,
) {
  private val ui = MutableStateFlow<PairingStep>(PairingStep.Closed)
  val step = ui.asStateFlow()
  private var lastSubmission: ByteArray? = null

  fun close() {
    if (ui.value != PairingStep.Working) ui.value = PairingStep.Closed
  }

  fun scan() {
    if (ui.value == PairingStep.Closed || ui.value is PairingStep.Failed) ui.value = PairingStep.Scanner()
  }

  fun manual() {
    if (ui.value != PairingStep.Working && ui.value !is PairingStep.Confirm) ui.value = PairingStep.Manual
  }

  fun submitManual(value: String) {
    if (ui.value != PairingStep.Manual) return
    val code = value.trim().uppercase()
    if (PairingQrParser.parse(code) == null) {
      ui.value = PairingStep.Failed("请输入工作台生成的 12 位配对码。")
    } else submit(code, session.baseUrl())
  }

  fun scanned(scanner: PairingStep.Scanner, payload: PairingPayload) {
    if (scanner === ui.value) accept(payload)
  }

  fun deepLink(text: String) {
    if (ui.value == PairingStep.Working || ui.value is PairingStep.Confirm) return
    val payload = PairingQrParser.parseLink(text)
    if (payload == null) {
      ui.value = PairingStep.Failed(INVALID_QR)
      return
    }
    if (fingerprint(payload.code, payload.api ?: session.baseUrl()).contentEquals(lastSubmission)) return
    accept(payload)
  }

  private fun accept(payload: PairingPayload) {
    val current = session.baseUrl()
    val target = payload.api ?: current
    if (target == current) submit(payload.code, target)
    else ui.value = PairingStep.Confirm(target, payload.code)
  }

  fun confirm(dialog: PairingStep.Confirm) {
    if (dialog === ui.value) submit(dialog.code, dialog.server)
  }

  private fun fingerprint(code: String, server: String) =
    MessageDigest.getInstance("SHA-256").digest("$server\n$code".toByteArray())

  private fun submit(code: String, server: String) {
    ui.value = PairingStep.Working
    lastSubmission = fingerprint(code, server)
    scope.launch {
      try {
        val response = withContext(Dispatchers.IO) {
          createPairingApi(server).pair(PairRequest(code, android.os.Build.MODEL ?: "Android device", BuildConfig.VERSION_NAME))
        }
        ensureActive()
        require(response.deviceId.isNotBlank() && response.refreshToken.isNotBlank() &&
          response.accessToken.isNotEmpty() && response.accessToken.all { it in '!'..'~' })
        changeAccount {
          if (session.isPaired()) beforeReplace()
          session.save(response, server)
        }
      } catch (error: Exception) {
        val reason = when (error) {
          is SSLException -> "无法建立安全连接，请检查服务器证书。"
          is IllegalArgumentException -> "服务器返回的配对信息无效。"
          else -> error.apiMessage(pairing = true)
        }
        ui.value = PairingStep.Failed(reason)
        return@launch
      }
      onPaired()
      ui.value = PairingStep.Closed
    }
  }
}
