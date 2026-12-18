package site.knotcloud.persona

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.*
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.FlashlightOff
import androidx.compose.material.icons.outlined.FlashlightOn
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.Observer
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.delay
import site.knotcloud.persona.data.*
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

@Composable
internal fun PairingScanner(back: () -> Unit, manual: () -> Unit, detected: (PairingPayload) -> Unit) {
  val context = LocalContext.current
  val permission = Manifest.permission.CAMERA
  fun allowed() = ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
  var granted by remember { mutableStateOf(allowed()) }
  var asked by rememberSaveable { mutableStateOf(false) }
  var resumed by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }
  val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted = it }
  LaunchedEffect(Unit) {
    if (!granted && !asked) {
      asked = true
      runCatching { launcher.launch(permission) }.onFailure { error = "无法申请相机权限。" }
    }
  }
  LifecycleResumeEffect(Unit) {
    granted = allowed()
    resumed = true
    onPauseOrDispose { resumed = false }
  }

  Box(Modifier.fillMaxSize().background(Color.Black)) {
    if (granted && error == null) {
      if (resumed) CameraPreview(detected) { error = "相机不可用，请检查相机权限或关闭其他占用相机的应用。" }
    } else {
      Column(
        Modifier.align(Alignment.Center).safeDrawingPadding().padding(horizontal = 28.dp, vertical = 72.dp)
          .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp),
      ) {
        Text(error ?: "扫码需要相机权限，可在系统设置中开启，也可手动输入配对码。",
          color = Color.White, textAlign = TextAlign.Center)
        Button(onClick = {
          error = null
          runCatching {
            context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
          }.onFailure { error = "无法打开系统设置，请手动输入配对码。" }
        }) { Text("去系统设置") }
        if (granted) TextButton(onClick = { error = null }) { Text("重试相机", color = Color.White) }
      }
    }
    FilledTonalIconButton(onClick = back, modifier = Modifier.safeDrawingPadding().padding(12.dp)) {
      Icon(Icons.AutoMirrored.Outlined.ArrowBack, "返回")
    }
    FilledTonalButton(
      onClick = manual, modifier = Modifier.align(Alignment.BottomCenter).safeDrawingPadding().padding(bottom = 20.dp),
    ) { Text("手动输入") }
  }
}

@Composable
private fun CameraPreview(detected: (PairingPayload) -> Unit, unavailable: () -> Unit) {
  val context = LocalContext.current
  val owner = LocalLifecycleOwner.current
  val view = remember { PreviewView(context).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE } }
  var camera by remember { mutableStateOf<Camera?>(null) }
  var torch by remember { mutableStateOf(false) }
  var invalid by remember { mutableStateOf(false) }
  val main = remember { ContextCompat.getMainExecutor(context) }
  val hasFlash = camera?.cameraInfo?.hasFlashUnit() == true

  DisposableEffect(owner, view) {
    val running = AtomicBoolean(true)
    val executor = Executors.newSingleThreadExecutor()
    val preview = Preview.Builder().build().apply { setSurfaceProvider(view.surfaceProvider) }
    val analysis = ImageAnalysis.Builder()
      .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
    var provider: ProcessCameraProvider? = null
    val observer = Observer<CameraState> { if (it.error != null && running.get()) unavailable() }
    var matched = false
    analysis.setAnalyzer(executor) { image ->
      try {
        if (matched || !running.get()) return@setAnalyzer
        val plane = image.planes.first()
        val text = decodeQr(plane.buffer, image.width, image.height, plane.rowStride,
          plane.pixelStride, image.imageInfo.rotationDegrees) ?: return@setAnalyzer
        val payload = PairingQrParser.parse(text)
        matched = payload != null
        main.execute {
          if (!running.get() || !owner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return@execute
          if (payload == null) invalid = true else detected(payload)
        }
      } catch (_: Exception) {
        main.execute { if (running.get()) unavailable() }
      } finally {
        image.close()
      }
    }
    runCatching {
      val future = ProcessCameraProvider.getInstance(context)
      future.addListener({
        if (running.get()) runCatching {
          val cameras = future.get()
          provider = cameras
          val lens = if (cameras.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) CameraSelector.DEFAULT_BACK_CAMERA
            else CameraSelector.DEFAULT_FRONT_CAMERA
          val bound = cameras.bindToLifecycle(owner, lens, preview, analysis)
          camera = bound
          bound.cameraInfo.cameraState.observe(owner, observer)
        }.onFailure { unavailable() }
      }, main)
    }.onFailure { unavailable() }
    onDispose {
      running.set(false)
      camera?.cameraInfo?.cameraState?.removeObserver(observer)
      if (camera?.cameraInfo?.hasFlashUnit() == true) camera?.cameraControl?.enableTorch(false)
      analysis.clearAnalyzer()
      provider?.unbind(preview, analysis)
      executor.shutdown()
    }
  }
  LaunchedEffect(view) {
    delay(12000)
    if (view.previewStreamState.value != PreviewView.StreamState.STREAMING) unavailable()
  }
  LaunchedEffect(invalid) {
    if (invalid) {
      delay(3200)
      invalid = false
    }
  }

  BoxWithConstraints(Modifier.fillMaxSize()) {
    AndroidView(factory = { view }, modifier = Modifier.fillMaxSize())
    val size = minOf(maxWidth * 0.7f, maxHeight * 0.43f)
    val landscape = maxWidth > maxHeight
    Box(Modifier.align(Alignment.Center).size(size).border(3.dp, Color.White, RoundedCornerShape(20.dp)))
    Text(
      if (invalid) INVALID_QR else "对准工作台「系统 → 移动设备」的配对二维码",
      color = Color.White, textAlign = TextAlign.Center,
      modifier = Modifier.align(Alignment.TopCenter).padding(horizontal = if (landscape) 76.dp else 20.dp)
        .padding(top = if (landscape) 8.dp else (maxHeight + size) / 2 + 10.dp)
        .background(Color.Black.copy(alpha = 0.7f), RoundedCornerShape(12.dp)).padding(12.dp),
    )
    if (hasFlash) FilledTonalIconButton(
      onClick = {
        val enable = !torch
        camera?.cameraControl?.enableTorch(enable)?.let { future ->
          future.addListener({ torch = runCatching { future.get(); enable }.getOrDefault(false) }, main)
        }
      },
      modifier = Modifier.align(Alignment.TopEnd).safeDrawingPadding().padding(12.dp),
    ) {
      Icon(if (torch) Icons.Outlined.FlashlightOff else Icons.Outlined.FlashlightOn,
        if (torch) "关闭手电筒" else "打开手电筒")
    }
  }
}
