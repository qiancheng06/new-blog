import { z } from "zod"
import { config } from "../infra/config/index.js"
import { queryOne, run } from "../infra/db/pool.js"

// Display labels still need upstream redaction. Reject recognizable paths and
// credentials on both ingress and readback without rewriting the supplied text.
const localPath = /\\|file:\/|[a-z]:\/(?!\/)|(?:~|\.\.?)\/|(?:^|\s)\/\/|\/(?:users|home|root|tmp|var|etc|opt|mnt|usr|volumes|private|workspaces?|srv|data)\//i
const assignment = /(?:token|secret|password|(?:api|secret|private)[-_ ]?key|authorization|密钥|密码|令牌)["']?\s*[:=]\s*\S/i
const credential = /bearer\s+\S|-----BEGIN .*PRIVATE KEY|:\/\/[^/\s]+@/i
const keyPrefix = /(?:^|[^a-z0-9])(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|eyJ[\w-]+\.)[\w-]{6,}|\d{6,}:[\w-]{20,}/i

function containsSecret(value: string): boolean {
  return [config.orcaSyncToken, config.openaiApiKey, config.hermesApiKey, config.analysisApiKey, config.telegramToken]
    .some(secret => secret && value.includes(secret))
}

function label(max: number) {
  return z.string().refine(value => {
    if (!value.trim() || [...value].length > max || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)) return false
    const normalized = value.normalize("NFKC")
    return !containsSecret(value) && ![localPath, assignment, credential, keyPrefix].some(pattern => pattern.test(normalized))
  })
}

const name = label(64)
const count = z.int().nonnegative()
const timestamp = z.iso.datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value)) && !containsSecret(value))
const snapshotSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: timestamp,
  sourceHost: name,
  summary: z.object({
    botsTotal: count,
    itemsOpen: count,
    needsYou: count,
    inProgress: count,
    waiting: count,
    planned: count,
    activeWorkers: count,
  }).strict(),
  bots: z.array(z.object({
    name,
    agent: name,
    paused: z.boolean(),
    openItems: count,
    needsYou: count,
    activeWorkers: count,
  }).strict()).max(50),
  items: z.array(z.object({
    number: count,
    botName: name,
    title: label(160),
    status: z.enum(["needs_you", "in_progress", "waiting", "planned"]),
    needsDecision: z.boolean(),
    updatedAt: timestamp,
  }).strict()).max(100),
}).strict()

export function saveOrcaSnapshot(input: unknown) {
  const parsed = snapshotSchema.safeParse(input)
  if (!parsed.success) return null
  const snapshot = parsed.data
  const receivedAt = new Date().toISOString()
  run(
    `INSERT INTO orca_snapshot (id, payload_json, generated_at, received_at, source_host)
     VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json,
       generated_at = excluded.generated_at, received_at = excluded.received_at, source_host = excluded.source_host`,
    [JSON.stringify(snapshot), snapshot.generatedAt, receivedAt, snapshot.sourceHost],
  )
  return { ok: true, receivedAt, summary: snapshot.summary }
}

export function getOrcaSnapshot(now = Date.now()) {
  const configured = Boolean(config.orcaSyncToken)
  const staleAfterSeconds = config.orcaSnapshotStaleSeconds
  const row = queryOne<{ payload_json: string; received_at: string }>(
    "SELECT payload_json, received_at FROM orca_snapshot WHERE id = 1",
  )
  if (!row) return { configured, stale: false, staleAfterSeconds, receivedAt: null, snapshot: null }

  const receivedAt = timestamp.parse(row.received_at)
  const snapshot = snapshotSchema.parse(JSON.parse(row.payload_json))
  const stale = now - Date.parse(receivedAt) >= staleAfterSeconds * 1000
  return { configured, stale, staleAfterSeconds, receivedAt, snapshot }
}
