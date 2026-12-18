package site.knotcloud.persona.data

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import java.io.File

internal interface ApkInstaller {
  fun verifyPackage(file: File, release: AndroidRelease)
  fun allowed(): Boolean
  fun requestPermission()
  fun open(file: File)
}

internal class SystemApkInstaller(private val context: Context) : ApkInstaller {
  private val packages = context.packageManager

  @Suppress("DEPRECATION")
  override fun verifyPackage(file: File, release: AndroidRelease) {
    val modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
    val flags = if (modern) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    val installed = packages.getPackageInfo(context.packageName, flags)
    val archive = packages.getPackageArchiveInfo(file.path, flags)
      ?: throw UpdateFailure("无法识别安装包，请重新检查。")
    if (archive.packageName != context.packageName || archive.versionName != release.version ||
      PackageInfoCompat.getLongVersionCode(archive) != release.versionCode.toLong() ||
      release.versionCode <= PackageInfoCompat.getLongVersionCode(installed)
    ) throw UpdateFailure("安装包的应用标识或版本不符，已停止安装。")

    fun PackageInfo.signers() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P)
      signingInfo?.apkContentsSigners?.toSet() else signatures?.toSet()
    val current = installed.signers()
    if (current.isNullOrEmpty() || current != archive.signers()) {
      throw UpdateFailure("安装包与当前应用签名不同，无法覆盖安装。请核实版本来源。")
    }
  }

  override fun allowed() = packages.canRequestPackageInstalls()

  override fun requestPermission() {
    context.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
      Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  override fun open(file: File) {
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, APK_MIME)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
  }
}
