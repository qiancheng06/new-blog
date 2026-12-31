import {
  isTauriDesktop,
  type TauriWindowHostLike,
} from "../../features/workspace/desktopWindowControls"

export const DEFAULT_DESKTOP_API_BASE_URL = "https://workbench.knotcloud.me/persona-api/"
export const DEFAULT_DESKTOP_SUMMON_HOTKEY = "Alt+Space"
export const DESKTOP_UPDATE_PROGRESS_EVENT = "desktop-update-progress"
export const DESKTOP_QUICK_CAPTURE_EVENT = "desktop-quick-capture"
export const DESKTOP_REMINDERS_UPDATED_EVENT = "desktop-reminders-updated"
export const DESKTOP_REMINDER_NOTIFY_EVENT = "desktop-reminder-notify"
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
  message?: string
}

export type DesktopHotkeyRegistrationState =
  | "active"
  | "fallback"
  | "conflict"
  | "disabled"
  | "unknown"

export interface DesktopHotkeyStatus {
  state: DesktopHotkeyRegistrationState
  registeredHotkey: string | null
  requestedHotkey: string | null
  fallbackHotkey: string | null
  message?: string
}

export interface DesktopPreferences {
  closeToTray: boolean
  globalSummonHotkey: string | null
  globalQuickCaptureHotkey?: string | null
  hotkeyStatus: DesktopHotkeyStatus
}

export interface DesktopPreferencesPatch {
  closeToTray?: boolean
  globalSummonHotkey?: string | null
  globalQuickCaptureHotkey?: string | null
}

export interface DesktopMaimemoQuickRefreshResult {
  ok: boolean
  cancelled?: boolean
  expiresAt?: string | null
  testOk: boolean
  status?: string | null
  message: string
}

export interface DesktopRemindersUpdatedPayload {
  unreadCount?: number
  muted?: boolean
  mutedUntil?: string | null
  reason?: string
  now?: string
}

