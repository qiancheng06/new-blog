import {
  desktopApiRequest,
  isDesktopBundle,
  type DesktopApiRequestInput,
} from "../desktop/desktopBridge"

export const PERSONA_API_BASE =
  process.env.NEXT_PUBLIC_PERSONA_API_BASE?.replace(/\/$/, "") || "http://127.0.0.1:3001"

export class PersonaApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message)
  }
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

/**
 * Pure mapping from Workspace Web API routes (`/api/...`, `/health`, `/ready`)
 * to authenticated Mobile API v1 routes (`/api/mobile/v1/...`) invoked via Rust Tauri IPC.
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

  // /health & /ready -> /api/mobile/v1/health
  if (rawPathname === "/health" || rawPathname === "/ready") {
    return {
      method: upperMethod,
      path: "/api/mobile/v1/health",
      ...(query ? { query } : {}),
      ...(parsedBody !== undefined ? { body: parsedBody } : {}),
    }
  }

  // POST /api/todos/:id/state -> PATCH /api/mobile/v1/todos/:id { status, reason }
  const todoStateMatch = /^\/api\/todos\/([^/]+)\/state$/.exec(rawPathname)
  if (todoStateMatch && (upperMethod === "POST" || upperMethod === "PATCH")) {
    const obj = isPlainObject(parsedBody) ? parsedBody : {}
    const nextBody: Record<string, unknown> = {}
    if ("status" in obj) nextBody.status = obj.status
    if ("reason" in obj) nextBody.reason = obj.reason
    return {
      method: "PATCH",
      path: `/api/mobile/v1/todos/${todoStateMatch[1]}`,
      ...(query ? { query } : {}),
      body: nextBody,
    }
  }

  // POST|PATCH /api/todos/:id/project -> PATCH /api/mobile/v1/todos/:id { projectId, reason }
  const todoProjectMatch = /^\/api\/todos\/([^/]+)\/project$/.exec(rawPathname)
  if (todoProjectMatch && (upperMethod === "POST" || upperMethod === "PATCH")) {
    const obj = isPlainObject(parsedBody) ? parsedBody : {}
    const nextBody: Record<string, unknown> = {}
    if ("projectId" in obj) nextBody.projectId = obj.projectId
    if ("reason" in obj) nextBody.reason = obj.reason
    return {
      method: "PATCH",
      path: `/api/mobile/v1/todos/${todoProjectMatch[1]}`,
      ...(query ? { query } : {}),
      body: nextBody,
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
    try {
      const error = await response.json() as { error?: unknown }
      if (typeof error.error === "string") detail = error.error
    } catch {
      // Keep the transport-level error when the response is not JSON.
    }
    throw new PersonaApiError(detail || `Persona API request failed: ${path}`, response.status)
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
    if (response.bodyText) {
      try {
        const parsed = JSON.parse(response.bodyText) as { error?: unknown }
        if (typeof parsed.error === "string") {
          detail = parsed.error
        }
      } catch {
        // Keep transport-level message when body is non-JSON.
      }
    }
    throw new PersonaApiError(
      detail || (response.status === 401 ? "设备授权已失效，请重新配对" : `Persona API request failed: ${path}`),
      response.status,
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}
