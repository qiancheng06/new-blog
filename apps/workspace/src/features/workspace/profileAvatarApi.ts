import {
  deletePersonaJson,
  getPersonaJson,
  PersonaApiError,
  putPersonaJson,
} from "../../shared/api/personaApi"

export const PROFILE_AVATAR_STORAGE_KEY = "persona.workspace.avatar"
export const PROFILE_AVATAR_CHANGED_EVENT = "persona-profile-avatar-change"
export const PROFILE_AVATAR_CHANNEL_NAME = "persona-profile-avatar-sync"
export const PROFILE_AVATAR_TARGET_SIZE = 160
export const PROFILE_AVATAR_MAX_CLIENT_BYTES = 128 * 1024
export const PROFILE_AVATAR_MAX_SERVER_BYTES = 256 * 1024
export const PROFILE_AVATAR_MAX_INPUT_FILE_BYTES = 10 * 1024 * 1024

export const PROFILE_AVATAR_ALLOWED_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const

export type AllowedAvatarMimeType = (typeof PROFILE_AVATAR_ALLOWED_MIME_TYPES)[number]

export interface ProfileAvatarState {
  hasAvatar: boolean
  contentType: AllowedAvatarMimeType | null
  updatedAt: string | null
  dataUrl: string | null
  source: "server" | "local" | "default"
  degraded: boolean
}

export interface AvatarValidationResult {
  valid: boolean
  error?: string
  mimeType?: AllowedAvatarMimeType
  byteLength?: number
}

export interface AvatarFileLike {
  type?: string | null
  name?: string | null
  size?: number
}

export interface AvatarCanvasLike {
  toDataURL: (type?: string, quality?: number) => string
}

export interface ProfileAvatarStorageLike {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

const DATA_URL_RE = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/

export function isAllowedAvatarMimeType(value: string | null | undefined): value is AllowedAvatarMimeType {
  if (typeof value !== "string") return false
  const normalized = value.trim().toLowerCase()
  return (
    normalized === "image/png"
    || normalized === "image/jpeg"
    || normalized === "image/webp"
  )
}

export function estimateDataUrlByteLength(dataUrl: string): number {
  if (typeof dataUrl !== "string") return -1
  const match = DATA_URL_RE.exec(dataUrl.trim())
  if (!match) return -1
  const cleanBase64 = match[2].replace(/\s+/g, "")
  if (!cleanBase64 || cleanBase64.length % 4 !== 0) return -1
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) return -1
  const padding = cleanBase64.endsWith("==") ? 2 : cleanBase64.endsWith("=") ? 1 : 0
  return Math.floor((cleanBase64.length * 3) / 4) - padding
}

export function validateAvatarFile(file: AvatarFileLike | null | undefined): AvatarValidationResult {
  if (!file || typeof file !== "object") {
    return { valid: false, error: "请选择图片文件" }
  }

  const rawType = typeof file.type === "string" ? file.type.trim().toLowerCase() : ""
  const rawName = typeof file.name === "string" ? file.name.trim().toLowerCase() : ""

  if (rawType.includes("svg") || rawName.endsWith(".svg")) {
    return { valid: false, error: "不支持 SVG 图片，请选择 PNG、JPG 或 WebP" }
  }

  let resolvedMime: AllowedAvatarMimeType | null = null
  if (isAllowedAvatarMimeType(rawType)) {
    resolvedMime = rawType
  } else if (!rawType && rawName) {
    if (rawName.endsWith(".png")) resolvedMime = "image/png"
    else if (rawName.endsWith(".jpg") || rawName.endsWith(".jpeg")) resolvedMime = "image/jpeg"
    else if (rawName.endsWith(".webp")) resolvedMime = "image/webp"
  }

  if (!resolvedMime) {
    return { valid: false, error: "仅支持 PNG、JPG 或 WebP 图片" }
  }

  if (typeof file.size === "number") {
    if (!Number.isFinite(file.size) || file.size <= 0) {
      return { valid: false, error: "图片文件为空" }
    }
    if (file.size > PROFILE_AVATAR_MAX_INPUT_FILE_BYTES) {
      return { valid: false, error: "图片过大，请选择 10 MB 以内的图片" }
    }
  }

  return { valid: true, mimeType: resolvedMime }
}

