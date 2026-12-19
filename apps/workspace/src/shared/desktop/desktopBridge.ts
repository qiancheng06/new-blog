import {
  isTauriDesktop,
  type TauriWindowHostLike,
} from "../../features/workspace/desktopWindowControls"

export const DEFAULT_DESKTOP_API_BASE_URL = "https://workbench.knotcloud.me/persona-api/"
export const DESKTOP_UPDATE_PROGRESS_EVENT = "desktop-update-progress"
export const DESKTOP_AUTH_INVALIDATED_EVENT = "persona-desktop-auth-invalidated"
export const DESKTOP_UPDATE_ANCHOR = "desktop-update"
export const DESKTOP_UPDATE_HREF = `/system#${DESKTOP_UPDATE_ANCHOR}`
export const DESKTOP_UPDATE_FOCUS_EVENT = "persona-desktop-update-focus"

export interface DesktopAppInfo {
  version: string
  versionCode: number
  platform: "windows"
}

export interface DesktopSessionStatus {
  paired: boolean
  apiBaseUrl: string | null
  deviceId: string | null
  deviceName: string | null
}

export interface DesktopPairInput {
  apiBaseUrl: string
  pairingCode: string
  deviceName?: string
}

export interface DesktopPairResult {
  paired: true
  apiBaseUrl: string
  deviceId: string
  deviceName: string
}

export interface DesktopUnpairResult {
  paired: false
}

export interface DesktopApiRequestInput {
  method: string
  path: string
  query?: Record<string, string>
  headers?: Record<string, string>
  body?: unknown
}

export interface DesktopApiResponse {
  status: number
  contentType: string
  bodyText: string
  headers: Record<string, string>
}

export interface DesktopUpdateCheckResult {
  available: boolean
  version?: string
  versionCode?: number
  sizeBytes?: number
  sha256?: string
  changelog?: string
  fileName?: string
  publishedAt?: string
}

export type DesktopUpdateProgressPhase =
  | "downloading"
  | "verifying"
  | "installing"
  | "error"
  | "cancelled"

export interface DesktopUpdateProgress {
  phase: DesktopUpdateProgressPhase
  receivedBytes: number
  totalBytes: number
  message?: string
}

export interface TauriEventLike<T = unknown> {
  event?: string
  payload?: T
}

export interface TauriDesktopHostLike extends TauriWindowHostLike {
  __TAURI__?: NonNullable<TauriWindowHostLike["__TAURI__"]> & {
    core?: {
      invoke?: <T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>
    }
    event?: {
      listen?: <T = unknown>(
        event: string,
        handler: (event: TauriEventLike<T> | T) => void,
      ) => Promise<() => void> | (() => void)
    }
  }
}

type AuthInvalidatedListener = (reason: string) => void

const authInvalidatedListeners = new Set<AuthInvalidatedListener>()

function resolveHost(win?: TauriDesktopHostLike | null): TauriDesktopHostLike | null {
  if (win !== undefined) {
    return win ?? null
  }
  if (typeof window === "undefined") {
    return null
  }
  return window as unknown as TauriDesktopHostLike
}

function getTauriInvoke(
  win?: TauriDesktopHostLike | null,
): (<T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>) | null {
  const host = resolveHost(win)
  const invoke = host?.__TAURI__?.core?.invoke
  return typeof invoke === "function" ? invoke : null
}

/**
 * Compile-time flag injected by `export:desktop` (`NEXT_PUBLIC_DESKTOP_BUNDLE=1`).
 * Safe to use during SSR/static pre-render so desktop bundles never flash Web UI on hydration.
 */
export function isDesktopBundleBuild(): boolean {
  return process.env.NEXT_PUBLIC_DESKTOP_BUNDLE === "1"
}

/**
 * Unified desktop bundle detection: build-time desktop bundle flag OR runtime Tauri shell.
 */
export function isDesktopBundle(win?: TauriDesktopHostLike | null): boolean {
  if (isDesktopBundleBuild()) {
    return true
  }
  if (isTauriDesktop(win)) {
    return true
  }
  return getTauriInvoke(win) !== null
}

export function notifyDesktopAuthInvalidated(reason = "unauthorized"): void {
  for (const listener of authInvalidatedListeners) {
    try {
      listener(reason)
    } catch {
      // Keep auth invalidation broadcast resilient across subscribers.
    }
  }
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(
        new CustomEvent<{ reason: string }>(DESKTOP_AUTH_INVALIDATED_EVENT, {
          detail: { reason },
        }),
      )
    } catch {
      // Ignore event dispatch failures in restricted environments.
    }
  }
}

export function subscribeDesktopAuthInvalidated(listener: AuthInvalidatedListener): () => void {
  authInvalidatedListeners.add(listener)
  return () => {
    authInvalidatedListeners.delete(listener)
  }
}

