package site.knotcloud.persona

import android.os.Build
import android.view.WindowManager
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.compose.ui.window.SecureFlagPolicy
import site.knotcloud.persona.data.Pairing
import site.knotcloud.persona.data.PairingStep

@Composable
internal fun PairingDialogs(pairing: Pairing) {
  val step by pairing.step.collectAsState()
  when (val current = step) {
    PairingStep.Closed -> Unit
    is PairingStep.Scanner -> Dialog(
      onDismissRequest = pairing::close,
      properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false,
        securePolicy = SecureFlagPolicy.SecureOn),
    ) {
      // Compose sizes full-screen dialogs to the display. Let the controls
      // consume system bar insets exactly once, including on Android 15+.
      val window = (LocalView.current.parent as DialogWindowProvider).window
      if (Build.VERSION.SDK_INT >= 30) LaunchedEffect(window) {
        window.attributes = window.attributes.apply {
          setFitInsetsTypes(0)
          layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        }
      }
      PairingScanner(pairing::close, pairing::manual) { pairing.scanned(current, it) }
    }
    PairingStep.Manual -> {
      var code by remember { mutableStateOf("") }
      AlertDialog(
        onDismissRequest = pairing::close,
        properties = DialogProperties(securePolicy = SecureFlagPolicy.SecureOn),
        title = { Text("手动输入") },
        text = {
          Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("在 5 分钟内输入工作台生成的 12 位配对码。")
            OutlinedTextField(
              value = code, onValueChange = { code = it }, label = { Text("配对码") },
              keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
              visualTransformation = PasswordVisualTransformation(),
              singleLine = true, modifier = Modifier.fillMaxWidth(),
            )
          }
        },
        confirmButton = {
          TextButton(enabled = code.isNotBlank(), onClick = { pairing.submitManual(code) }) { Text("连接") }
        },
        dismissButton = { TextButton(onClick = pairing::close) { Text("取消") } },
      )
    }
    is PairingStep.Confirm -> AlertDialog(
      onDismissRequest = pairing::close,
      title = { Text("切换配对服务器？") },
      text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
          Text("请确认下方地址属于你的工作台。配对成功后，数据同步和应用更新将切换到该服务器。")
          Text(current.server, style = MaterialTheme.typography.titleMedium)
          if (current.server.startsWith("http:")) {
            Text("此连接未加密，仅限可信的本地网络。", color = MaterialTheme.colorScheme.error)
          }
        }
      },
      confirmButton = { TextButton(onClick = { pairing.confirm(current) }) { Text("确认配对") } },
      dismissButton = { TextButton(onClick = pairing::close) { Text("取消") } },
    )
    PairingStep.Working -> AlertDialog(
      onDismissRequest = {},
      text = {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
          CircularProgressIndicator(Modifier.size(24.dp))
          Text("正在配对…")
        }
      },
      confirmButton = {},
    )
    is PairingStep.Failed -> AlertDialog(
      onDismissRequest = pairing::close,
      title = { Text("配对未完成") },
      text = { Text(current.message) },
      confirmButton = { TextButton(onClick = pairing::scan) { Text("重新扫码") } },
      dismissButton = { TextButton(onClick = pairing::manual) { Text("手动输入") } },
    )
  }
}