export function validateAvatarDataUrl(
  dataUrl: unknown,
  maxBytes = PROFILE_AVATAR_MAX_SERVER_BYTES,
): AvatarValidationResult {
  if (typeof dataUrl !== "string" || !dataUrl.trim()) {
    return { valid: false, error: "头像数据无效" }
  }
  const trimmed = dataUrl.trim()
  const match = DATA_URL_RE.exec(trimmed)
  if (!match) {
    if (trimmed.toLowerCase().includes("image/svg")) {
      return { valid: false, error: "不支持 SVG 图片，请选择 PNG、JPG 或 WebP" }
    }
    return { valid: false, error: "头像格式无效，仅支持 PNG、JPG 或 WebP" }
  }

  const mime = match[1].toLowerCase()
  if (mime.includes("svg")) {
    return { valid: false, error: "不支持 SVG 图片，请选择 PNG、JPG 或 WebP" }
  }
  if (!isAllowedAvatarMimeType(mime)) {
    return { valid: false, error: "仅支持 PNG、JPG 或 WebP 图片" }
  }

  const byteLength = estimateDataUrlByteLength(trimmed)
  if (byteLength <= 0) {
    return { valid: false, error: "头像数据损坏，请重新选择" }
  }
  if (byteLength > maxBytes) {
    return { valid: false, error: "头像体积超出限制，请换一张图片" }
  }

  return { valid: true, mimeType: mime, byteLength }
}

export function computeCenterSquareCrop(
  width: number,
  height: number,
): { sx: number; sy: number; size: number } {
  const safeW = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1))
  const safeH = Math.max(1, Math.floor(Number.isFinite(height) ? height : 1))
  const size = Math.min(safeW, safeH)
  const sx = Math.floor((safeW - size) / 2)
  const sy = Math.floor((safeH - size) / 2)
  return { sx, sy, size }
}

export function compressAvatarCanvasToDataUrl(
  canvas: AvatarCanvasLike,
  maxBytes = PROFILE_AVATAR_MAX_CLIENT_BYTES,
): { dataUrl: string; contentType: AllowedAvatarMimeType; byteLength: number } {
  const attempts: Array<{ mime: AllowedAvatarMimeType; quality?: number }> = [
    { mime: "image/webp", quality: 0.9 },
    { mime: "image/webp", quality: 0.82 },
    { mime: "image/webp", quality: 0.72 },
    { mime: "image/webp", quality: 0.6 },
    { mime: "image/webp", quality: 0.48 },
    { mime: "image/png" },
    { mime: "image/jpeg", quality: 0.86 },
    { mime: "image/jpeg", quality: 0.74 },
    { mime: "image/jpeg", quality: 0.62 },
    { mime: "image/jpeg", quality: 0.48 },
  ]

  const strictLimit = Math.max(1, maxBytes - 1)
  for (const attempt of attempts) {
    try {
      const candidate =
        attempt.quality !== undefined
          ? canvas.toDataURL(attempt.mime, attempt.quality)
          : canvas.toDataURL(attempt.mime)
      const checked = validateAvatarDataUrl(candidate, strictLimit)
      if (checked.valid && checked.mimeType && typeof checked.byteLength === "number") {
        return {
          dataUrl: candidate.trim(),
          contentType: checked.mimeType,
          byteLength: checked.byteLength,
        }
      }
    } catch {
      /* Try next format/quality candidate. */
    }
  }

  throw new Error("压缩后头像仍超过 128 KiB，请换一张图片")
}