export async function desktopGetAppInfo(
  win?: TauriDesktopHostLike | null,
): Promise<DesktopAppInfo | null> {
  const invoke = getTauriInvoke(win)
  if (!invoke) return null
  try {
    const raw = await invoke<unknown>("desktop_get_app_info")
    return normalizeAppInfo(raw)
  } catch {
    return null
  }
}

export async function desktopSessionStatus(
  win?: TauriDesktopHostLike | null,
): Promise<DesktopSessionStatus | null> {
  const invoke = getTauriInvoke(win)
  if (!invoke) return null
  try {
    const raw = await invoke<unknown>("desktop_session_status")
    return normalizeSessionStatus(raw)
  } catch {
    return null
  }
}

/**
 * Exchanges pairing code in Rust and stores tokens strictly inside Rust memory + DPAPI storage.
 * Plaintext tokens are never returned to or stored in JS.
 */
export async function desktopPair(
  input: DesktopPairInput,
  win?: TauriDesktopHostLike | null,
): Promise<DesktopPairResult> {
  const invoke = getTauriInvoke(win)
  if (!invoke) {
    throw new Error("当前环境不支持桌面端配对")
  }
  const apiBaseUrl = normalizeDesktopApiBaseInput(input.apiBaseUrl)
  const pairingCode = input.pairingCode.trim()
  const deviceName = input.deviceName?.trim() || "Windows Desktop"
  if (!pairingCode) {
    throw new Error("请输入 12 位配对码")
  }
  const raw = await invoke<unknown>("desktop_pair", {
    apiBaseUrl,
    pairingCode,
    deviceName,
  })
  const normalized = normalizePairResult(raw, apiBaseUrl, deviceName)
  if (!normalized) {
    throw new Error("配对响应无效，请重试")
  }
  return normalized
}

export async function desktopUnpair(
  win?: TauriDesktopHostLike | null,
): Promise<DesktopUnpairResult | null> {
  const invoke = getTauriInvoke(win)
  if (!invoke) return null
  await invoke<unknown>("desktop_unpair")
  return { paired: false }
}

/**
 * Proxies an authenticated Persona Mobile API v1 request through Rust.
 * `path` must be a relative `/api/mobile/v1/...` path; Bearer injection and 401 refresh retry stay in Rust.
 */
export async function desktopApiRequest(
  request: DesktopApiRequestInput,
  win?: TauriDesktopHostLike | null,
): Promise<DesktopApiResponse | null> {
  const invoke = getTauriInvoke(win)
  if (!invoke) return null

  const cleanPath = request.path.trim()
  if (!cleanPath.startsWith("/api/mobile/v1/")) {
    throw new Error(`Desktop IPC path must start with /api/mobile/v1/: ${cleanPath}`)
  }

  const sanitizedHeaders = sanitizeOutboundHeaders(request.headers)
  const payload: Record<string, unknown> = {
    method: request.method.toUpperCase(),
    path: cleanPath,
  }
  if (request.query && Object.keys(request.query).length > 0) {
    payload.query = request.query
  }
  if (sanitizedHeaders && Object.keys(sanitizedHeaders).length > 0) {
    payload.headers = sanitizedHeaders
  }
  if (request.body !== undefined) {
    payload.body = request.body
  }

  const raw = await invoke<unknown>("desktop_api_request", payload)
  const response = normalizeApiResponse(raw)
  if (response.status === 401) {
    notifyDesktopAuthInvalidated("unauthorized")
  }
  return response
}

export async function desktopCheckUpdate(
  win?: TauriDesktopHostLike | null,
): Promise<DesktopUpdateCheckResult | null> {
  const invoke = getTauriInvoke(win)
  if (!invoke) return null
  const raw = await invoke<unknown>("desktop_check_update")
  return normalizeUpdateCheckResult(raw)
}

export async function desktopDownloadAndInstallUpdate(
  win?: TauriDesktopHostLike | null,
): Promise<boolean> {
  const invoke = getTauriInvoke(win)
  if (!invoke) return false
  await invoke<unknown>("desktop_download_and_install_update")
  return true
}

/**
 * Subscribes to Rust `desktop-update-progress` Tauri events.
 * Safely returns a no-op unsubscribe function in SSR or non-Tauri browsers.
 */
export async function listenDesktopUpdateProgress(
  handler: (progress: DesktopUpdateProgress) => void,
  win?: TauriDesktopHostLike | null,
): Promise<() => void> {
  const host = resolveHost(win)
  const listen = host?.__TAURI__?.event?.listen
  if (typeof listen !== "function") {
    return () => {}
  }
  try {
    const unlisten = await listen<unknown>(DESKTOP_UPDATE_PROGRESS_EVENT, (event) => {
      const candidate =
        isPlainObject(event) && "payload" in event
          ? (event as TauriEventLike).payload
          : event
      const normalized = normalizeUpdateProgress(candidate)
      if (!normalized) return
      try {
        handler(normalized)
      } catch {
        // Keep listener resilient against consumer exceptions.
      }
    })
    return typeof unlisten === "function" ? unlisten : () => {}
  } catch {
    return () => {}
  }
}

