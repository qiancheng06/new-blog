import { z } from "zod"
import { queryOne, run } from "../infra/db/pool.js"
import { orcaConfig, privateText } from "./integrations.js"
import { containsSecret } from "./visible-content.js"

// Display labels still need upstream redaction. Reject recognizable paths and
// credentials on both ingress and readback without rewriting the supplied text.
export function label(max: number) {
  return z.string().refine(value => {
    if (!value.trim() || [...value].length > max || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)) return false
    if (/[\p{Cf}]|\/|(?:^|\s)--|[a-z0-9_-]{43,}/iu.test(value.normalize("NFKC"))) return false
    return !privateText(value)
  })
}

const name = label(64)
export const target = name.refine(v => /^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u.test(v) && v.trim() === v && !v.includes(".."))
export const members = z.array(target).min(1).max(50).refine(unique)
function unique(values: unknown[]) { return new Set(values).size === values.length }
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
  groups: z.array(z.strictObject({
    name: target, botNames: members, controller: target.optional(),
  }).refine(g => !g.controller || g.botNames.includes(g.controller))).max(50)
    .refine(groups => unique(groups.map(g => g.name))).optional(),
  bots: z.array(z.object({
    name,
    agent: name.optional(),
    paused: z.boolean().optional(),
    openItems: count.optional(),
    needsYou: count.optional(),
    activeWorkers: count.optional(),
    role: name.optional(),
  }).strict()).max(50),
  items: z.array(z.object({
    number: count,
    botName: name,
    title: label(160),
    status: z.enum(["needs_you", "in_progress", "waiting", "planned"]),
    needsDecision: z.boolean().optional(),
    chatTitle: label(120).nullish(),
    waitsOn: label(200).nullish(),
    askQuestion: label(500).nullish(),
    askOptions: z.array(label(160)).max(12).optional(),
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
  const { configured, staleAfterSeconds } = orcaConfig()
  const row = queryOne<{ payload_json: string; received_at: string }>(
    "SELECT payload_json, received_at FROM orca_snapshot WHERE id = 1",
  )
  if (!row) return { configured, stale: false, staleAfterSeconds, receivedAt: null, snapshot: null }

  const receivedAt = timestamp.parse(row.received_at)
  const snapshot = snapshotSchema.parse(JSON.parse(row.payload_json))
  const stale = now - Date.parse(receivedAt) >= staleAfterSeconds * 1000
  return { configured, stale, staleAfterSeconds, receivedAt, snapshot }
}

export function orcaTopology() {
  const { configured, enabled, staleAfterSeconds } = orcaConfig()
  try {
    const { receivedAt, stale, snapshot } = getOrcaSnapshot()
    return {
      configured,
      enabled,
      lastSyncAt: receivedAt,
      staleAfterSeconds,
      status: !configured ? "unconfigured" : !enabled ? "disabled" : !snapshot ? "unsynced" : stale ? "stale" : "fresh",
      needsYou: snapshot?.summary.needsYou ?? null,
      inProgress: snapshot?.summary.inProgress ?? null,
      activeWorkers: snapshot?.summary.activeWorkers ?? null,
      errorMessage: configured && enabled && stale ? "snapshot_expired" : null,
    }
  } catch {
    return {
      configured,
      enabled,
      status: !configured ? "unconfigured" : !enabled ? "disabled" : "error",
      lastSyncAt: null,
      staleAfterSeconds,
      needsYou: null,
      inProgress: null,
      activeWorkers: null,
      errorMessage: configured && enabled ? "invalid_snapshot" : null,
    }
  }
}
