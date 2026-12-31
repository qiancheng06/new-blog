package site.knotcloud.persona.finance

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.material3.Surface
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.node.RootForTest
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.core.view.descendants
import java.io.File
import java.time.Duration
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import site.knotcloud.persona.PersonaTheme

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = Application::class)
class FinanceRenderTest {
  @Test fun phoneAndTablet() {
    for ((mode, label) in listOf("notnight" to "light", "night" to "dark")) {
      RuntimeEnvironment.setQualifiers("zh-rCN-w390dp-h844dp-port-$mode-mdpi")
      render("phone-$label", 390, 844)
      RuntimeEnvironment.setQualifiers("zh-rCN-w1080dp-h800dp-land-$mode-mdpi")
      render("tablet-$label", 1080, 800)
    }
  }

  private fun render(name: String, width: Int, height: Int) {
    val controller = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    val activity = controller.get()
    val denied = mutableStateOf(false)
    var requested = false
    activity.setContent {
      PersonaTheme {
        Surface {
          if (!denied.value) FinanceExample {}
          else FinancePanel(Ledger(), false, emptyList(), true, {}, {}, {}, {}, {}, { requested = true })
        }
      }
    }
    val decor = activity.window.decorView as ViewGroup
    val image = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    fun frame() {
      repeat(3) {
        Snapshot.sendApplyNotifications()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(180))
        decor.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
          View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
        decor.layout(0, 0, width, height)
        decor.draw(Canvas(image))
      }
    }
    fun capture(page: String) {
      frame()
      val dir = File(System.getProperty("finance.output")!!).apply { mkdirs() }
      File(dir, "$name-$page.png").outputStream().use { image.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
    fun click(label: String) {
      val owner = decor.descendants.filterIsInstance<RootForTest>().first().semanticsOwner
      val controls = mutableSetOf<String>()
      fun find(node: SemanticsNode): Boolean {
        node.config.getOrNull(SemanticsProperties.Text)?.forEach { controls += it.text }
        if (node.config.getOrNull(SemanticsProperties.Text)?.any { it.text == label } == true &&
          node.config.getOrNull(SemanticsActions.OnClick)?.action?.invoke() == true) return true
        return node.children.any { find(it) }
      }
      repeat(3) {
        frame()
        if (find(owner.rootSemanticsNode)) return
      }
      error("Missing example control: $label, visible: $controls")
    }
    capture("review")
    click("分卡账本")
    capture("cards")
    click("隐私")
    capture("privacy")
    click("待核对 3")
    click("未归卡 3")
    click("−¥26.50")
    click("青禾银行 · 日常卡 · 1234")
    click("购物")
    capture("detail")
    click("确认入账")
    click("待核对 2")
    denied.value = true
    capture("denied")
    click("查看系统通知访问设置")
    check(requested)
    controller.pause().stop().destroy()
  }
}
