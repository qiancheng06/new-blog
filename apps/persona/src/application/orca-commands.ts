import { createHash, randomUUID } from "node:crypto"
import { z } from "zod"
import { query, queryOne, run, withImmediateTransaction } from "../infra/db/pool.js"
import type { OrcaBinding } from "../domain/project/store.js"
import { audit, patchProgressSettings, ProgressError, project, writeProgress } from "./project-progress.js"
import { getOrcaSnapshot, label, members, orcaTopology, saveOrcaSnapshot, target } from "./orca-snapshot.js"
import { orcaConfig } from "./integrations.js"

const bindingSchema = z.strictObject({
  targetType: z.enum(["group", "bot"]), targetName: target,
  botNames: members.optional(), autoWriteProgress: z.boolean().optional(),
}).nullable()
const message = (max: number) => label(max).refine(s => !/\$\(|[;|]|&&|%2f|%5c|%0[ad]/i.test(s.normalize("NFKC")))
const request = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("request_sync"), payload: z.strictObject({}) }),
  z.strictObject({ action: z.literal("dispatch_task"), payload: z.strictObject({
    subject: message(120), body: message(2000), botName: target.optional(),
  }) }),
  z.strictObject({ action: z.literal("answer_needs_you"), payload: z.strictObject({
    itemNumber: z.int().positive(), answerText: message(1000),
  }) }),
])
const receipt = z.strictObject({
  status: z.enum(["succeeded", "failed"]),
  resultSummary: label(500).optional(), errorMessage: label(500).optional(),
  autoProgress: z.strictObject({
    summary: label(2000), stage: label(120).optional(), progressPercent: z.int().min(0).max(100).optional(),
    sourceRef: label(255).optional(),
  }).optional(),
})
type Command = z.infer<typeof request>
type Snapshot = ReturnType<typeof getOrcaSnapshot>
type Actor = "android" | "windows" | "web"
const digest = (value: string) => createHash("sha256").update(value).digest("hex")
const after = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString()
function fail(status: number, message: string): never { throw new ProgressError(status, message) }

function scope(binding: OrcaBinding, { snapshot }: Snapshot) {
  const { targetType, targetName, botNames } = binding
  const group = targetType === "group" ? snapshot?.groups?.find(g => g.name === targetName) : undefined
  const roster = targetType === "bot" ? [targetName] : group?.botNames ?? []
  const allowed = roster.filter(n => (!botNames || botNames.includes(n)) && snapshot?.bots.filter(b => b.name === n).length === 1)
  const items = snapshot?.items.filter(i => snapshot.items.filter(other => other.number === i.number).length === 1 &&
    allowed.includes(i.botName) &&
    (targetType === "bot" || i.chatTitle === targetName)) ?? []
  return { allowed, items, controller: group?.controller }
}

export function bind(id: string, body: Record<string, unknown>, actor: Actor) {
  if (actor === "android") fail(403, "windows_required")
  const { orcaBinding, ...settings } = body
  const parsed = bindingSchema.safeParse(orcaBinding)
  if (!parsed.success) fail(400, "invalid_binding")
  const binding = parsed.data
  return withImmediateTransaction(() => {
    const previous = project(id).orcaBinding
    if (binding) {
      const { allowed } = scope(binding, getOrcaSnapshot())
      if (!allowed.length || binding.botNames?.some(n => !allowed.includes(n))) fail(400, "invalid_target")
    }
    if (Object.keys(settings).some(k => k !== "reason")) patchProgressSettings(id, settings)
    const reason = label(500).optional().safeParse(settings.reason)
    if (!reason.success) fail(400, "invalid_reason")
    const eventId = audit(id, "project_orca_binding", { binding, requestedBy: actor, reason: reason.data })
    if (previous?.targetName !== binding?.targetName || previous?.targetType !== binding?.targetType ||
        JSON.stringify(previous?.botNames) !== JSON.stringify(binding?.botNames)) {
      for (const row of query<Row>(select + " WHERE project_id=? AND status IN ('pending','claimed')", [id])) expire(row)
    }
    run("UPDATE projects SET orca_binding_json=?,updated_at=datetime('now') WHERE id=?", [
      binding ? JSON.stringify(binding) : null, id,
    ])
    return { project: project(id), eventId }
  })
}

