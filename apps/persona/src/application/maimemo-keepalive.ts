import { isAccessTokenExpiringSoon, refreshMaimemoOidc, settings } from "../domain/study/maimemo.js"
import { trackBackgroundTask } from "./background-tasks.js"

const DEFAULT_KEEPALIVE_INTERVAL_MS = 30 * 60 * 1000
const DEFAULT_ACCESS_REFRESH_THRESHOLD_MS = 35 * 60 * 1000
const REFRESH_TOKEN_EXPIRING_SOON_MS = 7 * 86_400_000

export interface MaimemoKeepaliveOptions {
  intervalMs?: number
  refreshThresholdMs?: number
}

export interface MaimemoKeepaliveController {
  stop: () => void
  runNow: () => Promise<boolean>
}

let activeController: MaimemoKeepaliveController | null = null

export function shouldProactivelyKeepalive(refreshThresholdMs = DEFAULT_ACCESS_REFRESH_THRESHOLD_MS): boolean {
  try {
    const current = settings()
    if (current.authMode !== "oidc_refresh" || current.decryptionError || !current.refreshToken) return false
    // Do not hammer the OIDC provider once a refresh token is known unauthorized.
    if (current.row.last_refresh_error === "unauthorized") return false
    if (!current.accessToken || isAccessTokenExpiringSoon(current.row.access_token_expires_at, refreshThresholdMs)) {
      return true
    }
    const refreshExpiresAt = current.row.refresh_token_expires_at
    if (refreshExpiresAt) {
      const ms = Date.parse(refreshExpiresAt)
      if (Number.isFinite(ms) && ms - Date.now() <= REFRESH_TOKEN_EXPIRING_SOON_MS) return true
    }
    return false
  } catch {
    return false
  }
}

export async function runMaimemoKeepaliveCheck(refreshThresholdMs = DEFAULT_ACCESS_REFRESH_THRESHOLD_MS): Promise<boolean> {
  if (!shouldProactivelyKeepalive(refreshThresholdMs)) return false
  try {
    const outcome = await refreshMaimemoOidc({ force: true, timeoutMs: 8000 })
    return outcome.ok
  } catch {
    return false
  }
}

export function startMaimemoKeepalive(options: MaimemoKeepaliveOptions = {}): MaimemoKeepaliveController {
  if (activeController) activeController.stop()
  const intervalMs = Math.max(1000, options.intervalMs ?? DEFAULT_KEEPALIVE_INTERVAL_MS)
  const refreshThresholdMs = Math.max(60_000, options.refreshThresholdMs ?? DEFAULT_ACCESS_REFRESH_THRESHOLD_MS)
  let timer: NodeJS.Timeout | null = null
  let stopped = false

  const clearTimer = () => {
    if (!timer) return
    clearTimeout(timer)
    timer = null
  }

  const runNow = (): Promise<boolean> => {
    if (stopped || !shouldProactivelyKeepalive(refreshThresholdMs)) return Promise.resolve(false)
    const task = runMaimemoKeepaliveCheck(refreshThresholdMs)
    trackBackgroundTask(task.then(() => undefined), "maimemo-oidc-keepalive")
    return task
  }

  const scheduleNext = () => {
    if (stopped) return
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      void runNow().finally(() => {
        if (!stopped) scheduleNext()
      })
    }, intervalMs)
  }

  const controller: MaimemoKeepaliveController = {
    stop: () => {
      if (stopped) return
      stopped = true
      clearTimer()
      if (activeController === controller) activeController = null
    },
    runNow,
  }

  activeController = controller
  scheduleNext()
  return controller
}

export function stopMaimemoKeepalive() {
  activeController?.stop()
  activeController = null
}
