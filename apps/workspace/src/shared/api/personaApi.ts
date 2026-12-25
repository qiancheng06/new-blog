import {
  desktopApiRequest,
  isDesktopBundle,
  type DesktopApiRequestInput,
} from "../desktop/desktopBridge"

export const PERSONA_API_BASE =
  process.env.NEXT_PUBLIC_PERSONA_API_BASE?.replace(/\/$/, "") || "http://127.0.0.1:3001"

export class PersonaApiError extends Error {
  public readonly code?: string

  constructor(
    message: string,
    public readonly status?: number,
    public readonly payload?: unknown,
    code?: string,
  ) {
    super(message)
    this.code = code ?? extractPersonaErrorCode(payload)
  }
}

export function extractPersonaErrorCode(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return undefined
  const row = payload as Record<string, unknown>
  if (typeof row.code === "string" && row.code.trim()) return row.code.trim()
  if (typeof row.error === "string" && row.error.trim()) return row.error.trim()
  return undefined
}

export interface MappedDesktopMobileRequest {
  method: string
  path: string
  query?: Record<string, string>
  body?: unknown
}

export function personaUrl(path: string): string {
  return `${PERSONA_API_BASE}${path.startsWith("/") ? path : `/${path}`}`
}

const WEB_ONLY_DESKTOP_API_PREFIXES = [
  "/api/background-jobs",
  "/api/analysis-jobs",
  "/api/conversation-jobs",
  "/api/system/queues",
  "/api/integrations/maimemo",
  "/api/mobile/devices",
  "/api/mobile/pairing-code",
  "/api/blog",
  "/api/persona/runtime",
] as const

/**
 * Returns true for workspace admin/local routes that remain Web-only and are intentionally
 * omitted from Mobile API v1 (returning 404 for device tokens).
 */
export function isWebOnlyDesktopApiPath(path: string): boolean {
  const raw = path.startsWith("/") ? path : `/${path}`
  const cleanPath = raw.split(/[?#]/, 1)[0] ?? ""
  return WEB_ONLY_DESKTOP_API_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
  )
}

/**
 * Pure 1:1 mapping from Workspace Web API routes (`/api/...`, `/health`, `/ready`)
 * to authenticated Mobile API v1 routes (`/api/mobile/v1/...`) invoked via Rust Tauri IPC.
 * Preserves HTTP method and request payload verbatim for all `/api/...` routes.
 */
export function mapWorkspacePathToDesktopMobilePath(
  method: string,
  path: string,
  body?: unknown,
): MappedDesktopMobileRequest {
  const upperMethod = (method || "GET").toUpperCase()
  const raw = path.startsWith("/") ? path : `/${path}`
  const hashIndex = raw.indexOf("#")
  const withoutHash = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw
  const queryIndex = withoutHash.indexOf("?")
  const rawPathname = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash
  const rawQuery = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : ""

  const query = parseQueryRecord(rawQuery)
  const parsedBody = normalizeBodyValue(body)

  // /health & /ready -> /api/mobile/v1/health ({ ok: true, timeZone, serverVersion })
  if (rawPathname === "/health" || rawPathname === "/ready") {
    return {
      method: upperMethod,
      path: "/api/mobile/v1/health",
      ...(query ? { query } : {}),
      ...(parsedBody !== undefined ? { body: parsedBody } : {}),
    }
  }

  // Already a /api/mobile/v1/... path -> avoid double prefixing
  let mappedPath: string
  if (rawPathname.startsWith("/api/mobile/v1/")) {
    mappedPath = rawPathname
  } else if (rawPathname === "/api" || rawPathname === "/api/") {
    mappedPath = "/api/mobile/v1/"
  } else if (rawPathname.startsWith("/api/")) {
    mappedPath = `/api/mobile/v1/${rawPathname.slice("/api/".length)}`
  } else {
    mappedPath = `/api/mobile/v1${rawPathname}`
  }

  return {
    method: upperMethod,
    path: mappedPath,
    ...(query ? { query } : {}),
    ...(parsedBody !== undefined ? { body: parsedBody } : {}),
  }
}

export async function getPersonaJson<T>(path: string, init?: RequestInit): Promise<T> {
  return requestPersonaJson<T>(path, {
    ...init,
    cache: init?.cache ?? "no-store",
    headers: {
      Accept: "application/json",
      ...init?.headers,
    },
  })
}

export async function postPersonaJson<T>(path: string, body: unknown, init?: RequestInit): Promise<T> {
  return sendPersonaJson<T>("POST", path, body, init)
}

export async function putPersonaJson<T>(path: string, body: unknown, init?: RequestInit): Promise<T> {
  return sendPersonaJson<T>("PUT", path, body, init)
}

export async function patchPersonaJson<T>(path: string, body: unknown, init?: RequestInit): Promise<T> {
  return sendPersonaJson<T>("PATCH", path, body, init)
}

export async function deletePersonaJson<T>(path: string, body?: unknown, init?: RequestInit): Promise<T> {
  if (body === undefined) {
    return requestPersonaJson<T>(path, {
      ...init,
      method: "DELETE",
      headers: {
        Accept: "application/json",
        ...init?.headers,
      },
    })
  }
  return sendPersonaJson<T>("DELETE", path, body, init)
}

async function sendPersonaJson<T>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body: unknown,
  init?: RequestInit,
): Promise<T> {
  return requestPersonaJson<T>(
    path,
    {
      ...init,
      method,
      body: JSON.stringify(body),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...init?.headers,
      },
    },
    body,
  )
}

