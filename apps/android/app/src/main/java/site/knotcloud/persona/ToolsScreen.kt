package site.knotcloud.persona

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun ToolsScreen() {
  Column(Modifier.padding(horizontal = 18.dp, vertical = 20.dp)) {
    Text("Tools", style = MaterialTheme.typography.headlineMedium)
    Text("工具扩展位 · 敬请期待", Modifier.padding(top = 12.dp),
      style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
  }
}