// Persist the exact decision and destination seen at enqueue. A changed question,
// owner, controller or membership invalidates the old authorization.
function context(binding: OrcaBinding, command: Command, state: Snapshot) {
  if (command.action === "request_sync") return {}
  const { items, allowed, controller } = scope(binding, state)
  if (state.stale || !allowed.length) fail(409, "orca_unavailable")
  let botName: string | undefined
  let item
  if (command.action === "answer_needs_you") {
    item = items.find(i => i.number === command.payload.itemNumber)
    if (!item || item.status !== "needs_you" || item.needsDecision === false) fail(409, "decision_unavailable")
    botName = item.botName
  } else {
    botName = command.payload.botName ?? (binding.targetType === "bot" ? binding.targetName : controller)
  }
  // Older group publishers do not name a controller. Only a local verified
  // controller in this authorized subset may resolve an implicit recipient.
  if (!botName && binding.targetType === "group" && command.action === "dispatch_task") {
    return { allowed, sourceHost: state.snapshot?.sourceHost }
  }
  if (!botName || !allowed.includes(botName)) fail(400, "invalid_recipient")
  if (state.snapshot?.bots.find(b => b.name === botName)?.paused) fail(409, "bot_paused")
  return { botName, item, sourceHost: state.snapshot?.sourceHost }
}

const select = `SELECT id, project_id projectId, action, target_type targetType, target_name targetName,
  payload_json payloadJson, context_json contextJson, status, requested_by requestedBy, result_summary resultSummary,
  error_message errorMessage, created_at createdAt, claimed_at claimedAt, completed_at completedAt,
  expires_at expiresAt, lease_hash leaseHash, receipt_hash receiptHash FROM orca_commands`
interface Row {
  id: string
  projectId: string
  action: Command["action"]
  targetType: string
  targetName: string
  payloadJson: string
  contextJson: string
  status: string
  expiresAt: string
  leaseHash: string | null
  receiptHash: string | null
}
function read(id: string) {
  return queryOne<Row>(select + " WHERE id=?", [id]) ?? fail(404, "command_not_found")
}
function view(row: Row) {
  const { payloadJson, contextJson, leaseHash, receiptHash, ...fields } = row
  return { ...fields, payload: JSON.parse(payloadJson) }
}
function expire(row: Row) {
  run("UPDATE orca_commands SET status='expired', completed_at=? WHERE id=?", [after(0), row.id])
  audit(row.projectId, "project_orca_expired", { commandId: row.id }, true)
}
function valid(row: Row, state: Snapshot) {
  if (row.expiresAt <= after(0)) return false
  try {
    const binding = project(row.projectId).orcaBinding
    const command = request.parse({ action: row.action, payload: JSON.parse(row.payloadJson) })
    return binding && binding.targetName === row.targetName && binding.targetType === row.targetType &&
      JSON.stringify(context(binding, command, state)) === row.contextJson
  } catch (err) {
    if (err instanceof ProgressError || err instanceof z.ZodError) return false
    throw err
  }
}

export function sync(input: unknown) {
  return withImmediateTransaction(() => {
    const result = saveOrcaSnapshot(input)
    if (result) {
      const state = getOrcaSnapshot()
      for (const row of query<Row>(select + " WHERE status IN ('pending','claimed')")) {
        if (!valid(row, state)) expire(row)
      }
    }
    return result
  })
}

export function enqueue(id: string, input: unknown, actor: Actor) {
  const parsed = request.safeParse(input)
  if (!parsed.success) fail(400, "invalid_command")
  const command = parsed.data
  return withImmediateTransaction(() => {
    const binding = project(id).orcaBinding
    if (!binding) fail(409, "binding_required")
    if (!orcaConfig().enabled || !orcaConfig().configured) fail(503, "orca_sync_disabled")
    const expected = JSON.stringify(context(binding, command, getOrcaSnapshot()))
    if (command.action === "answer_needs_you" && queryOne(
      "SELECT 1 FROM orca_commands WHERE context_json=? AND (status='succeeded' OR claimed_at IS NOT NULL OR (status='pending' AND expires_at>?))",
      [expected, after(0)])) fail(409, "already_answered")
    const commandId = randomUUID()
    const eventId = audit(id, "project_orca_requested", { commandId, action: command.action, requestedBy: actor })
    run(`INSERT INTO orca_commands(id,project_id,action,target_type,target_name,payload_json,context_json,status,
        requested_by,created_at,expires_at) VALUES (?,?,?,?,?,?,?,'pending',?,?,?)`, [commandId, id, command.action,
      binding.targetType, binding.targetName, JSON.stringify(command.payload), expected, actor, after(0), after(900)])
    return { eventId, command: view(read(commandId)) }
  })
}

