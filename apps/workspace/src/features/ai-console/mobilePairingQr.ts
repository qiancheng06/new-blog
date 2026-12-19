import { personaUrl } from "../../shared/api/personaApi"

export const MOBILE_PAIRING_QR_SCHEME = "today://pair"
export const MOBILE_PAIRING_QR_VERSION = "1"
export const MOBILE_PAIRING_ANCHOR = "mobile-pairing"
export const MOBILE_PAIRING_HREF = `/system?tab=settings#${MOBILE_PAIRING_ANCHOR}`
export const MOBILE_PAIRING_FOCUS_EVENT = "persona-focus-mobile-pairing"

export interface BuildMobilePairingQrPayloadInput {
  pairingCode: string
  apiBaseUrl?: string
  origin?: string
}

export interface ParsedMobilePairingQrPayload {
  version: string
  pairingCode: string
  apiBaseUrl: string
}

export interface PairingCountdownState {
  expiresAtMs: number | null
  remainingMs: number
  remainingSeconds: number
  expired: boolean
  invalid: boolean
  label: string
}

function getRuntimeOrigin(): string | undefined {
  if (typeof window !== "undefined" && typeof window.location?.origin === "string" && window.location.origin) {
    return window.location.origin
  }
  return undefined
}

/**
 * Normalizes a relative or absolute Persona API base into an absolute http(s) URL
 * ending with a single trailing slash (e.g. https://workbench.knotcloud.me/persona-api/).
 */
export function normalizeMobilePairingApiBase(apiBaseUrl?: string, origin?: string): string {
  const rawBase = (apiBaseUrl ?? personaUrl("/")).trim()
  if (!rawBase) {
    throw new Error("Mobile pairing API base URL is required")
  }
  const effectiveOrigin = origin?.trim() || getRuntimeOrigin()
  const resolved = effectiveOrigin ? new URL(rawBase, effectiveOrigin) : new URL(rawBase)
  if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
    throw new Error(`Unsupported mobile pairing API protocol: ${resolved.protocol}`)
  }
  resolved.search = ""
  resolved.hash = ""
  const trimmedPath = resolved.pathname.replace(/\/+$/, "")
  resolved.pathname = trimmedPath ? `${trimmedPath}/` : "/"
  return resolved.toString()
}

/**
 * Builds the canonical cross-client mobile pairing URI:
 * today://pair?v=1&code=<PAIRING_CODE>&api=<URL_ENCODED_API_BASE_URL>
 */
export function buildMobilePairingQrPayload(input: BuildMobilePairingQrPayloadInput): string {
  const { pairingCode, apiBaseUrl, origin } = input
  if (typeof pairingCode !== "string" || pairingCode.length === 0) {
    throw new Error("pairingCode is required")
  }
  const normalizedApi = normalizeMobilePairingApiBase(apiBaseUrl, origin)
  return `${MOBILE_PAIRING_QR_SCHEME}?v=${MOBILE_PAIRING_QR_VERSION}&code=${encodeURIComponent(pairingCode)}&api=${encodeURIComponent(normalizedApi)}`
}

/**
 * Parses and validates a today://pair URI back into its version, pairingCode, and normalized apiBaseUrl.
 */
export function parseMobilePairingQrPayload(uri: string): ParsedMobilePairingQrPayload | null {
  if (typeof uri !== "string" || !uri.startsWith(`${MOBILE_PAIRING_QR_SCHEME}?`)) {
    return null
  }
  const query = uri.slice(MOBILE_PAIRING_QR_SCHEME.length + 1)
  if (!query || query.includes("#")) return null

  const params = new Map<string, string>()
  for (const part of query.split("&")) {
    if (!part) continue
    const eqIndex = part.indexOf("=")
    if (eqIndex <= 0) return null
    const rawKey = part.slice(0, eqIndex)
    const rawVal = part.slice(eqIndex + 1)
    try {
      params.set(decodeURIComponent(rawKey), decodeURIComponent(rawVal))
    } catch {
      return null
    }
  }

  const version = params.get("v") ?? ""
  const pairingCode = params.get("code") ?? ""
  const rawApi = params.get("api") ?? ""
  if (version !== MOBILE_PAIRING_QR_VERSION || !pairingCode || !rawApi) {
    return null
  }

  try {
    const normalizedApi = normalizeMobilePairingApiBase(rawApi)
    if (normalizedApi !== rawApi) {
      return null
    }
    return {
      version,
      pairingCode,
      apiBaseUrl: normalizedApi,
    }
  } catch {
    return null
  }
}

export function formatPairingCountdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return "00:00"
  }
  const totalSeconds = Math.ceil(remainingMs / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number) => String(value).padStart(2, "0")
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
  }
  return `${pad(minutes)}:${pad(seconds)}`
}

export function getPairingCountdownState(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): PairingCountdownState {
  if (typeof expiresAt !== "string" || !expiresAt.trim() || !Number.isFinite(nowMs)) {
    return {
      expiresAtMs: null,
      remainingMs: 0,
      remainingSeconds: 0,
      expired: true,
      invalid: true,
      label: "00:00",
    }
  }
  const expiresAtMs = Date.parse(expiresAt)
  if (!Number.isFinite(expiresAtMs)) {
    return {
      expiresAtMs: null,
      remainingMs: 0,
      remainingSeconds: 0,
      expired: true,
      invalid: true,
      label: "00:00",
    }
  }
  const rawRemaining = expiresAtMs - nowMs
  if (rawRemaining <= 0) {
    return {
      expiresAtMs,
      remainingMs: 0,
      remainingSeconds: 0,
      expired: true,
      invalid: false,
      label: "00:00",
    }
  }
  return {
    expiresAtMs,
    remainingMs: rawRemaining,
    remainingSeconds: Math.ceil(rawRemaining / 1000),
    expired: false,
    invalid: false,
    label: formatPairingCountdown(rawRemaining),
  }
}

export function isPairingCodeExpired(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  return getPairingCountdownState(expiresAt, nowMs).expired
}
