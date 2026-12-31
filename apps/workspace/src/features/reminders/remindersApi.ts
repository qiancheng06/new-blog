import {
  getPersonaJson,
  PersonaApiError,
  postPersonaJson,
  putPersonaJson,
} from "../../shared/api/personaApi"

export const REMINDERS_CHANGED_EVENT = "persona-reminders-changed"
export const DEFAULT_REMINDERS_WINDOW_HOURS = 48

export type ReminderSource =
  | "calendar"
  | "todo"
  | "study_block"
  | "timetable"
  | "vocab_checkin"
  | "sleep_cutoff"
  | "orca_needs_you"
  | (string & {})

export type ReminderPriority = "high" | "normal" | "low"

export type ReminderBadgeTone =
  | "emerald"
  | "blue"
  | "amber"
  | "red"
  | "violet"
  | "neutral"

export interface ReminderItem {
  key: string
  source: ReminderSource
  title: string
  summary: string
  triggerAt: string
  dueAt: string | null
  targetRoute: string
  status: string
  priority: ReminderPriority
}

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

export type ReminderPreferencesPatch = Partial<ReminderPreferences>

export interface RemindersFeed {
  now: string
  windowHours: number
  muted: boolean
  mutedUntil: string | null
  preferences: ReminderPreferences
  unreadCount: number
  due: ReminderItem[]
  upcoming: ReminderItem[]
  degraded: boolean
}

export type ReminderActionInput =
  | { action: "dismiss" }
  | { action: "snooze"; snoozeMinutes?: number }
  | { action: "mute"; muteHours?: number }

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
  vocabCheckinTime: "21:30",
  sleepCutoffEnabled: true,
  orcaNeedsYouEnabled: true,
}

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function notifyRemindersChanged(): void {
  if (typeof window === "undefined") return
  try {
    window.dispatchEvent(new Event(REMINDERS_CHANGED_EVENT))
  } catch {
    // Ignore event dispatch errors in restricted runtimes.
  }
}

export function buildRemindersListPath(windowHours = DEFAULT_REMINDERS_WINDOW_HOURS): string {
  const clamped = Number.isFinite(windowHours)
    ? Math.max(1, Math.min(168, Math.round(windowHours)))
    : DEFAULT_REMINDERS_WINDOW_HOURS
  return `/api/reminders?windowHours=${clamped}`
}

export function buildReminderActionPath(key: string): string {
  return `/api/reminders/${encodeURIComponent(key)}/action`
}

export function createDegradedRemindersFeed(
  windowHours = DEFAULT_REMINDERS_WINDOW_HOURS,
  now = new Date().toISOString(),
): RemindersFeed {
  return {
    now,
    windowHours,
    muted: false,
    mutedUntil: null,
    preferences: { ...DEFAULT_REMINDER_PREFERENCES },
    unreadCount: 0,
    due: [],
    upcoming: [],
    degraded: true,
  }
}

export function defaultRouteForReminderSource(source: string): string {
  switch (source) {
    case "calendar":
      return "/calendar"
    case "todo":
      return "/plan?tab=actions"
    case "study_block":
    case "timetable":
    case "vocab_checkin":
    case "sleep_cutoff":
      return "/study"
    case "orca_needs_you":
      return "/plan?tab=projects"
    default:
      return "/plan?tab=actions"
  }
}

export function sanitizeReminderTargetRoute(
  raw: string | null | undefined,
  fallbackSource?: string,
): string {
  const fallback = defaultRouteForReminderSource(fallbackSource ?? "")
  if (typeof raw !== "string") return fallback
  const trimmed = raw.trim()
  if (!trimmed) return fallback
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback
  }
  if (/[\u0000-\u001f]/.test(trimmed)) return fallback
  return trimmed
}

