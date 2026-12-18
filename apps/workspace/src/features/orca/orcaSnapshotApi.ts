import { personaUrl } from "../../shared/api/personaApi"

export type OrcaItemStatus = "needs_you" | "in_progress" | "waiting" | "planned" | string

export interface OrcaSummaryStats {
  botsTotal: number
  itemsOpen: number
  needsYou: number
  inProgress: number
  waiting: number
  planned: number
  activeWorkers: number
}

export interface OrcaBotSummary {
  name: string
  agent: string
  paused: boolean
  openItems: number
  needsYou: number
  activeWorkers: number
}

export interface OrcaItemSummary {
  number: number | null
  botName: string
  title: string
  status: OrcaItemStatus
  needsDecision: boolean
  updatedAt: string
}

export interface OrcaSnapshotData {
  schemaVersion: number
  generatedAt: string
  sourceHost: string
  summary: OrcaSummaryStats
  bots: OrcaBotSummary[]
  items: OrcaItemSummary[]
}

export interface OrcaSnapshotResponse {
  configured: boolean
  stale: boolean
  staleAfterSeconds: number
  receivedAt: string | null
  snapshot: OrcaSnapshotData | null
}

export type OrcaSyncState = "ready" | "stale" | "disabled"

export interface OrcaItemStatusBadge {
  label: string
  tone: "needs" | "active" | "waiting" | "planned"
}

const DEFAULT_STALE_AFTER_SECONDS = 900

export function createEmptyOrcaSnapshotResponse(): OrcaSnapshotResponse {
  return {
    configured: false,
    stale: false,
    staleAfterSeconds: DEFAULT_STALE_AFTER_SECONDS,
    receivedAt: null,
    snapshot: null,
  }
}

export function isOrcaItemNeedsYou(
  item: Pick<OrcaItemSummary, "status" | "needsDecision">,
): boolean {
  return item.status === "needs_you" || item.needsDecision === true
}

/**
 * Sorts Orca items with `needs_you` / `needsDecision` first, then by `updatedAt` descending.
 * Does not mutate the input array.
 */
export function sortOrcaItems(items: readonly OrcaItemSummary[]): OrcaItemSummary[] {
  return [...items].sort((a, b) => {
    const aPriority = isOrcaItemNeedsYou(a) ? 0 : 1
    const bPriority = isOrcaItemNeedsYou(b) ? 0 : 1
    if (aPriority !== bPriority) return aPriority - bPriority

    const aTime = parseOrcaTimestampMs(a.updatedAt)
    const bTime = parseOrcaTimestampMs(b.updatedAt)
    if (aTime !== bTime) return bTime - aTime

    if (a.updatedAt !== b.updatedAt) {
      return b.updatedAt.localeCompare(a.updatedAt)
    }

    const aNum = a.number ?? Number.MAX_SAFE_INTEGER
    const bNum = b.number ?? Number.MAX_SAFE_INTEGER
    if (aNum !== bNum) return aNum - bNum

    return a.title.localeCompare(b.title)
  })
}

/**
 * Defensively normalizes `GET /api/orca/snapshot` responses so missing, unconfigured,
 * stale, partial, or malformed payloads never throw or leak unexpected fields.
 */
export function normalizeOrcaSnapshotResponse(raw: unknown): OrcaSnapshotResponse {
  if (!isPlainObject(raw)) {
    return createEmptyOrcaSnapshotResponse()
  }

  const configured = raw.configured === true
  const stale = raw.stale === true
  const staleAfterSeconds = toNonNegativeInt(raw.staleAfterSeconds, DEFAULT_STALE_AFTER_SECONDS)
  const receivedAt = toCleanString(raw.receivedAt) || null
  const snapshot = configured ? normalizeSnapshotData(raw.snapshot) : null

  return {
    configured,
    stale: Boolean(snapshot && stale),
    staleAfterSeconds,
    receivedAt,
    snapshot,
  }
}

export function shouldRenderHomeOrcaSection(
  data: OrcaSnapshotResponse | null | undefined,
): boolean {
  if (!data || !data.configured || !data.snapshot) return false
  return data.snapshot.items.length > 0 || data.snapshot.summary.activeWorkers > 0
}

export function getOrcaSyncState(
  data: OrcaSnapshotResponse | null | undefined,
): OrcaSyncState {
  if (!data || !data.configured || !data.snapshot) return "disabled"
  return data.stale ? "stale" : "ready"
}

export function formatOrcaItemStatus(
  item: Pick<OrcaItemSummary, "status" | "needsDecision">,
): OrcaItemStatusBadge {
  if (isOrcaItemNeedsYou(item)) {
    return { label: "待确认", tone: "needs" }
  }
  if (item.status === "in_progress") {
    return { label: "进行中", tone: "active" }
  }
  if (item.status === "waiting") {
    return { label: "等待中", tone: "waiting" }
  }
  if (item.status === "planned") {
    return { label: "计划中", tone: "planned" }
  }
  return { label: "跟进中", tone: "waiting" }
}

