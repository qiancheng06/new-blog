package site.knotcloud.persona.data

import android.content.Context
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import site.knotcloud.persona.BuildConfig
import java.io.File
import java.util.concurrent.TimeUnit

internal enum class UpdatePhase { Idle, Checking, Downloading, Verifying, Permission, Ready }

internal data class UpdateState(
  val release: AndroidRelease? = null,
  val phase: UpdatePhase = UpdatePhase.Idle,
  val message: String? = null,
  val downloaded: Long = 0,
) {
  val busy get() = phase == UpdatePhase.Checking || phase == UpdatePhase.Downloading || phase == UpdatePhase.Verifying
}

// One owner per process, including when sharing text opens a second activity.
internal class AppUpdates(
  private val scope: CoroutineScope,
  private val session: Session,
  private val client: UpdateClient,
  private val directory: File,
  private val installer: ApkInstaller,
) {
  companion object {
    private var instance: AppUpdates? = null
    @Synchronized fun get(context: Context, session: Session): AppUpdates {
      val app = context.applicationContext
      return instance ?: AppUpdates(
        CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate), session, UpdateClient(session),
        File(app.cacheDir, "updates"), SystemApkInstaller(app),
      ).also { instance = it }
    }
  }

  private val ui = MutableStateFlow(UpdateState())
  val state = ui.asStateFlow()
  private val files = Mutex()
  private var job: Job? = null
  private var device: String? = null
  private var lastCheck: Long? = null

  private fun currentDevice() = if (session.isPaired()) session.deviceId() else null
  private fun File.fresh() = isFile && System.currentTimeMillis() - lastModified() in 0..TimeUnit.HOURS.toMillis(24)

  fun bind(id: String?) {
    val changed = id != device
    if (changed || id == null) {
      val removeAll = device != null || id == null
      job?.cancel()
      device = id
      lastCheck = null
      ui.value = UpdateState()
      scope.launch {
        files.withLock {
          withContext(Dispatchers.IO) {
            directory.listFiles()?.filter { removeAll || it.extension != "apk" || !it.fresh() }?.forEach { it.delete() }
          }
        }
      }
    }
    if (id == null || (!changed && (ui.value.busy || ui.value.release != null))) return
    val previous = lastCheck
    if (previous == null || System.nanoTime() - previous >= TimeUnit.MINUTES.toNanos(30)) check(silent = true)
  }

  fun check(silent: Boolean = false) {
    val id = device ?: return
    if (ui.value.busy || id != currentDevice()) return
    lastCheck = System.nanoTime()
    ui.value = UpdateState(phase = UpdatePhase.Checking)
    job = scope.launch {
      try {
        val latest = client.latest(id)
        val release = latest?.takeIf { it.isNewerThan(BuildConfig.VERSION_CODE) }
        val cached = release?.takeIf {
          withContext(Dispatchers.IO) {
            files.withLock {
              // After process recreation, never infer verification from a name or timestamp alone.
              File(directory, it.fileName).exists() && runCatching { verify(it) }.isSuccess
            }
          }
        }
        ensureActive()
        if (id != currentDevice()) return@launch bind(currentDevice())
        ui.value = when {
          cached != null -> ready(cached)
          release != null -> UpdateState(release)
          silent -> UpdateState()
          latest == null -> UpdateState(message = "服务端暂未上架更新包")
          else -> UpdateState(message = "已是最新版本")
        }
      } catch (error: Exception) {
        ensureActive()
        ui.value = UpdateState(message = if (silent) null else error.updateMessage())
      }
    }
  }

  private fun ready(release: AndroidRelease): UpdateState = if (installer.allowed()) {
    UpdateState(release, UpdatePhase.Ready, "安装前将再次校验更新包。")
  } else {
    UpdateState(release, UpdatePhase.Permission, "请允许 Today 安装来自此来源的应用，返回后点「继续安装」。")
  }

  fun permissionReturned() {
    val state = ui.value
    if (state.phase == UpdatePhase.Permission && state.release != null) ui.value = ready(state.release)
  }

  fun requestPermission() {
    if (ui.value.phase != UpdatePhase.Permission) return
    try {
      installer.requestPermission()
    } catch (_: RuntimeException) {
      ui.value = ui.value.copy(message = "无法打开授权页，请在系统设置中允许 Today 安装未知应用。")
    }
  }

  fun cancel() {
    if (ui.value.phase == UpdatePhase.Downloading) job?.cancel()
  }

  fun install() {
    val id = device ?: return
    val state = ui.value
    val release = state.release ?: return
    if (state.busy || id != currentDevice()) return
    val needsDownload = state.phase == UpdatePhase.Idle
    ui.value = UpdateState(release, if (needsDownload) UpdatePhase.Downloading else UpdatePhase.Verifying)
    job = scope.launch {
      try {
        val apk = withContext(Dispatchers.IO) {
          files.withLock {
            ensureActive()
            if (needsDownload) download(id, release)
            verify(release)
          }
        }
        ensureActive()
        if (id != currentDevice()) return@launch bind(currentDevice())
        ui.value = ready(release)
        if (ui.value.phase == UpdatePhase.Ready) {
          try {
            installer.open(apk)
            ui.value = ui.value.copy(message = "请在系统安装器中确认更新。")
          } catch (_: RuntimeException) {
            ui.value = ui.value.copy(message = "无法打开系统安装器，请检查设备是否支持安装 APK。")
          }
        }
      } catch (error: CancellationException) {
        if (device == id && ui.value.release === release) ui.value = UpdateState(release, message = "已取消下载")
        throw error
      } catch (error: Exception) {
        ensureActive()
        ui.value = UpdateState(release, message = error.updateMessage())
      }
    }
  }

  private suspend fun download(id: String, release: AndroidRelease) {
    if (!directory.isDirectory && !directory.mkdirs()) throw UpdateFailure("无法创建更新缓存，请检查可用空间。")
    val partial = File.createTempFile("today-", ".part", directory)
    try {
      val context = currentCoroutineContext()
      client.download(id, release, partial) { bytes ->
        context.ensureActive()
        ui.update { if (it.release === release) it.copy(downloaded = bytes) else it }
      }
      context.ensureActive()
      if (!partial.renameTo(File(directory, release.fileName))) throw UpdateFailure("无法保存更新包，请检查可用空间。")
      ui.update { if (it.release === release) it.copy(phase = UpdatePhase.Verifying) else it }
    } finally {
      partial.delete()
    }
  }

  private suspend fun verify(release: AndroidRelease): File {
    val apk = File(directory, release.fileName)
    try {
      if (!apk.fresh() || apk.length() != release.sizeBytes) throw UpdateFailure("更新包已过期或不完整，请重新下载。")
      val context = currentCoroutineContext()
      apk.inputStream().use { release.verifyStream(it) { context.ensureActive() } }
      installer.verifyPackage(apk, release)
      return apk
    } catch (error: Exception) {
      apk.delete()
      throw error
    }
  }
}
