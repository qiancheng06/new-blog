package site.knotcloud.persona.finance

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.Surface
import site.knotcloud.persona.PersonaTheme

class FinancePreviewActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContent { PersonaTheme { Surface { FinanceExample { finish() } } } }
  }
}
