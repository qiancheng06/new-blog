import Database from "better-sqlite3"
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, "..")

const args = parseArgs(process.argv.slice(2))
const mode = args.mode || "local"
if (mode !== "local" && mode !== "nas") {
  console.error(`Unsupported --mode "${mode}". Use --mode local or --mode nas.`)
  process.exit(2)
}

const checks = mode === "nas" ? await runNasChecks(args) : await runLocalChecks(args)

if (args.json) {
  console.log(JSON.stringify({ mode, checks, summary: summarize(checks) }, null, 2))
} else {
  printHumanReport(mode, checks)
}

const summary = summarize(checks)
if (!args.noFail && summary.fail > 0) {
  process.exitCode = 1
}

async function runLocalChecks(options) {
  const results = []
  const envFile = resolve(repoRoot, options.envFile || ".env")
  const envExists = existsSync(envFile)
  const fileEnv = envExists ? parseEnvFile(readFileSync(envFile, "utf8")) : {}
  const env = { ...fileEnv, ...process.env }

  results.push(
    envExists
      ? ok("Env file", `${relativeLabel(envFile)} found`)
      : warn("Env file", ".env not found (ok for `npm.cmd run dev:mock`; copy `.env.example` for real DeepSeek/Hermes mode)"),
  )

  const provider = (env.LLM_PROVIDER || "deepseek").trim()
  const apiHost = (env.API_HOST || "127.0.0.1").trim()
  const apiPort = parsePort(env.API_PORT, 3001)
  const hermesEndpoint = (env.HERMES_API_ENDPOINT || "http://127.0.0.1:8642/v1/chat/completions").trim()

  results.push(...checkLlmConfig(env, provider, hermesEndpoint, false))

  const dataDir = resolve(repoRoot, (env.PERSONA_DATA_DIR || "data").trim() || "data")
  const dbPath = join(dataDir, "persona-os.db")
  const mockDbPath = join(repoRoot, "data", "mock", "persona-os.db")
  results.push(...checkSqlite(dbPath, {
    label: "SQLite (main)",
    missingStatus: "warn",
    missingHint: existsSync(mockDbPath)
      ? `main DB not initialized yet; mock DB exists (${formatBytes(statSync(mockDbPath).size)})`
      : "not created yet (created automatically on first Persona API start)",
  }))

  const probeHost = apiHost === "0.0.0.0" || apiHost === "::" ? "127.0.0.1" : apiHost
  const apiBase = `http://${probeHost}:${apiPort}`
  const apiProbe = await probePersonaApi(apiBase, provider)
  results.push(...apiProbe.checks)

  const wsCheck = await probeHttp("Workspace (:5173)", "http://127.0.0.1:5173/api/persona/runtime", {
    failWhenDown: true,
    downHint: "not listening -> start with `npm.cmd run dev:mock` (mock) or `npm.cmd run dev` (real backend)",
    describeOk: async (res) => {
      const body = await res.json().catch(() => null)
      if (body && typeof body === "object") {
        return `listening on :5173 (mockDemo=${Boolean(body.mockDemo)})`
      }
      return `listening on :5173 (HTTP ${res.status})`
    },
  })
  results.push(wsCheck)

  const hermesHealthUrl = deriveHealthUrl(hermesEndpoint, "http://127.0.0.1:8642/health")
  const hermesKey = (env.HERMES_API_KEY || "").trim()
  const hermesHeaders = hermesKey ? { Authorization: `Bearer ${hermesKey}` } : undefined
  if (provider === "hermes") {
    results.push(
      await probeHttp("Hermes API (:8642)", hermesHealthUrl, {
        failWhenDown: true,
        headers: hermesHeaders,
        downHint: "not reachable -> start `hermes -p persona gateway` or switch LLM_PROVIDER=deepseek",
      }),
    )
  } else {
    results.push(
      await probeHttp("Hermes API (:8642)", hermesHealthUrl, {
        failWhenDown: false,
        headers: hermesHeaders,
        nonOkStatus: "info",
        downStatus: "info",
        downHint: `not running (optional; current LLM_PROVIDER=${provider})`,
      }),
    )
  }

  results.push(
    await probeHttp("Blog (:5175, frozen)", "http://127.0.0.1:5175/", {
      failWhenDown: false,
      downStatus: "info",
      downHint: "not running (frozen surface; start only when needed via `npm.cmd run dev:blog`)",
    }),
  )
  results.push(
    await probeHttp("VitePress (:5174, frozen)", "http://127.0.0.1:5174/", {
      failWhenDown: false,
      downStatus: "info",
      downHint: "not running (frozen Obsidian browser; start only when needed via `npm.cmd run dev:content`)",
    }),
  )
  const videoNotesUrl = (env.NEXT_PUBLIC_VIDEO_NOTES_URL || "http://127.0.0.1:43827").trim()
  results.push(
    await probeHttp("Video Notes (:43827, external)", videoNotesUrl, {
      failWhenDown: false,
      downStatus: "info",
      downHint: `not reachable at ${safeOrigin(videoNotesUrl)} (external standalone Docker service)`,
    }),
  )

  return results
}

