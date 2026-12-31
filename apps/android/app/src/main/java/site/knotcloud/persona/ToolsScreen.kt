package site.knotcloud.persona

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun ToolsScreen(paired: Boolean, open: () -> Unit) {
  Column(Modifier.padding(horizontal = 18.dp, vertical = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
    Text("Tools", style = MaterialTheme.typography.headlineMedium)
    LedgerEntry("本机账本", if (paired) "核对动账，查看分卡收支" else "试用分卡示例 · 退出后不保存", open)
  }
}

@Composable
internal fun LedgerEntry(title: String, caption: String, open: () -> Unit) {
  Card(onClick = open) {
    ListItem(headlineContent = { Text(title) }, supportingContent = { Text(caption) },
      leadingContent = { Icon(Icons.Outlined.CreditCard, null) },
      trailingContent = { Icon(Icons.Outlined.ChevronRight, null) })
  }
}
