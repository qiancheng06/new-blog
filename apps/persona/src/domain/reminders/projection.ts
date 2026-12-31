import { query, queryOne } from "../../infra/db/pool.js"
import { unsafeDisplayText } from "../event/visibility.js"
import { findPlan } from "../study/plan.js"
import { addDays, dayCutoffHour, instant, minute, studyDay, timestamp } from "../study/time.js"
import { projectTimetableRange } from "../study/timetable.js"
import { listQualifiedVocabDays, readVocabPlanConfig } from "../study/vocab-plan.js"
import { isGlobalMuted, listReminderStates, parseIsoUtcTimestamp, readReminderPreferences } from "./store.js"
import {
  makeDeliveryKey,
  REMINDER_DEFAULT_WINDOW_HOURS,
  REMINDER_LIST_LIMIT,
  REMINDER_LOOKBACK_MS,
  type ReminderActiveStatus,
  type ReminderCandidate,
  type ReminderItemDto,
  type ReminderPreferences,
  type RemindersResponse,
  type ReminderStateRow,
} from "./types.js"

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/
const VISIBLE_TODO_SQL = `EXISTS (SELECT 1 FROM events e WHERE e.id = todos.source_event_id
  AND CASE WHEN json_valid(e.metadata) THEN json_type(e.metadata) = 'object' AND
    (json_type(e.metadata, '$.visibility') IS NULL OR json_extract(e.metadata, '$.visibility') = 'user') END)`

interface CalendarReminderRow {
  id: string
  title: string
  notes: string
  all_day: number
  start_at: string | null
  end_at: string | null
  start_date: string | null
  end_date: string | null
  reminder: string
}

interface TodoReminderRow {
  id: string
  title: string
  due_date: string
  reminder_time: string | null
  status: "open" | "waiting"
}

interface StudyBlockReminderRow {
  id: string
  title: string
  date: string
  starts_at: string
  ends_at: string
  subject_name: string
}

function shanghaiHHMM(ms: number): string {
  return timestamp(ms).slice(11, 16)
}

function studyDayInstant(studyDate: string, hhmm: string): number {
  const hour = Number(hhmm.slice(0, 2))
  const physicalDate = hour < dayCutoffHour ? addDays(studyDate, 1) : studyDate
  return instant(physicalDate, hhmm)
}

function collectCalendarCandidates(): ReminderCandidate[] {
  const rows = query<CalendarReminderRow>(
    `SELECT id, title, notes, all_day, start_at, end_at, start_date, end_date, reminder
     FROM calendar_events
     WHERE deleted_at IS NULL AND completed = 0 AND reminder <> '{"kind":"none"}'`,
  )
  const candidates: ReminderCandidate[] = []

  for (const row of rows) {
    let parsedReminder: unknown
    try {
      parsedReminder = JSON.parse(row.reminder)
    } catch {
      continue
    }
    if (!parsedReminder || typeof parsedReminder !== "object" || Array.isArray(parsedReminder)) continue
    const reminder = parsedReminder as Record<string, unknown>
    if (reminder.kind === "none") continue

    if (row.all_day === 0) {
      if (reminder.kind !== "before" || typeof reminder.minutes !== "number" ||
          !Number.isInteger(reminder.minutes) || reminder.minutes < 0) {
        continue
      }
      if (!row.start_at) continue
      const startMs = Date.parse(row.start_at)
      if (!Number.isFinite(startMs)) continue
      const endMs = row.end_at ? Date.parse(row.end_at) : NaN
      const fireAtMs = startMs - reminder.minutes * minute
      const occurrenceKey = row.start_at
      const reminderKey = `calendar:${row.id}:${occurrenceKey}`
      const scheduledAt = new Date(startMs).toISOString()
      const fireAt = new Date(fireAtMs).toISOString()
      const notes = row.notes.trim()
      const body = notes || `上海时间 ${shanghaiHHMM(startMs)}`
      candidates.push({
        reminderKey,
        sourceKind: "calendar",
        sourceId: row.id,
        occurrenceKey,
        title: row.title,
        body,
        scheduledAt,
        fireAt,
        fireAtMs,
        sourceEndMs: Number.isFinite(endMs) ? endMs : null,
        expiresAfterLookback: true,
        targetRoute: "/calendar",
        severity: "normal",
      })
    } else if (row.all_day === 1) {
      if (reminder.kind !== "allDayAt" || typeof reminder.time !== "string" || !HHMM_REGEX.test(reminder.time)) {
        continue
      }
      if (!row.start_date) continue
      let fireAtMs: number
      let endMs: number | null = null
      try {
        fireAtMs = instant(row.start_date, reminder.time)
        if (row.end_date) endMs = instant(row.end_date, "00:00")
      } catch {
        continue
      }
      const occurrenceKey = row.start_date
      const reminderKey = `calendar:${row.id}:${occurrenceKey}`
      const fireAt = new Date(fireAtMs).toISOString()
      const notes = row.notes.trim()
      const body = notes || `全天日程（${row.start_date}）`
      candidates.push({
        reminderKey,
        sourceKind: "calendar",
        sourceId: row.id,
        occurrenceKey,
        title: row.title,
        body,
        scheduledAt: fireAt,
        fireAt,
        fireAtMs,
        sourceEndMs: endMs,
        expiresAfterLookback: true,
        targetRoute: "/calendar",
        severity: "normal",
      })
    }
  }

  return candidates
}

