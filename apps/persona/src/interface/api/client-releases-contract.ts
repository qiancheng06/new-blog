import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { mkdir, rename, rmdir, symlink, truncate, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"

const androidType = "application/vnd.android.package-archive"
const windowsType = "application/x-msdownload"
const platforms = ["android", "windows"] as const
type Platform = typeof platforms[number]

export async function verifyClientReleases(port: number, token?: string) {
  const dataDir = process.env.PERSONA_DATA_DIR
  assert(dataDir && process.env.DOTENV_CONFIG_PATH === join(dataDir, ".env"), "Requires the contract sandbox")
  const root = join(dataDir, token ? "custom-releases" : "releases")
  const prefix = token ? "/api/mobile/v1/releases" : "/api/releases"
  const base = "http://127.0.0.1:" + port + prefix
  const origin = "http://127.0.0.1:5173"
  const auth: Record<string, string> = token ? { Authorization: "Bearer " + token } : { Origin: origin }
  async function request(path: string, status = 200, method = "GET", headers = auth) {
    const response = await fetch(base + path, { method, headers, signal: AbortSignal.timeout(10_000) })
    assert.equal(response.status, status, method + " " + prefix + path)
    assert.equal(response.headers.get("cache-control"), "no-store")
    if (headers.Origin === origin) assert.equal(response.headers.get("access-control-allow-origin"), origin)
    if (method === "HEAD") assert.equal(await response.text(), "")
    return response
  }

  async function catalog(android: unknown, windows: unknown) {
    if (token) {
      assert.deepEqual(await (await request("/latest")).json(), android)
      assert.deepEqual(await (await request("/latest?platform=android")).json(), android)
      assert.deepEqual(await (await request("/latest?platform=windows")).json(), windows)
    } else {
      assert.deepEqual(await (await request("/latest")).json(), { android, windows })
    }
  }

  async function unavailable(platform: Platform) {
    const path = "/" + platform + "/download"
    assert.deepEqual(await (await request(path, 404)).json(), { error: "release_not_found" })
    await request(path, 404, "HEAD")
  }

  const noAndroid = { available: false, platform: "android" }
  const noWindows = { available: false, platform: "windows" }
  await catalog(noAndroid, noWindows)
  for (const platform of platforms) await unavailable(platform)

  const bytes = { android: randomBytes(190_423), windows: randomBytes(131_173) }
  function release(platform: Platform) {
    const android = platform === "android"
    return {
      platform, appName: "today", version: android ? "1.0.9" : "2.1.0", versionCode: android ? 10009 : 20100,
      fileName: android ? "today-android-v1.0.9.apk" : "today-windows-v2.1.0-setup.exe",
      contentType: android ? androidType : windowsType,
      sizeBytes: bytes[platform].length,
      sha256: createHash("sha256").update(bytes[platform]).digest("hex"),
      publishedAt: "2026-12-19T00:00:00Z", changelog: platform + " 更新说明", minSupportedVersionCode: 1,
    }
  }
  const android = release("android")
  const windows = release("windows")
  const available = (fields: typeof android) => ({
    available: true, ...fields, downloadPath: prefix + "/" + fields.platform + "/download",
  })
  const directory = join(root, "android")
  const manifest = join(directory, "manifest.json")
  const binary = join(directory, android.fileName)
  for (const fields of [android, windows]) {
    const dir = join(root, fields.platform)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, fields.fileName), bytes[fields.platform])
    await writeFile(join(dir, "manifest.json"), JSON.stringify({ schemaVersion: 1, ...fields }))
  }
  await catalog(available(android), available(windows))
  async function download(fields: typeof android) {
    for (const method of ["GET", "HEAD"]) {
      const response = await request("/" + fields.platform + "/download", 200, method)
      for (const [name, value] of Object.entries({
        "content-type": fields.contentType,
        "content-disposition": `attachment; filename="${fields.fileName}"`,
        "content-length": String(fields.sizeBytes),
        etag: `"${fields.sha256}"`,
        "x-release-version": fields.version,
        "x-release-sha256": fields.sha256,
      })) assert.equal(response.headers.get(name), value, method + " " + name)
      if (method === "GET") assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes[fields.platform])
    }
  }
  await download(android)
  await download(windows)

  for (const [path, method] of [["/latest", "GET"], ["/android/download", "GET"], ["/windows/download", "HEAD"]]) {
    if (token) {
      await request(path, 401, method, {})
      await request(path, 401, method, { Authorization: "Bearer invalid" })
    } else {
      const denied = await request(path, 403, method, { Origin: "https://untrusted.example" })
      assert(!denied.headers.has("access-control-allow-origin"))
      await request(path, 403, method, { Authorization: "Bearer invalid" })
    }
  }
  if (token) {
    await request("/latest?platform=ios", 401, "GET", {})
    await request("/ios/download", 401, "HEAD", {})
    for (const value of ["ios", "", "android&platform=windows"]) await request("/latest?platform=" + value, 400)
  } else {
    assert.deepEqual(await (await request("/latest", 200, "GET", {})).json(),
      { android: available(android), windows: available(windows) })
  }
  await request("/ios/download", 400)
  await request("/android%2Fother/download", 400, "HEAD")
  await request("/android", 404)

  const writeManifest = (changes: Record<string, unknown> = {}) =>
    writeFile(manifest, JSON.stringify({ schemaVersion: 1, ...android, ...changes }))
  async function brokenAndroid() {
    await catalog(noAndroid, available(windows))
    await unavailable("android")
  }

  // The digest is a client verification input. The size comes from the open
  // file even when the manifest declares a different length.
  const sha256 = "0".repeat(64)
  await writeManifest({ sha256, sizeBytes: 123, contentType: "bad\r\nX-Injected: yes" })
  await catalog(available({ ...android, sha256 }), available(windows))
  await download({ ...android, sha256 })
  const windowsManifest = join(root, "windows", "manifest.json")
  await writeFile(windowsManifest, JSON.stringify({ schemaVersion: 1, ...windows, contentType: "" }))
  await download({ ...windows, contentType: "application/octet-stream" })
  await writeFile(windowsManifest, JSON.stringify({ schemaVersion: 1, ...windows }))

  await writeFile(join(directory, "bad..apk"), bytes.android)
  for (const changes of [
    { schemaVersion: 2 }, { platform: "windows" }, { unexpected: 1 }, { versionCode: "10009" },
    { sizeBytes: -1 }, { appName: undefined }, { minSupportedVersionCode: 1.5 }, { publishedAt: "bad" },
    { version: "1.0\r\nX-Injected: yes" }, { changelog: "字".repeat(2001) },
    { sha256: "a".repeat(63) }, { sha256: "A".repeat(64) }, { sha256: "z".repeat(64) },
    ...["bad..apk", "../windows/" + windows.fileName, "..\\windows\\" + windows.fileName,
      "./" + android.fileName, ".\\" + android.fileName, "bad\"name.apk", "manifest.json"].map(fileName => ({ fileName })),
  ]) {
    await writeManifest(changes)
    await brokenAndroid()
  }
  await writeFile(manifest, "{")
  await brokenAndroid()
  await download(windows)
  await unlink(manifest)
  await brokenAndroid()
  await mkdir(manifest)
  await brokenAndroid()
  await rmdir(manifest)
  await writeManifest()
  await unlink(binary)
  await brokenAndroid()
  await mkdir(binary)
  await brokenAndroid()
  await rmdir(binary)
  await writeFile(binary, bytes.android)

  // All targets contain valid data and share a path prefix with the real
  // directory. A simple startsWith check would allow these escapes.
  const sibling = directory + "-other"
  await mkdir(sibling)
  for (const [path, name] of [[manifest, "manifest.json"], [binary, android.fileName]]) {
    const target = join(sibling, name)
    await rename(path, target)
    try {
      await symlink(target, path, "file")
    } catch (error) {
      if (process.platform !== "win32" || (error as NodeJS.ErrnoException).code !== "EPERM") throw error
      process.stderr.write("File symlink test unavailable (Windows EPERM)\n")
      await rename(target, path)
      continue
    }
    await brokenAndroid()
    await unlink(path)
    await rename(target, path)
  }
  for (const path of [directory, root]) {
    const target = path + "-linked"
    await rename(path, target)
    await symlink(target, path, "junction")
    if (path === directory) await brokenAndroid()
    else await catalog(noAndroid, noWindows)
    await unlink(path)
    await rename(target, path)
  }
  await catalog(available(android), available(windows))

  // Interrupt a transfer larger than the socket buffers and exercise the
  // next request on the same running server.
  await truncate(binary, 32 * 1024 * 1024)
  const interrupted = await request("/android/download")
  await interrupted.body!.cancel()
  const shortened = await request("/android/download")
  await truncate(binary, 0)
  await assert.rejects(shortened.arrayBuffer(), { name: "TypeError" })
  await writeFile(binary, bytes.android)
  await download(android)
}
