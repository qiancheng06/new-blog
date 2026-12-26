#!/usr/bin/env node
/**
 * Explicit one-shot local importer for MaiMemo OIDC credentials (@maimemo/memo-api config format).
 *
 * Security invariants:
 * - Never auto-scans home directories or other config files; requires explicit --config <path>.
 * - Requires explicit --confirm so it never runs silently or automatically.
 * - Rejects passing any token or secret via CLI flags or URL query/userinfo.
 * - Requires HTTPS for non-loopback targets; allows HTTP only on loopback (127.0.0.1/localhost/[::1]).
 * - Requires authenticated access via existing restricted management endpoints (paired Windows Bearer
 *   on /api/mobile/v1/integrations/maimemo/config, or protected gateway auth on /api/integrations/maimemo/config).
 * - Never prints plaintext credentials or raw upstream error bodies.
 */
import { readFileSync, statSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const MAX_CONFIG_BYTES = 256 * 1024
const FORBIDDEN_SECRET_FLAGS = new Set([
  "--token",
  "--refresh-token",
  "--access-token",
  "--bearer",
  "--windows-bearer",
  "--api-key",
  "--cf-secret",
  "--cf-cookie",
  "--password",
])

function isLoopbackHost(hostname) {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]" || hostname === "::1"
}

function validateTargetUrl(raw) {
  let url
  try {
    url = new URL(raw.trim())
  } catch {
    throw new Error("Invalid --target URL")
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("--target must not include userinfo, query string, or fragment")
  }
  const loopback = isLoopbackHost(url.hostname)
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new Error("Remote --target must use HTTPS (HTTP is permitted only for loopback testing)")
  }
  return { normalized: url.toString().replace(/\/+$/, ""), loopback }
}

function parseTimestamp(value) {
  if (value === undefined || value === null || value === "") return undefined
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    // Handle both epoch seconds (10 digits) and epoch milliseconds (13 digits).
    const ms = value < 1e12 ? value * 1000 : value
    const iso = new Date(ms).toISOString()
    return Number.isFinite(Date.parse(iso)) ? iso : undefined
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (/^\d{10,13}$/.test(trimmed)) return parseTimestamp(Number(trimmed))
    const ms = Date.parse(trimmed)
    if (Number.isFinite(ms)) return new Date(ms).toISOString()
  }
  return undefined
}

function normalizeToken(value) {
  if (typeof value !== "string") return ""
  const trimmed = value.trim().replace(/^(?:Bearer(?:\s+|$))+/i, "")
  if (!trimmed || trimmed.length > 4096 || !/^[!-~]+$/.test(trimmed) || trimmed.includes("*")) return ""
  return trimmed
}

export function extractMemoApiOidcConfig(rawJson) {
  if (!rawJson || typeof rawJson !== "object" || Array.isArray(rawJson)) {
    throw new Error("Config file must contain a JSON object")
  }
  const containers = [rawJson, rawJson.oidc, rawJson.auth, rawJson.tokens].filter(
    v => v && typeof v === "object" && !Array.isArray(v),
  )
  const pick = (...keys) => {
    for (const obj of containers) {
      for (const k of keys) {
        if (obj[k] !== undefined && obj[k] !== null && obj[k] !== "") return obj[k]
      }
    }
    return undefined
  }
  const refreshToken = normalizeToken(pick("refreshToken", "refresh_token"))
  if (!refreshToken) {
    throw new Error("Config file does not contain a valid refreshToken/refresh_token")
  }
  // @maimemo/memo-api@1.3.1 stores the OIDC access token under apiToken alongside refreshToken.
  const accessToken = normalizeToken(pick("accessToken", "access_token", "apiToken", "api_token")) || undefined
  const accessTokenExpiresAt = parseTimestamp(
    pick("accessTokenExpiresAt", "access_token_expires_at", "tokenExpiresAt", "token_expires_at", "expiresAt", "expires_at"),
  )
  const refreshTokenExpiresAt = parseTimestamp(
    pick("refreshTokenExpiresAt", "refresh_token_expires_at", "refreshExpiresAt", "refresh_expires_at"),
  )
  return {
    refreshToken,
    ...(accessToken ? { accessToken } : {}),
    ...(accessTokenExpiresAt ? { accessTokenExpiresAt } : {}),
    ...(refreshTokenExpiresAt ? { refreshTokenExpiresAt } : {}),
  }
}