function collectTodoCandidates(prefs: ReminderPreferences): ReminderCandidate[] {
  const rows = query<TodoReminderRow>(
    `SELECT todos.id, todos.title, todos.due_date, todos.status,
       CASE WHEN json_valid(origin.metadata) THEN
         CASE WHEN json_extract(origin.metadata, '$.origin') = 'weixin'
         THEN json_extract(origin.metadata, '$.reminder_time') END END AS reminder_time
     FROM todos JOIN events origin ON origin.id = todos.source_event_id
     WHERE todos.status IN ('open', 'waiting')
       AND todos.due_date IS NOT NULL
       AND ${VISIBLE_TODO_SQL}`,
  )
  const candidates: ReminderCandidate[] = []

  for (const row of rows) {
    let fireAtMs: number
    try {
      const time = row.reminder_time
      fireAtMs = instant(row.due_date, typeof time === "string" && HHMM_REGEX.test(time) ? time : prefs.todoReminderTime)
    } catch {
      continue
    }
    const fireAt = new Date(fireAtMs).toISOString()
    candidates.push({
      reminderKey: `todo:${row.id}:${row.due_date}`,
      sourceKind: "todo",
      sourceId: row.id,
      occurrenceKey: row.due_date,
      title: row.reminder_time ? "微信待办" : row.title,
      body: row.status === "waiting"
        ? `等待中待办 · 截止日期 ${row.due_date}`
        : `待办截止日期 ${row.due_date}`,
      scheduledAt: fireAt,
      fireAt,
      fireAtMs,
      sourceEndMs: null,
      expiresAfterLookback: false,
      targetRoute: "/plan?tab=actions",
      severity: "normal",
    })
  }

  // Exact-time watch tasks use the same preference, action and delivery pipeline.
  // Editing the title must not resurrect a dismissed occurrence.
  for (const { id, fireAt, revision } of query<{ id: string; fireAt: string; revision: number }>(
    `SELECT id, remind_at AS fireAt, reminder_revision AS revision FROM life_videos
     WHERE completed_at IS NULL AND remind_at IS NOT NULL`,
  )) {
    const occurrenceKey = "video:" + revision
    candidates.push({
      reminderKey: `todo:${id}:${occurrenceKey}`, sourceKind: "todo", sourceId: id, occurrenceKey,
      title: "待看视频", body: "打开今日查看", scheduledAt: fireAt, fireAt, fireAtMs: Date.parse(fireAt),
      sourceEndMs: null, expiresAfterLookback: false, targetRoute: "/", severity: "normal",
    })
  }
  return candidates
}

function collectStudyBlockCandidates(prefs: ReminderPreferences): ReminderCandidate[] {
  const plan = findPlan()
  if (!plan) return []
  const rows = query<StudyBlockReminderRow>(
    `SELECT b.id, b.title, b.date, b.starts_at, b.ends_at, s.name AS subject_name
     FROM study_blocks b
     JOIN study_subjects s ON s.id = b.subject_id AND s.plan_id = b.plan_id
     WHERE b.plan_id = ? AND b.status = 'scheduled' AND s.archived = 0`,
    [plan.id],
  )
  const candidates: ReminderCandidate[] = []

  for (const row of rows) {
    const startMs = Date.parse(row.starts_at)
    const endMs = Date.parse(row.ends_at)
    if (!Number.isFinite(startMs)) continue
    const fireAtMs = startMs - prefs.studyBlockLeadMinutes * minute
    const scheduledAt = new Date(startMs).toISOString()
    const fireAt = new Date(fireAtMs).toISOString()
    const timeRange = Number.isFinite(endMs)
      ? `${shanghaiHHMM(startMs)}-${shanghaiHHMM(endMs)}`
      : shanghaiHHMM(startMs)
    candidates.push({
      reminderKey: `study_block:${row.id}:${row.date}`,
      sourceKind: "study_block",
      sourceId: row.id,
      occurrenceKey: row.date,
      title: row.title,
      body: `${row.subject_name} · ${timeRange}`,
      scheduledAt,
      fireAt,
      fireAtMs,
      sourceEndMs: Number.isFinite(endMs) ? endMs : null,
      expiresAfterLookback: true,
      targetRoute: "/study",
      severity: "normal",
    })
  }

  return candidates
}

