import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const syncScriptPath = path.join(__dirname, "sync-client-releases.sh")

function resolveBashExecutable() {
  if (process.platform === "win32") {
    const candidates = [
      "C:\\Program Files\\Git\\bin\\bash.exe",
      "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
    ]
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate
    }
  }
  return "bash"
}

const bashExecutable = resolveBashExecutable()

function runSync(args) {
  return spawnSync(bashExecutable, [syncScriptPath, ...args], {
    encoding: "utf8",
    windowsHide: true,
  })
}

function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex")
}

function writePlatformArtifact(stagingRoot, {
  platform,
  version = "1.0.9",
  versionCode = 10009,
  fileName,
  contentType,
  bytes,
  manifestOverrides = {},
  skipBinary = false,
}) {
  const dir = path.join(stagingRoot, platform)
  fs.mkdirSync(dir, { recursive: true })
  const payload = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes, "utf8")
  const actualFileName =
    fileName ??
    (platform === "android"
      ? `today-android-v${version}.apk`
      : `today-windows-v${version}-setup.exe`)
  const actualContentType =
    contentType ??
    (platform === "android"
      ? "application/vnd.android.package-archive"
      : "application/octet-stream")

  if (!skipBinary) {
    fs.writeFileSync(path.join(dir, actualFileName), payload)
  }

  const manifest = {
    schemaVersion: 1,
    platform,
    appName: "today",
    version,
    versionCode,
    fileName: actualFileName,
    contentType: actualContentType,
    sizeBytes: payload.length,
    sha256: sha256Hex(payload),
    publishedAt: "2026-12-19T00:00:00Z",
    changelog: `- Release v${version}`,
    minSupportedVersionCode: 1,
    ...manifestOverrides,
  }
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8")
  return { fileName: actualFileName, manifest, payload }
}

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-client-releases-test-"))
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return dir
}

test("publishes android and windows releases atomically and leaves no temp directories", (t) => {
  const root = makeTempDir(t)
  const stagingDir = path.join(root, "staging")
  const targetDir = path.join(root, "target-releases")

  const android = writePlatformArtifact(stagingDir, {
    platform: "android",
    version: "1.0.9",
    versionCode: 10009,
    bytes: "fake-android-apk-payload-v1.0.9",
  })
  const windows = writePlatformArtifact(stagingDir, {
    platform: "windows",
    version: "1.0.9",
    versionCode: 10009,
    bytes: "fake-windows-nsis-payload-v1.0.9",
  })

  const result = runSync(["--staging-dir", stagingDir, "--target-dir", targetDir])
  assert.equal(result.status, 0, `expected exit 0, got ${result.status}: ${result.stderr}`)

  for (const [platform, fixture] of [
    ["android", android],
    ["windows", windows],
  ]) {
    const publishedDir = path.join(targetDir, platform)
    const entries = fs.readdirSync(publishedDir).sort()
    assert.deepEqual(entries, ["manifest.json", fixture.fileName].sort())
    assert.deepEqual(
      fs.readFileSync(path.join(publishedDir, fixture.fileName)),
      fixture.payload,
    )
    const publishedManifest = JSON.parse(
      fs.readFileSync(path.join(publishedDir, "manifest.json"), "utf8"),
    )
    assert.deepEqual(publishedManifest, fixture.manifest)
  }
})

test("replaces earlier releases and cleans up stale installers", (t) => {
  const root = makeTempDir(t)
  const stagingOld = path.join(root, "staging-old")
  const stagingNew = path.join(root, "staging-new")
  const targetDir = path.join(root, "target-releases")

  writePlatformArtifact(stagingOld, {
    platform: "android",
    version: "1.0.8",
    versionCode: 10008,
    bytes: "android-v1.0.8",
  })
  writePlatformArtifact(stagingOld, {
    platform: "windows",
    version: "1.0.8",
    versionCode: 10008,
    bytes: "windows-v1.0.8",
  })

  const first = runSync([stagingOld, targetDir])
  assert.equal(first.status, 0, first.stderr)
  // Simulate an older legacy .msi leftover alongside v1.0.8 installers.
  fs.writeFileSync(path.join(targetDir, "windows", "today-windows-v1.0.7.msi"), "old-msi")

  const androidNew = writePlatformArtifact(stagingNew, {
    platform: "android",
    version: "1.0.9",
    versionCode: 10009,
    bytes: "android-v1.0.9-binary",
  })
  const windowsNew = writePlatformArtifact(stagingNew, {
    platform: "windows",
    version: "1.0.9",
    versionCode: 10009,
    bytes: "windows-v1.0.9-binary",
  })

  const second = runSync([stagingNew, targetDir])
  assert.equal(second.status, 0, second.stderr)

  assert.deepEqual(
    fs.readdirSync(path.join(targetDir, "android")).sort(),
    ["manifest.json", androidNew.fileName].sort(),
  )
  assert.deepEqual(
    fs.readdirSync(path.join(targetDir, "windows")).sort(),
    ["manifest.json", windowsNew.fileName].sort(),
  )
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(targetDir, "android", "manifest.json"), "utf8")).version,
    "1.0.9",
  )
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(targetDir, "windows", "manifest.json"), "utf8")).version,
    "1.0.9",
  )
})