function limit(params: URLSearchParams, fallback: number, max: number) {
  const n = params.get("limit") ?? String(fallback)
  if (params.size > Number(params.has("limit")) || !/^[1-9]\d*$/.test(n) || Number(n) > max) fail(400, "invalid_limit")
  return Number(n)
}
export function history(id: string, params = new URLSearchParams()) {
  return withImmediateTransaction(() => {
    project(id)
    const size = limit(params, 20, 100)
    for (const row of query<Row>(select + " WHERE project_id=? AND status IN ('pending','claimed') AND expires_at<=?", [id, after(0)])) expire(row)
    const rows = query<Row>(select + " WHERE project_id=? ORDER BY created_at DESC,rowid DESC LIMIT ?", [id, size])
    return { items: rows.map(view), limit: size }
  })
}

export function overview(id: string) {
  const binding = project(id).orcaBinding
  const state = getOrcaSnapshot()
  const topology = orcaTopology()
  const { enabled } = orcaConfig()
  return { binding, orcaStatus: { ...topology, enabled, connected: enabled && topology.status === "fresh",
    status: !enabled && topology.configured ? "disabled" : topology.status },
    availableGroups: state.snapshot?.groups ?? [], availableBots: state.snapshot?.bots ?? [],
    matchedItems: binding ? scope(binding, state).items : [], recentCommands: history(id).items }
}

export function claim(params: URLSearchParams) {
  const size = limit(params, 10, 10)
  return withImmediateTransaction(() => {
    const state = getOrcaSnapshot()
    const commands = []
    for (const row of query<Row>(select + " WHERE status='pending' OR (status='claimed' AND expires_at<=?) ORDER BY created_at,rowid", [after(0)])) {
      if (!valid(row, state)) { expire(row); continue }
      const lease = randomUUID()
      run("UPDATE orca_commands SET status='claimed',claimed_at=?,expires_at=?,lease_hash=? WHERE id=?",
        [after(0), after(120), digest(lease), row.id])
      audit(row.projectId, "project_orca_claimed", { commandId: row.id }, true)
      commands.push({ ...view(read(row.id)), lease, context: JSON.parse(row.contextJson) })
      if (commands.length === size) break
    }
    return { commands }
  })
}

export function leased(id: string, lease: string, body?: unknown) {
  const data = body === undefined ? null : receipt.safeParse(body)
  if (data && !data.success) fail(400, "invalid_receipt")
  const ack = data?.data
  const hash = ack && digest(JSON.stringify(ack))
  return withImmediateTransaction(() => {
    const row = read(id)
    if (!lease || digest(lease) !== row.leaseHash) fail(409, "invalid_lease")
    if (hash && row.receiptHash === hash) return { ok: true }
    if (row.status !== "claimed" || !valid(row, getOrcaSnapshot())) fail(409, "invalid_lease")
    if (!ack) return { ok: true }
    const current = project(row.projectId)
    if (ack.status === "succeeded" && ack.autoProgress && current.allowBotAutoProgress && current.orcaBinding?.autoWriteProgress) {
      writeProgress(row.projectId, ack.autoProgress, { name: "Orca" })
    }
    run(`UPDATE orca_commands SET status=?,result_summary=?,error_message=?,completed_at=?,receipt_hash=? WHERE id=?`,
      [ack.status, ack.resultSummary ?? null, ack.errorMessage ?? null, after(0), hash, id])
    audit(row.projectId, "project_orca_receipt", { commandId: id, status: ack.status }, true)
    return { ok: true }
  })
}