function collectTimetableCandidates(prefs: ReminderPreferences): ReminderCandidate[] {
  const instances = projectTimetableRange("1900-01-01", "9999-12-31")
  const seen = new Set<string>()
  const candidates: ReminderCandidate[] = []

  for (const item of instances) {
    const startMs = Date.parse(item.startsAt)
    const endMs = Date.parse(item.endsAt)
    if (!Number.isFinite(startMs)) continue
    const startTime = item.startsAt.slice(11, 16)
    const endTime = item.endsAt.slice(11, 16)
    const occurrenceKey = `${item.date}:${startTime}`
    const reminderKey = `timetable:${item.courseId}:${occurrenceKey}`
    if (seen.has(reminderKey)) continue
    seen.add(reminderKey)

    const fireAtMs = startMs - prefs.timetableLeadMinutes * minute
    const scheduledAt = new Date(startMs).toISOString()
    const fireAt = new Date(fireAtMs).toISOString()
    const body = [item.location, `${startTime}-${endTime}`, item.teacher].filter(Boolean).join(" · ")
    candidates.push({
      reminderKey,
      sourceKind: "timetable",
      sourceId: item.courseId,
      occurrenceKey,
      title: item.name,
      body,
      scheduledAt,
      fireAt,
      fireAtMs,
      sourceEndMs: Number.isFinite(endMs) ? endMs : null,
      expiresAfterLookback: true,
      targetRoute: "/study",
      severity: "normal",
    })
  }

  return candidates
}

function collectVocabCandidates(
  nowMs: number,
  prefs: ReminderPreferences,
  includeCheckin: boolean,
  includeSleepCutoff: boolean,
): ReminderCandidate[] {
  const vocabConfig = readVocabPlanConfig()
  if (vocabConfig.enabled === false) return []
  const currentStudyDate = studyDay(nowMs)
  const candidates: ReminderCandidate[] = []

  if (includeCheckin) {
    const checkedInToday = listQualifiedVocabDays(currentStudyDate).has(currentStudyDate)
    if (!checkedInToday) {
      try {
        const fireAtMs = studyDayInstant(currentStudyDate, prefs.vocabCheckinTime)
        const fireAt = new Date(fireAtMs).toISOString()
        candidates.push({
          reminderKey: `vocab_checkin:${currentStudyDate}`,
          sourceKind: "vocab_checkin",
          sourceId: currentStudyDate,
          occurrenceKey: currentStudyDate,
          title: "墨墨今日还未打卡",
          body: `学习日 ${currentStudyDate} 尚未完成墨墨有效打卡，点击前往学习页。`,
          scheduledAt: fireAt,
          fireAt,
          fireAtMs,
          sourceEndMs: null,
          expiresAfterLookback: false,
          targetRoute: "/study",
          severity: "normal",
        })
      } catch {
        // skip invalid local time
      }
    }
  }

  if (includeSleepCutoff) {
    const cutoff = HHMM_REGEX.test(vocabConfig.sleepCutoff) ? vocabConfig.sleepCutoff : "01:00"
    try {
      const fireAtMs = studyDayInstant(currentStudyDate, cutoff)
      const fireAt = new Date(fireAtMs).toISOString()
      candidates.push({
        reminderKey: `sleep_cutoff:${currentStudyDate}`,
        sourceKind: "sleep_cutoff",
        sourceId: currentStudyDate,
        occurrenceKey: currentStudyDate,
        title: "到达停笔就寝时间，收尾薄弱词准备休息",
        body: `学习日 ${currentStudyDate} 停笔就寝时间为 ${cutoff}，收尾薄弱词准备休息。`,
        scheduledAt: fireAt,
        fireAt,
        fireAtMs,
        sourceEndMs: null,
        expiresAfterLookback: false,
        targetRoute: "/study",
        severity: "high",
      })
    } catch {
      // skip invalid local time
    }
  }

  return candidates
}

