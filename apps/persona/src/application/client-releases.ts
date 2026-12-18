import { constants } from "node:fs"
import { lstat, open, realpath } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"
import { z } from "zod"

export const releasePlatform = z.enum(["android", "windows"])
export type ReleasePlatform = z.infer<typeof releasePlatform>

const manifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  platform: releasePlatform,
  appName: z.string().trim().min(1),
  version: z.string().max(128).regex(/^[!-~]+$/),
  versionCode: z.int().positive(),
  fileName: z.string().regex(/^[A-Za-z0-9._-]+$/).refine(name =>
    !name.includes("..") && name !== "." && name.toLowerCase() !== "manifest.json"),
  contentType: z.string().optional(),
  sizeBytes: z.int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  publishedAt: z.iso.datetime({ offset: true }),
  changelog: z.string().max(2000),
  minSupportedVersionCode: z.int().nonnegative(),
})

const mediaType = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/i
const defaultType = {
  android: "application/vnd.android.package-archive",
  windows: "application/octet-stream",
}

// Both names are direct children. Reject links (including junctions), and pin the
// checked file across stat and streaming even if a publisher replaces its path.
async function openRegularFile(path: string) {
  const before = await lstat(path, { bigint: true })
  if (!before.isFile() || await realpath(path) !== path) throw new Error("Invalid release path")
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = await file.stat({ bigint: true })
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino ||
        await realpath(path) !== path || !Number.isSafeInteger(Number(stat.size))) {
      throw new Error("Invalid release file")
    }
    return { file, size: Number(stat.size) }
  } catch (error) {
    await file.close()
    throw error
  }
}

async function readManifest(directory: string) {
  const { file, size } = await openRegularFile(join(directory, "manifest.json"))
  try {
    if (size > 64 * 1024) return null
    const bytes = Buffer.alloc(size)
    const { bytesRead } = await file.read(bytes)
    if (bytesRead !== size) return null
    return manifestSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)))
  } finally {
    await file.close()
  }
}

// The caller owns the returned handle. Missing or malformed releases are local
// to this platform, including when a publish is in progress.
export async function openClientRelease(platform: ReleasePlatform) {
  try {
    const root = resolve(process.env.PERSONA_RELEASES_DIR?.trim() ||
      join(process.env.PERSONA_DATA_DIR?.trim() || "data", "releases"))
    // Anchor the expected location at the configured parent. A junction
    // replacing the release root must never become the new trusted path.
    const directory = join(await realpath(dirname(root)), basename(root), platform)
    if (!(await lstat(root)).isDirectory()) return null
    if (!(await lstat(directory)).isDirectory() || await realpath(directory) !== directory) return null
    const manifest = await readManifest(directory)
    if (!manifest || manifest.platform !== platform) return null
    const { schemaVersion, contentType, ...fields } = manifest
    const { file, size } = await openRegularFile(join(directory, fields.fileName))
    return {
      file,
      metadata: {
        ...fields,
        contentType: contentType && mediaType.test(contentType) ? contentType : defaultType[platform],
        sizeBytes: size,
      },
    }
  } catch {
    return null
  }
}