export function formatOrcaSyncTime(value: string | null | undefined): string {
  const clean = toCleanString(value)
  if (!clean) return ""
  const parsed = new Date(clean)
  if (Number.isNaN(parsed.getTime())) return ""
  return parsed.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

/**
 * Read-only fetch for `GET /api/orca/snapshot`.
 * Always degrades silently on 404, non-2xx, offline network errors, or non-JSON bodies.
 */
export async function fetchOrcaSnapshot(init?: RequestInit): Promise<OrcaSnapshotResponse> {
  try {
    const response = await fetch(personaUrl("/api/orca/snapshot"), {
      ...init,
      method: "GET",
      cache: init?.cache ?? "no-store",
      headers: {
        Accept: "application/json",
        ...init?.headers,
      },
    })
    if (!response.ok) {
      return createEmptyOrcaSnapshotResponse()
    }
    const payload = await response.json()
    return normalizeOrcaSnapshotResponse(payload)
  } catch {
    return createEmptyOrcaSnapshotResponse()
  }
}

function normalizeSnapshotData(raw: unknown): OrcaSnapshotData | null {
  if (!isPlainObject(raw)) return null

  const hasRecognizableField =
    typeof raw.schemaVersion === "number"
    || typeof raw.generatedAt === "string"
    || isPlainObject(raw.summary)
    || Array.isArray(raw.bots)
    || Array.isArray(raw.items)

  if (!hasRecognizableField) return null

  const bots = normalizeBots(raw.bots)
  const items = sortOrcaItems(normalizeItems(raw.items))
  const rawSummary = isPlainObject(raw.summary) ? raw.summary : {}

  const computedNeedsYou = items.filter(isOrcaItemNeedsYou).length
  const computedInProgress = items.filter((item) => item.status === "in_progress").length
  const computedWaiting = items.filter((item) => item.status === "waiting").length
  const computedPlanned = items.filter((item) => item.status === "planned").length
  const computedActiveWorkers = bots.reduce((sum, bot) => sum + bot.activeWorkers, 0)

  const summary: OrcaSummaryStats = {
    botsTotal: toNonNegativeInt(rawSummary.botsTotal, bots.length),
    itemsOpen: toNonNegativeInt(rawSummary.itemsOpen, items.length),
    needsYou: toNonNegativeInt(rawSummary.needsYou, computedNeedsYou),
    inProgress: toNonNegativeInt(rawSummary.inProgress, computedInProgress),
    waiting: toNonNegativeInt(rawSummary.waiting, computedWaiting),
    planned: toNonNegativeInt(rawSummary.planned, computedPlanned),
    activeWorkers: toNonNegativeInt(rawSummary.activeWorkers, computedActiveWorkers),
  }

  return {
    schemaVersion: toNonNegativeInt(raw.schemaVersion, 1),
    generatedAt: toCleanString(raw.generatedAt),
    sourceHost: toCleanString(raw.sourceHost),
    summary,
    bots,
    items,
  }
}

function normalizeBots(raw: unknown): OrcaBotSummary[] {
  if (!Array.isArray(raw)) return []
  const bots: OrcaBotSummary[] = []
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue
    const name = toCleanString(entry.name)
    if (!name) continue
    bots.push({
      name,
      agent: toCleanString(entry.agent),
      paused: entry.paused === true,
      openItems: toNonNegativeInt(entry.openItems, 0),
      needsYou: toNonNegativeInt(entry.needsYou, 0),
      activeWorkers: toNonNegativeInt(entry.activeWorkers, 0),
    })
  }
  return bots
}

function normalizeItems(raw: unknown): OrcaItemSummary[] {
  if (!Array.isArray(raw)) return []
  const items: OrcaItemSummary[] = []
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue
    const title = toCleanString(entry.title)
    if (!title) continue
    const rawStatus = toCleanString(entry.status).toLowerCase()
    const needsDecision = entry.needsDecision === true || rawStatus === "needs_you"
    const status = rawStatus || (needsDecision ? "needs_you" : "waiting")
    const num = typeof entry.number === "number" && Number.isFinite(entry.number) && entry.number >= 0
      ? Math.floor(entry.number)
      : null

    items.push({
      number: num,
      botName: toCleanString(entry.botName) || "Orca",
      title,
      status,
      needsDecision,
      updatedAt: toCleanString(entry.updatedAt),
    })
  }
  return items
}

function parseOrcaTimestampMs(value: string): number {
  if (!value) return Number.NEGATIVE_INFINITY
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed
}

function toNonNegativeInt(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return fallback
  }
  return Math.floor(value)
}

function toCleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}