export async function processAvatarFile(
  file: File,
): Promise<{ dataUrl: string; contentType: AllowedAvatarMimeType; byteLength: number }> {
  const validation = validateAvatarFile(file)
  if (!validation.valid) {
    throw new Error(validation.error || "仅支持 PNG、JPG 或 WebP 图片")
  }

  if (typeof document === "undefined" || typeof URL === "undefined") {
    throw new Error("当前环境不支持图片裁剪")
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error("无法读取该图片，请换一张重试"))
      element.src = objectUrl
    })

    const naturalWidth = img.naturalWidth || img.width
    const naturalHeight = img.naturalHeight || img.height
    if (naturalWidth <= 0 || naturalHeight <= 0) {
      throw new Error("图片尺寸无效，请换一张重试")
    }

    const canvas = document.createElement("canvas")
    canvas.width = PROFILE_AVATAR_TARGET_SIZE
    canvas.height = PROFILE_AVATAR_TARGET_SIZE
    const ctx = canvas.getContext("2d")
    if (!ctx) {
      throw new Error("浏览器画布不可用，无法处理头像")
    }

    const { sx, sy, size } = computeCenterSquareCrop(naturalWidth, naturalHeight)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"
    ctx.clearRect(0, 0, PROFILE_AVATAR_TARGET_SIZE, PROFILE_AVATAR_TARGET_SIZE)
    ctx.drawImage(
      img,
      sx,
      sy,
      size,
      size,
      0,
      0,
      PROFILE_AVATAR_TARGET_SIZE,
      PROFILE_AVATAR_TARGET_SIZE,
    )

    return compressAvatarCanvasToDataUrl(canvas, PROFILE_AVATAR_MAX_CLIENT_BYTES)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export function normalizeProfileAvatarResponse(raw: unknown): {
  hasAvatar: boolean
  contentType: AllowedAvatarMimeType | null
  updatedAt: string | null
  dataUrl: string | null
} {
  if (!raw || typeof raw !== "object") {
    return { hasAvatar: false, contentType: null, updatedAt: null, dataUrl: null }
  }
  const record = raw as Record<string, unknown>
  const hasAvatar = record.hasAvatar === true
  const rawDataUrl = typeof record.dataUrl === "string" ? record.dataUrl.trim() : null
  const updatedAt = typeof record.updatedAt === "string" && record.updatedAt.trim() ? record.updatedAt.trim() : null

  if (!hasAvatar || !rawDataUrl) {
    return { hasAvatar: false, contentType: null, updatedAt, dataUrl: null }
  }

  const checked = validateAvatarDataUrl(rawDataUrl, PROFILE_AVATAR_MAX_SERVER_BYTES)
  if (!checked.valid || !checked.mimeType) {
    return { hasAvatar: false, contentType: null, updatedAt: null, dataUrl: null }
  }

  const contentType = isAllowedAvatarMimeType(typeof record.contentType === "string" ? record.contentType : null)
    ? (record.contentType as string).trim().toLowerCase() as AllowedAvatarMimeType
    : checked.mimeType

  return {
    hasAvatar: true,
    contentType,
    updatedAt,
    dataUrl: rawDataUrl,
  }
}

function resolveStorage(storage?: ProfileAvatarStorageLike | null): ProfileAvatarStorageLike | null {
  if (storage !== undefined) {
    return storage ?? null
  }
  if (typeof window === "undefined") {
    return null
  }
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function readLocalAvatarCache(storage?: ProfileAvatarStorageLike | null): string | null {
  const store = resolveStorage(storage)
  if (!store) return null
  try {
    const raw = store.getItem(PROFILE_AVATAR_STORAGE_KEY)
    if (!raw) return null
    const checked = validateAvatarDataUrl(raw, PROFILE_AVATAR_MAX_SERVER_BYTES)
    return checked.valid ? raw.trim() : null
  } catch {
    return null
  }
}

export function writeLocalAvatarCache(
  dataUrl: string | null,
  storage?: ProfileAvatarStorageLike | null,
): void {
  const store = resolveStorage(storage)
  if (!store) return
  try {
    if (!dataUrl) {
      store.removeItem(PROFILE_AVATAR_STORAGE_KEY)
      return
    }
    const checked = validateAvatarDataUrl(dataUrl, PROFILE_AVATAR_MAX_SERVER_BYTES)
    if (checked.valid) {
      store.setItem(PROFILE_AVATAR_STORAGE_KEY, dataUrl.trim())
    }
  } catch {
    /* Ignore quota / private-browsing storage errors. */
  }
}

export function broadcastProfileAvatarChange(dataUrl: string | null): void {
  if (typeof window === "undefined") return
  try {
    window.dispatchEvent(
      new CustomEvent<{ dataUrl: string | null }>(PROFILE_AVATAR_CHANGED_EVENT, {
        detail: { dataUrl },
      }),
    )
  } catch {
    /* Ignore dispatch errors. */
  }

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(PROFILE_AVATAR_CHANNEL_NAME)
      channel.postMessage({ type: "avatar_changed", dataUrl })
      channel.close()
    } catch {
      /* Ignore BroadcastChannel errors. */
    }
  }
}