test("rejects sha256 tampering before mutating any live platform directory", (t) => {
  const root = makeTempDir(t)
  const stagingLive = path.join(root, "staging-live")
  const stagingTampered = path.join(root, "staging-tampered")
  const targetDir = path.join(root, "target-releases")

  const liveAndroid = writePlatformArtifact(stagingLive, {
    platform: "android",
    version: "1.0.9",
    versionCode: 10009,
    bytes: "live-android-v1.0.9",
  })
  const liveWindows = writePlatformArtifact(stagingLive, {
    platform: "windows",
    version: "1.0.9",
    versionCode: 10009,
    bytes: "live-windows-v1.0.9",
  })
  assert.equal(runSync([stagingLive, targetDir]).status, 0)

  // Stage a valid android v1.0.10 alongside a tampered windows v1.0.10.
  writePlatformArtifact(stagingTampered, {
    platform: "android",
    version: "1.0.10",
    versionCode: 10010,
    bytes: "valid-android-v1.0.10",
  })
  const tamperedWindows = writePlatformArtifact(stagingTampered, {
    platform: "windows",
    version: "1.0.10",
    versionCode: 10010,
    bytes: "original-windows-v1.0.10",
  })
  // Flip one byte while preserving exact file size.
  fs.writeFileSync(
    path.join(stagingTampered, "windows", tamperedWindows.fileName),
    "tampered-windows-v1.0.10",
  )

  const res = runSync([stagingTampered, targetDir])
  assert.notEqual(res.status, 0, "tampered artifact must fail")
  assert.match(res.stderr, /sha256 mismatch/i)

  // Both live directories must remain untouched at v1.0.9.
  assert.deepEqual(
    fs.readdirSync(path.join(targetDir, "android")).sort(),
    ["manifest.json", liveAndroid.fileName].sort(),
  )
  assert.deepEqual(
    fs.readdirSync(path.join(targetDir, "windows")).sort(),
    ["manifest.json", liveWindows.fileName].sort(),
  )
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(targetDir, "android", "manifest.json"), "utf8")).version,
    "1.0.9",
  )
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(targetDir, "windows", "manifest.json"), "utf8")).version,
    "1.0.9",
  )
})

test("rejects path-traversal fileName values and leaves target untouched", (t) => {
  const root = makeTempDir(t)
  const targetDir = path.join(root, "target-releases")

  for (const unsafeName of ["../evil.apk", "sub/today.apk", "..\\evil.apk", ".hidden.apk"]) {
    const stagingDir = path.join(root, `staging-${crypto.randomBytes(4).toString("hex")}`)
    writePlatformArtifact(stagingDir, {
      platform: "android",
      bytes: "payload",
      manifestOverrides: { fileName: unsafeName },
    })

    const res = runSync([stagingDir, targetDir])
    assert.notEqual(res.status, 0, `unsafe fileName ${unsafeName} must be rejected`)
    assert.match(res.stderr, /unsafe fileName/i)
    assert.equal(fs.existsSync(targetDir), false)
  }
})

test("rejects missing binary, size mismatch, platform mismatch, and empty staging dir", (t) => {
  const root = makeTempDir(t)
  const targetDir = path.join(root, "target-releases")

  // 1. Missing binary
  const missingBinStaging = path.join(root, "missing-bin")
  writePlatformArtifact(missingBinStaging, {
    platform: "android",
    bytes: "payload",
    skipBinary: true,
  })
  const r1 = runSync([missingBinStaging, targetDir])
  assert.notEqual(r1.status, 0)
  assert.match(r1.stderr, /installer binary not found/i)

  // 2. Size mismatch
  const sizeMismatchStaging = path.join(root, "size-mismatch")
  writePlatformArtifact(sizeMismatchStaging, {
    platform: "windows",
    bytes: "payload-1234",
    manifestOverrides: { sizeBytes: 999 },
  })
  const r2 = runSync([sizeMismatchStaging, targetDir])
  assert.notEqual(r2.status, 0)
  assert.match(r2.stderr, /sizeBytes mismatch/i)

  // 3. Platform mismatch
  const platformMismatchStaging = path.join(root, "platform-mismatch")
  writePlatformArtifact(platformMismatchStaging, {
    platform: "android",
    bytes: "payload",
    manifestOverrides: { platform: "windows" },
  })
  const r3 = runSync([platformMismatchStaging, targetDir])
  assert.notEqual(r3.status, 0)
  assert.match(r3.stderr, /platform mismatch/i)

  // 4. Empty staging dir
  const emptyStaging = path.join(root, "empty")
  fs.mkdirSync(emptyStaging, { recursive: true })
  const r4 = runSync([emptyStaging, targetDir])
  assert.notEqual(r4.status, 0)
  assert.match(r4.stderr, /no supported platform directories/i)

  assert.equal(fs.existsSync(targetDir), false)
})