function parseArgs(argv) {
  const args = {
    configPath: process.env.MAIMEMO_OIDC_CONFIG_PATH?.trim() || "",
    target: process.env.TODAY_API_BASE_URL?.trim() || "",
    mode: "",
    confirm: false,
    refresh: false,
    help: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const flagName = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg
    if (FORBIDDEN_SECRET_FLAGS.has(flagName)) {
      throw new Error(`Refusing ${flagName} on command line; provide credentials via environment variables only`)
    }
    if (arg === "--help" || arg === "-h") {
      args.help = true
    } else if (arg === "--confirm") {
      args.confirm = true
    } else if (arg === "--refresh") {
      args.refresh = true
    } else if (arg === "--config" && argv[i + 1]) {
      args.configPath = argv[++i]
    } else if (arg === "--target" && argv[i + 1]) {
      args.target = argv[++i]
    } else if (arg === "--mode" && argv[i + 1]) {
      args.mode = argv[++i]
    } else {
      throw new Error(`Unknown or incomplete argument: ${flagName}`)
    }
  }
  return args
}

function printUsage() {
  console.error(
    [
      "Usage:",
      "  node apps/persona/scripts/sync-maimemo-oidc.mjs --config <path-to-memo-api-config.json> --target <today-base-url> --confirm [--mode windows|web] [--refresh]",
      "",
      "Authentication (via environment variables only, never CLI flags):",
      "  Windows paired device (M route): TODAY_WINDOWS_BEARER",
      "  Protected Web gateway (W route): CF_ACCESS_CLIENT_ID + CF_ACCESS_CLIENT_SECRET, or CF_ACCESS_COOKIE",
      "  Loopback testing only:           --mode web (with http://127.0.0.1:<port>)",
    ].join("\n"),
  )
}

