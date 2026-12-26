package site.knotcloud.persona

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

private val LightColors = lightColorScheme(
  primary = Color(0xFF4E674C), onPrimary = Color.White,
  primaryContainer = Color(0xFFDCE4D4), onPrimaryContainer = Color(0xFF20301F),
  secondary = Color(0xFFB45D3A), onSecondary = Color.White,
  background = Color(0xFFF7F1E8), onBackground = Color(0xFF232821),
  surface = Color(0xFFFFFAF3), onSurface = Color(0xFF232821),
  surfaceVariant = Color(0xFFECE5DA), onSurfaceVariant = Color(0xFF62685F),
  secondaryContainer = Color(0xFFDCE4D4), onSecondaryContainer = Color(0xFF20301F),
  surfaceContainerLow = Color(0xFFF7F1E8), surfaceContainer = Color(0xFFF4EEE5),
  surfaceContainerHigh = Color(0xFFF1EADF), surfaceContainerHighest = Color(0xFFECE5DA),
  outlineVariant = Color(0xFFD7CFC3), outline = Color(0xFFB9B2A7),
)

private val DarkSurface = Color(0xFF16171A)
private val DarkColors = darkColorScheme(
  primary = Color(0xFF34D399), onPrimary = Color(0xFF062016),
  primaryContainer = Color(0xFF132E24), onPrimaryContainer = Color(0xFFA7F3D0),
  secondary = Color(0xFF60A5FA), onSecondary = Color(0xFF071B33),
  secondaryContainer = Color(0xFF172538), onSecondaryContainer = Color(0xFFBFDBFE),
  background = Color(0xFF111214), onBackground = Color(0xFFF3F4F6),
  surface = DarkSurface, onSurface = Color(0xFFF3F4F6),
  surfaceVariant = Color(0xFF292C33), onSurfaceVariant = Color(0xFFA1A7B3),
  surfaceContainerLowest = Color(0xFF111214), surfaceContainerLow = DarkSurface,
  surfaceContainer = Color(0xFF1B1D21), surfaceContainerHigh = Color(0xFF22252B),
  surfaceContainerHighest = Color(0xFF292C33),
  // Keep elevated surfaces neutral when Material applies its tonal overlay.
  surfaceTint = DarkSurface,
  outline = Color(0xFF373B46), outlineVariant = Color(0xFF2A2D35),
  error = Color(0xFFF87171), onError = Color(0xFF330E12),
  errorContainer = Color(0xFF40191E), onErrorContainer = Color(0xFFFECACA),
  inverseSurface = Color(0xFFF3F4F6), inverseOnSurface = Color(0xFF1B1D21),
  inversePrimary = Color(0xFF065F46),
)

private val PersonaTypography = androidx.compose.material3.Typography(
  displaySmall = TextStyle(fontFamily = FontFamily.Serif, fontWeight = FontWeight.Normal, fontSize = 38.sp, lineHeight = 44.sp),
  headlineLarge = TextStyle(fontFamily = FontFamily.Serif, fontWeight = FontWeight.Normal, fontSize = 32.sp, lineHeight = 38.sp),
  headlineMedium = TextStyle(fontFamily = FontFamily.Serif, fontWeight = FontWeight.Normal, fontSize = 27.sp, lineHeight = 34.sp),
  titleLarge = TextStyle(fontFamily = FontFamily.Serif, fontWeight = FontWeight.Medium, fontSize = 22.sp, lineHeight = 28.sp),
  titleMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 16.sp, lineHeight = 22.sp),
  bodyLarge = TextStyle(fontSize = 16.sp, lineHeight = 24.sp),
  bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 21.sp),
  labelLarge = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 20.sp),
)

@Composable
fun PersonaTheme(content: @Composable () -> Unit) {
  MaterialTheme(
    colorScheme = if (isSystemInDarkTheme()) DarkColors else LightColors,
    typography = PersonaTypography,
    content = content,
  )
}