async function requestPersonaJson<T>(
  path: string,
  init: RequestInit,
  rawBody?: unknown,
): Promise<T> {
  if (isDesktopBundle()) {
    return requestDesktopPersonaJson<T>(path, init, rawBody)
  }

  const response = await fetch(personaUrl(path), {
    ...init,
  })

  if (!response.ok) {
    let detail = ""
    let errorPayload: unknown = undefined
    let errorCode: string | undefined = undefined
    try {
      const error = await response.json() as { error?: unknown; message?: unknown; code?: unknown }
      errorPayload = error
      errorCode = extractPersonaErrorCode(error)
      if (typeof error.error === "string" && error.error.trim()) {
        detail = error.error.trim()
      } else if (typeof error.message === "string" && error.message.trim()) {
        detail = error.message.trim()
      } else if (typeof error.code === "string" && error.code.trim()) {
        detail = error.code.trim()
      }
    } catch {
      // Keep the transport-level error when the response is not JSON.
    }
    throw new PersonaApiError(
      detail || `Persona API request failed: ${path}`,
      response.status,
      errorPayload,
      errorCode,
    )
  }
  return (await response.json()) as T
}

async function requestDesktopPersonaJson<T>(
  path: string,
  init: RequestInit,
  rawBody?: unknown,
): Promise<T> {
  const method = (init.method || "GET").toUpperCase()
  const mapped = mapWorkspacePathToDesktopMobilePath(
    method,
    path,
    rawBody !== undefined ? rawBody : init.body,
  )
  const headers = extractHeadersRecord(init.headers)
  const requestPayload: DesktopApiRequestInput = {
    method: mapped.method,
    path: mapped.path,
    ...(mapped.query ? { query: mapped.query } : {}),
    ...(headers ? { headers } : {}),
    ...(mapped.body !== undefined ? { body: mapped.body } : {}),
  }

  let response = await desktopApiRequest(requestPayload)
  if (!response) {
    throw new PersonaApiError("桌面端代理通道暂不可用", 503)
  }

  // Compatibility fallback when probing /health or /ready against a server exposing /api/mobile/v1/bootstrap.
  const isHealthProbe = path === "/health" || path === "/ready"
  if (isHealthProbe && response.status === 404) {
    const bootstrapResponse = await desktopApiRequest({
      method: "GET",
      path: "/api/mobile/v1/bootstrap",
      ...(headers ? { headers } : {}),
    })
    if (bootstrapResponse && bootstrapResponse.status >= 200 && bootstrapResponse.status < 300) {
      return {
        status: path === "/ready" ? "ready" : "ok",
        ready: true,
      } as T
    }
    if (bootstrapResponse) {
      response = bootstrapResponse
    }
  }

  if (response.status < 200 || response.status >= 300) {
    let detail = ""
    let errorPayload: unknown = undefined
    let errorCode: string | undefined = undefined
    if (response.bodyText) {
      try {
        const parsed = JSON.parse(response.bodyText) as { error?: unknown; message?: unknown; code?: unknown }
        errorPayload = parsed
        errorCode = extractPersonaErrorCode(parsed)
        if (typeof parsed.error === "string" && parsed.error.trim()) {
          detail = parsed.error.trim()
        } else if (typeof parsed.message === "string" && parsed.message.trim()) {
          detail = parsed.message.trim()
        } else if (typeof parsed.code === "string" && parsed.code.trim()) {
          detail = parsed.code.trim()
        }
      } catch {
        // Keep transport-level message when body is non-JSON.
      }
    }
    throw new PersonaApiError(
      detail || (response.status === 401 ? "设备授权已失效，请重新配对" : `Persona API request failed: ${path}`),
      response.status,
      errorPayload,
      errorCode,
    )
  }

  if (!response.bodyText.trim()) {
    return {} as T
  }
  return JSON.parse(response.bodyText) as T
}

function parseQueryRecord(rawQuery: string): Record<string, string> | undefined {
  if (!rawQuery) return undefined
  const params = new URLSearchParams(rawQuery)
  const out: Record<string, string> = {}
  params.forEach((value, key) => {
    out[key] = value
  })
  return Object.keys(out).length > 0 ? out : undefined
}

function normalizeBodyValue(body: unknown): unknown {
  if (body === undefined || body === null) return undefined
  if (typeof body === "string") {
    const trimmed = body.trim()
    if (!trimmed) return undefined
    try {
      return JSON.parse(trimmed) as unknown
    } catch {
      return body
    }
  }
  return body
}

function extractHeadersRecord(headers: HeadersInit | undefined): Record<string, string> | undefined {
  if (!headers) return undefined
  const out: Record<string, string> = {}
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      out[key] = value
    })
  } else if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      if (key && typeof value === "string") out[key] = value
    }
  } else {
    for (const [key, value] of Object.entries(headers)) {
      if (key && typeof value === "string") out[key] = value
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}
