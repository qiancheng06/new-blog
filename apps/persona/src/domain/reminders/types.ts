export const REMINDER_SOURCE_KINDS = [
  "calendar",
  "todo",
  "study_block",
  "timetable",
  "vocab_checkin",
  "sleep_cutoff",
  "orca_needs_you",
] as const

export type ReminderSourceKind = (typeof REMINDER_SOURCE_KINDS)[number]

export const REMINDER_STATUSES = [
  "active",
  "snoozed",
  "dismissed",
  "muted",
] as const

export type ReminderStateStatus = (typeof REMINDER_STATUSES)[number]

export type ReminderActiveStatus = "active" | "snoozed"
export type ReminderSeverity = "normal" | "high"

export interface ReminderPreferences {
  enabled: boolean
  mutedUntil: string | null
  calendarEnabled: boolean
  todoEnabled: boolean
  todoReminderTime: string
  studyBlockEnabled: boolean
  studyBlockLeadMinutes: number
  timetableEnabled: boolean
  timetableLeadMinutes: number
  vocabCheckinEnabled: boolean
  vocabCheckinTime: string
  sleepCutoffEnabled: boolean
  orcaNeedsYouEnabled: boolean
}

export const DEFAULT_REMINDER_PREFERENCES: ReminderPreferences = {
  enabled: true,
  mutedUntil: null,
  calendarEnabled: true,
  todoEnabled: true,
  todoReminderTime: "09:00",
  studyBlockEnabled: true,
  studyBlockLeadMinutes: 10,
  timetableEnabled: true,
  timetableLeadMinutes: 15,
  vocabCheckinEnabled: true,
  vocabCheckinTime: "22:00",
  sleepCutoffEnabled: true,
  orcaNeedsYouEnabled: true,
}

export interface ReminderStateRow {
  reminder_key: string
  source_kind: ReminderSourceKind
  source_id: string
  occurrence_key: string
  effective_fire_at: string
  status: ReminderStateStatus
  snoozed_until: string | null
  muted_until: string | null
  dismissed_at: string | null
  updated_at: string
}

export interface ReminderStateDto {
  reminderKey: string
  status: ReminderStateStatus
  effectiveFireAt: string
  deliveryKey: string
  snoozedUntil: string | null
  mutedUntil: string | null
  dismissedAt: string | null
  updatedAt: string
}

export interface ReminderItemDto {
  reminderKey: string
  deliveryKey: string
  sourceKind: ReminderSourceKind
  sourceId: string
  title: string
  body: string
  scheduledAt: string
  fireAt: string
  effectiveFireAt: string
  status: ReminderActiveStatus
  targetRoute: string
  severity: ReminderSeverity
  muted: boolean
}

export interface RemindersResponse {
  now: string
  windowHours: number
  muted: boolean
  mutedUntil: string | null
  preferences: ReminderPreferences
  unreadCount: number
  due: ReminderItemDto[]
  upcoming: ReminderItemDto[]
}

export type ReminderActionInput =
  | { action: "dismiss" }
  | { action: "snooze"; snoozeMinutes: number }
  | { action: "mute"; muteHours: number }

export interface ReminderCandidate {
  reminderKey: string
  sourceKind: ReminderSourceKind
  sourceId: string
  occurrenceKey: string
  title: string
  body: string
  scheduledAt: string
  fireAt: string
  fireAtMs: number
  sourceEndMs: number | null
  expiresAfterLookback: boolean
  targetRoute: string
  severity: ReminderSeverity
}

export const REMINDER_DEFAULT_WINDOW_HOURS = 48
export const REMINDER_MIN_WINDOW_HOURS = 1
export const REMINDER_MAX_WINDOW_HOURS = 168
export const REMINDER_LIST_LIMIT = 100
export const REMINDER_LOOKBACK_HOURS = 24
export const REMINDER_LOOKBACK_MS = REMINDER_LOOKBACK_HOURS * 3_600_000

export function makeDeliveryKey(reminderKey: string, effectiveFireAt: string): string {
  return `${reminderKey}@${effectiveFireAt}`
}
