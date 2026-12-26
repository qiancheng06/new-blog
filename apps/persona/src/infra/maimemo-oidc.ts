import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"
import { z } from "zod"
import { isPlaceholderOrEmpty } from "./config/index.js"
import { normalizeMaimemoKey, type Failure } from "./maimemo.js"

export const DEFAULT_MAIMEMO_OIDC_ISSUER = "https://accounts.maimemo.com/oidc"
export const DEFAULT_MAIMEMO_OIDC_CLIENT_ID = "6a2157c1fa31b7c875a8e4ba"
export const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 3600
const DISCOVERY_CACHE_TTL_MS = 6 * 60 * 60 * 1000
const ENC_PREFIX = "enc:v1:"

type DiscoveryEntry = { tokenEndpoint: string; expiresAt: number }
const discoveryCache = new Map<string, DiscoveryEntry>()
const discoveryPending = new Map<string, Promise<string>>()

export function clearOidcDiscoveryCache() {
  discoveryCache.clear()
  discoveryPending.clear()
}

function isLoopbackHost(hostname: string) {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]" || hostname === "::1"
}

export function validateOidcEndpoint(raw: string): { ok: true; url: URL; normalized: string } | { ok: false } {
  try {
    const url = new URL(raw.trim())
    if (url.username || url.password || url.search || url.hash) return { ok: false }
    const allowedProtocol = url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname))
    if (!allowedProtocol) return { ok: false }
    return { ok: true, url, normalized: url.toString().replace(/\/+$/, "") }
  } catch {
    return { ok: false }
  }
}

export function oidcConfig() {
  const issuer = process.env.MAIMEMO_OIDC_ISSUER?.trim() || DEFAULT_MAIMEMO_OIDC_ISSUER
  const clientId = process.env.MAIMEMO_OIDC_CLIENT_ID?.trim() || DEFAULT_MAIMEMO_OIDC_CLIENT_ID
  return { issuer, clientId }
}

const discoverySchema = z.object({
  issuer: z.string().trim().min(1).optional(),
  token_endpoint: z.string().trim().min(1),
})

export async function discoverOidcTokenEndpoint(issuerRaw: string, signal: AbortSignal): Promise<string> {
  const checked = validateOidcEndpoint(issuerRaw)
  if (!checked.ok) throw new Error("invalid_oidc_issuer")
  const normalizedIssuer = checked.normalized
  const now = Date.now()
  const cached = discoveryCache.get(normalizedIssuer)
  if (cached && cached.expiresAt > now) return cached.tokenEndpoint

  const existing = discoveryPending.get(normalizedIssuer)
  if (existing) return existing

  const promise = (async () => {
    const discoveryUrl = normalizedIssuer + "/.well-known/openid-configuration"
    const response = await fetch(discoveryUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "error",
      signal,
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error("oidc_discovery_failed")
    }
    const doc = discoverySchema.parse(await response.json())
    if (doc.issuer) {
      const docIssuer = validateOidcEndpoint(doc.issuer)
      if (!docIssuer.ok || docIssuer.normalized !== normalizedIssuer) {
        throw new Error("oidc_issuer_mismatch")
      }
    }
    const endpoint = validateOidcEndpoint(doc.token_endpoint)
    if (!endpoint.ok || endpoint.url.origin !== checked.url.origin) {
      throw new Error("untrusted_oidc_token_endpoint")
    }
    const tokenEndpoint = endpoint.url.toString()
    discoveryCache.set(normalizedIssuer, { tokenEndpoint, expiresAt: Date.now() + DISCOVERY_CACHE_TTL_MS })
    return tokenEndpoint
  })().finally(() => {
    discoveryPending.delete(normalizedIssuer)
  })
  discoveryPending.set(normalizedIssuer, promise)
  return promise
}

const tokenValue = z.string().trim().min(1).max(4096).regex(/^[!-~]+$/).refine(s => !s.includes("*"))
const positiveSeconds = z.coerce.number().finite().positive().max(3650 * 86400)
const tokenResponseSchema = z.object({
  access_token: tokenValue,
  expires_in: positiveSeconds.optional(),
  refresh_token: tokenValue.optional(),
  refresh_token_expires_in: positiveSeconds.optional(),
  refresh_expires_in: positiveSeconds.optional(),
})

export type OidcRefreshResult =
  | {
    ok: true
    accessToken: string
    accessTokenExpiresAt: string
    refreshToken?: string
    refreshTokenExpiresAt?: string
  }
  | { ok: false; failure: Failure }