function collectOrcaCandidates(): ReminderCandidate[] {
  const row = queryOne<{ payload_json: string; generated_at: string }>(
    "SELECT payload_json, generated_at FROM orca_snapshot WHERE id = 1",
  )
  if (!row) return []

  let payload: unknown
  try {
    payload = JSON.parse(row.payload_json)
  } catch {
    return []
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return []
  const snapshot = payload as Record<string, unknown>
  const rawGeneratedAt = typeof snapshot.generatedAt === "string" && snapshot.generatedAt.trim()
    ? snapshot.generatedAt.trim()
    : row.generated_at?.trim() ?? ""
  const generatedAtUtc = parseIsoUtcTimestamp(rawGeneratedAt)
  if (!generatedAtUtc) return []

  const items = snapshot.items
  if (!Array.isArray(items)) return []

  const seen = new Set<string>()
  const candidates: ReminderCandidate[] = []
  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) continue
    const item = rawItem as Record<string, unknown>
    if (item.status !== "needs_you") continue
    const num = item.number
    if (typeof num !== "number" || !Number.isInteger(num) || num < 0) continue
    const titleText = typeof item.title === "string" ? item.title.trim() : ""
    if (!titleText || unsafeDisplayText(titleText)) continue
    const botName = typeof item.botName === "string" ? item.botName.trim() : ""
    if (botName && unsafeDisplayText(botName)) continue

    const rawItemUpdatedAt = typeof item.updatedAt === "string" && item.updatedAt.trim()
      ? item.updatedAt.trim()
      : ""
    const itemUpdatedAtUtc = rawItemUpdatedAt ? parseIsoUtcTimestamp(rawItemUpdatedAt) : null
    const occurrenceUpdatedAt = itemUpdatedAtUtc ? rawItemUpdatedAt : rawGeneratedAt
    const fireAt = itemUpdatedAtUtc ?? generatedAtUtc
    const fireAtMs = Date.parse(fireAt)
    if (!Number.isFinite(fireAtMs)) continue

    const reminderKey = `orca_needs_you:${num}:${occurrenceUpdatedAt}`
    if (seen.has(reminderKey)) continue
    seen.add(reminderKey)

    const askQuestion = typeof item.askQuestion === "string" && item.askQuestion.trim() && !unsafeDisplayText(item.askQuestion)
      ? item.askQuestion.trim()
      : ""
    const body = askQuestion || (botName ? `${botName} 需要你确认` : "Orca 事项等待你的确认")
    candidates.push({
      reminderKey,
      sourceKind: "orca_needs_you",
      sourceId: String(num),
      occurrenceKey: occurrenceUpdatedAt,
      title: `#${num} ${titleText}`,
      body,
      scheduledAt: fireAt,
      fireAt,
      fireAtMs,
      sourceEndMs: null,
      expiresAfterLookback: false,
      targetRoute: "/plan?tab=projects",
      severity: "high",
    })
  }

  return candidates
}

export function findLiveReminderCandidate(
  reminderKey: string,
  nowMs: number,
  prefs = readReminderPreferences(),
): ReminderCandidate | null {
  const prefix = reminderKey.split(":", 1)[0]
  let candidates: ReminderCandidate[]
  switch (prefix) {
    case "calendar":
      candidates = collectCalendarCandidates()
      break
    case "todo":
      candidates = collectTodoCandidates(prefs)
      break
    case "study_block":
      candidates = collectStudyBlockCandidates(prefs)
      break
    case "timetable":
      candidates = collectTimetableCandidates(prefs)
      break
    case "vocab_checkin":
      candidates = collectVocabCandidates(nowMs, prefs, true, false)
      break
    case "sleep_cutoff":
      candidates = collectVocabCandidates(nowMs, prefs, false, true)
      break
    case "orca_needs_you":
      candidates = collectOrcaCandidates()
      break
    default:
      return null
  }
  return candidates.find((item) => item.reminderKey === reminderKey) ?? null
}