async function runNasChecks(options) {
  const results = []
  const candidates = options.envFile
    ? [resolve(repoRoot, options.envFile)]
    : [
        resolve(repoRoot, "deploy/nas/.env"),
        "/opt/persona/deploy/nas/.env",
      ]
  const envFile = candidates.find((candidate) => existsSync(candidate))
  if (!envFile) {
    results.push(
      fail(
        "NAS env file",
        `not found (checked: ${candidates.map(relativeLabel).join(", ")}) -> copy deploy/nas/.env.example to deploy/nas/.env`,
      ),
    )
    return results
  }

  const fileEnv = parseEnvFile(readFileSync(envFile, "utf8"))
  const env = { ...fileEnv, ...process.env }
  results.push(ok("NAS env file", `${relativeLabel(envFile)} loaded`))

  const provider = (env.LLM_PROVIDER || "deepseek").trim()
  const hermesEndpoint = (env.HERMES_API_ENDPOINT || "http://hermes-agent:8642/v1/chat/completions").trim()
  results.push(...checkLlmConfig(env, provider, hermesEndpoint, true))

  const allowedOrigins = (env.PERSONA_ALLOWED_ORIGINS || "").trim()
  results.push(
    allowedOrigins && allowedOrigins.startsWith("https://") && !allowedOrigins.includes("*")
      ? ok("PERSONA_ALLOWED_ORIGINS", allowedOrigins)
      : warn("PERSONA_ALLOWED_ORIGINS", allowedOrigins || "empty; set exact Cloudflare Access HTTPS origin"),
  )

  const composeArgs = buildComposeArgs(envFile, options.project || env.PERSONA_COMPOSE_PROJECT || "persona-nas", provider === "hermes")
  const configRes = runDockerCompose([...composeArgs, "config", "--quiet"])
  if (configRes.missingDocker) {
    results.push(fail("Docker CLI", "docker command not found in PATH"))
  } else if (configRes.status !== 0) {
    results.push(fail("Compose config", firstLine(configRes.stderr) || `docker compose config exited ${configRes.status}`))
  } else {
    results.push(ok("Compose config", provider === "hermes" ? "valid (with --profile hermes)" : "valid (existing-tunnel mode)"))
  }

  if (!configRes.missingDocker) {
    const psRes = runDockerCompose([...composeArgs, "ps", "--format", "json"])
    if (psRes.status !== 0) {
      results.push(fail("Docker daemon / Compose ps", firstLine(psRes.stderr) || "cannot query containers (is Docker running?)"))
    } else {
      const containers = parseComposePsJson(psRes.stdout)
      const requiredServices = ["persona-api", "workspace", "gateway"]
      if (provider === "hermes") requiredServices.push("hermes-agent")
      for (const service of requiredServices) {
        const entry = containers.find((item) => item.Service === service)
        if (!entry) {
          results.push(fail(`Container ${service}`, "not running -> start with docker compose up -d"))
        } else {
          const state = String(entry.State || "unknown")
          const health = String(entry.Health || "")
          if (state === "running" && (!health || health === "healthy")) {
            results.push(ok(`Container ${service}`, `${state}${health ? ` (${health})` : ""}`))
          } else {
            results.push(fail(`Container ${service}`, `${state}${health ? ` (${health})` : ""} -> inspect docker compose logs ${service}`))
          }
        }
      }
      const cloudflared = containers.find((item) => item.Service === "cloudflared")
      if (cloudflared && cloudflared.State === "running") {
        results.push(warn("Container cloudflared", "running in VM; verify it does not duplicate the existing iKuai Tunnel hostname"))
      } else {
        results.push(info("Tunnel boundary", "VM cloudflared stopped (existing iKuai Tunnel mode expected)"))
      }
    }
  }

  const bindIp = (env.PERSONA_GATEWAY_BIND_IP || "").trim()
  const gatewayHost = !bindIp || bindIp === "0.0.0.0" ? "127.0.0.1" : bindIp
  const gatewayPort = parsePort(env.PERSONA_GATEWAY_PORT, 8080)
  results.push(
    await probeHttp(`Gateway (:${gatewayPort}/healthz)`, `http://${gatewayHost}:${gatewayPort}/healthz`, {
      failWhenDown: true,
      downHint: `not reachable at http://${gatewayHost}:${gatewayPort}/healthz -> check gateway container & PERSONA_GATEWAY_BIND_IP`,
    }),
  )
  results.push(
    await probeHttp(`Gateway API proxy (:${gatewayPort}/persona-api/health)`, `http://${gatewayHost}:${gatewayPort}/persona-api/health`, {
      failWhenDown: true,
      downHint: "gateway cannot reach persona-api:3001 -> check Caddyfile and persona-api health",
    }),
  )

  const dataDirRaw = (env.PERSONA_DATA_DIR || "").trim()
  if (dataDirRaw) {
    const resolvedDataDir = dataDirRaw.startsWith(".") ? resolve(dirname(envFile), dataDirRaw) : dataDirRaw
    if (existsSync(resolvedDataDir)) {
      results.push(...checkSqlite(join(resolvedDataDir, "persona-os.db"), {
        label: "SQLite (NAS data dir)",
        missingStatus: "fail",
        missingHint: `persona-os.db missing under ${resolvedDataDir}`,
      }))
    } else {
      results.push(info("SQLite (NAS data dir)", `${dataDirRaw} not mounted on this host (run on target VM to inspect file)`))
    }
  }

  const backupDirRaw = (env.PERSONA_BACKUP_DIR || "").trim()
  if (backupDirRaw) {
    const resolvedBackupDir = backupDirRaw.startsWith(".") ? resolve(dirname(envFile), backupDirRaw) : backupDirRaw
    if (existsSync(resolvedBackupDir)) {
      const backups = readdirSync(resolvedBackupDir)
        .filter((name) => /^persona-.*\.sqlite$/.test(name))
        .map((name) => ({ name, stat: statSync(join(resolvedBackupDir, name)) }))
        .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)
      if (backups.length === 0) {
        results.push(warn("SQLite backups", `0 backup files found in ${resolvedBackupDir}`))
      } else {
        const latest = backups[0]
        const ageHours = ((Date.now() - latest.stat.mtimeMs) / 3_600_000).toFixed(1)
        results.push(ok("SQLite backups", `${backups.length} file(s); latest ${latest.name} (${formatBytes(latest.stat.size)}, ${ageHours}h ago)`))
      }
    } else {
      results.push(info("SQLite backups", `${backupDirRaw} not mounted on this host`))
    }
  }

  return results
}