export async function exchangeOidcRefreshToken(
  refreshToken: string,
  timeoutMs = 8000,
): Promise<OidcRefreshResult> {
  const { issuer, clientId } = oidcConfig()
  if (!clientId || !/^[!-~]{1,256}$/.test(clientId)) return { ok: false, failure: "error" }
  const signal = AbortSignal.timeout(timeoutMs)
  try {
    const tokenEndpoint = await discoverOidcTokenEndpoint(issuer, signal)
    const form = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: refreshToken,
    })
    const response = await fetch(tokenEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: form.toString(),
      redirect: "error",
      signal,
    })
    if (!response.ok) {
      let oauthError = ""
      try {
        const body = await response.json() as { error?: unknown }
        if (typeof body?.error === "string") oauthError = body.error.toLowerCase()
      } catch {
        // Ignore unparseable error bodies and never propagate upstream content.
      }
      if (response.status === 401 || response.status === 403) return { ok: false, failure: "unauthorized" }
      if (response.status === 400 && (
        oauthError === "invalid_grant" ||
        oauthError === "invalid_token" ||
        oauthError === "unauthorized_client" ||
        oauthError === "access_denied" ||
        oauthError === "invalid_client"
      )) {
        return { ok: false, failure: "unauthorized" }
      }
      if (response.status === 429) return { ok: false, failure: "rate_limited" }
      return { ok: false, failure: "error" }
    }
    const parsed = tokenResponseSchema.safeParse(await response.json())
    if (!parsed.success) return { ok: false, failure: "error" }
    const now = Date.now()
    const accessTtl = parsed.data.expires_in ?? DEFAULT_ACCESS_TOKEN_TTL_SECONDS
    const accessTokenExpiresAt = new Date(now + Math.round(accessTtl * 1000)).toISOString()
    const refreshTtl = parsed.data.refresh_token_expires_in ?? parsed.data.refresh_expires_in
    const refreshTokenExpiresAt = refreshTtl !== undefined
      ? new Date(now + Math.round(refreshTtl * 1000)).toISOString()
      : undefined
    return {
      ok: true,
      accessToken: normalizeMaimemoKey(parsed.data.access_token),
      accessTokenExpiresAt,
      refreshToken: parsed.data.refresh_token,
      refreshTokenExpiresAt,
    }
  } catch {
    return { ok: false, failure: "error" }
  }
}

export class MaimemoEncryptionKeyError extends Error {
  readonly status = 503
  constructor(message = "oidc_encryption_key_required") {
    super(message)
  }
}

const KEY_PLACEHOLDER = /placeholder|change[-_]?me|replace[-_]|(?:^|[-_])(?:your|example)[-_]|(?:key|secret)[-_]here$|^<.*>$/i

export function rawMaimemoEncryptionSecret(): string {
  const candidates = [process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY, process.env.PERSONA_SECRET_KEY]
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue
    const raw = candidate.trim()
    if (!raw) continue
    if (Buffer.byteLength(raw, "utf8") < 32) continue
    if (/[\s\p{Cc}]/u.test(raw)) continue
    if (isPlaceholderOrEmpty(raw) || KEY_PLACEHOLDER.test(raw)) continue
    return raw
  }
  return ""
}

function encryptionKey(): Buffer | null {
  const raw = rawMaimemoEncryptionSecret()
  if (!raw) return null
  return createHash("sha256").update("maimemo-oidc:v1:").update(raw, "utf8").digest()
}

export function isMaimemoEncryptionEnabled(): boolean {
  return encryptionKey() !== null
}

// Mandatory AES-256-GCM at-rest encryption for OIDC credentials. Never falls back to plaintext.
export function protectMaimemoSecret(value: string | null | undefined, field: "refresh_token" | "access_token"): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  const key = encryptionKey()
  if (!key) throw new MaimemoEncryptionKeyError("oidc_encryption_key_required")
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  cipher.setAAD(Buffer.from("maimemo_config:" + field, "utf8"))
  const encrypted = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${ENC_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`
}

export function unprotectMaimemoSecret(
  stored: string | null | undefined,
  field: "refresh_token" | "access_token",
): { ok: true; value: string } | { ok: false; error: "decryption_failed" } {
  if (!stored) return { ok: true, value: "" }
  // Refuse unencrypted/tampered OIDC columns so plaintext tokens are never silently accepted.
  if (!stored.startsWith(ENC_PREFIX)) return { ok: false, error: "decryption_failed" }
  const key = encryptionKey()
  if (!key) return { ok: false, error: "decryption_failed" }
  const parts = stored.slice(ENC_PREFIX.length).split(":")
  if (parts.length !== 3) return { ok: false, error: "decryption_failed" }
  try {
    const iv = Buffer.from(parts[0], "base64")
    const tag = Buffer.from(parts[1], "base64")
    const ciphertext = Buffer.from(parts[2], "base64")
    if (iv.length !== 12 || tag.length !== 16) return { ok: false, error: "decryption_failed" }
    const decipher = createDecipheriv("aes-256-gcm", key, iv)
    decipher.setAAD(Buffer.from("maimemo_config:" + field, "utf8"))
    decipher.setAuthTag(tag)
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8").trim()
    return { ok: true, value: field === "access_token" ? normalizeMaimemoKey(plain) : plain }
  } catch {
    return { ok: false, error: "decryption_failed" }
  }
}
