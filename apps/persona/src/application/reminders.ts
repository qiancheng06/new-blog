import { findLiveReminderCandidate, projectReminders } from "../domain/reminders/projection.js"
import type { AdjustReminder } from "./life/weather/index.js"
import {
  parseReminderAction,
  parseReminderWindowHours,
  readReminderPreferences,
  ReminderNotFoundError,
  ReminderValidationError,
  saveReminderStateAction,
  updateReminderPreferences,
} from "../domain/reminders/store.js"
import type {
  ReminderPreferences,
  RemindersResponse,
  ReminderStateDto,
} from "../domain/reminders/types.js"

export {
  parseReminderWindowHours,
  ReminderNotFoundError,
  ReminderValidationError,
}

export function getReminders(options: {
  adjust?: AdjustReminder
  windowHours?: number
  now?: Date
} = {}): RemindersResponse {
  return projectReminders({
    adjust: options.adjust,
    now: options.now ?? new Date(),
    windowHours: options.windowHours,
  })
}

export function applyReminderAction(options: {
  adjust?: AdjustReminder
  reminderKey: string
  input: unknown
  now?: Date
}): { ok: true; state: ReminderStateDto } {
  const reminderKey = options.reminderKey
  if (!reminderKey || !reminderKey.trim()) {
    throw new ReminderValidationError("invalid_reminder_key")
  }
  const action = parseReminderAction(options.input)
  const nowMs = (options.now ?? new Date()).getTime()
  const prefs = readReminderPreferences()
  const raw = findLiveReminderCandidate(reminderKey, nowMs, prefs)
  const candidate = raw && options.adjust ? options.adjust(raw) : raw
  if (!candidate) {
    throw new ReminderNotFoundError("reminder_not_found")
  }
  const state = saveReminderStateAction(candidate, action, nowMs)
  return { ok: true, state }
}

export function updatePreferences(options: {
  input: unknown
  now?: Date
}): {
  ok: true
  preferences: ReminderPreferences
  muted: boolean
  mutedUntil: string | null
} {
  const nowMs = (options.now ?? new Date()).getTime()
  const result = updateReminderPreferences(options.input, nowMs)
  return {
    ok: true,
    ...result,
  }
}
