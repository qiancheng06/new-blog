package site.knotcloud.persona.pickup

import android.net.Uri
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Only mount after explicit choice of pickup. The host owns the transient grant until onDismiss. */
@Composable
internal fun PickupImport(text: String? = null, image: Uri? = null, onDismiss: () -> Unit) {
  if (!pickupUnlocked()) return
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var retry by remember(text, image) { mutableIntStateOf(0) }
  var codes by remember(text, image, retry) { mutableStateOf<List<PickupCode>?>(null) }
  var error by remember(text, image, retry) { mutableStateOf<String?>(null) }
  var saving by remember { mutableStateOf(false) }
  LaunchedEffect(text, image, retry) {
    try {
      codes = when {
        image != null -> recognizePickup(context, image)
        else -> withContext(Dispatchers.Default) { PickupParser.read(text.orEmpty()) }
      }
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      error = "无法读取图片，请重新分享截图或改用文字。"
    } catch (_: LinkageError) {
      error = "此设备无法启动离线识别，请改用文字。"
    }
  }
  val found = codes
  AlertDialog(properties = secureDialog, onDismissRequest = { if (!saving) onDismiss() },
    title = { Text("确认取件与取餐") },
    text = {
      Column(Modifier.verticalScroll(rememberScrollState())) {
        when {
          error != null -> Text(error.orEmpty())
          found == null -> Text("正在本机识别…")
          found.isEmpty() -> Text("没有找到明确的取件码或取餐码。请只分享包含领取信息的片段，避开验证码、聊天和支付内容。")
          else -> {
            Text("请核对地点和号码。仅保存到本机，重复记录会合并。")
            found.forEach {
              Text(it.label + " · " + it.place.ifBlank { "未识别地点" }, style = MaterialTheme.typography.labelLarge)
              Text(it.code, style = MaterialTheme.typography.headlineSmall)
            }
          }
        }
      }
    },
    confirmButton = {
      when {
        error != null -> TextButton({ retry++ }) { Text("重试") }
        !found.isNullOrEmpty() -> Button(enabled = !saving, onClick = {
          saving = true
          scope.launch {
            try {
              PickupStore.update(context) { book, now, _ -> book.merge(found, null, now, now) }
              onDismiss()
            } catch (e: CancellationException) {
              throw e
            } catch (_: Exception) {
              error = "本机保存失败，请重试。"
            } finally {
              saving = false
            }
          }
        }) { Text("保存到本机") }
      }
    },
    dismissButton = { TextButton(onDismiss, enabled = !saving) { Text("取消") } })
}
