import { z } from "zod"
import { query, queryOne, run, withImmediateTransaction } from "../../infra/db/pool.js"
import { insertEvent } from "../event/store.js"
import {
  DEFAULT_REMINDER_PREFERENCES,
  makeDeliveryKey,
  REMINDER_DEFAULT_WINDOW_HOURS,
  REMINDER_MAX_WINDOW_HOURS,
  REMINDER_MIN_WINDOW_HOURS,
  type ReminderActionInput,
  type ReminderCandidate,
  type ReminderPreferences,
  type ReminderStateDto,
  type ReminderStateRow,
  type ReminderStateStatus,
} from "./types.js"

const REMINDERS_SCOPE = "reminders"
const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/
const RFC3339_REGEX = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/

export class ReminderValidationError extends Error {
  constructor(message = "invalid_reminder_request") {
    super(message)
  }
}

export class ReminderNotFoundError extends Error {
  constructor(message = "reminder_not_found") {
    super(message)
  }
}

export function parseIsoUtcTimestamp(value: string): string | null {
  const match = RFC3339_REGEX.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] === undefined ? 0 : Number(match[6])
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null
  }
  const calendarCheck = new Date(Date.UTC(year, month - 1, day))
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null
  }
  const offset = match[8]
  if (offset !== "Z") {
    const offHour = Number(offset.slice(1, 3))
    const offMin = Number(offset.slice(4, 6))
    if (offHour > 23 || offMin > 59) return null
  }
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return null
  return new Date(ms).toISOString()
}

const isoUtcField = z.string().transform((value, ctx) => {
  const parsed = parseIsoUtcTimestamp(value)
  if (!parsed) {
    ctx.addIssue({ code: "custom", message: "invalid ISO timestamp" })
    return z.NEVER
  }
  return parsed
})

const timeField = z.string().regex(HHMM_REGEX)
const leadMinutesField = z.int().min(0).max(1440)

const storedPreferencesSchema = z.object({
  enabled: z.boolean().optional(),
  mutedUntil: isoUtcField.nullable().optional(),
  calendarEnabled: z.boolean().optional(),
  todoEnabled: z.boolean().optional(),
  todoReminderTime: timeField.optional(),
  studyBlockEnabled: z.boolean().optional(),
  studyBlockLeadMinutes: leadMinutesField.optional(),
  timetableEnabled: z.boolean().optional(),
  timetableLeadMinutes: leadMinutesField.optional(),
  vocabCheckinEnabled: z.boolean().optional(),
  vocabCheckinTime: timeField.optional(),
  sleepCutoffEnabled: z.boolean().optional(),
  orcaNeedsYouEnabled: z.boolean().optional(),
})

const preferencesPatchSchema = z.strictObject({
  enabled: z.boolean().optional(),
  mutedUntil: isoUtcField.nullable().optional(),
  calendarEnabled: z.boolean().optional(),
  todoEnabled: z.boolean().optional(),
  todoReminderTime: timeField.optional(),
  studyBlockEnabled: z.boolean().optional(),
  studyBlockLeadMinutes: leadMinutesField.optional(),
  timetableEnabled: z.boolean().optional(),
  timetableLeadMinutes: leadMinutesField.optional(),
  vocabCheckinEnabled: z.boolean().optional(),
  vocabCheckinTime: timeField.optional(),
  sleepCutoffEnabled: z.boolean().optional(),
  orcaNeedsYouEnabled: z.boolean().optional(),
})

const dismissActionSchema = z.strictObject({
  action: z.literal("dismiss"),
})

const snoozeActionSchema = z.strictObject({
  action: z.literal("snooze"),
  snoozeMinutes: z.int().min(1).max(1440).default(15),
})

const muteActionSchema = z.strictObject({
  action: z.literal("mute"),
  muteHours: z.int().min(1).max(168).default(24),
})

const reminderActionSchema = z.discriminatedUnion("action", [
  dismissActionSchema,
  snoozeActionSchema,
  muteActionSchema,
])

export function parseReminderWindowHours(searchParams: URLSearchParams): number {
  const values = searchParams.getAll("windowHours")
  if (values.length === 0) return REMINDER_DEFAULT_WINDOW_HOURS
  if (values.length > 1) throw new ReminderValidationError("invalid_reminder_query")
  const raw = values[0]
  if (!/^\d+$/.test(raw)) throw new ReminderValidationError("invalid_reminder_query")
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < REMINDER_MIN_WINDOW_HOURS || parsed > REMINDER_MAX_WINDOW_HOURS) {
    throw new ReminderValidationError("invalid_reminder_query")
  }
  return parsed
}

export function parseReminderAction(input: unknown): ReminderActionInput {
  const parsed = reminderActionSchema.safeParse(input)
  if (!parsed.success) throw new ReminderValidationError("invalid_reminder_action")
  return parsed.data
}

export function readReminderPreferences(): ReminderPreferences {
  const row = queryOne<{ overrides: string }>(
    "SELECT overrides FROM runtime_settings WHERE scope = ?",
    [REMINDERS_SCOPE],
  )
  if (!row) return { ...DEFAULT_REMINDER_PREFERENCES }
  try {
    const parsed = storedPreferencesSchema.safeParse(JSON.parse(row.overrides))
    if (!parsed.success) return { ...DEFAULT_REMINDER_PREFERENCES }
    return {
      ...DEFAULT_REMINDER_PREFERENCES,
      ...parsed.data,
    }
  } catch {
    return { ...DEFAULT_REMINDER_PREFERENCES }
  }
}