export function normalizeReminderPreferences(raw: unknown): ReminderPreferences {
  if (!isPlainObject(raw)) {
    return { ...DEFAULT_REMINDER_PREFERENCES }
  }
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_REMINDER_PREFERENCES.enabled,
    mutedUntil: toOptionalIso(raw.mutedUntil),
    calendarEnabled:
      typeof raw.calendarEnabled === "boolean"
        ? raw.calendarEnabled
        : DEFAULT_REMINDER_PREFERENCES.calendarEnabled,
    todoEnabled:
      typeof raw.todoEnabled === "boolean"
        ? raw.todoEnabled
        : DEFAULT_REMINDER_PREFERENCES.todoEnabled,
    todoReminderTime: toCleanHhmm(raw.todoReminderTime, DEFAULT_REMINDER_PREFERENCES.todoReminderTime),
    studyBlockEnabled:
      typeof raw.studyBlockEnabled === "boolean"
        ? raw.studyBlockEnabled
        : DEFAULT_REMINDER_PREFERENCES.studyBlockEnabled,
    studyBlockLeadMinutes: toNonNegativeInt(
      raw.studyBlockLeadMinutes,
      DEFAULT_REMINDER_PREFERENCES.studyBlockLeadMinutes,
      1440,
    ),
    timetableEnabled:
      typeof raw.timetableEnabled === "boolean"
        ? raw.timetableEnabled
        : DEFAULT_REMINDER_PREFERENCES.timetableEnabled,
    timetableLeadMinutes: toNonNegativeInt(
      raw.timetableLeadMinutes,
      DEFAULT_REMINDER_PREFERENCES.timetableLeadMinutes,
      1440,
    ),
    vocabCheckinEnabled:
      typeof raw.vocabCheckinEnabled === "boolean"
        ? raw.vocabCheckinEnabled
        : DEFAULT_REMINDER_PREFERENCES.vocabCheckinEnabled,
    vocabCheckinTime: toCleanHhmm(raw.vocabCheckinTime, DEFAULT_REMINDER_PREFERENCES.vocabCheckinTime),
    sleepCutoffEnabled:
      typeof raw.sleepCutoffEnabled === "boolean"
        ? raw.sleepCutoffEnabled
        : DEFAULT_REMINDER_PREFERENCES.sleepCutoffEnabled,
    orcaNeedsYouEnabled:
      typeof raw.orcaNeedsYouEnabled === "boolean"
        ? raw.orcaNeedsYouEnabled
        : DEFAULT_REMINDER_PREFERENCES.orcaNeedsYouEnabled,
  }
}

export function normalizeReminderItem(raw: unknown): ReminderItem | null {
  if (!isPlainObject(raw)) return null
  const key = toCleanString(raw.reminderKey ?? raw.key ?? raw.id)
  const title = toCleanString(raw.title)
  if (!key || !title) return null

  const source = (toCleanString(raw.sourceKind ?? raw.source) || "todo") as ReminderSource
  const summary = toCleanString(raw.summary ?? raw.body ?? raw.description)
  const triggerAt = toCleanString(raw.effectiveFireAt ?? raw.fireAt ?? raw.triggerAt ?? raw.dueAt ?? raw.remindAt)
  const dueAt = toCleanString(raw.scheduledAt ?? raw.dueAt ?? raw.triggerAt) || null
  const targetRoute = sanitizeReminderTargetRoute(
    typeof raw.targetRoute === "string" ? raw.targetRoute : null,
    source,
  )
  const status = toCleanString(raw.status) || "due"
  const rawPriority = toCleanString(raw.severity ?? raw.priority).toLowerCase()
  const priority: ReminderPriority =
    rawPriority === "high" || rawPriority === "urgent"
      ? "high"
      : rawPriority === "low"
        ? "low"
        : "normal"

  return {
    key,
    source,
    title,
    summary,
    triggerAt,
    dueAt,
    targetRoute,
    status,
    priority,
  }
}

export function isReminderMuted(
  muted: boolean | undefined,
  mutedUntil: string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (muted === true) return true
  if (!mutedUntil) return false
  const untilMs = Date.parse(mutedUntil)
  return Number.isFinite(untilMs) && untilMs > nowMs
}

export function normalizeRemindersFeed(
  raw: unknown,
  fallbackWindowHours = DEFAULT_REMINDERS_WINDOW_HOURS,
): RemindersFeed {
  if (!isPlainObject(raw)) {
    return createDegradedRemindersFeed(fallbackWindowHours)
  }
  const now = toCleanString(raw.now) || new Date().toISOString()
  const nowMs = Date.parse(now)
  const windowHours = toNonNegativeInt(raw.windowHours, fallbackWindowHours, 168) || fallbackWindowHours
  const preferences = normalizeReminderPreferences(raw.preferences)
  const mutedUntil = toOptionalIso(raw.mutedUntil) ?? preferences.mutedUntil
  const muted = isReminderMuted(
    typeof raw.muted === "boolean" ? raw.muted : undefined,
    mutedUntil,
    Number.isFinite(nowMs) ? nowMs : Date.now(),
  )
  const due = Array.isArray(raw.due)
    ? raw.due.map(normalizeReminderItem).filter((item): item is ReminderItem => item !== null)
    : []
  const upcoming = Array.isArray(raw.upcoming)
    ? raw.upcoming.map(normalizeReminderItem).filter((item): item is ReminderItem => item !== null)
    : []
  const unreadCount =
    typeof raw.unreadCount === "number" && Number.isFinite(raw.unreadCount) && raw.unreadCount >= 0
      ? Math.floor(raw.unreadCount)
      : due.length

  return {
    now,
    windowHours,
    muted,
    mutedUntil,
    preferences,
    unreadCount,
    due,
    upcoming,
    degraded: false,
  }
}

