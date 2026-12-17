import { execFile } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { hostname } from "node:os"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

const SCHEMA_VERSION = 1
const MAX_BOTS = 50
const MAX_ITEMS = 100
const MAX_TITLE_LENGTH = 160
const MAX_LABEL_LENGTH = 64
const MAX_PAYLOAD_BYTES = 60_000
const HARD_MAX_PAYLOAD_BYTES = 65_536
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const CLI_TIMEOUT_MS = 15_000
const CLI_MAX_BUFFER_BYTES = 10 * 1024 * 1024
const HTTP_TIMEOUT_MS = 10_000
const DEFAULT_CONCURRENCY = 4

const OPEN_STATUS_MAP = new Map([
  ["needs_you", "needs_you"],
  ["needs-you", "needs_you"],
  ["needs you", "needs_you"],
  ["in_progress", "in_progress"],
  ["in-progress", "in_progress"],
  ["in progress", "in_progress"],
  ["waiting", "waiting"],
  ["planned", "planned"],
])

const ACTIVE_WORKER_STATES = new Set([
  "working",
  "running",
  "active",
  "starting",
  "in_progress",
  "in-progress",
  "busy",
  "pending",
  "queued",
])

/**
 * Normalize an Orca item status to one of the four open statuses, or null for closed/unknown items.
 * @param {unknown} rawStatus
 * @returns {"needs_you" | "in_progress" | "waiting" | "planned" | null}
 */
export function normalizeItemStatus(rawStatus) {
  if (typeof rawStatus !== "string") return null
  const key = rawStatus.trim().toLowerCase()
  return OPEN_STATUS_MAP.get(key) ?? null
}

function formatValidIso(date) {
  if (!Number.isFinite(date.getTime())) return null
  const iso = date.toISOString()
  if (!ISO_DATETIME_RE.test(iso)) return null
  return { iso, ms: date.getTime() }
}

/**
 * Normalize epoch ms, epoch seconds, Date, or ISO string to an ISO8601 string and epoch ms.
 * @param {unknown} value
 * @returns {{ iso: string, ms: number }}
 */
export function normalizeTimestamp(value) {
  if (value instanceof Date) {
    return formatValidIso(value) ?? { iso: "", ms: 0 }
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    // Treat 10-digit numbers as epoch seconds; 13-digit numbers as epoch ms.
    const ms = value < 1e11 ? Math.trunc(value * 1000) : Math.trunc(value)
    return formatValidIso(new Date(ms)) ?? { iso: "", ms: 0 }
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (!trimmed) return { iso: "", ms: 0 }
    if (/^\d+$/.test(trimmed)) {
      return normalizeTimestamp(Number(trimmed))
    }
    const parsed = Date.parse(trimmed)
    if (Number.isFinite(parsed)) {
      return formatValidIso(new Date(parsed)) ?? { iso: "", ms: 0 }
    }
  }
  return { iso: "", ms: 0 }
}

/**
 * Truncate text without splitting surrogate pairs while guaranteeing UTF-16 `.length <= maxLength`
 * (and therefore Unicode codepoint count <= maxLength as well).
 * @param {string} text
 * @param {number} maxLength
 * @returns {string}
 */
function truncateUtf16Safe(text, maxLength) {
  if (maxLength <= 0) return ""
  if (text.length <= maxLength) return text
  if (maxLength === 1) return "…"
  const budget = maxLength - 1
  let out = ""
  for (const ch of text) {
    if (out.length + ch.length > budget) break
    out += ch
  }
  return `${out.trimEnd()}…`
}

/**
 * Strip control characters, defensively redact accidental secrets or local paths, and cap length <= maxLength.
 * @param {unknown} rawTitle
 * @param {number} [maxLength]
 * @returns {string}
 */