export function updateReminderPreferences(
  input: unknown,
  nowMs: number,
): { preferences: ReminderPreferences; muted: boolean; mutedUntil: string | null } {
  const parsed = preferencesPatchSchema.safeParse(input)
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    throw new ReminderValidationError("invalid_reminder_preferences")
  }

  const nowIso = new Date(nowMs).toISOString()
  let nextPreferences: ReminderPreferences = DEFAULT_REMINDER_PREFERENCES
  withImmediateTransaction(() => {
    const currentRow = queryOne<{ overrides: string }>(
      "SELECT overrides FROM runtime_settings WHERE scope = ?",
      [REMINDERS_SCOPE],
    )
    let currentOverrides: Record<string, unknown> = {}
    if (currentRow) {
      try {
        const parsedCurrent = storedPreferencesSchema.safeParse(JSON.parse(currentRow.overrides))
        if (parsedCurrent.success) currentOverrides = parsedCurrent.data
      } catch {
        currentOverrides = {}
      }
    }
    const mergedOverrides = { ...currentOverrides, ...parsed.data }
    nextPreferences = { ...DEFAULT_REMINDER_PREFERENCES, ...mergedOverrides }

    insertEvent({
      source: "web",
      type: "runtime_settings_updated",
      timestamp: nowIso,
      payload: { scope: REMINDERS_SCOPE },
      metadata: { visibility: "private" },
    })
    run(
      `INSERT INTO runtime_settings (scope, overrides)
       VALUES (?, ?)
       ON CONFLICT(scope) DO UPDATE SET overrides = excluded.overrides`,
      [REMINDERS_SCOPE, JSON.stringify(mergedOverrides)],
    )
  })

  const muted = isGlobalMuted(nextPreferences, nowMs)
  return {
    preferences: nextPreferences,
    muted,
    mutedUntil: muted ? nextPreferences.mutedUntil : null,
  }
}

export function isGlobalMuted(preferences: ReminderPreferences, nowMs: number): boolean {
  if (!preferences.mutedUntil) return false
  const mutedUntilMs = Date.parse(preferences.mutedUntil)
  return Number.isFinite(mutedUntilMs) && mutedUntilMs > nowMs
}

export function listReminderStates(): Map<string, ReminderStateRow> {
  const rows = query<ReminderStateRow>("SELECT * FROM reminder_states")
  return new Map(rows.map((row) => [row.reminder_key, row]))
}

export function getReminderState(reminderKey: string): ReminderStateRow | null {
  return queryOne<ReminderStateRow>(
    "SELECT * FROM reminder_states WHERE reminder_key = ?",
    [reminderKey],
  )
}

export function toReminderStateDto(row: ReminderStateRow): ReminderStateDto {
  return {
    reminderKey: row.reminder_key,
    status: row.status,
    effectiveFireAt: row.effective_fire_at,
    deliveryKey: makeDeliveryKey(row.reminder_key, row.effective_fire_at),
    snoozedUntil: row.snoozed_until,
    mutedUntil: row.muted_until,
    dismissedAt: row.dismissed_at,
    updatedAt: row.updated_at,
  }
}

export function saveReminderStateAction(
  candidate: ReminderCandidate,
  action: ReminderActionInput,
  nowMs: number,
): ReminderStateDto {
  const nowIso = new Date(nowMs).toISOString()

  return withImmediateTransaction(() => {
    const existing = getReminderState(candidate.reminderKey)
    let status: ReminderStateStatus
    let effectiveFireAt: string
    let snoozedUntil: string | null = null
    let mutedUntil: string | null = null
    let dismissedAt: string | null = null

    if (action.action === "dismiss") {
      status = "dismissed"
      dismissedAt = nowIso
      effectiveFireAt = existing?.status === "snoozed" && existing.snoozed_until
        ? existing.snoozed_until
        : candidate.fireAt
    } else if (action.action === "snooze") {
      status = "snoozed"
      snoozedUntil = new Date(nowMs + action.snoozeMinutes * 60_000).toISOString()
      effectiveFireAt = snoozedUntil
    } else {
      status = "muted"
      mutedUntil = new Date(nowMs + action.muteHours * 3_600_000).toISOString()
      effectiveFireAt = candidate.fireAt
    }

    insertEvent({
      source: "web",
      type: "reminder_state_updated",
      timestamp: nowIso,
      payload: {
        reminder_key: candidate.reminderKey,
        source_kind: candidate.sourceKind,
        action: action.action,
        status,
      },
      metadata: { visibility: "private" },
    })

    run(
      `INSERT INTO reminder_states (
         reminder_key, source_kind, source_id, occurrence_key,
         effective_fire_at, status, snoozed_until, muted_until, dismissed_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(reminder_key) DO UPDATE SET
         source_kind = excluded.source_kind,
         source_id = excluded.source_id,
         occurrence_key = excluded.occurrence_key,
         effective_fire_at = excluded.effective_fire_at,
         status = excluded.status,
         snoozed_until = excluded.snoozed_until,
         muted_until = excluded.muted_until,
         dismissed_at = excluded.dismissed_at,
         updated_at = excluded.updated_at`,
      [
        candidate.reminderKey,
        candidate.sourceKind,
        candidate.sourceId,
        candidate.occurrenceKey,
        effectiveFireAt,
        status,
        snoozedUntil,
        mutedUntil,
        dismissedAt,
        nowIso,
      ],
    )

    const saved = getReminderState(candidate.reminderKey)!
    return toReminderStateDto(saved)
  })
}