function checkLlmConfig(env, provider, hermesEndpoint, isNas) {
  const results = []
  const supported = ["deepseek", "hermes", "mock"]
  if (!supported.includes(provider)) {
    results.push(fail("LLM_PROVIDER", `unsupported value "${provider}" (expected deepseek | hermes | mock)`))
    return results
  }
  if (isNas && provider === "mock") {
    results.push(fail("LLM_PROVIDER", "mock is not allowed for NAS production deployment; use deepseek or hermes"))
    return results
  }
  results.push(ok("LLM_PROVIDER", provider))

  if (provider === "deepseek") {
    const key = (env.OPENAI_API_KEY || "").trim()
    if (isPlaceholderOrEmpty(key)) {
      results.push(
        isNas
          ? fail("OPENAI_API_KEY", "empty or placeholder -> set real DeepSeek bearer token in NAS env")
          : warn("OPENAI_API_KEY", "empty or placeholder -> ok for `dev:mock`; set real key in `.env` for `dev:backend`"),
      )
    } else {
      results.push(ok("OPENAI_API_KEY", `configured (${key.length} chars, redacted)`))
    }
  } else if (provider === "hermes") {
    const key = (env.HERMES_API_KEY || "").trim()
    const validKey = /^[\x21-\x7E]{16,}$/.test(key) && !isPlaceholderOrEmpty(key) && !/replace|placeholder|change-?me/i.test(key)
    results.push(
      validKey
        ? ok("HERMES_API_KEY", `configured (${key.length} chars, redacted)`)
        : fail("HERMES_API_KEY", "missing, too short (<16 chars), or placeholder -> generate with `openssl rand -hex 32`"),
    )
    results.push(ok("HERMES_API_ENDPOINT", safeOrigin(hermesEndpoint)))
  }

  const tgToken = (env.TELEGRAM_TOKEN || "").trim()
  const tgAllow = (env.TELEGRAM_ALLOWED_CHAT_IDS || "").trim()
  if (tgToken && !isPlaceholderOrEmpty(tgToken)) {
    results.push(
      tgAllow
        ? ok("Telegram", `enabled (${tgAllow.split(",").filter(Boolean).length} trusted chat ID(s))`)
        : fail("Telegram", "TELEGRAM_TOKEN set but TELEGRAM_ALLOWED_CHAT_IDS is empty (fail-closed)"),
    )
  } else {
    results.push(info("Telegram", "disabled (TELEGRAM_TOKEN empty)"))
  }

  return results
}

