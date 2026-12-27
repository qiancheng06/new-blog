import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto"
import { query, queryOne, run, withImmediateTransaction } from "../infra/db/pool.js"

const PAIRING_TTL = 5 * 60_000
const ACCESS_TTL = 15 * 60_000
const REFRESH_TTL = 90 * 86_400_000
const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

export class MobileDeviceValidationError extends Error {}
export class MobileDeviceNotFoundError extends Error {}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

function expiresIn(ms: number) {
  return new Date(Date.now() + ms).toISOString()
}

export function createMobilePairingCode() {
  const code = Array.from({ length: 12 }, () => PAIRING_ALPHABET[randomInt(PAIRING_ALPHABET.length)]).join("")
  const expiresAt = expiresIn(PAIRING_TTL)
  run("INSERT INTO mobile_pairing_codes (id, code_hash, expires_at) VALUES (?, ?, ?)", [randomUUID(), hash(code), expiresAt])
  return { code, expiresAt }
}

// Only the pair/refresh responses contain credentials. Never expose token records to device management.
const deviceFields = `id, name, platform, app_version AS appVersion, created_at AS createdAt,
                      last_seen_at AS lastSeenAt, revoked_at AS revokedAt`

export function listMobileDevices() {
  return query(`SELECT ${deviceFields} FROM mobile_devices ORDER BY created_at DESC, id`)
}

export function renameMobileDevice(id: string, name: unknown) {
  const value = typeof name === "string" ? name.trim() : ""
  if (!value || value.length > 80) throw new MobileDeviceValidationError("device name must contain 1 to 80 characters")
  const device = queryOne(
    `UPDATE mobile_devices SET name = ? WHERE id = ? AND revoked_at IS NULL RETURNING ${deviceFields}`, [value, id],
  )
  if (!device) throw new MobileDeviceNotFoundError("device not found")
  return device
}

export function revokeMobileDevice(id: string) {
  return withImmediateTransaction(() => {
    const result = run("UPDATE mobile_devices SET revoked_at = datetime('now') WHERE id = ? AND revoked_at IS NULL", [id])
    if (!result.changes) throw new MobileDeviceNotFoundError("device not found")
    run("DELETE FROM mobile_access_tokens WHERE device_id = ?", [id])
    run("UPDATE mobile_refresh_tokens SET revoked_at = datetime('now') WHERE device_id = ? AND revoked_at IS NULL", [id])
    return { revoked: true, id }
  })
}

function issueTokens(deviceId: string) {
  const accessToken = randomBytes(32).toString("base64url")
  const refreshToken = randomBytes(32).toString("base64url")
  const accessExpiresAt = expiresIn(ACCESS_TTL)
  const refreshExpiresAt = expiresIn(REFRESH_TTL)
  run("INSERT INTO mobile_access_tokens (token_hash, device_id, expires_at) VALUES (?, ?, ?)",
    [hash(accessToken), deviceId, accessExpiresAt])
  run("INSERT INTO mobile_refresh_tokens (id, device_id, token_hash, expires_at) VALUES (?, ?, ?, ?)",
    [randomUUID(), deviceId, hash(refreshToken), refreshExpiresAt])
  return { deviceId, accessToken, accessExpiresAt, refreshToken, refreshExpiresAt }
}

const lastActivity = new Map<string, number>()
const HEARTBEAT_MS = 60_000
const MAX_DEVICES = 4096

// Synchronous SQLite calls keep the throttle check and successful write together.
// Run after token transactions so metadata failures cannot roll back credentials.
function recordActivity(id: string, appVersion?: string, force = false) {
  const now = Date.now()
  const last = lastActivity.get(id)
  try {
    const changed = appVersion && run(
      `UPDATE mobile_devices SET app_version = ?, last_seen_at = datetime('now')
       WHERE id = ? AND revoked_at IS NULL AND app_version IS NOT ?`, [appVersion, id, appVersion],
    ).changes
    if (!changed) {
      if (!force && last !== undefined && now >= last && now - last < HEARTBEAT_MS) return
      if (!run("UPDATE mobile_devices SET last_seen_at = datetime('now') WHERE id = ? AND revoked_at IS NULL", [id]).changes) return
    }
    lastActivity.delete(id)
    if (lastActivity.size >= MAX_DEVICES) lastActivity.delete(lastActivity.keys().next().value!)
    lastActivity.set(id, now)
  } catch {
    lastActivity.delete(id)
    console.warn("Mobile device metadata update failed")
  }
}

export interface AuthenticatedDevice {
  id: string
  platform: "android" | "windows"
}

export function pairMobileDevice(input: Record<string, unknown>) {
  const platform = input.platform === undefined ? "android" : input.platform
  if (platform !== "android" && platform !== "windows") {
    throw new MobileDeviceValidationError("platform must be android or windows")
  }
  const code = typeof input.code === "string" ? input.code.trim().toUpperCase() : ""
  if (code.length < 8) throw new MobileDeviceValidationError("code is required")
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 80) : ""
  const version = typeof input.appVersion === "string" ? input.appVersion.trim().slice(0, 64) : ""
  const issued = withImmediateTransaction(() => {
    const claimed = run(
      `UPDATE mobile_pairing_codes SET used_at = datetime('now')
       WHERE code_hash = ? AND used_at IS NULL AND julianday(expires_at) > julianday('now')`,
      [hash(code)],
    )
    if (!claimed.changes) return null
    const deviceId = randomUUID()
    run("INSERT INTO mobile_devices (id, name, app_version, platform) VALUES (?, ?, ?, ?)",
      [deviceId, name || (platform === "windows" ? "Windows device" : "Android device"), version, platform])
    return issueTokens(deviceId)
  })
  if (issued) recordActivity(issued.deviceId, undefined, true)
  return issued
}

export function rotateMobileTokens(token: unknown, appVersion?: string) {
  if (typeof token !== "string" || !token) return null
  const issued = withImmediateTransaction(() => {
    const rotated = queryOne<{ device_id: string }>(
      `UPDATE mobile_refresh_tokens SET rotated_at = datetime('now')
       WHERE token_hash = ? AND rotated_at IS NULL AND revoked_at IS NULL
         AND julianday(expires_at) > julianday('now')
         AND device_id IN (SELECT id FROM mobile_devices WHERE revoked_at IS NULL)
       RETURNING device_id`,
      [hash(token)],
    )
    if (!rotated) return null
    run("DELETE FROM mobile_access_tokens WHERE device_id = ?", [rotated.device_id])
    return issueTokens(rotated.device_id)
  })
  if (issued) recordActivity(issued.deviceId, appVersion, true)
  return issued
}

export function authenticateMobileDevice(token: string, track: boolean | "windows" = true, appVersion?: string): AuthenticatedDevice | null {
  if (!token) return null
  const active = `WHERE revoked_at IS NULL AND id = (
       SELECT device_id FROM mobile_access_tokens
       WHERE token_hash = ? AND julianday(expires_at) > julianday('now')
     ) AND platform IN ('android', 'windows')`
  const device = queryOne<AuthenticatedDevice & { app_version: string | null }>(
    `SELECT id, platform, app_version FROM mobile_devices ${active}`, [hash(token)])
  if (!device) return null
  if (track === true || track === device.platform) {
    recordActivity(device.id, appVersion === device.app_version ? undefined : appVersion)
  }
  return { id: device.id, platform: device.platform }
}
