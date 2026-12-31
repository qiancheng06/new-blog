package site.knotcloud.persona

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import site.knotcloud.persona.data.*
import java.time.LocalDate
import java.util.UUID

private val defaults = listOf(StudyStage("foundation", "基础"), StudyStage("reinforcement", "强化"), StudyStage("sprint", "冲刺"))

@Composable
internal fun StageNavigation(plan: StudyPlan, enabled: Boolean, save: (StageChange) -> Unit, modifier: Modifier) {
  val rows = plan.stages?.takeIf { it.isNotEmpty() } ?: defaults
  val current = rows.indexOfFirst { it.id == (plan.stageId ?: plan.stage) }
  val colors = MaterialTheme.colorScheme
  val emerald = if (colors.surface.luminance() > .5f) Color(0xFF047857) else Color(0xFF6EE7B7)
  val track = colors.onSurface.copy(alpha = .22f)
  var editing by remember(plan.id) { mutableStateOf(false) }
  Row(modifier, verticalAlignment = Alignment.CenterVertically) {
    BoxWithConstraints(Modifier.weight(1f)) {
      val scroll = rememberScrollState()
      val cell = (maxWidth / rows.size).coerceAtLeast(if (rows.any { it.name.length > 3 }) 84.dp else 48.dp)
      LaunchedEffect(current, scroll.maxValue) {
        if (rows.size > 1) scroll.scrollTo((scroll.maxValue.toLong() * current / rows.lastIndex).toInt())
      }
      Row(Modifier.horizontalScroll(scroll).selectableGroup()) {
        rows.forEachIndexed { i, stage ->
          val active = i == current
          Column(Modifier.width(cell).heightIn(min = 48.dp)
            .selectable(active, enabled = enabled, role = Role.RadioButton) {
              if (!active) save(if (plan.stages == null) StageChange(stage.id) else StageChange(stageId = stage.id))
            }.semantics {
              stateDescription = "第 ${i + 1} 阶段，共 ${rows.size} 阶段" + when {
                active -> "，当前阶段"
                i < current -> "，此前阶段"
                else -> "，后续阶段"
              }
            }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            Canvas(Modifier.fillMaxWidth().height(16.dp)) {
              val y = center.y
              if (i > 0) drawLine(if (i <= current) emerald else track, Offset(0f, y), center, 2.dp.toPx())
              if (i < rows.lastIndex) drawLine(if (i < current) emerald else track, center, Offset(size.width, y), 2.dp.toPx())
              drawCircle(if (i <= current) emerald else colors.outline, (if (active) 5.dp else 3.dp).toPx())
              if (active) drawCircle(colors.surface, 2.dp.toPx())
            }
            Text(stage.name, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis,
              fontWeight = if (active) FontWeight.Bold else FontWeight.Normal,
              color = if (active) emerald else colors.onSurfaceVariant)
          }
        }
      }
    }
    if (plan.stages != null) IconButton({ editing = true }, enabled = enabled) {
      Icon(Icons.Outlined.Edit, "编辑备考阶段", Modifier.size(16.dp), tint = colors.onSurfaceVariant)
    }
  }
  if (editing) StageEditor(rows, plan.autoStage, enabled, { editing = false }) {
    editing = false
    save(it)
  }
}

@Composable
private fun StageEditor(initial: List<StudyStage>, automatic: Boolean, enabled: Boolean,
  close: () -> Unit, save: (StageChange) -> Unit) {
  val rows = remember { initial.toMutableStateList() }
  var auto by remember { mutableStateOf(automatic) }
  val dates = rows.mapNotNull { it.startDate }
  val valid = dates.all { it.length == 10 && runCatching { LocalDate.parse(it).year in 1900..9998 }.getOrDefault(false) }
    && dates.zipWithNext().all { (a, b) -> a < b }
  AlertDialog(onDismissRequest = close, title = { Text("编辑备考阶段") }, text = {
    Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      Text("开始日期可留空。手动切换会暂停按日期定位。", style = MaterialTheme.typography.bodySmall)
      Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(auto && dates.isNotEmpty(), { auto = it }, enabled = dates.isNotEmpty())
        Text("按日期定位")
      }
      rows.forEachIndexed { i, row -> key(row.id) {
        Row(verticalAlignment = Alignment.CenterVertically) {
          OutlinedTextField(row.name, { if (it.length <= 24) rows[i] = row.copy(name = it) },
            Modifier.weight(1f), label = { Text("阶段 ${i + 1}") }, singleLine = true)
          IconButton({ rows.removeAt(i) }, enabled = rows.size > 1) {
            Icon(Icons.Outlined.Delete, "删除阶段 ${i + 1}")
          }
        }
        OutlinedTextField(row.startDate.orEmpty(), {
          if (it.length <= 10) {
            if (dates.isEmpty() && it.isNotEmpty()) auto = true
            rows[i] = row.copy(startDate = it.ifEmpty { null })
          }
        }, Modifier.fillMaxWidth(), label = { Text("开始日期 YYYY-MM-DD") }, singleLine = true)
      } }
      TextButton({ rows.add(StudyStage(UUID.randomUUID().toString(), "")) }, enabled = rows.size < 24) { Text("＋ 添加阶段") }
      if (!valid) Text("请按先后顺序填写有效日期", color = MaterialTheme.colorScheme.error)
    }
  }, confirmButton = {
    TextButton({ save(StageChange(stages = rows.toList(), autoStage = auto && dates.isNotEmpty())) },
      enabled = enabled && valid && rows.all { it.name.isNotBlank() }) { Text("保存") }
  }, dismissButton = { TextButton(close) { Text("取消") } })
}