export function sanitizeTitle(rawTitle, maxLength = MAX_TITLE_LENGTH) {
  let text = typeof rawTitle === "string" ? rawTitle : ""
  // Strip lone surrogates, control characters, and Unicode line/paragraph separators.
  text = text
    .replace(/[\p{Cs}]+/gu, "")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
  // Defense-in-depth against accidental secrets or local file paths inside a title/label.
  text = text
    .replace(/\bBearer\s+\S+/gi, "[redacted-token]")
    .replace(/-----BEGIN\s+[^-]*PRIVATE\s+KEY[\s\S]*/gi, "[redacted-key]")
    .replace(/:\/\/[^/\s]+@/g, "://[redacted-auth]/")
    .replace(
      /(^|[^A-Za-z0-9])(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|eyJ[\w-]+\.)[\w.-]{6,}/gi,
      "$1[redacted-key]",
    )
    .replace(/\b\d{6,}:[\w-]{20,}\b/g, "[redacted-key]")
    .replace(
      /(?:[A-Za-z0-9_.-]*(?:token|secret|password|(?:api|secret|private)[-_ ]?key|authorization)|密钥|密码|令牌)["']?\s*[:=：＝]\s*\S+/gi,
      "[redacted-secret]",
    )
    .replace(/file:\/\/?[^\s"'<>]+/gi, "[redacted-path]")
    .replace(/\b[A-Za-z]:\\[^\s"'<>]*/gi, "[redacted-path]")
    .replace(/\b[A-Za-z]:\/(?!\/)[^\s"'<>]*/gi, "[redacted-path]")
    .replace(/(?:~|\.\.?)\/[^\s"'<>]*/g, "[redacted-path]")
    .replace(/(^|\s)\/\/[^\s"'<>]*/g, "$1[redacted-path]")
    .replace(
      /\/(?:users|home|root|tmp|var|etc|opt|mnt|usr|volumes|private|workspaces?|srv|data)\/[^\s"'<>]*/gi,
      "[redacted-path]",
    )
    .replace(/\\+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  return truncateUtf16Safe(text, maxLength)
}

function sanitizeLabel(raw, fallback = "unknown") {
  const cleaned = sanitizeTitle(typeof raw === "string" ? raw : "", MAX_LABEL_LENGTH)
  if (cleaned) return cleaned
  return fallback ? truncateUtf16Safe(fallback, MAX_LABEL_LENGTH) : ""
}

function sanitizeItemTitle(rawTitle, number) {
  const cleaned = sanitizeTitle(rawTitle, MAX_TITLE_LENGTH)
  if (cleaned) return cleaned
  const fallback = number > 0 ? `未命名事项 #${number}` : "未命名事项"
  return truncateUtf16Safe(fallback, MAX_TITLE_LENGTH)
}

function resolveItemTimestamp(rawItem) {
  const candidates = [
    rawItem.updatedAt,
    rawItem.updated_at,
    rawItem.lastActivityAt,
    rawItem.last_activity_at,
    rawItem.createdAt,
    rawItem.created_at,
  ]
  for (const candidate of candidates) {
    const ts = normalizeTimestamp(candidate)
    if (ts.iso) return ts
  }
  return { iso: "", ms: 0 }
}

/**
 * Trim lowest-priority items from the tail of `payload.items` until the UTF-8
 * serialized JSON payload stays within `maxBytes` (strictly below the 64 KiB server limit).
 * @param {ReturnType<typeof buildOrcaSnapshot>} payload
 * @param {number} [maxBytes]
 */
function enforcePayloadByteBudget(payload, maxBytes = MAX_PAYLOAD_BYTES) {
  if (Buffer.byteLength(JSON.stringify(payload), "utf8") <= maxBytes) {
    return payload
  }
  const allItems = Array.isArray(payload.items) ? payload.items : []
  let low = 0
  let high = allItems.length - 1
  let best = 0
  while (low <= high) {
    const mid = (low + high) >> 1
    const candidate = { ...payload, items: allItems.slice(0, mid) }
    if (Buffer.byteLength(JSON.stringify(candidate), "utf8") <= maxBytes) {
      best = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return { ...payload, items: allItems.slice(0, best) }
}

function unwrapEnvelope(raw) {
  if (!raw || typeof raw !== "object") return raw
  if ("ok" in raw && raw.ok === false) {
    const code = typeof raw.error?.code === "string" ? raw.error.code : "cli_error"
    const message = typeof raw.error?.message === "string" ? raw.error.message : "Orca CLI returned ok=false"
    const err = new Error(`Orca CLI error (${code}): ${message}`)
    err.code = code
    throw err
  }
  if ("result" in raw && raw.result !== undefined) {
    return raw.result
  }
  return raw
}

function extractBotsArray(rawBotsPayload) {
  if (!rawBotsPayload) return []
  const unwrapped = unwrapEnvelope(rawBotsPayload)
  if (Array.isArray(unwrapped)) return unwrapped
  if (Array.isArray(unwrapped?.bots)) return unwrapped.bots
  if (Array.isArray(unwrapped?.items)) return unwrapped.items
  return []
}

function extractItemsArray(rawItemsPayload, fallbackBotName = "") {
  if (!rawItemsPayload) return []
  const unwrapped = unwrapEnvelope(rawItemsPayload)
  const payloadBotName = typeof unwrapped?.botName === "string" ? unwrapped.botName : fallbackBotName
  const list = Array.isArray(unwrapped)
    ? unwrapped
    : Array.isArray(unwrapped?.items)
      ? unwrapped.items
      : []
  return list.map((item) => ({ item, fallbackBotName: payloadBotName }))
}

function extractWorksArray(rawWorkPayload, fallbackBotName = "") {
  if (!rawWorkPayload) return []
  const unwrapped = unwrapEnvelope(rawWorkPayload)
  const payloadBotName = typeof unwrapped?.botName === "string" ? unwrapped.botName : fallbackBotName
  const list = Array.isArray(unwrapped)
    ? unwrapped
    : Array.isArray(unwrapped?.items)
      ? unwrapped.items
      : Array.isArray(unwrapped?.work)
        ? unwrapped.work
        : Array.isArray(unwrapped?.works)
          ? unwrapped.works
          : Array.isArray(unwrapped?.workers)
            ? unwrapped.workers
            : []
  return list.map((work) => ({ work, fallbackBotName: payloadBotName }))
}

function hasQuestionSignal(question) {
  if (!question) return false
  if (typeof question === "string") return question.trim().length > 0
  if (typeof question === "object") {
    if (typeof question.text === "string" && question.text.trim().length > 0) return true
    if (typeof question.prompt === "string" && question.prompt.trim().length > 0) return true
    return Object.keys(question).length > 0
  }
  return false
}

function resolveItemBotName(rawItem, fallbackBotName) {
  const candidates = [
    typeof rawItem?.botName === "string" ? rawItem.botName : "",
    typeof rawItem?.bot === "string" ? rawItem.bot : typeof rawItem?.bot?.name === "string" ? rawItem.bot.name : "",
    typeof rawItem?.owner?.name === "string" ? rawItem.owner.name : "",
    rawItem?.assignee?.kind === "bot" && typeof rawItem?.assignee?.name === "string" ? rawItem.assignee.name : "",
    fallbackBotName,
  ]
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue
    const sanitized = sanitizeLabel(candidate, "")
    if (sanitized) return sanitized
  }
  return "unknown"
}

function resolveWorkBotName(rawWork, fallbackBotName) {
  const candidates = [
    typeof rawWork?.botName === "string" ? rawWork.botName : "",
    typeof rawWork?.bot === "string" ? rawWork.bot : typeof rawWork?.bot?.name === "string" ? rawWork.bot.name : "",
    typeof rawWork?.owner?.name === "string" ? rawWork.owner.name : "",
    fallbackBotName,
  ]
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue
    const sanitized = sanitizeLabel(candidate, "")
    if (sanitized) return sanitized
  }
  return ""
}

function isActiveWorker(rawWork) {
  if (!rawWork || typeof rawWork !== "object") return false
  const rawState = typeof rawWork.state === "string"
    ? rawWork.state
    : typeof rawWork.status === "string"
      ? rawWork.status
      : ""
  if (rawState) {
    return ACTIVE_WORKER_STATES.has(rawState.trim().toLowerCase())
  }
  return rawWork.active === true
}

/**
 * Build a strictly allowlisted Level-2 read-only Orca snapshot from raw CLI payloads.
 * Never spreads raw CLI objects and never copies forbidden fields.
 *
 * @param {{
 *   botsPayload?: unknown,
 *   itemsPayload?: unknown,
 *   itemsPayloads?: Array<{ payload: unknown, botName?: string }>,
 *   workPayload?: unknown,
 *   workPayloads?: Array<{ payload: unknown, botName?: string }>,
 *   generatedAt?: string | Date,
 *   sourceHost?: string,
 * }} input
 */
export function buildOrcaSnapshot(input = {}) {
  const generated = normalizeTimestamp(input.generatedAt ?? new Date())
  const generatedAt = generated.iso || new Date().toISOString()
  const sourceHost = sanitizeLabel(input.sourceHost ?? hostname(), "localhost")

  // 1. Normalize bots via strict allowlist (preserving original order for sort tie-breaking).
  const rawBots = extractBotsArray(input.botsPayload)
  const botsByName = new Map()
  let botOrder = 0
  for (const rawBot of rawBots) {
    if (!rawBot || typeof rawBot !== "object") continue
    const name = sanitizeLabel(rawBot.name, "")
    if (!name || botsByName.has(name)) continue
    botsByName.set(name, {
      order: botOrder++,
      name,
      agent: sanitizeLabel(rawBot.agent, "unknown"),
      paused: Boolean(rawBot.paused),
      openItems: 0,
      needsYou: 0,
      activeWorkers: 0,
    })
  }

  // 2. Collect raw items (either flat payload or per-bot payload array) and deduplicate.
  const rawItemEntries = []
  if (input.itemsPayload !== undefined && input.itemsPayload !== null) {
    rawItemEntries.push(...extractItemsArray(input.itemsPayload))
  }
  if (Array.isArray(input.itemsPayloads)) {
    for (const entry of input.itemsPayloads) {
      if (!entry || entry.payload == null) continue
      rawItemEntries.push(...extractItemsArray(entry.payload, entry.botName ?? ""))
    }
  }

  const dedupedItems = new Map()
  let anonymousSeq = 0
  for (const { item: rawItem, fallbackBotName } of rawItemEntries) {
    if (!rawItem || typeof rawItem !== "object") continue
    const status = normalizeItemStatus(rawItem.status)
    if (!status) continue

    const botName = resolveItemBotName(rawItem, fallbackBotName)
    const rawNum = Number(rawItem.number)
    const number = Number.isFinite(rawNum) && rawNum >= 0 && rawNum <= Number.MAX_SAFE_INTEGER ? Math.trunc(rawNum) : 0
    const ts = resolveItemTimestamp(rawItem)
    const needsDecision =
      status === "needs_you" || rawItem.needsDecision === true || hasQuestionSignal(rawItem.question)

    const sanitizedItem = {
      number,
      botName,
      title: sanitizeItemTitle(rawItem.title, number),
      status,
      needsDecision,
      updatedAt: ts.iso || generatedAt,
    }

    const dedupeKey =
      typeof rawItem.uid === "string" && rawItem.uid.trim()
        ? `uid:${rawItem.uid.trim()}`
        : number > 0
          ? `bot:${botName}#${number}`
          : `anon:${++anonymousSeq}`

    const existing = dedupedItems.get(dedupeKey)
    if (!existing || ts.ms >= existing.sortMs) {
      dedupedItems.set(dedupeKey, { item: sanitizedItem, sortMs: ts.ms })
    }
  }

  // 3. Sort open items: needs_you first, then updatedAt desc, then deterministic tie-breakers.
  const allOpenEntries = [...dedupedItems.values()].sort((a, b) => {
    const aPriority = a.item.status === "needs_you" ? 0 : 1
    const bPriority = b.item.status === "needs_you" ? 0 : 1
    if (aPriority !== bPriority) return aPriority - bPriority
    if (a.sortMs !== b.sortMs) return b.sortMs - a.sortMs
    if (a.item.botName !== b.item.botName) return a.item.botName.localeCompare(b.item.botName)
    return b.item.number - a.item.number
  })

  // 4. Aggregate item counts for summary and per-bot rollups.
  let needsYou = 0
  let inProgress = 0
  let waiting = 0
  let planned = 0

  for (const { item } of allOpenEntries) {
    if (item.status === "needs_you") needsYou += 1
    else if (item.status === "in_progress") inProgress += 1
    else if (item.status === "waiting") waiting += 1
    else if (item.status === "planned") planned += 1

    const botRecord = botsByName.get(item.botName)
    if (botRecord) {
      botRecord.openItems += 1
      if (item.status === "needs_you") botRecord.needsYou += 1
    }
  }

  // 5. Count active workers (gracefully defaulting to 0 when work payloads are missing/invalid).
  const rawWorkEntries = []
  try {
    if (input.workPayload !== undefined && input.workPayload !== null) {
      rawWorkEntries.push(...extractWorksArray(input.workPayload))
    }
    if (Array.isArray(input.workPayloads)) {
      for (const entry of input.workPayloads) {
        if (!entry || entry.payload == null) continue
        rawWorkEntries.push(...extractWorksArray(entry.payload, entry.botName ?? ""))
      }
    }
  } catch {
    // Graceful degradation: ignore malformed optional work payload.
  }

  let activeWorkers = 0
  const seenWorkIds = new Set()
  for (const { work, fallbackBotName } of rawWorkEntries) {
    if (!work || typeof work !== "object") continue
    const workId = typeof work.id === "string" && work.id.trim() ? work.id.trim() : ""
    if (workId) {
      if (seenWorkIds.has(workId)) continue
      seenWorkIds.add(workId)
    }
    if (!isActiveWorker(work)) continue
    activeWorkers += 1
    const botName = resolveWorkBotName(work, fallbackBotName)
    if (botName && botsByName.has(botName)) {
      botsByName.get(botName).activeWorkers += 1
    }
  }

  // 6. Finalize allowlisted bots (capped <= 50) and items (capped <= 100, then UTF-8 byte budget <= 60000).
  // Note: summary.botsTotal and summary.itemsOpen reflect total discovered counts before capping,
  // matching Persona's /api/orca/snapshot contract.
  const sortedBots = [...botsByName.values()].sort((a, b) => {
    if (a.needsYou !== b.needsYou) return b.needsYou - a.needsYou
    if (a.openItems !== b.openItems) return b.openItems - a.openItems
    if (a.activeWorkers !== b.activeWorkers) return b.activeWorkers - a.activeWorkers
    return a.order - b.order
  })

  const bots = sortedBots.slice(0, MAX_BOTS).map((bot) => ({
    name: bot.name,
    agent: bot.agent,
    paused: bot.paused,
    openItems: bot.openItems,
    needsYou: bot.needsYou,
    activeWorkers: bot.activeWorkers,
  }))

  const items = allOpenEntries.slice(0, MAX_ITEMS).map(({ item }) => ({
    number: item.number,
    botName: item.botName,
    title: item.title,
    status: item.status,
    needsDecision: item.needsDecision,
    updatedAt: item.updatedAt,
  }))

  const payload = {
    schemaVersion: SCHEMA_VERSION,
    generatedAt,
    sourceHost,
    summary: {
      botsTotal: sortedBots.length,
      itemsOpen: allOpenEntries.length,
      needsYou,
      inProgress,
      waiting,
      planned,
      activeWorkers,
    },
    bots,
    items,
  }

  return enforcePayloadByteBudget(payload, MAX_PAYLOAD_BYTES)
}

async function mapWithConcurrency(list, concurrency, worker) {
  const results = new Array(list.length)
  let nextIndex = 0
  const limit = Math.max(1, Math.min(concurrency, list.length || 1))
  async function runLane() {
    while (nextIndex < list.length) {
      const idx = nextIndex++
      results[idx] = await worker(list[idx], idx)
    }
  }
  await Promise.all(Array.from({ length: limit }, () => runLane()))
  return results
}

/**
 * Execute a read-only local Orca CLI command with array arguments and parse JSON output.
 * @param {string[]} args
 * @param {{ command?: string, timeoutMs?: number }} [options]
 */
export async function execOrcaJson(args, options = {}) {
  const command = (options.command || process.env.ORCA_CLI_COMMAND || "orca").trim() || "orca"
  const timeout = options.timeoutMs ?? CLI_TIMEOUT_MS
  const { stdout } = await execFileAsync(command, args, {
    encoding: "utf8",
    timeout,
    maxBuffer: CLI_MAX_BUFFER_BYTES,
    windowsHide: true,
  })
  const parsed = JSON.parse(stdout)
  unwrapEnvelope(parsed)
  return parsed
}

/**
 * Collect read-only Orca CLI payloads (bots, open items across bots, optional active workers).
 * Handles both per-bot `--bot <name>` scoping (required outside a bot chat) and global fallback.
 *
 * @param {{
 *   runCliJson?: (args: string[]) => Promise<unknown>,
 *   concurrency?: number,
 * }} [options]
 */
export async function collectOrcaCliData(options = {}) {
  const runCliJson = options.runCliJson ?? ((args) => execOrcaJson(args))
  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY

  const botsPayload = await runCliJson(["bot", "list", "--json"])
  const bots = extractBotsArray(botsPayload)
    .map((bot) => (typeof bot?.name === "string" ? bot.name.trim() : ""))
    .filter(Boolean)

  let itemsPayload = null
  let itemsPayloads = []
  let workPayload = null
  let workPayloads = []

  if (bots.length > 0) {
    let itemSuccessCount = 0
    let firstItemError = null
    const perBotItemResults = await mapWithConcurrency(bots, concurrency, async (botName) => {
      try {
        const payload = await runCliJson([
          "bot",
          "item",
          "list",
          "--bot",
          botName,
          "--everyone",
          "--limit",
          "100",
          "--json",
        ])
        itemSuccessCount += 1
        return { botName, payload }
      } catch (err) {
        if (!firstItemError) firstItemError = err
        return null
      }
    })
    itemsPayloads = perBotItemResults.filter(Boolean)

    if (itemSuccessCount === 0) {
      // Fallback for environments where `orca bot item list --everyone --limit 100 --json` works globally.
      try {
        itemsPayload = await runCliJson(["bot", "item", "list", "--everyone", "--limit", "100", "--json"])
      } catch {
        throw firstItemError ?? new Error("Failed to query Orca items via CLI")
      }
    }

    // Optional work list: degrade gracefully to activeWorkers: 0 on any error.
    let workSuccessCount = 0
    const perBotWorkResults = await mapWithConcurrency(bots, concurrency, async (botName) => {
      try {
        const payload = await runCliJson(["bot", "work", "list", "--bot", botName, "--json"])
        workSuccessCount += 1
        return { botName, payload }
      } catch {
        return null
      }
    })
    workPayloads = perBotWorkResults.filter(Boolean)

    if (workSuccessCount === 0) {
      try {
        workPayload = await runCliJson(["bot", "work", "list", "--json"])
      } catch {
        workPayload = null
      }
    }
  } else {
    try {
      itemsPayload = await runCliJson(["bot", "item", "list", "--everyone", "--limit", "100", "--json"])
    } catch (err) {
      if (err?.code !== "invalid_argument") {
        throw err
      }
    }
    try {
      workPayload = await runCliJson(["bot", "work", "list", "--json"])
    } catch {
      workPayload = null
    }
  }

  return { botsPayload, itemsPayload, itemsPayloads, workPayload, workPayloads }
}

/**
 * Parse CLI arguments for deploy/orca-sync.mjs.
 * @param {string[]} argv
 */
export function parseCliArgs(argv) {
  const result = {
    dryRun: false,
    target: "",
    envFile: "",
    help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === "--dry-run") {
      result.dryRun = true
    } else if (arg === "--help" || arg === "-h") {
      result.help = true
    } else if (arg === "--target") {
      const next = argv[i + 1]
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --target")
      }
      result.target = next
      i += 1
    } else if (arg.startsWith("--target=")) {
      result.target = arg.slice("--target=".length)
    } else if (arg === "--env-file") {
      const next = argv[i + 1]
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --env-file")
      }
      result.envFile = next
      i += 1
    } else if (arg.startsWith("--env-file=")) {
      result.envFile = arg.slice("--env-file=".length)
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return result
}

function parseSimpleEnvFile(content) {
  const vars = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eqIndex = line.indexOf("=")
    if (eqIndex <= 0) continue
    const key = line.slice(0, eqIndex).trim()
    let val = line.slice(eqIndex + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1)
    }
    if (key) vars[key] = val
  }
  return vars
}

function loadEnvWithOptionalFile(baseEnv, envFilePath) {
  if (!envFilePath) return { ...baseEnv }
  const absPath = resolve(envFilePath)
  if (!existsSync(absPath)) {
    throw new Error(`Env file not found: ${envFilePath}`)
  }
  const fileVars = parseSimpleEnvFile(readFileSync(absPath, "utf8"))
  // Explicit process.env wins over file values.
  return { ...fileVars, ...baseEnv }
}

/**
 * Validate target URL and build sanitized HTTP headers (never logged).
 * @param {Record<string, string | undefined>} env
 * @param {string} [targetOverride]
 */
export function buildPushRequestConfig(env = process.env, targetOverride = "") {
  const rawTarget = (targetOverride || env.ORCA_SYNC_TARGET_URL || "").trim()
  if (!rawTarget) {
    throw new Error("Missing target URL: pass --target <url> or set ORCA_SYNC_TARGET_URL")
  }
  let parsedUrl
  try {
    parsedUrl = new URL(rawTarget)
  } catch {
    throw new Error("Invalid target URL: must be a valid http:// or https:// URL")
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("Invalid target URL protocol: only http:// and https:// are supported")
  }

  const token = (env.ORCA_SYNC_TOKEN || "").trim()
  if (!token) {
    throw new Error("Missing ORCA_SYNC_TOKEN environment variable")
  }

  const cfClientId = (env.CF_ACCESS_CLIENT_ID || "").trim()
  const cfClientSecret = (env.CF_ACCESS_CLIENT_SECRET || "").trim()
  if (Boolean(cfClientId) !== Boolean(cfClientSecret)) {
    throw new Error("Cloudflare Access service token requires both CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET")
  }

  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
  }
  if (cfClientId && cfClientSecret) {
    headers["CF-Access-Client-Id"] = cfClientId
    headers["CF-Access-Client-Secret"] = cfClientSecret
  }

  // Safe target label without query params or userinfo.
  const safeTargetLabel = `${parsedUrl.origin}${parsedUrl.pathname}`
  return {
    targetUrl: parsedUrl.toString(),
    safeTargetLabel,
    headers,
  }
}

/**
 * Push a sanitized Orca snapshot to Persona API with a 10s timeout.
 * Never logs or includes secrets/headers in thrown errors.
 *
 * @param {ReturnType<typeof buildOrcaSnapshot>} snapshot
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   target?: string,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 * }} [options]
 */
export async function pushOrcaSnapshot(snapshot, options = {}) {
  const { targetUrl, safeTargetLabel, headers } = buildPushRequestConfig(options.env ?? process.env, options.target)
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? HTTP_TIMEOUT_MS

  const boundedSnapshot = enforcePayloadByteBudget(snapshot, MAX_PAYLOAD_BYTES)
  const serializedBody = JSON.stringify(boundedSnapshot)
  const byteLength = Buffer.byteLength(serializedBody, "utf8")
  if (byteLength >= HARD_MAX_PAYLOAD_BYTES) {
    throw new Error(`Orca snapshot payload exceeds 64 KiB limit (${byteLength} bytes)`)
  }

  let response
  try {
    response = await fetchImpl(targetUrl, {
      method: "POST",
      headers,
      body: serializedBody,
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    const reason = err?.name === "TimeoutError" ? `timed out after ${timeoutMs}ms` : err?.message || "network error"
    throw new Error(`Orca snapshot push failed (${safeTargetLabel}): ${sanitizeTitle(reason, 120)}`)
  }

  if (!response.ok) {
    const statusText = typeof response.statusText === "string" && response.statusText.trim()
      ? ` ${response.statusText.trim()}`
      : ""
    throw new Error(`Orca snapshot push failed: HTTP ${response.status}${statusText} (${safeTargetLabel})`)
  }

  return {
    status: response.status,
    safeTargetLabel,
  }
}

/**
 * Run end-to-end Orca snapshot collection, sanitization, and optional push.
 */
export async function runOrcaSync(options = {}) {
  const env = loadEnvWithOptionalFile(options.env ?? process.env, options.envFile)
  const collected = await collectOrcaCliData({
    runCliJson:
      options.runCliJson ??
      ((args) => execOrcaJson(args, { command: env.ORCA_CLI_COMMAND || "orca" })),
  })
  const snapshot = buildOrcaSnapshot({
    ...collected,
    generatedAt: options.generatedAt,
    sourceHost: options.sourceHost,
  })

  if (options.dryRun) {
    return { dryRun: true, snapshot, pushResult: null }
  }

  const pushResult = await pushOrcaSnapshot(snapshot, {
    env,
    target: options.target,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  })
  return { dryRun: false, snapshot, pushResult }
}

function printHelp() {
  console.log(`Usage: node deploy/orca-sync.mjs [options]

Collects read-only Orca bot/item/worker status via local Orca CLI, applies strict
allowlist sanitization, and pushes the Level-2 snapshot to Persona API.

Options:
  --dry-run             Print sanitized snapshot JSON to stdout without sending any HTTP request
  --target <url>        Target snapshot endpoint (overrides ORCA_SYNC_TARGET_URL)
  --env-file <path>     Optional .env file to load unset environment variables from
  -h, --help            Show this help message

Environment variables:
  ORCA_CLI_COMMAND          Orca CLI executable (default: orca)
  ORCA_SYNC_TARGET_URL      Target endpoint URL (e.g. http://127.0.0.1:3001/api/orca/snapshot)
  ORCA_SYNC_TOKEN           Bearer token required for push mode
  CF_ACCESS_CLIENT_ID       Optional Cloudflare Access service token client ID
  CF_ACCESS_CLIENT_SECRET   Optional Cloudflare Access service token client secret`)
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2))
  if (args.help) {
    printHelp()
    return
  }

  const result = await runOrcaSync({
    dryRun: args.dryRun,
    target: args.target,
    envFile: args.envFile,
  })

  if (result.dryRun) {
    console.log(JSON.stringify(result.snapshot, null, 2))
    return
  }

  const { summary } = result.snapshot
  console.log(
    `Orca snapshot pushed: HTTP ${result.pushResult.status} ` +
      `(bots=${summary.botsTotal}, open=${summary.itemsOpen}, needsYou=${summary.needsYou}, ` +
      `activeWorkers=${summary.activeWorkers}, target=${result.pushResult.safeTargetLabel})`,
  )
}

const isDirectExecution =
  Boolean(process.argv[1]) && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])

if (isDirectExecution) {
  main().catch((err) => {
    console.error(`[orca-sync] ${err instanceof Error ? err.message : String(err)}`)
    process.exitCode = 1
  })
}