function mergeCandidateWithState(
  candidate: ReminderCandidate,
  state: ReminderStateRow | undefined,
  nowMs: number,
  windowEndMs: number,
  globalMuted: boolean,
): { bucket: "due" | "upcoming"; effectiveFireAtMs: number; item: ReminderItemDto } | null {
  let status: ReminderActiveStatus = "active"
  let effectiveFireAt = candidate.fireAt
  let effectiveFireAtMs = candidate.fireAtMs
  let expiredMuteMs: number | null = null

  if (state) {
    if (state.status === "dismissed") return null
    if (state.status === "muted") {
      const mutedUntilMs = state.muted_until ? Date.parse(state.muted_until) : NaN
      if (Number.isFinite(mutedUntilMs) && mutedUntilMs > nowMs) return null
      if (Number.isFinite(mutedUntilMs)) expiredMuteMs = mutedUntilMs
    } else if (state.status === "snoozed") {
      const snoozedUntilMs = state.snoozed_until ? Date.parse(state.snoozed_until) : NaN
      if (Number.isFinite(snoozedUntilMs)) {
        status = "snoozed"
        effectiveFireAt = new Date(snoozedUntilMs).toISOString()
        effectiveFireAtMs = snoozedUntilMs
      }
    }
  }

  if (effectiveFireAtMs > windowEndMs) return null

  const bucket: "due" | "upcoming" = effectiveFireAtMs <= nowMs ? "due" : "upcoming"
  if (bucket === "due" && candidate.expiresAfterLookback) {
    const lookbackStartMs = nowMs - REMINDER_LOOKBACK_MS
    const withinLookback = effectiveFireAtMs >= lookbackStartMs
    const stillOngoing = candidate.sourceEndMs !== null && candidate.sourceEndMs > nowMs
    const recentlyUnmuted = expiredMuteMs !== null && expiredMuteMs >= lookbackStartMs
    if (!withinLookback && !stillOngoing && !recentlyUnmuted) return null
  }

  return {
    bucket,
    effectiveFireAtMs,
    item: {
      reminderKey: candidate.reminderKey,
      deliveryKey: makeDeliveryKey(candidate.reminderKey, effectiveFireAt),
      sourceKind: candidate.sourceKind,
      sourceId: candidate.sourceId,
      title: candidate.title,
      body: candidate.body,
      scheduledAt: candidate.scheduledAt,
      fireAt: candidate.fireAt,
      effectiveFireAt,
      status,
      targetRoute: candidate.targetRoute,
      severity: candidate.severity,
      muted: globalMuted,
    },
  }
}

export function projectReminders(options: {
  now?: Date
  windowHours?: number
  adjust?: (item: ReminderCandidate) => ReminderCandidate | null
} = {}): RemindersResponse {
  const nowDate = options.now ?? new Date()
  const nowMs = nowDate.getTime()
  const nowIso = new Date(nowMs).toISOString()
  const windowHours = options.windowHours ?? REMINDER_DEFAULT_WINDOW_HOURS
  const windowEndMs = nowMs + windowHours * 3_600_000

  const preferences = readReminderPreferences()
  const muted = isGlobalMuted(preferences, nowMs)
  const mutedUntil = muted ? preferences.mutedUntil : null

  if (!preferences.enabled) {
    return {
      now: nowIso,
      windowHours,
      muted,
      mutedUntil,
      preferences,
      unreadCount: 0,
      due: [],
      upcoming: [],
    }
  }

  const candidates: ReminderCandidate[] = [
    ...(preferences.calendarEnabled ? collectCalendarCandidates() : []),
    ...(preferences.todoEnabled ? collectTodoCandidates(preferences) : []),
    ...(preferences.studyBlockEnabled ? collectStudyBlockCandidates(preferences) : []),
    ...(preferences.timetableEnabled ? collectTimetableCandidates(preferences) : []),
    ...(preferences.vocabCheckinEnabled || preferences.sleepCutoffEnabled
      ? collectVocabCandidates(nowMs, preferences, preferences.vocabCheckinEnabled, preferences.sleepCutoffEnabled)
      : []),
    ...(preferences.orcaNeedsYouEnabled ? collectOrcaCandidates() : []),
  ]

  const states = listReminderStates()
  const dueEntries: Array<{ effectiveFireAtMs: number; item: ReminderItemDto }> = []
  const upcomingEntries: Array<{ effectiveFireAtMs: number; item: ReminderItemDto }> = []

  for (const original of candidates) {
    const candidate = options.adjust ? options.adjust(original) : original
    if (!candidate) continue
    const merged = mergeCandidateWithState(
      candidate,
      states.get(candidate.reminderKey),
      nowMs,
      windowEndMs,
      muted,
    )
    if (!merged) continue
    if (merged.bucket === "due") dueEntries.push(merged)
    else upcomingEntries.push(merged)
  }

  dueEntries.sort(
    (a, b) => b.effectiveFireAtMs - a.effectiveFireAtMs || a.item.reminderKey.localeCompare(b.item.reminderKey),
  )
  upcomingEntries.sort(
    (a, b) => a.effectiveFireAtMs - b.effectiveFireAtMs || a.item.reminderKey.localeCompare(b.item.reminderKey),
  )

  const due = dueEntries.slice(0, REMINDER_LIST_LIMIT).map((entry) => entry.item)
  const upcoming = upcomingEntries.slice(0, REMINDER_LIST_LIMIT).map((entry) => entry.item)

  return {
    now: nowIso,
    windowHours,
    muted,
    mutedUntil,
    preferences,
    unreadCount: due.length,
    due,
    upcoming,
  }
}