export async function fetchReminders(
  windowHours = DEFAULT_REMINDERS_WINDOW_HOURS,
): Promise<RemindersFeed> {
  try {
    const raw = await getPersonaJson<unknown>(buildRemindersListPath(windowHours))
    return normalizeRemindersFeed(raw, windowHours)
  } catch (error) {
    if (error instanceof PersonaApiError && (error.status === 404 || error.status === 405 || error.status === 501)) {
      return createDegradedRemindersFeed(windowHours)
    }
    return createDegradedRemindersFeed(windowHours)
  }
}

export async function performReminderAction(
  key: string,
  input: ReminderActionInput,
): Promise<RemindersFeed | null> {
  const cleanKey = key.trim()
  if (!cleanKey) return null
  try {
    const raw = await postPersonaJson<unknown>(buildReminderActionPath(cleanKey), input)
    notifyRemindersChanged()
    if (isPlainObject(raw) && (Array.isArray(raw.due) || Array.isArray(raw.upcoming))) {
      return normalizeRemindersFeed(raw)
    }
    return null
  } catch (error) {
    if (error instanceof PersonaApiError && (error.status === 404 || error.status === 405 || error.status === 501)) {
      return null
    }
    throw error
  }
}

export async function updateReminderPreferences(
  patch: ReminderPreferencesPatch,
): Promise<ReminderPreferences | null> {
  try {
    const raw = await putPersonaJson<unknown>("/api/reminders/preferences", patch)
    notifyRemindersChanged()
    if (isPlainObject(raw) && isPlainObject(raw.preferences)) {
      return normalizeReminderPreferences(raw.preferences)
    }
    return normalizeReminderPreferences(raw)
  } catch (error) {
    if (error instanceof PersonaApiError && (error.status === 404 || error.status === 405 || error.status === 501)) {
      return null
    }
    throw error
  }
}

export function formatReminderSourceBadge(source: string): {
  label: string
  tone: ReminderBadgeTone
} {
  switch (source) {
    case "calendar":
      return { label: "日程", tone: "blue" }
    case "todo":
      return { label: "待办", tone: "emerald" }
    case "study_block":
      return { label: "考研", tone: "emerald" }
    case "timetable":
      return { label: "课表", tone: "violet" }
    case "vocab_checkin":
      return { label: "墨墨", tone: "amber" }
    case "sleep_cutoff":
      return { label: "停笔", tone: "amber" }
    case "orca_needs_you":
      return { label: "Orca", tone: "red" }
    default:
      return { label: "提醒", tone: "neutral" }
  }
}

export function formatReminderRelativeTime(
  iso: string | null | undefined,
  nowIso?: string | null,
): string {
  if (!iso) return ""
  const targetMs = Date.parse(iso)
  if (!Number.isFinite(targetMs)) return ""
  const baseMs = nowIso ? Date.parse(nowIso) : Date.now()
  const refMs = Number.isFinite(baseMs) ? baseMs : Date.now()
  const diffMin = Math.round((targetMs - refMs) / 60_000)

  if (diffMin === 0) return "现在"
  if (diffMin < 0) {
    const abs = Math.abs(diffMin)
    if (abs < 2) return "刚刚"
    if (abs < 60) return `${abs} 分钟前`
    const hours = Math.floor(abs / 60)
    if (hours < 24) return `${hours} 小时前`
    return `${Math.floor(hours / 24)} 天前`
  }
  if (diffMin < 2) return "1 分钟内"
  if (diffMin < 60) return `${diffMin} 分钟后`
  const hours = Math.floor(diffMin / 60)
  if (hours < 24) return `${hours} 小时后`
  return `${Math.floor(hours / 24)} 天后`
}

export function formatReminderClockTime(iso: string | null | undefined): string {
  if (!iso) return ""
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ""
  return parsed.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

export function computeMuteUntilIso(
  mode: "1h" | "tonight",
  nowDate = new Date(),
): string {
  if (mode === "1h") {
    return new Date(nowDate.getTime() + 60 * 60 * 1000).toISOString()
  }
  // "Tonight": silence until the next 08:00 local time.
  const target = new Date(nowDate.getTime())
  if (target.getHours() >= 8) {
    target.setDate(target.getDate() + 1)
  }
  target.setHours(8, 0, 0, 0)
  return target.toISOString()
}

function toCleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function toOptionalIso(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed || null
}

function toCleanHhmm(value: unknown, fallback: string): string {
  if (typeof value === "string" && HHMM_RE.test(value.trim())) {
    return value.trim()
  }
  return fallback
}

function toNonNegativeInt(value: unknown, fallback: number, max: number): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.min(max, Math.floor(value))
  }
  return fallback
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}