function checkSqlite(dbPath, options) {
  const results = []
  if (!existsSync(dbPath)) {
    results.push(options.missingStatus === "fail" ? fail(options.label, options.missingHint) : warn(options.label, options.missingHint))
    return results
  }

  const size = statSync(dbPath).size
  const walExists = existsSync(`${dbPath}-wal`)
  let db
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true })
    const quickCheck = db.pragma("quick_check", { simple: true })
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((row) => row.name)
    const coreTables = ["events", "profile", "topics", "calendar_events", "todos", "projects"]
    const missingCore = coreTables.filter((name) => !tables.includes(name))
    if (quickCheck !== "ok") {
      results.push(fail(options.label, `quick_check failed: ${String(quickCheck)}`))
    } else if (missingCore.length > 0) {
      results.push(warn(options.label, `${formatBytes(size)}, missing core tables: ${missingCore.join(", ")}`))
    } else {
      const eventCount = db.prepare("SELECT COUNT(*) AS count FROM events").get()?.count ?? 0
      results.push(
        ok(
          options.label,
          `${formatBytes(size)}, quick_check=ok, ${tables.length} tables, ${eventCount} event(s)${walExists ? ", WAL active" : ""}`,
        ),
      )
    }
  } catch (error) {
    results.push(fail(options.label, `cannot read SQLite: ${error instanceof Error ? error.message : String(error)}`))
  } finally {
    db?.close()
  }
  return results
}

async function probePersonaApi(apiBase, configuredProvider) {
  const checks = []
  const health = await fetchJson(`${apiBase}/health`)
  if (!health.reachable) {
    checks.push(
      fail(
        "Persona API (:3001)",
        `not listening at ${apiBase} -> start with \`npm.cmd run dev:mock\` (mock) or \`npm.cmd run dev:backend\` (real)`,
      ),
    )
    return { checks }
  }

  const ready = await fetchJson(`${apiBase}/ready`)
  const status = await fetchJson(`${apiBase}/api/status`)
  if (status.reachable && status.status === 404) {
    checks.push(fail("Persona API (:3001)", "listening but /api/status returned 404 -> stale backend process on port 3001; stop and restart it"))
    return { checks }
  }

  const readyJson = ready.json && typeof ready.json === "object" ? ready.json : null
  const activeMode = readyJson?.components?.llm?.mode || readyJson?.llm?.mode || "unknown"
  const overallStatus = status.json?.status || readyJson?.status || (ready.ok ? "ready" : "not_ready")

  if (!ready.ok) {
    checks.push(fail("Persona API (:3001)", `running but /ready returned HTTP ${ready.status} (status=${overallStatus}, llm=${activeMode})`))
  } else {
    const mismatchNote = configuredProvider && activeMode !== "unknown" && activeMode !== configuredProvider
      ? ` (note: running mode=${activeMode}, env LLM_PROVIDER=${configuredProvider})`
      : ""
    checks.push(ok("Persona API (:3001)", `healthy & ready at ${apiBase} (status=${overallStatus}, llm=${activeMode})${mismatchNote}`))
  }

  return { checks }
}

async function probeHttp(name, url, options) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(1500),
      redirect: "manual",
      headers: options.headers,
    })
    if (response.ok || (response.status >= 300 && response.status < 400)) {
      const detail = options.describeOk ? await options.describeOk(response) : `reachable (HTTP ${response.status})`
      return ok(name, detail)
    }
    await response.body?.cancel().catch(() => {})
    const msg = `responded HTTP ${response.status} at ${safeOrigin(url)}`
    return options.nonOkStatus === "info" ? info(name, `${msg} (optional)`) : warn(name, msg)
  } catch {
    if (options.failWhenDown) return fail(name, options.downHint)
    return options.downStatus === "warn" ? warn(name, options.downHint) : info(name, options.downHint)
  }
}

