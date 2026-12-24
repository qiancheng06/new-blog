import { randomUUID, createHash, timingSafeEqual } from "node:crypto"
import { config } from "../infra/config/index.js"
import { z } from "zod"
import { insertEvent } from "../domain/event/store.js"
import { contextSourcesVisible, unsafeDisplayText } from "../domain/event/visibility.js"
import { getProjectById } from "../domain/project/store.js"
import { query, queryOne, run, withImmediateTransaction } from "../infra/db/pool.js"

const botIdentity = z.strictObject({
  name: z.string().trim().min(1).max(64).regex(/^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u)
    .refine(name => !unsafeDisplayText(name) && name.toLowerCase() !== "user"),
  token: z.string().trim().min(32).max(4096).regex(/^[!-~]+$/),
})

// A roster replaces the single credential. Never fall back to the previous
// token on a malformed or ambiguous configuration.
function botIdentities() {
  const roster = process.env.PROJECT_PROGRESS_BOTS
  try {
    const result = z.array(botIdentity).min(1).max(64).safeParse(roster === undefined
      ? [{ name: process.env.PROJECT_PROGRESS_BOT_NAME ?? "Bot", token: process.env.PROJECT_PROGRESS_BOT_TOKEN }]
      : JSON.parse(roster))
    if (result.success && new Set(result.data.map(bot => bot.token)).size === result.data.length &&
        new Set(result.data.map(bot => bot.name)).size === result.data.length) return result.data
  } catch {
    // Never log configuration or parser errors containing credentials.
  }
  return []
}

export function authorizeProgressBot(supplied: string | undefined) {
  if (!supplied) return null
  const digest = createHash("sha256").update(supplied).digest()
  const match = botIdentities().find(bot => timingSafeEqual(digest, createHash("sha256").update(bot.token).digest()))
  if (!match) return null
  if ([config.orcaSyncToken, process.env.MAIMEMO_API_TOKEN?.trim(), config.telegramToken, config.analysisApiKey,
      config.hermesApiKey, config.openaiApiKey].includes(supplied)) return null
  const hash = digest.toString("hex")
  if (queryOne(`SELECT 1 FROM mobile_access_tokens WHERE token_hash=?
    UNION ALL SELECT 1 FROM mobile_refresh_tokens WHERE token_hash=?
    UNION ALL SELECT 1 FROM maimemo_config WHERE api_key=?`, [hash, hash, supplied])) return null
  return { name: match.name }
}