export interface DesktopReminderNotifyPayload {
  key?: string
  source?: string
  title?: string
  body?: string
  targetRoute?: string
  triggerAt?: string
  navigate?: boolean
  clicked?: boolean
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

export interface DesktopBundleLocationLike {
  protocol?: string
  hostname?: string
}

export interface DesktopBundleDetectOptions {
  /** Optional override for `isDesktopBundleBuild()` in unit tests. */
  buildFlag?: boolean
}

export interface TauriDesktopHostLike extends TauriWindowHostLike {
  location?: DesktopBundleLocationLike | null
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

function hasTauriRuntime(win?: TauriDesktopHostLike | null): boolean {
  return isTauriDesktop(win) || getTauriInvoke(win) !== null
}

/**
 * Checks whether `location` points to a Tauri local bundled asset origin
 * (`tauri.localhost`, `*.tauri.localhost`, or `tauri:` scheme).
 * Remote Web SSR origins (e.g. `https://workbench.knotcloud.me` or `http://127.0.0.1:5173`)
 * always return `false`.
 */
export function isLocalDesktopOrigin(location?: DesktopBundleLocationLike | null): boolean {
  if (!location) return false
  const protocol = typeof location.protocol === "string" ? location.protocol.trim().toLowerCase() : ""
  if (protocol === "tauri:") {
    return true
  }
  const hostname = typeof location.hostname === "string" ? location.hostname.trim().toLowerCase() : ""
  if (!hostname) return false
  return (
    hostname === "tauri.localhost"
    || (hostname.length > ".tauri.localhost".length && hostname.endsWith(".tauri.localhost"))
  )
}

/**
 * Compile-time flag injected by `export:desktop` (`NEXT_PUBLIC_DESKTOP_BUNDLE=1`).
 * Safe to use during SSR/static pre-render so desktop bundles never flash Web UI on hydration.
 */
export function isDesktopBundleBuild(): boolean {
  return process.env.NEXT_PUBLIC_DESKTOP_BUNDLE === "1"
}

/**
 * True ONLY for real locally bundled desktop apps (v1.2.0+):
 * 1. Compile-time `NEXT_PUBLIC_DESKTOP_BUNDLE === "1"`, OR
 * 2. Running on a local Tauri bundle origin (`tauri.localhost` / `*.tauri.localhost` / `tauri:`)
 *    with Tauri runtime IPC present.
 *
 * Returns `false` when an older remote Tauri shell (e.g. v1.0.12) loads the remote Web SSR site.
 */
export function isDesktopBundle(
  win?: TauriDesktopHostLike | null,
  options?: DesktopBundleDetectOptions,
): boolean {
  const buildFlag = options?.buildFlag !== undefined ? options.buildFlag : isDesktopBundleBuild()
  if (buildFlag) {
    return true
  }
  const host = resolveHost(win)
  if (!host || !hasTauriRuntime(host)) {
    return false
  }
  return isLocalDesktopOrigin(host.location)
}

/**
 * Detects an older remote-URL Tauri desktop shell (e.g. v1.0.12) loading the Web SSR site:
 * Tauri runtime is present, yet this is NOT a locally bundled desktop app.
 * Must only be used after client mount (`useEffect`) to avoid React SSR hydration mismatch.
 */
export function isLegacyRemoteDesktopShell(
  win?: TauriDesktopHostLike | null,
  options?: DesktopBundleDetectOptions,
): boolean {
  const host = resolveHost(win)
  if (!host) {
    return false
  }
  return hasTauriRuntime(host) && !isDesktopBundle(host, options)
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

export async function desktopOpenVideoUrl(url: string): Promise<void> {
  const invoke = getTauriInvoke()
  if (!invoke || !isDesktopBundle()) throw new Error("请在桌面应用中打开视频")
  await invoke("desktop_open_video_url", { url })
}

export async function desktopOpenKnowledgeArticle(id: string, url: string): Promise<void> {
  const invoke = getTauriInvoke()
  if (!invoke || !isDesktopBundle()) throw new Error("请在桌面应用中打开资料")
  await invoke("desktop_open_knowledge_article", { id, url })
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
 * Reads Windows desktop native preferences (close-to-tray, global summon hotkey & registration status).
 * Gracefully returns `null` in Web browsers, SSR, or older desktop shells without this IPC command.
 */
export async function desktopGetPreferences(
  win?: TauriDesktopHostLike | null,
): Promise<DesktopPreferences | null> {
  const invoke = getTauriInvoke(win)
  if (!invoke) return null
  try {
    const raw = await invoke<unknown>("desktop_get_preferences")
    return normalizeDesktopPreferences(raw)
  } catch {
    return null
  }
}

export function extractDesktopInvokeErrorMessage(err: unknown): string {
  if (typeof err === "string") {
    return err.trim()
  }
  if (err instanceof Error) {
    return err.message.trim()
  }
  if (isPlainObject(err)) {
    const candidate = toCleanString(err.message ?? err.error ?? err.reason)
    if (candidate) return candidate
  }
  return ""
}

/**
 * Classifies whether a Tauri `invoke` rejection indicates an older desktop shell that
 * lacks the IPC command or ACL permission (and should gracefully degrade to `null`),
 * rather than a real runtime validation or global hotkey conflict error.
 */
export function isLegacyMissingDesktopCommandError(
  err: unknown,
  commandName?: string,
): boolean {
  const message = extractDesktopInvokeErrorMessage(err)
  if (!message) {
    return false
  }
  const lower = message.toLowerCase()
  const cmdLower = commandName ? commandName.trim().toLowerCase() : ""

  if (
    cmdLower
    && (
      lower.includes(`command ${cmdLower} not found`)
      || lower.includes(`${cmdLower} not allowed`)
      || lower.includes(`${cmdLower} is not allowed`)
      || lower.includes(`unknown command ${cmdLower}`)
      || lower.includes(`unknown command: ${cmdLower}`)
    )
  ) {
    return true
  }

  return (
    lower.includes("not found")
    || lower.includes("not allowed")
    || lower.includes("unknown command")
    || lower.includes("unsupported command")
    || lower.includes("no such command")
    || lower.includes("not a valid command")
    || lower.includes("not registered")
    || lower.includes("not implemented")
    || /\bacl\b/.test(lower)
  )
}

/**
 * Updates Windows desktop native preferences using top-level camelCase IPC arguments.
 * Gracefully returns `null` in Web browsers, SSR, or older desktop shells without this IPC command.
 * Surfaces real runtime validation / global hotkey conflict errors by throwing `Error`.
 */
export async function desktopUpdatePreferences(
  patch: DesktopPreferencesPatch,
  win?: TauriDesktopHostLike | null,
): Promise<DesktopPreferences | null> {
  const invoke = getTauriInvoke(win)
  if (!invoke) return null
  const args: Record<string, unknown> = {}
  if (typeof patch.closeToTray === "boolean") {
    args.closeToTray = patch.closeToTray
  }
  if (patch.globalSummonHotkey !== undefined) {
    args.globalSummonHotkey = patch.globalSummonHotkey === null
      ? null
      : patch.globalSummonHotkey.trim() || null
  }
  if (patch.globalQuickCaptureHotkey !== undefined) {
    args.globalQuickCaptureHotkey = patch.globalQuickCaptureHotkey === null
      ? null
      : patch.globalQuickCaptureHotkey.trim() || null
  }
  try {
    const raw = await invoke<unknown>("desktop_update_preferences", args)
    return normalizeDesktopPreferences(raw)
  } catch (err) {
    if (isLegacyMissingDesktopCommandError(err, "desktop_update_preferences")) {
      return null
    }
    const message = extractDesktopInvokeErrorMessage(err)
    throw new Error(message || "桌面端偏好更新失败，请稍后重试")
  }
}

/**
 * Launches the desktop native MaiMemo authorization update flow in Rust (opens system browser
 * and lets the user paste & confirm the token locally; native saves, tests connection, and returns
 * a sanitized status summary without exposing plaintext tokens).
 * Gracefully returns `null` in Web browsers, SSR, or older desktop shells without this IPC command.
 * Surfaces real runtime errors by throwing `Error` with the extracted Chinese message.
 */
export async function desktopMaimemoQuickRefresh(
  win?: TauriDesktopHostLike | null,
): Promise<DesktopMaimemoQuickRefreshResult | null> {
  const invoke = getTauriInvoke(win)
  if (!invoke) return null
  try {
    const raw = await invoke<unknown>("desktop_maimemo_quick_refresh")
    return normalizeMaimemoQuickRefreshResult(raw)
  } catch (err) {
    if (isLegacyMissingDesktopCommandError(err, "desktop_maimemo_quick_refresh")) {
      return null
    }
    const message = extractDesktopInvokeErrorMessage(err)
    throw new Error(message || "桌面端更新墨墨授权失败，请稍后重试")
  }
}

async function listenTauriEvent(
  eventName: string,
  handler: (payload: unknown) => void,
  win?: TauriDesktopHostLike | null,
): Promise<() => void> {
  const host = resolveHost(win)
  const listen = host?.__TAURI__?.event?.listen
  if (typeof listen !== "function") {
    return () => {}
  }
  try {
    const unlisten = await listen<unknown>(eventName, (event) => {
      const candidate =
        isPlainObject(event) && "payload" in event
          ? (event as TauriEventLike).payload
          : event
      try {
        handler(candidate)
      } catch {
        // Keep listener resilient against consumer exceptions.
      }
    })
    return typeof unlisten === "function" ? unlisten : () => {}
  } catch {
    return () => {}
  }
}

/**
 * Subscribes to Rust `desktop-update-progress` Tauri events.
 * Safely returns a no-op unsubscribe function in SSR or non-Tauri browsers.
 */
export async function listenDesktopUpdateProgress(
  handler: (progress: DesktopUpdateProgress) => void,
  win?: TauriDesktopHostLike | null,
): Promise<() => void> {
  return listenTauriEvent(
    DESKTOP_UPDATE_PROGRESS_EVENT,
    (candidate) => {
      const normalized = normalizeUpdateProgress(candidate)
      if (!normalized) return
      handler(normalized)
    },
    win,
  )
}

/**
 * Subscribes to Rust `desktop-quick-capture` events emitted from tray menu or system global hotkey.
 */
export async function listenDesktopQuickCapture(
  handler: () => void,
  win?: TauriDesktopHostLike | null,
): Promise<() => void> {
  return listenTauriEvent(
    DESKTOP_QUICK_CAPTURE_EVENT,
    () => {
      handler()
    },
    win,
  )
}

/**
 * Subscribes to Rust `desktop-reminders-updated` events so the topbar bell refreshes immediately.
 */
export async function listenDesktopRemindersUpdated(
  handler: (payload: DesktopRemindersUpdatedPayload) => void,
  win?: TauriDesktopHostLike | null,
): Promise<() => void> {
  return listenTauriEvent(
    DESKTOP_REMINDERS_UPDATED_EVENT,
    (candidate) => {
      handler(normalizeRemindersUpdatedPayload(candidate))
    },
    win,
  )
}

/**
 * Subscribes to Rust `desktop-reminder-notify` events for native notification click/focus sync.
 */
export async function listenDesktopReminderNotify(
  handler: (payload: DesktopReminderNotifyPayload) => void,
  win?: TauriDesktopHostLike | null,
): Promise<() => void> {
  return listenTauriEvent(
    DESKTOP_REMINDER_NOTIFY_EVENT,
    (candidate) => {
      handler(normalizeReminderNotifyPayload(candidate))
    },
    win,
  )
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

export function normalizeUpdateCheckResult(raw: unknown): DesktopUpdateCheckResult | null {
  if (!isPlainObject(raw)) return null
  const available = raw.available === true
  const message = toCleanString(raw.message) || undefined
  if (!available) {
    return message ? { available: false, message } : { available: false }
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
    ...(message ? { message } : {}),
  }
}

export function normalizeDesktopHotkeyStatus(
  raw: unknown,
  requestedFallback: string | null = null,
): DesktopHotkeyStatus {
  if (!isPlainObject(raw)) {
    return {
      state: requestedFallback ? "active" : "disabled",
      registeredHotkey: requestedFallback,
      requestedHotkey: requestedFallback,
      fallbackHotkey: null,
    }
  }
  const rawState = toCleanString(raw.state ?? raw.status).toLowerCase()
  const registeredHotkey =
    toCleanString(raw.registeredHotkey ?? raw.activeHotkey ?? raw.effectiveHotkey) || null
  const requestedHotkey =
    toCleanString(raw.requestedHotkey ?? raw.configuredHotkey) || requestedFallback
  const fallbackHotkey = toCleanString(raw.fallbackHotkey) || null
  const message = toCleanString(raw.message ?? raw.error ?? raw.reason) || undefined

  let state: DesktopHotkeyRegistrationState
  if (rawState === "active" || rawState === "registered" || rawState === "ok") {
    state = "active"
  } else if (rawState === "fallback" || rawState === "auto_fallback" || rawState === "degraded") {
    state = "fallback"
  } else if (rawState === "conflict" || rawState === "occupied" || rawState === "failed" || rawState === "error") {
    state = "conflict"
  } else if (rawState === "disabled" || rawState === "none" || rawState === "off") {
    state = "disabled"
  } else if (!requestedHotkey && !registeredHotkey) {
    state = "disabled"
  } else if (fallbackHotkey && registeredHotkey === fallbackHotkey && requestedHotkey && requestedHotkey !== fallbackHotkey) {
    state = "fallback"
  } else if (registeredHotkey) {
    state = "active"
  } else {
    state = "unknown"
  }

  return {
    state,
    registeredHotkey: state === "disabled" ? null : registeredHotkey,
    requestedHotkey,
    fallbackHotkey,
    ...(message ? { message } : {}),
  }
}

export function normalizeDesktopPreferences(raw: unknown): DesktopPreferences | null {
  if (!isPlainObject(raw)) return null
  const closeToTray = raw.closeToTray === true
  const rawSummon = raw.globalSummonHotkey
  const globalSummonHotkey =
    rawSummon === null
      ? null
      : typeof rawSummon === "string"
        ? (rawSummon.trim() || null)
        : DEFAULT_DESKTOP_SUMMON_HOTKEY

  const hasQuickCapture = Object.prototype.hasOwnProperty.call(raw, "globalQuickCaptureHotkey")
  const rawQuickCapture = raw.globalQuickCaptureHotkey
  const globalQuickCaptureHotkey =
    rawQuickCapture === null
      ? null
      : typeof rawQuickCapture === "string"
        ? (rawQuickCapture.trim() || null)
        : undefined

  const statusSource = isPlainObject(raw.hotkeyStatus)
    ? raw.hotkeyStatus
    : isPlainObject(raw.summonHotkeyStatus)
      ? raw.summonHotkeyStatus
      : (raw.hotkeyState || raw.registeredHotkey || raw.fallbackHotkey || raw.hotkeyMessage)
        ? {
            state: raw.hotkeyState,
            registeredHotkey: raw.registeredHotkey,
            requestedHotkey: raw.requestedHotkey ?? globalSummonHotkey,
            fallbackHotkey: raw.fallbackHotkey,
            message: raw.hotkeyMessage,
          }
        : null

  const hotkeyStatus = normalizeDesktopHotkeyStatus(statusSource, globalSummonHotkey)

  return {
    closeToTray,
    globalSummonHotkey,
    ...(hasQuickCapture ? { globalQuickCaptureHotkey } : {}),
    hotkeyStatus,
  }
}

function normalizeRemindersUpdatedPayload(raw: unknown): DesktopRemindersUpdatedPayload {
  if (!isPlainObject(raw)) return {}
  const out: DesktopRemindersUpdatedPayload = {}
  if (typeof raw.unreadCount === "number" && Number.isFinite(raw.unreadCount) && raw.unreadCount >= 0) {
    out.unreadCount = Math.floor(raw.unreadCount)
  }
  if (typeof raw.muted === "boolean") {
    out.muted = raw.muted
  }
  if (raw.mutedUntil === null || typeof raw.mutedUntil === "string") {
    out.mutedUntil = typeof raw.mutedUntil === "string" ? (raw.mutedUntil.trim() || null) : null
  }
  const reason = toCleanString(raw.reason)
  if (reason) out.reason = reason
  const now = toCleanString(raw.now)
  if (now) out.now = now
  return out
}

function normalizeReminderNotifyPayload(raw: unknown): DesktopReminderNotifyPayload {
  if (!isPlainObject(raw)) return {}
  const out: DesktopReminderNotifyPayload = {}
  const key = toCleanString(raw.key)
  if (key) out.key = key
  const source = toCleanString(raw.source)
  if (source) out.source = source
  const title = toCleanString(raw.title)
  if (title) out.title = title
  const body = toCleanString(raw.body ?? raw.summary)
  if (body) out.body = body
  const targetRoute = toCleanString(raw.targetRoute)
  if (targetRoute) out.targetRoute = targetRoute
  const triggerAt = toCleanString(raw.triggerAt)
  if (triggerAt) out.triggerAt = triggerAt
  if (typeof raw.navigate === "boolean") out.navigate = raw.navigate
  if (typeof raw.clicked === "boolean") out.clicked = raw.clicked
  return out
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

function normalizeMaimemoQuickRefreshResult(raw: unknown): DesktopMaimemoQuickRefreshResult {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      expiresAt: null,
      testOk: false,
      status: null,
      message: "桌面端返回数据异常，请重试或手动复制官网地址到系统浏览器领取后粘贴保存",
    }
  }
  const hasCancelled = typeof raw.cancelled === "boolean"
  const cancelled = raw.cancelled === true
  const ok = raw.ok === true
  const rawExpiresAt = raw.expiresAt ?? raw.expires_at
  const expiresAt = typeof rawExpiresAt === "string" ? (rawExpiresAt.trim() || null) : null
  const testOk = raw.testOk === true || raw.test_ok === true
  const status = toCleanString(raw.status) || null
  const message =
    toCleanString(raw.message)
    || (cancelled
      ? "已取消更新墨墨授权"
      : ok
        ? (testOk ? "墨墨授权已保存并测通" : "墨墨授权已保存，但连接测试未通过")
        : "更新墨墨授权失败，请重试")

  return {
    ok,
    ...(hasCancelled ? { cancelled } : {}),
    expiresAt,
    testOk,
    status,
    message,
  }
}

function toCleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}