export async function runSync(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv)
  if (args.help) {
    printUsage()
    return { ok: true, help: true }
  }
  if (!args.configPath) throw new Error("Explicit --config <path> is required (auto-scanning is disabled)")
  if (!args.target) throw new Error("Explicit --target <url> is required")
  if (!args.confirm) throw new Error("Explicit --confirm flag is required for one-shot credential import")

  const { normalized: baseUrl, loopback } = validateTargetUrl(args.target)
  const windowsBearer = normalizeToken(env.TODAY_WINDOWS_BEARER)
  const cfId = env.CF_ACCESS_CLIENT_ID?.trim() || ""
  const cfSecret = env.CF_ACCESS_CLIENT_SECRET?.trim() || ""
  const cfCookie = env.CF_ACCESS_COOKIE?.trim() || ""
  const hasCfServiceToken = Boolean(cfId && cfSecret)
  const hasCfCookie = Boolean(cfCookie)

  const mode = args.mode || (windowsBearer ? "windows" : "web")
  if (mode !== "windows" && mode !== "web") {
    throw new Error("--mode must be 'windows' or 'web'")
  }
  const headers = { "Content-Type": "application/json", Accept: "application/json" }
  let configEndpoint
  let refreshEndpoint

  if (mode === "windows") {
    if (!windowsBearer) {
      throw new Error("TODAY_WINDOWS_BEARER environment variable is required for --mode windows")
    }
    headers.Authorization = "Bearer " + windowsBearer
    if (hasCfServiceToken) {
      headers["CF-Access-Client-Id"] = cfId
      headers["CF-Access-Client-Secret"] = cfSecret
    } else if (hasCfCookie) {
      headers.Cookie = cfCookie.includes("=") ? cfCookie : `CF_Authorization=${cfCookie}`
    }
    configEndpoint = `${baseUrl}/api/mobile/v1/integrations/maimemo/config`
    refreshEndpoint = `${baseUrl}/api/mobile/v1/integrations/maimemo/refresh`
  } else {
    if (!loopback && !hasCfServiceToken && !hasCfCookie) {
      throw new Error("Remote web mode requires gateway credentials (CF_ACCESS_CLIENT_ID/CF_ACCESS_CLIENT_SECRET or CF_ACCESS_COOKIE)")
    }
    if (hasCfServiceToken) {
      headers["CF-Access-Client-Id"] = cfId
      headers["CF-Access-Client-Secret"] = cfSecret
    } else if (hasCfCookie) {
      headers.Cookie = cfCookie.includes("=") ? cfCookie : `CF_Authorization=${cfCookie}`
    }
    configEndpoint = `${baseUrl}/api/integrations/maimemo/config`
    refreshEndpoint = `${baseUrl}/api/integrations/maimemo/refresh`
  }

  const resolvedPath = resolve(args.configPath)
  const stats = statSync(resolvedPath)
  if (!stats.isFile() || stats.size > MAX_CONFIG_BYTES) {
    throw new Error("Config path must be a regular JSON file up to 256 KiB")
  }
  let parsedFile
  try {
    parsedFile = JSON.parse(readFileSync(resolvedPath, "utf8"))
  } catch {
    throw new Error("Config file is not valid JSON")
  }
  const payload = extractMemoApiOidcConfig(parsedFile)

  const putRes = await fetch(configEndpoint, {
    method: "PUT",
    headers,
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  })
  if (!putRes.ok) {
    let errCode = ""
    try {
      const errJson = await putRes.json()
      if (typeof errJson?.error === "string") errCode = errJson.error
    } catch {
      // Never print raw upstream bodies.
    }
    if (putRes.status === 503 && errCode === "oidc_encryption_key_required") {
      throw new Error("Import rejected (HTTP 503 oidc_encryption_key_required): configure MAIMEMO_TOKEN_ENCRYPTION_KEY (>=32 bytes) on Today VM first")
    }
    throw new Error(`Import rejected by server (HTTP ${putRes.status}${errCode ? " " + errCode : ""})`)
  }
  const imported = await putRes.json()
  let refreshSummary = null
  if (args.refresh) {
    const refRes = await fetch(refreshEndpoint, {
      method: "POST",
      headers,
      body: "{}",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    })
    if (!refRes.ok) {
      await refRes.body?.cancel()
      throw new Error(`Post-import refresh failed (HTTP ${refRes.status})`)
    }
    const refreshed = await refRes.json()
    refreshSummary = {
      ok: Boolean(refreshed?.ok),
      status: refreshed?.status ?? "error",
      accessTokenExpiresAt: refreshed?.accessTokenExpiresAt ?? null,
      lastRefreshAt: refreshed?.lastRefreshAt ?? null,
      errorMessage: refreshed?.errorMessage ?? null,
    }
  }

  const summary = {
    ok: true,
    mode,
    endpoint: configEndpoint,
    authMode: imported?.authMode ?? null,
    hasRefreshToken: Boolean(imported?.hasRefreshToken),
    accessTokenExpiresAt: refreshSummary?.accessTokenExpiresAt ?? imported?.accessTokenExpiresAt ?? null,
    refreshTokenExpiresAt: imported?.refreshTokenExpiresAt ?? null,
    refresh: refreshSummary,
  }
  return summary
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  runSync().then(summary => {
    if (!summary?.help) process.stdout.write(JSON.stringify(summary) + "\n")
  }).catch(err => {
    const message = err instanceof Error ? err.message : "Import failed"
    console.error(`[sync-maimemo-oidc] ${message}`)
    process.exitCode = 1
  })
}
