import { personaUrl } from "../../shared/api/personaApi"

export type ReleasePlatform = "android" | "windows"

export interface AvailableClientRelease {
  available: true
  platform: ReleasePlatform
  appName: string
  version: string
  versionCode: number | null
  fileName: string
  contentType: string
  sizeBytes: number | null
  sha256: string
  publishedAt: string
  changelog: string
  minSupportedVersionCode: number | null
  downloadPath: string
}

export interface UnavailableClientRelease {
  available: false
  platform: ReleasePlatform
}

export type ClientReleaseInfo = AvailableClientRelease | UnavailableClientRelease

export interface LatestReleasesSnapshot {
  android: ClientReleaseInfo
  windows: ClientReleaseInfo
  degraded: boolean
}

export interface FetchLatestReleasesOptions {
  init?: RequestInit
  fetchImpl?: typeof fetch
}

export const LATEST_RELEASES_PATH = "/api/releases/latest"
export const CLIENT_DOWNLOADS_ANCHOR = "client-downloads"
export const CLIENT_DOWNLOADS_HREF = `/system#${CLIENT_DOWNLOADS_ANCHOR}`
export const CLIENT_DOWNLOADS_FOCUS_EVENT = "persona-client-downloads-focus"

const SAFE_SHA256_RE = /^[0-9a-f]{64}$/
const CONTROL_OR_WHITESPACE_RE = /[\u0000-\u0020\u007f]/
const PATH_TRAVERSAL_RE = /(?:^|\/)\.\.(?:\/|$)/

export function createUnavailableRelease(platform: ReleasePlatform): UnavailableClientRelease {
  return {
    available: false,
    platform,
  }
}

export function createEmptyLatestReleasesSnapshot(degraded = false): LatestReleasesSnapshot {
  return {
    android: createUnavailableRelease("android"),
    windows: createUnavailableRelease("windows"),
    degraded,
  }
}

/**
 * Validates that a downloadPath is a safe same-origin relative path (e.g. `/api/releases/android/download`).
 * Rejects protocol-relative URLs (`//...`), external schemes (`https:`, `javascript:`, `data:`),
 * backslashes, control characters, whitespace, and `..` traversal segments.
 */