export class ProgressError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const text = (max: number) => z.string().trim().min(1).max(max).refine(v => !unsafeDisplayText(v))
const fields = {
  stage: text(120).optional(),
  progressPercent: z.int().min(0).max(100).optional(),
}
const edit = z.strictObject({ ...fields, summary: text(2000).optional(), nextStep: text(1000).nullish() })
const create = edit.extend({
  summary: text(2000),
  sourceRef: text(255).refine(v => !/[\p{Cc}\p{Cf}]|(?:^|\s)\/|(?:^|\/)\.\.(?:\/|$)|[?#].*=/u.test(v.normalize("NFKC"))).optional(),
  authorType: z.enum(["user", "bot"]).optional(),
})
const patch = z.strictObject({ ...fields, allowBotAutoProgress: z.boolean().optional(), reason: text(500).optional() })

function project(id: string) {
  const row = getProjectById(id)
  if (!row || !contextSourcesVisible(row.source_event_id, row.state_event_id)) throw new ProgressError(404, "project_not_found")
  return row
}

function audit(projectId: string, type: string, payload: Record<string, unknown>, bot = false) {
  return insertEvent({ source: bot ? "system" : "web", type, timestamp: new Date().toISOString(),
    payload: { projectId, ...payload }, metadata: { purpose: "project_management", visibility: "user" } }).id
}

export function patchProgressSettings(id: string, body: unknown) {
  const parsed = patch.safeParse(body)
  if (!parsed.success || !Object.keys(parsed.data).some(k => k !== "reason")) throw new ProgressError(400, "invalid_patch")
  const data = parsed.data
  return withImmediateTransaction(() => {
    project(id)
    rejectSecrets(data)
    const eventId = audit(id, "project_progress_settings", data)
    const fence = queryOne("SELECT coalesce(max(seq),0) AS seq FROM project_progress_entries WHERE project_id=?", [id]).seq
    run(`UPDATE projects SET allow_bot_auto_progress=coalesce(?,allow_bot_auto_progress),
      manual_stage=coalesce(?,manual_stage),stage_after=coalesce(?,stage_after),
      manual_percent=coalesce(?,manual_percent),percent_after=coalesce(?,percent_after),updated_at=datetime('now')
      WHERE id=?`, [data.allowBotAutoProgress == null ? null : Number(data.allowBotAutoProgress),
      data.stage ?? null, data.stage === undefined ? null : fence, data.progressPercent ?? null,
      data.progressPercent === undefined ? null : fence, id])
    return { eventId, project: project(id) }
  })
}

interface ProgressRow {
  id: string
  projectId: string
  summary: string
  stage: string | null
  progressPercent: number | null
  nextStep: string | null
  authorType: "user" | "bot"
  authorName: string
  sourceRef: string | null
  status: "active" | "reverted"
  previousProjectSnapshot: string
  createdAt: string
  updatedAt: string
}

const select = `SELECT id,project_id AS projectId,summary,stage,progress_percent AS progressPercent,
  next_step AS nextStep,author_type AS authorType,author_name AS authorName,source_ref AS sourceRef,
  status,previous_project_snapshot AS previousProjectSnapshot,created_at AS createdAt,updated_at AS updatedAt
  FROM project_progress_entries WHERE project_id=?`

function entry(projectId: string, id: string) {
  const row = queryOne<ProgressRow>(select + " AND id=?", [projectId, id])
  if (!row) throw new ProgressError(404, "entry_not_found")
  return decode(row)
}
function decode(row: ProgressRow) {
  return { ...row, previousProjectSnapshot: JSON.parse(row.previousProjectSnapshot) }
}

export function listProgress(id: string, params: URLSearchParams) {
  project(id)
  const page = z.strictObject({ status: z.enum(["active","reverted"]).default("active"),
    limit: z.coerce.number().int().min(1).max(100).default(30), offset: z.coerce.number().int().nonnegative().default(0),
  }).safeParse(Object.fromEntries(params))
  if (!page.success) throw new ProgressError(400, "invalid_page")
  const { status, limit, offset } = page.data
  const rows = query<ProgressRow>(select + " AND status=? ORDER BY seq DESC LIMIT ? OFFSET ?", [id, status, limit, offset])
  const { total } = queryOne("SELECT count(*) total FROM project_progress_entries WHERE project_id=? AND status=?", [id, status])
  return { items: rows.map(decode), total, limit, offset }
}

function rejectSecrets(fields: object) {
  const secrets = [process.env.MAIMEMO_API_TOKEN?.trim(), queryOne("SELECT api_key FROM maimemo_config WHERE id=1")?.api_key,
    ...botIdentities().map(bot => bot.token)]
  for (const value of Object.values(fields)) {
    if (typeof value !== "string") continue
    if (secrets.some(secret => secret && value.includes(secret))) throw new ProgressError(400, "invalid_progress")
    for (const token of value.match(/[A-Za-z0-9_-]{43}/g) ?? []) {
      const hash = createHash("sha256").update(token).digest("hex")
      if (queryOne('SELECT 1 FROM mobile_access_tokens WHERE token_hash=? UNION ALL SELECT 1 FROM mobile_refresh_tokens WHERE token_hash=?',
        [hash, hash])) throw new ProgressError(400, "invalid_progress")
    }
  }
}

export function writeProgress(id: string, body: unknown, identity?: { name: string }) {
  const parsed = create.safeParse(body)
  if (!parsed.success) throw new ProgressError(400, "invalid_progress")
  const data = parsed.data
  const bot = !!identity
  const authorName = identity?.name ?? "User"
  const authorType = bot ? "bot" : "user"
  if (data.authorType && data.authorType !== authorType) throw new ProgressError(403, "author_forbidden")
  return withImmediateTransaction(() => {
    const before = project(id)
    if (bot && !before.allowBotAutoProgress) throw new ProgressError(403, "bot_auto_progress_disabled")
    rejectSecrets({ summary: data.summary, stage: data.stage, nextStep: data.nextStep, sourceRef: data.sourceRef, name: identity?.name })
    const entryId = randomUUID()
    const eventId = audit(id, "project_progress_added", { ...data, entryId, authorType, authorName }, bot)
    const timestamp = new Date().toISOString()
    run(`INSERT INTO project_progress_entries(id,project_id,summary,stage,progress_percent,next_step,
      author_type,author_name,source_ref,previous_project_snapshot,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [entryId, id, data.summary, data.stage ?? null, data.progressPercent ?? null,
      data.nextStep ?? null, authorType, authorName, data.sourceRef ?? null,
      JSON.stringify({ stage: before.stage, progressPercent: before.progressPercent }), timestamp, timestamp])
    run("UPDATE projects SET updated_at=datetime('now') WHERE id=?", [id])
    return bot ? { entryId, status: "active" } : { eventId, entry: entry(id, entryId), project: project(id) }
  })
}

export function changeProgress(id: string, entryId: string, body: unknown, revert: boolean) {
  const parsed = edit.safeParse(body)
  if (!parsed.success || Boolean(Object.keys(parsed.data).length) === revert) throw new ProgressError(400, "invalid_progress")
  const data = parsed.data
  return withImmediateTransaction(() => {
    const before = project(id)
    const old = entry(id, entryId)
    if (old.status === "reverted") {
      if (!revert) throw new ProgressError(409, "already_reverted")
      return { eventId: null, entry: old, project: before }
    }
    rejectSecrets(data)
    const eventId = audit(id, revert ? "project_progress_reverted" : "project_progress_edited", { entryId, ...data })
    run(`UPDATE project_progress_entries SET summary=?,stage=?,progress_percent=?,next_step=?,status=?,updated_at=?
      WHERE project_id=? AND id=? AND status='active'`, [data.summary ?? old.summary, data.stage ?? old.stage,
      data.progressPercent ?? old.progressPercent, data.nextStep === undefined ? old.nextStep : data.nextStep,
      revert ? "reverted" : "active", new Date().toISOString(), id, entryId])
    run("UPDATE projects SET updated_at=datetime('now') WHERE id=?", [id])
    return { eventId, entry: entry(id, entryId), project: project(id) }
  })
}
