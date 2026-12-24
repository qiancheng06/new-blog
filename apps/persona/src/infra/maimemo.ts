import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { z } from "zod"

async function credentials() {
  const token = process.env.MAIMEMO_API_TOKEN?.trim()
  if (token) return { source: "env" as const, token }
  try {
    const path = process.env.MAIMEMO_CONFIG_PATH?.trim() || join(homedir(), ".config", "memo-api.json")
    const { apiToken } = JSON.parse(await readFile(path, "utf8"))
    if (typeof apiToken === "string" && apiToken.trim()) return { source: "config_file" as const, token: apiToken.trim() }
  } catch {
    // Configuration is optional. Never surface paths, contents or parser diagnostics.
  }
}

const count = z.int().nonnegative()
const schema = z.object({ progress: z.object({ finished: count, total: count, study_time: count }) })
function parse(input: unknown) {
  const { progress: { finished, total, study_time: studyTimeMs } } = schema.parse(input)
  return {
    finished, total, remaining: Math.max(0, total - finished),
    completionPercent: total ? Math.min(100, Math.round(100 * finished / total)) : 0,
    studyTimeMs, studyMinutes: Math.round(studyTimeMs / 60000),
  }
}

const messages = {
  unauthorized: "墨墨授权失效，请检查服务端配置",
  rate_limited: "墨墨请求过于频繁，请稍后重试",
  error: "墨墨进度暂时不可用，请稍后重试",
}
type Failure = keyof typeof messages
type Result = {
  configured: boolean
  source: "env" | "config_file" | "none"
  status: "ok" | "unconfigured" | "stale" | Failure
  progress: ReturnType<typeof parse> | null
  fetchedAt: string | null
  cached: boolean
  stale: boolean
  errorMessage: string | null
}

function ttl() {
  const seconds = Number(process.env.MAIMEMO_CACHE_TTL_SECONDS)
  return Number.isFinite(seconds) && seconds > 0 ? Math.max(15, seconds) * 1000 : 90000
}

export class Maimemo {
  private result?: Result
  private identity?: string
  private day?: string
  private retryAt = 0
  private pending?: Promise<Result>

  constructor(private today: () => string, private timeoutMs = 8000) {}

  // Overview never reads files or starts an upstream request.
  cached(): Result | undefined {
    const r = this.result
    if (!r) return
    const previous = this.day !== this.today()
    if (r.fetchedAt && (previous || (r.status === "ok" && Date.now() - Date.parse(r.fetchedAt) >= ttl()))) {
      return {
        ...r, cached: true, stale: true, status: r.status === "ok" ? "stale" : r.status,
        errorMessage: previous ? "上次进度非今日数据。" + (r.errorMessage ?? "") : "进度已过期，请刷新",
      }
    }
    return { ...r, cached: true }
  }

  get(refresh: boolean) {
    return this.pending ??= this.load(refresh).finally(() => { this.pending = undefined })
  }

  private async load(refresh: boolean): Promise<Result> {
    const auth = await credentials()
    const base = (process.env.MAIMEMO_API_BASE_URL?.trim() || "https://open.maimemo.com/open/api/v1").replace(/\/+$/, "")
    const identity = auth && createHash("sha256").update(JSON.stringify([base, auth.token])).digest("hex")
    if (this.identity !== identity) {
      this.identity = identity
      this.result = undefined
      this.retryAt = 0
    }
    if (!auth) {
      return this.result = {
        configured: false, source: "none", status: "unconfigured", progress: null, fetchedAt: null,
        cached: false, stale: false, errorMessage: null,
      }
    }
    const { source, token } = auth
    const old = this.cached()
    if (old && (Date.now() < this.retryAt || (!refresh && old.status === "ok"))) return { ...old, source }

    const day = this.today()
    let failure: Failure = "error"
    try {
      const response = await fetch(base + "/study/get_study_progress", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: "{}", redirect: "error", signal: AbortSignal.timeout(this.timeoutMs),
      })
      if (response.ok) {
        const progress = parse(await response.json())
        this.day = day
        this.result = {
          configured: true, status: "ok", source, progress, fetchedAt: new Date().toISOString(),
          cached: false, stale: false, errorMessage: null,
        }
        return day === this.today() ? this.result : this.cached()!
      }
      failure = response.status === 401 ? "unauthorized" : response.status === 429 ? "rate_limited" : "error"
      await response.body?.cancel()
    } catch {
      // Discard upstream bodies, transport details and validation errors.
    } finally {
      this.retryAt = Date.now() + 15000
    }
    this.result = {
      configured: true, status: failure, source, progress: old?.progress ?? null, fetchedAt: old?.fetchedAt ?? null,
      cached: !!old?.progress, stale: !!old?.progress, errorMessage: messages[failure],
    }
    return this.result.progress ? this.cached()! : this.result
  }
}
