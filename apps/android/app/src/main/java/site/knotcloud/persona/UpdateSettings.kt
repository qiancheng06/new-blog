package site.knotcloud.persona

import android.text.format.Formatter
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import site.knotcloud.persona.data.AppUpdates
import site.knotcloud.persona.data.UpdatePhase

@Composable
internal fun UpdateSettings(updates: AppUpdates, paired: Boolean) {
  val state by updates.state.collectAsState()
  val context = LocalContext.current
  LifecycleResumeEffect(updates) {
    updates.permissionReturned()
    onPauseOrDispose { }
  }
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
      Text("${context.getString(R.string.app_name)} v${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
        modifier = Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
      TextButton(onClick = { updates.check() }, enabled = paired && !state.busy) {
        Text(if (state.phase == UpdatePhase.Checking) "检查中…" else "检查更新")
      }
    }
    val release = state.release
    if (!paired) {
      Text("配对连接服务端后可检查更新", color = MaterialTheme.colorScheme.onSurfaceVariant)
    } else if (release == null) {
      state.message?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    } else OutlinedCard(Modifier.fillMaxWidth()) {
      Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("发现新版 v${release.version} (${release.versionCode})", style = MaterialTheme.typography.titleMedium)
        Text(release.changelog.ifEmpty { "暂无更新说明" }, style = MaterialTheme.typography.bodyMedium)
        state.message?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
        val size = Formatter.formatFileSize(context, release.sizeBytes)
        when (state.phase) {
          UpdatePhase.Downloading -> {
            LinearProgressIndicator(progress = { state.downloaded.toFloat() / release.sizeBytes }, modifier = Modifier.fillMaxWidth())
            Row(verticalAlignment = Alignment.CenterVertically) {
              Text("${Formatter.formatFileSize(context, state.downloaded)} / $size", modifier = Modifier.weight(1f))
              TextButton(onClick = updates::cancel) { Text("取消下载") }
            }
          }
          UpdatePhase.Verifying -> Text("正在校验安装包…")
          UpdatePhase.Permission -> Button(onClick = updates::requestPermission) { Text("前往授权") }
          UpdatePhase.Ready -> Button(onClick = updates::install) { Text("继续安装") }
          UpdatePhase.Idle -> Button(onClick = updates::install) { Text("立即更新 · $size") }
          UpdatePhase.Checking -> Unit
        }
      }
    }
  }
}