export function subscribeProfileAvatarChanges(
  listener: (dataUrl: string | null) => void,
): () => void {
  if (typeof window === "undefined") {
    return () => {}
  }

  const onCustomEvent = (event: Event) => {
    const detail = (event as CustomEvent<{ dataUrl?: string | null }>).detail
    const raw = detail?.dataUrl ?? null
    if (!raw) {
      listener(null)
      return
    }
    const checked = validateAvatarDataUrl(raw, PROFILE_AVATAR_MAX_SERVER_BYTES)
    listener(checked.valid ? raw.trim() : null)
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== PROFILE_AVATAR_STORAGE_KEY) return
    if (!event.newValue) {
      listener(null)
      return
    }
    const checked = validateAvatarDataUrl(event.newValue, PROFILE_AVATAR_MAX_SERVER_BYTES)
    listener(checked.valid ? event.newValue.trim() : null)
  }

  window.addEventListener(PROFILE_AVATAR_CHANGED_EVENT, onCustomEvent)
  window.addEventListener("storage", onStorage)

  let channel: BroadcastChannel | null = null
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(PROFILE_AVATAR_CHANNEL_NAME)
      channel.onmessage = (event: MessageEvent<{ type?: string; dataUrl?: string | null }>) => {
        if (event.data?.type !== "avatar_changed") return
        const raw = event.data.dataUrl ?? null
        if (!raw) {
          listener(null)
          return
        }
        const checked = validateAvatarDataUrl(raw, PROFILE_AVATAR_MAX_SERVER_BYTES)
        listener(checked.valid ? raw.trim() : null)
      }
    } catch {
      channel = null
    }
  }

  return () => {
    window.removeEventListener(PROFILE_AVATAR_CHANGED_EVENT, onCustomEvent)
    window.removeEventListener("storage", onStorage)
    if (channel) {
      try {
        channel.close()
      } catch {
        /* Ignore close errors. */
      }
    }
  }
}

function isEndpointUnavailableError(error: unknown): boolean {
  return error instanceof PersonaApiError && (error.status === 404 || error.status === 405 || error.status === 501)
}

function isNetworkOrOfflineError(error: unknown): boolean {
  return !(error instanceof PersonaApiError)
}

export async function fetchProfileAvatar(options?: {
  fetcher?: <T>(path: string) => Promise<T>
  storage?: ProfileAvatarStorageLike | null
}): Promise<ProfileAvatarState> {
  const fetcher = options?.fetcher ?? (<T>(path: string) => getPersonaJson<T>(path))
  try {
    const raw = await fetcher<unknown>("/api/profile/avatar")
    const normalized = normalizeProfileAvatarResponse(raw)
    if (normalized.hasAvatar && normalized.dataUrl) {
      writeLocalAvatarCache(normalized.dataUrl, options?.storage)
      return {
        ...normalized,
        source: "server",
        degraded: false,
      }
    }
    writeLocalAvatarCache(null, options?.storage)
    return {
      hasAvatar: false,
      contentType: null,
      updatedAt: normalized.updatedAt,
      dataUrl: null,
      source: "default",
      degraded: false,
    }
  } catch {
    const cached = readLocalAvatarCache(options?.storage)
    const checked = cached ? validateAvatarDataUrl(cached, PROFILE_AVATAR_MAX_SERVER_BYTES) : null
    return {
      hasAvatar: Boolean(cached),
      contentType: checked?.mimeType ?? null,
      updatedAt: null,
      dataUrl: cached,
      source: cached ? "local" : "default",
      degraded: true,
    }
  }
}