async function fetchJson(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) })
    const json = await response.json().catch(() => null)
    return { reachable: true, ok: response.ok, status: response.status, json }
  } catch {
    return { reachable: false, ok: false, status: 0, json: null }
  }
}

function buildComposeArgs(envFile, projectName, includeHermes) {
  const args = [
    "compose",
    "--project-name",
    projectName,
    "--env-file",
    envFile,
    "-f",
    join(repoRoot, "deploy", "nas", "compose.yaml"),
    "-f",
    join(repoRoot, "deploy", "nas", "compose.existing-tunnel.yaml"),
  ]
  if (includeHermes) args.push("--profile", "hermes")
  return args
}

function runDockerCompose(composeArgs) {
  const res = spawnSync("docker", composeArgs, {
    cwd: repoRoot,
    encoding: "utf8",
    windowsHide: true,
    timeout: 15_000,
  })
  if (res.error && res.error.code === "ENOENT") {
    return { missingDocker: true, status: 1, stdout: "", stderr: "" }
  }
  return {
    missingDocker: false,
    status: res.status ?? 1,
    stdout: res.stdout || "",
    stderr: res.stderr || (res.error ? String(res.error) : ""),
  }
}

function parseComposePsJson(stdout) {
  const trimmed = stdout.trim()
  if (!trimmed) return []
  try {
    const parsed = JSON.parse(trimmed)
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line)
        } catch {
          return null
        }
      })
      .filter(Boolean)
  }
}

function parseEnvFile(content) {
  const result = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const idx = line.indexOf("=")
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    let value = line.slice(idx + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    result[key] = value
  }
  return result
}

function parseArgs(argv) {
  const parsed = { mode: "local", envFile: "", project: "", json: false, noFail: false }
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === "--mode" && argv[i + 1]) parsed.mode = argv[++i]
    else if (token === "--env-file" && argv[i + 1]) parsed.envFile = argv[++i]
    else if (token === "--project" && argv[i + 1]) parsed.project = argv[++i]
    else if (token === "--json") parsed.json = true
    else if (token === "--no-fail") parsed.noFail = true
  }
  return parsed
}

function isPlaceholderOrEmpty(value) {
  const normalized = value.trim().toLowerCase()
  return (
    !normalized ||
    normalized === "your_bot_token_here" ||
    normalized === "sk-your_key_here" ||
    normalized === "sk-your_deepseek_key_here" ||
    normalized === "your_key_here"
  )
}

function parsePort(value, fallback) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : fallback
}

function deriveHealthUrl(endpoint, fallback) {
  try {
    const url = new URL(endpoint)
    return `${url.origin}/health`
  } catch {
    return fallback
  }
}

function safeOrigin(value) {
  try {
    const url = new URL(value)
    return `${url.origin}${url.pathname === "/" ? "" : url.pathname}`
  } catch {
    return "[invalid-url]"
  }
}

function relativeLabel(targetPath) {
  return targetPath.startsWith(repoRoot) ? targetPath.slice(repoRoot.length + 1).replaceAll("\\", "/") : targetPath
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`
}

function firstLine(text) {
  return String(text || "").trim().split(/\r?\n/)[0] || ""
}

function ok(name, detail) {
  return { status: "ok", name, detail }
}
function warn(name, detail) {
  return { status: "warn", name, detail }
}
function fail(name, detail) {
  return { status: "fail", name, detail }
}
function info(name, detail) {
  return { status: "info", name, detail }
}

function summarize(items) {
  return items.reduce(
    (acc, item) => {
      acc[item.status] = (acc[item.status] || 0) + 1
      return acc
    },
    { ok: 0, warn: 0, fail: 0, info: 0 },
  )
}

function printHumanReport(currentMode, items) {
  console.log(`Persona Ops Health Check (mode=${currentMode})`)
  console.log("Secrets are redacted. Core failures return exit code 1.")
  console.log("")
  for (const item of items) {
    console.log(`[${item.status.toUpperCase().padEnd(4)}] ${item.name}: ${item.detail}`)
  }
  const s = summarize(items)
  console.log("")
  console.log(`Summary: ${s.ok} ok, ${s.warn} warn, ${s.fail} fail, ${s.info} info`)
}