export function isSafeReleaseDownloadPath(value: unknown): value is string {
  if (typeof value !== "string") return false
  const trimmed = value.trim()
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return false
  if (trimmed.includes("\\") || CONTROL_OR_WHITESPACE_RE.test(trimmed)) return false
  const pathOnly = trimmed.split(/[?#]/, 1)[0] ?? ""
  if (!pathOnly.startsWith("/") || PATH_TRAVERSAL_RE.test(pathOnly)) return false
  return true
}

/**
 * Validates a release file name used for `<a download={fileName}>`.
 */
export function isSafeReleaseFileName(value: unknown): value is string {
  if (typeof value !== "string") return false
  const trimmed = value.trim()
  if (!trimmed || trimmed === "." || trimmed === "..") return false
  if (/[\\/\u0000-\u001f\u007f]/.test(trimmed)) return false
  return true
}

/**
 * Defensively normalizes `GET /api/releases/latest` payloads.
 * Missing, malformed, or unsafe platform entries automatically degrade to `{ available: false, platform }`.
 */
export function normalizeLatestReleasesResponse(raw: unknown): LatestReleasesSnapshot {
  if (!isPlainObject(raw)) {
    return createEmptyLatestReleasesSnapshot(true)
  }

  const hasKnownPlatform = "android" in raw || "windows" in raw
  return {
    android: normalizePlatformRelease(raw.android, "android"),
    windows: normalizePlatformRelease(raw.windows, "windows"),
    degraded: !hasKnownPlatform,
  }
}

/**
 * Fetches latest Android and Windows client release metadata via `personaUrl('/api/releases/latest')`.
 * Always degrades gracefully on 404, non-2xx, offline network errors, or non-JSON responses.
 */
export async function fetchLatestReleases(
  options?: FetchLatestReleasesOptions,
): Promise<LatestReleasesSnapshot> {
  const fetchFn = options?.fetchImpl ?? fetch
  const init = options?.init
  try {
    const response = await fetchFn(personaUrl(LATEST_RELEASES_PATH), {
      ...init,
      method: "GET",
      cache: init?.cache ?? "no-store",
      headers: {
        Accept: "application/json",
        ...init?.headers,
      },
    })
    if (!response.ok) {
      return createEmptyLatestReleasesSnapshot(true)
    }
    const payload = await response.json()
    return normalizeLatestReleasesResponse(payload)
  } catch {
    return createEmptyLatestReleasesSnapshot(true)
  }
}

/**
 * Builds the direct download URL for a validated available release.
 */
export function getReleaseDownloadUrl(
  release: Pick<AvailableClientRelease, "downloadPath">,
): string {
  if (!isSafeReleaseDownloadPath(release.downloadPath)) {
    return ""
  }
  return personaUrl(release.downloadPath)
}

/**
 * Formats user-facing client app display name while keeping raw protocol appName values (e.g. "today") compatible.
 */
export function formatReleaseAppName(appName: string | null | undefined): string {
  const clean = toCleanString(appName)
  if (!clean || clean.toLowerCase() === "today") return "Today"
  return clean
}

/**
 * Formats a version string with a single leading `v` prefix without duplicating `vv`.
 */
export function formatReleaseVersion(version: string | null | undefined): string {
  const clean = toCleanString(version)
  if (!clean) return ""
  const stripped = clean.replace(/^[vV]+/, "")
  return stripped ? `v${stripped}` : clean
}

/**
 * Formats byte size into human-readable MB / KB / B / GB string.
 * Returns empty string for invalid or non-positive values.
 */
export function formatReleaseSize(sizeBytes: number | null | undefined): string {
  if (typeof sizeBytes !== "number" || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return ""
  }
  const kb = 1024
  const mb = kb * 1024
  const gb = mb * 1024

  if (sizeBytes < kb) {
    return `${Math.round(sizeBytes)} B`
  }
  if (sizeBytes < mb) {
    return `${(sizeBytes / kb).toFixed(1)} KB`
  }
  if (sizeBytes < gb) {
    return `${(sizeBytes / mb).toFixed(1)} MB`
  }
  return `${(sizeBytes / gb).toFixed(2)} GB`
}

/**
 * Formats a 64-char SHA256 digest as a compact fingerprint (`8chars…8chars`).
 */
export function formatShortSha256(sha256: string | null | undefined): string {
  const clean = toCleanString(sha256).toLowerCase()
  if (!clean) return ""
  if (clean.length <= 18) return clean
  return `${clean.slice(0, 8)}…${clean.slice(-8)}`
}

/**
 * Formats an ISO timestamp into compact local `YYYY-MM-DD HH:mm`.
 * Returns empty string for empty or invalid timestamps.
 */
export function formatReleasePublishedAt(publishedAt: string | null | undefined): string {
  const clean = toCleanString(publishedAt)
  if (!clean) return ""
  const parsed = new Date(clean)
  if (Number.isNaN(parsed.getTime())) return ""

  const year = parsed.getFullYear()
  const month = String(parsed.getMonth() + 1).padStart(2, "0")
  const day = String(parsed.getDate()).padStart(2, "0")
  const hours = String(parsed.getHours()).padStart(2, "0")
  const minutes = String(parsed.getMinutes()).padStart(2, "0")
  return `${year}-${month}-${day} ${hours}:${minutes}`
}

function normalizePlatformRelease(
  raw: unknown,
  platform: ReleasePlatform,
): ClientReleaseInfo {
  if (!isPlainObject(raw) || raw.available !== true) {
    return createUnavailableRelease(platform)
  }

  const rawPlatform = toCleanString(raw.platform).toLowerCase()
  if (rawPlatform && rawPlatform !== platform) {
    return createUnavailableRelease(platform)
  }

  const version = toCleanString(raw.version)
  const fileName = toCleanString(raw.fileName)
  const downloadPath = toCleanString(raw.downloadPath)

  if (
    !version
    || !isSafeReleaseFileName(fileName)
    || !isSafeReleaseDownloadPath(downloadPath)
  ) {
    return createUnavailableRelease(platform)
  }

  const rawSha256 = toCleanString(raw.sha256).toLowerCase()
  const sha256 = SAFE_SHA256_RE.test(rawSha256) ? rawSha256 : ""

  return {
    available: true,
    platform,
    appName: toCleanString(raw.appName) || "today",
    version,
    versionCode: toOptionalNonNegativeInt(raw.versionCode),
    fileName,
    contentType: toCleanString(raw.contentType),
    sizeBytes: toOptionalPositiveInt(raw.sizeBytes),
    sha256,
    publishedAt: toCleanString(raw.publishedAt),
    changelog: typeof raw.changelog === "string" ? raw.changelog.trim() : "",
    minSupportedVersionCode: toOptionalNonNegativeInt(raw.minSupportedVersionCode),
    downloadPath,
  }
}

function toOptionalNonNegativeInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null
  }
  return Math.floor(value)
}

function toOptionalPositiveInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null
  }
  return Math.floor(value)
}

function toCleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}