export function normalizeDesktopApiBaseInput(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim()
  if (!trimmed) {
    return DEFAULT_DESKTOP_API_BASE_URL
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error("请输入有效的 http:// 或 https:// 服务端地址")
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("服务端地址仅支持 http 或 https 协议")
  }
  parsed.search = ""
  parsed.hash = ""
  const cleanPath = parsed.pathname.replace(/\/+$/, "")
  parsed.pathname = cleanPath ? `${cleanPath}/` : "/"
  return parsed.toString()
}

function sanitizeOutboundHeaders(
  headers?: Record<string, string>,
): Record<string, string> | undefined {
  if (!headers) return undefined
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (!key || typeof value !== "string") continue
    if (key.toLowerCase() === "authorization") continue
    out[key] = value
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function normalizeAppInfo(raw: unknown): DesktopAppInfo | null {
  if (!isPlainObject(raw)) return null
  const version = toCleanString(raw.version)
  if (!version) return null
  const versionCode =
    typeof raw.versionCode === "number" && Number.isFinite(raw.versionCode) && raw.versionCode >= 0
      ? Math.floor(raw.versionCode)
      : 0
  return {
    version,
    versionCode,
    platform: "windows",
  }
}

function normalizeSessionStatus(raw: unknown): DesktopSessionStatus | null {
  if (!isPlainObject(raw)) return null
  const paired = raw.paired === true
  return {
    paired,
    apiBaseUrl: toCleanString(raw.apiBaseUrl) || null,
    deviceId: toCleanString(raw.deviceId) || null,
    deviceName: toCleanString(raw.deviceName) || null,
  }
}

function normalizePairResult(
  raw: unknown,
  fallbackApiBaseUrl: string,
  fallbackDeviceName: string,
): DesktopPairResult | null {
  if (!isPlainObject(raw) || raw.paired !== true) return null
  // Explicitly whitelist only non-secret fields; never retain any token fields in JS.
  return {
    paired: true,
    apiBaseUrl: toCleanString(raw.apiBaseUrl) || fallbackApiBaseUrl,
    deviceId: toCleanString(raw.deviceId),
    deviceName: toCleanString(raw.deviceName) || fallbackDeviceName,
  }
}

function normalizeApiResponse(raw: unknown): DesktopApiResponse {
  if (!isPlainObject(raw)) {
    throw new Error("Invalid desktop API response")
  }
  const status =
    typeof raw.status === "number" && Number.isFinite(raw.status)
      ? Math.floor(raw.status)
      : 500
  const contentType = toCleanString(raw.contentType)
  const bodyText = typeof raw.bodyText === "string" ? raw.bodyText : ""
  const headers: Record<string, string> = {}
  if (isPlainObject(raw.headers)) {
    for (const [key, value] of Object.entries(raw.headers)) {
      if (typeof value === "string") {
        headers[key] = value
      }
    }
  }
  return { status, contentType, bodyText, headers }
}

function normalizeUpdateCheckResult(raw: unknown): DesktopUpdateCheckResult | null {
  if (!isPlainObject(raw)) return null
  const available = raw.available === true
  if (!available) {
    return { available: false }
  }
  return {
    available: true,
    version: toCleanString(raw.version) || undefined,
    versionCode:
      typeof raw.versionCode === "number" && Number.isFinite(raw.versionCode)
        ? Math.floor(raw.versionCode)
        : undefined,
    sizeBytes:
      typeof raw.sizeBytes === "number" && Number.isFinite(raw.sizeBytes) && raw.sizeBytes > 0
        ? Math.floor(raw.sizeBytes)
        : undefined,
    sha256: toCleanString(raw.sha256).toLowerCase() || undefined,
    changelog: typeof raw.changelog === "string" ? raw.changelog.trim() : undefined,
    fileName: toCleanString(raw.fileName) || undefined,
    publishedAt: toCleanString(raw.publishedAt) || undefined,
  }
}

function normalizeUpdateProgress(raw: unknown): DesktopUpdateProgress | null {
  if (!isPlainObject(raw)) return null
  const rawPhase = toCleanString(raw.phase)
  if (
    rawPhase !== "downloading"
    && rawPhase !== "verifying"
    && rawPhase !== "installing"
    && rawPhase !== "error"
    && rawPhase !== "cancelled"
  ) {
    return null
  }
  const receivedBytes =
    typeof raw.receivedBytes === "number" && Number.isFinite(raw.receivedBytes) && raw.receivedBytes >= 0
      ? Math.floor(raw.receivedBytes)
      : 0
  const totalBytes =
    typeof raw.totalBytes === "number" && Number.isFinite(raw.totalBytes) && raw.totalBytes >= 0
      ? Math.floor(raw.totalBytes)
      : 0
  const message = toCleanString(raw.message) || undefined
  return {
    phase: rawPhase,
    receivedBytes,
    totalBytes,
    message,
  }
}

function toCleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}