export async function uploadProfileAvatar(
  dataUrl: string,
  options?: {
    putter?: <T>(path: string, body: unknown) => Promise<T>
    storage?: ProfileAvatarStorageLike | null
    skipBroadcast?: boolean
  },
): Promise<ProfileAvatarState> {
  const checked = validateAvatarDataUrl(dataUrl, PROFILE_AVATAR_MAX_CLIENT_BYTES - 1)
  if (!checked.valid || !checked.mimeType) {
    throw new Error(checked.error || "头像格式或大小不符合要求")
  }

  const cleanDataUrl = dataUrl.trim()
  const putter = options?.putter ?? (<T>(path: string, body: unknown) => putPersonaJson<T>(path, body))

  try {
    const raw = await putter<unknown>("/api/profile/avatar", { dataUrl: cleanDataUrl })
    const normalized = normalizeProfileAvatarResponse(raw)
    const finalDataUrl = normalized.hasAvatar && normalized.dataUrl ? normalized.dataUrl : cleanDataUrl
    const finalContentType = normalized.contentType ?? checked.mimeType
    writeLocalAvatarCache(finalDataUrl, options?.storage)
    if (!options?.skipBroadcast) {
      broadcastProfileAvatarChange(finalDataUrl)
    }
    return {
      hasAvatar: true,
      contentType: finalContentType,
      updatedAt: normalized.updatedAt ?? new Date().toISOString(),
      dataUrl: finalDataUrl,
      source: "server",
      degraded: false,
    }
  } catch (error) {
    if (isEndpointUnavailableError(error)) {
      writeLocalAvatarCache(cleanDataUrl, options?.storage)
      if (!options?.skipBroadcast) {
        broadcastProfileAvatarChange(cleanDataUrl)
      }
      return {
        hasAvatar: true,
        contentType: checked.mimeType,
        updatedAt: new Date().toISOString(),
        dataUrl: cleanDataUrl,
        source: "local",
        degraded: true,
      }
    }
    if (error instanceof PersonaApiError) {
      if (error.status === 413) {
        throw new Error("头像超过服务器大小限制")
      }
      if (error.status === 400 || error.status === 415) {
        throw new Error("头像格式不受支持")
      }
    }
    throw new Error("上传头像失败，请稍后重试")
  }
}

export async function resetProfileAvatar(options?: {
  deleter?: <T>(path: string) => Promise<T>
  storage?: ProfileAvatarStorageLike | null
  skipBroadcast?: boolean
}): Promise<ProfileAvatarState> {
  const deleter = options?.deleter ?? (<T>(path: string) => deletePersonaJson<T>(path))

  try {
    await deleter<unknown>("/api/profile/avatar")
    writeLocalAvatarCache(null, options?.storage)
    if (!options?.skipBroadcast) {
      broadcastProfileAvatarChange(null)
    }
    return {
      hasAvatar: false,
      contentType: null,
      updatedAt: null,
      dataUrl: null,
      source: "default",
      degraded: false,
    }
  } catch (error) {
    if (isEndpointUnavailableError(error) || isNetworkOrOfflineError(error)) {
      writeLocalAvatarCache(null, options?.storage)
      if (!options?.skipBroadcast) {
        broadcastProfileAvatarChange(null)
      }
      return {
        hasAvatar: false,
        contentType: null,
        updatedAt: null,
        dataUrl: null,
        source: "default",
        degraded: true,
      }
    }
    throw new Error("恢复默认头像失败，请稍后重试")
  }
}
