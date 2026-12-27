"use client"

import {
  Bell,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  Filter,
  LoaderCircle,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SkipForward,
  Tags,
  Trash2,
  X,
} from "lucide-react"
import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react"
import { PersonaApiError } from "@/shared/api/personaApi"
import { notifyRemindersChanged } from "@/features/reminders/remindersApi"
import {
  deleteStudyBlock,
  fetchStudyBlocks,
  fetchStudyOverview,
  formatStudyBlockStartLabel,
  formatStudyBlockTimeRange,
  formatStudyClockHm,
  formatStudyCutoffBadge,
  formatStudyMinutes,
  getStudyEntrySortKey,
  patchStudyBlock,
  resolveEffectiveStudyDate,
  STUDY_DATA_CHANGED_EVENT,
  studyOutlineStepLabel,
  summarizeStudyBlocksDuration,
  type StudyBlock,
  type StudyCourseOccurrence,
} from "@/features/study/studyApi"
import {
  enumerateDateKeys,
  getInclusiveAllDayEndDate,
  toLocalDateKey,
} from "@/features/workspace/dateUtils"
import { useLocalNow } from "@/features/workspace/useLocalNow"
import { RUNTIME_WORK_CHANGED_EVENT } from "@/features/workspace/runtimeWorkApi"
import {
  createServerCalendarEvent,
  createServerCalendarEvents,
  createServerCalendarTag,
  deleteServerCalendarEvent,
  deleteServerCalendarTag,
  getCalendarRange,
  updateServerCalendarEvent,
  updateServerCalendarTag,
  type CalendarApiEvent,
  type CalendarApiReminder,
  type CalendarApiSchedule,
  type CalendarDeleteScope,
  type CalendarTone,
} from "./calendarApi"

type CalendarView = "month" | "week" | "day"

interface CalendarTag {
  id: string
  label: string
  tone: CalendarTone
  sortOrder: number
  version: number
}

type TimedReminderOptionValue = "none" | "0" | "5" | "15" | "30" | "60" | "1440"
type AllDayReminderMode = "none" | "at"

const VALID_TIMED_REMINDER_MINUTES = new Set<number>([0, 5, 15, 30, 60, 1440])
const REMINDER_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export const TIMED_REMINDER_OPTIONS: ReadonlyArray<{ value: TimedReminderOptionValue; label: string }> = [
  { value: "none", label: "无提醒" },
  { value: "0", label: "准时" },
  { value: "5", label: "提前 5 分钟" },
  { value: "15", label: "提前 15 分钟" },
  { value: "30", label: "提前 30 分钟" },
  { value: "60", label: "提前 1 小时" },
  { value: "1440", label: "提前 1 天" },
]

export function normalizeCalendarReminderForSchedule(
  reminder: unknown,
  allDay: boolean,
): CalendarApiReminder {
  if (!reminder || typeof reminder !== "object" || Array.isArray(reminder)) {
    return { kind: "none" }
  }
  const row = reminder as Record<string, unknown>
  if (!allDay && row.kind === "before" && typeof row.minutes === "number" && VALID_TIMED_REMINDER_MINUTES.has(row.minutes)) {
    return { kind: "before", minutes: row.minutes as 0 | 5 | 15 | 30 | 60 | 1440 }
  }
  if (allDay && row.kind === "allDayAt" && typeof row.time === "string" && REMINDER_HHMM_RE.test(row.time.trim())) {
    return { kind: "allDayAt", time: row.time.trim() }
  }
  return { kind: "none" }
}

export function formatCalendarReminderBadge(reminder: CalendarApiReminder | undefined): string | null {
  if (!reminder || reminder.kind === "none") return null
  if (reminder.kind === "allDayAt") {
    return `${reminder.time} 提醒`
  }
  switch (reminder.minutes) {
    case 0:
      return "准时提醒"
    case 5:
      return "提前 5 分钟"
    case 15:
      return "提前 15 分钟"
    case 30:
      return "提前 30 分钟"
    case 60:
      return "提前 1 小时"
    case 1440:
      return "提前 1 天"
    default:
      return null
  }
}

interface CalendarEvent {
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  tagId: string
  notes: string
  reminder: CalendarApiReminder
  completed?: boolean
  version: number
  seriesId: string | null
}

interface EventDraft {
  title: string
  date: string
  endDate: string
  startTime: string
  endTime: string
  allDay: boolean
  tagId: string
  notes: string
  timedReminder: TimedReminderOptionValue
  allDayReminderMode: AllDayReminderMode
  allDayReminderTime: string
  repeatMode: "none" | "weekly"
  repeatWeekdays: number[]
  repeatUntil: string
}

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"]
const HOURS = Array.from({ length: 15 }, (_, index) => index + 7)
const VIEW_OPTIONS: Array<{ value: CalendarView; label: string }> = [
  { value: "month", label: "月" },
  { value: "week", label: "周" },
  { value: "day", label: "日" },
]
const DEFAULT_TAGS: CalendarTag[] = [
  { id: "focus", label: "专注", tone: "green", sortOrder: 10, version: 1 },
  { id: "meeting", label: "会议", tone: "blue", sortOrder: 20, version: 1 },
  { id: "personal", label: "个人", tone: "amber", sortOrder: 30, version: 1 },
  { id: "reminder", label: "提醒", tone: "red", sortOrder: 40, version: 1 },
]
const TAG_TONES: CalendarTone[] = ["green", "blue", "amber", "red", "gray"]

export function CalendarWorkspace() {
  const initialToday = useMemo(() => startOfDay(new Date()), [])
  const liveNow = useLocalNow()
  const today = useMemo(() => (liveNow ? startOfDay(liveNow) : initialToday), [liveNow, initialToday])
  const [cursor, setCursor] = useState(initialToday)
  const [selectedDate, setSelectedDate] = useState(initialToday)
  const [view, setView] = useState<CalendarView>("month")
  const [localEvents, setLocalEvents] = useState<CalendarEvent[]>([])
  const [tags, setTags] = useState<CalendarTag[]>(DEFAULT_TAGS)
  const [dataReady, setDataReady] = useState(false)
  const [calendarError, setCalendarError] = useState("")
  const [apiOnline, setApiOnline] = useState(false)
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState("")
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [agendaAll, setAgendaAll] = useState(false)
  const [hiddenTagIds, setHiddenTagIds] = useState<Set<string>>(() => new Set())
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null)
  const [draft, setDraft] = useState<EventDraft>(() => createDraft(initialToday))
  const [formError, setFormError] = useState("")
  const [externalRefreshTick, setExternalRefreshTick] = useState(0)
  const [studyBlocks, setStudyBlocks] = useState<StudyBlock[]>([])
  const [studyCourses, setStudyCourses] = useState<StudyCourseOccurrence[]>([])
  const [studySubjectColors, setStudySubjectColors] = useState<Record<string, string>>({})
  const [studyCutoffHour, setStudyCutoffHour] = useState<number>(3)
  const [currentStudyDate, setCurrentStudyDate] = useState<string | null>(null)
  const [focusedStudyBlockId, setFocusedStudyBlockId] = useState<string | null>(null)
  const [busyStudyBlockId, setBusyStudyBlockId] = useState<string | null>(null)

  useEffect(() => {
    const onRuntimeChanged = () => setExternalRefreshTick((current) => current + 1)
    window.addEventListener(RUNTIME_WORK_CHANGED_EVENT, onRuntimeChanged)
    window.addEventListener(STUDY_DATA_CHANGED_EVENT, onRuntimeChanged)
    return () => {
      window.removeEventListener(RUNTIME_WORK_CHANGED_EVENT, onRuntimeChanged)
      window.removeEventListener(STUDY_DATA_CHANGED_EVENT, onRuntimeChanged)
    }
  }, [])

  const range = useMemo(() => calendarRange(cursor, view), [cursor, view])

  useEffect(() => {
    let active = true
    setDataReady(false)
    void getCalendarRange(range.from, range.to)
      .then((result) => {
        if (!active) return
        setLocalEvents(result.events.map(calendarEventFromApi))
        setTags(result.tags)
        setApiOnline(true)
        setCalendarError("")
      })
      .catch(() => {
        if (!active) return
        setApiOnline(false)
        setCalendarError("API 离线，仅只读。")
      })
      .finally(() => { if (active) setDataReady(true) })
    return () => { active = false }
  }, [range.from, range.to, externalRefreshTick])

  useEffect(() => {
    let active = true
    void fetchStudyOverview()
      .then((overview) => {
        if (!active) return
        const colors: Record<string, string> = {}
        for (const subject of overview.subjects) {
          colors[subject.id] = subject.color
        }
        setStudySubjectColors(colors)
        setStudyCutoffHour(overview.dayCutoffHour)
        const effectiveStudyDate = resolveEffectiveStudyDate(overview, "")
        setCurrentStudyDate(effectiveStudyDate || null)
        const effectiveStart = effectiveStudyDate && effectiveStudyDate < range.from
          ? effectiveStudyDate
          : range.from
        return fetchStudyBlocks({ startDate: effectiveStart, endDate: range.to })
      })
      .then((result) => {
        if (!active || !result) return
        setStudyBlocks(result.blocks)
        setStudyCourses(result.courses)
      })
      .catch(() => {
        if (!active) return
        void fetchStudyBlocks({ startDate: range.from, endDate: range.to })
          .then((result) => {
            if (!active) return
            setStudyBlocks(result.blocks)
            setStudyCourses(result.courses)
          })
          .catch(() => {
            if (!active) return
            setStudyBlocks([])
            setStudyCourses([])
          })
      })
    return () => { active = false }
  }, [range.from, range.to, externalRefreshTick])

  useEffect(() => {
    if (!dialogOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDialog()
    }
    window.addEventListener("keydown", closeOnEscape)
    return () => window.removeEventListener("keydown", closeOnEscape)
  }, [dialogOpen])

  const allEvents = useMemo(() => [...localEvents].sort(compareEvents), [localEvents])
  const normalizedQuery = query.trim().toLowerCase()
  const visibleEvents = useMemo(
    () => allEvents.filter((event) => !hiddenTagIds.has(event.tagId)
      && (!normalizedQuery || `${event.title} ${event.notes}`.toLowerCase().includes(normalizedQuery))),
    [allEvents, hiddenTagIds, normalizedQuery],
  )
  const selectedEvents = useMemo(
    () => visibleEvents.filter((event) => eventOccursOnDate(event, dateKey(selectedDate))),
    [selectedDate, visibleEvents],
  )
  const monthCount = useMemo(() => allEvents.filter((event) => eventDateKeys(event).some((key) => key.startsWith(monthKey(cursor)))).length, [allEvents, cursor])
  const periodDates = view === "month" ? monthCells(cursor) : view === "week" ? weekDates(cursor) : [cursor]
  const periodStartKey = dateKey(periodDates[0])
  const periodEndKey = dateKey(periodDates[periodDates.length - 1])
  const periodEvents = visibleEvents.filter((event) => eventDateKeys(event).some((key) => key >= periodStartKey && key <= periodEndKey))
  const agendaEvents = agendaAll ? periodEvents : selectedEvents
  const visibleStudyCourses = useMemo(
    () => studyCourses.filter((course) => !normalizedQuery || `${course.name} ${course.location} ${course.teacher}`.toLowerCase().includes(normalizedQuery)),
    [studyCourses, normalizedQuery],
  )
  const visibleStudyBlocks = useMemo(
    () => studyBlocks.filter((block) => !normalizedQuery || `${block.title} ${block.notes}`.toLowerCase().includes(normalizedQuery)),
    [studyBlocks, normalizedQuery],
  )
  const selectedDateStr = dateKey(selectedDate)
  const scopedStudyBlocks = useMemo(
    () => (agendaAll
      ? visibleStudyBlocks.filter((block) => block.date >= periodStartKey && block.date <= periodEndKey)
      : visibleStudyBlocks.filter((block) => block.date === selectedDateStr)),
    [agendaAll, visibleStudyBlocks, periodStartKey, periodEndKey, selectedDateStr],
  )
  const agendaStudyDuration = useMemo(
    () => summarizeStudyBlocksDuration(scopedStudyBlocks),
    [scopedStudyBlocks],
  )
  const agendaItems = useMemo(() => {
    type MergedAgendaItem =
      | { kind: "event"; sortKey: string; orderIndex: number; event: CalendarEvent }
      | { kind: "course"; sortKey: string; orderIndex: number; course: StudyCourseOccurrence }
      | { kind: "block"; sortKey: string; orderIndex: number; block: StudyBlock }

    const items: MergedAgendaItem[] = agendaEvents.map((event, index) => ({
      kind: "event",
      sortKey: `${event.start.slice(0, 10)}|0|${event.allDay ? "00:00" : event.start.slice(11, 16)}`,
      orderIndex: index,
      event,
    }))
    const scopedCourses = agendaAll
      ? visibleStudyCourses.filter((course) => course.date >= periodStartKey && course.date <= periodEndKey)
      : visibleStudyCourses.filter((course) => course.date === selectedDateStr)

    scopedCourses.forEach((course, index) => {
      items.push({
        kind: "course",
        sortKey: getStudyEntrySortKey({ date: course.date, startsAt: course.startsAt, dayOffset: 0 }),
        orderIndex: agendaEvents.length + index,
        course,
      })
    })
    scopedStudyBlocks.forEach((block, index) => {
      items.push({
        kind: "block",
        sortKey: getStudyEntrySortKey({
          date: block.date,
          startsAt: block.startsAt,
          dayOffset: block.dayOffset,
        }),
        orderIndex: agendaEvents.length + scopedCourses.length + index,
        block,
      })
    })
    return items.sort((left, right) => left.sortKey.localeCompare(right.sortKey) || left.orderIndex - right.orderIndex)
  }, [agendaEvents, agendaAll, visibleStudyCourses, scopedStudyBlocks, periodStartKey, periodEndKey, selectedDateStr])

  const focusedStudyBlock = useMemo(
    () => (focusedStudyBlockId ? visibleStudyBlocks.find((item) => item.id === focusedStudyBlockId) ?? null : null),
    [focusedStudyBlockId, visibleStudyBlocks],
  )

  async function handleStudyBlockStatus(block: StudyBlock, status: "done" | "skipped" | "scheduled") {
    if (busyStudyBlockId) return
    setBusyStudyBlockId(block.id)
    try {
      await patchStudyBlock(block.id, { status })
    } catch {
      setCalendarError("学习块状态更新失败，请确认 Persona API 在线。")
    } finally {
      setBusyStudyBlockId(null)
    }
  }

  async function handleDeleteStudyBlock(block: StudyBlock) {
    if (busyStudyBlockId) return
    setBusyStudyBlockId(block.id)
    try {
      await deleteStudyBlock(block.id)
      if (focusedStudyBlockId === block.id) setFocusedStudyBlockId(null)
    } catch {
      setCalendarError("删除学习块失败，请确认 Persona API 在线。")
    } finally {
      setBusyStudyBlockId(null)
    }
  }

  function handleSelectStudyBlock(block: StudyBlock) {
    setSelectedDate(parseLocalDate(block.date))
    setAgendaAll(false)
    setFocusedStudyBlockId((current) => (current === block.id ? null : block.id))
  }
  const rhythmDates = weekDates(selectedDate)
  const rhythmMinutes = rhythmDates.map(date => allEvents.filter(event => !event.allDay && eventDateKey(event) === dateKey(date)).reduce((total, event) => total + Math.max(0, (new Date(event.end).getTime() - new Date(event.start).getTime()) / 60_000), 0))
  const rhythmTotal = rhythmMinutes.reduce((total, minutes) => total + minutes, 0)
  const rhythmMax = Math.max(60, ...rhythmMinutes)

  async function refreshCalendar(): Promise<void> {
    const result = await getCalendarRange(range.from, range.to)
    setLocalEvents(result.events.map(calendarEventFromApi))
    setTags(result.tags)
    setApiOnline(true)
    setCalendarError("")
  }

  function moveCursor(offset: number) {
    const next = view === "month"
      ? new Date(cursor.getFullYear(), cursor.getMonth() + offset, 1)
      : addDays(cursor, offset * (view === "week" ? 7 : 1))
    setCursor(next)
    setSelectedDate(next)
    setAgendaAll(false)
  }

  function jumpToday() {
    setCursor(today)
    setSelectedDate(today)
    setAgendaAll(false)
  }

  function chooseDate(date: Date) {
    const next = startOfDay(date)
    setSelectedDate(next)
    if (view === "month" && (next.getMonth() !== cursor.getMonth() || next.getFullYear() !== cursor.getFullYear())) {
      setCursor(new Date(next.getFullYear(), next.getMonth(), 1))
    }
  }

  function selectDateFromCalendar(date: Date) {
    const next = startOfDay(date)
    setSelectedDate(next)
    setAgendaAll(false)
  }

  function openCreate(date = selectedDate, hour = 9) {
    if (!apiOnline) {
      setCalendarError("连接 Persona API 后才能新建日程。")
      return
    }
    const nextDate = startOfDay(date)
    setSelectedDate(nextDate)
    setEditingEvent(null)
    setDraft(createDraft(nextDate, hour, tags[0]?.id ?? DEFAULT_TAGS[0].id))
    setFormError("")
    setDialogOpen(true)
  }

  function openEvent(event: CalendarEvent) {
    setEditingEvent(event)
    setSelectedDate(parseLocalDate(event.start))
    setDraft(draftFromEvent(event, tags[0]?.id ?? DEFAULT_TAGS[0].id))
    setFormError("")
    setDialogOpen(true)
  }

  function closeDialog() {
    setDialogOpen(false)
    setEditingEvent(null)
    setFormError("")
  }

  async function saveEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const title = draft.title.trim()
    if (!title) return setFormError("请填写日程标题。")
    if (draft.endDate < draft.date) return setFormError("结束日期不能早于开始日期。")
    if (!draft.allDay && draft.endDate === draft.date && draft.endTime <= draft.startTime) return setFormError("结束时间需要晚于开始时间。")
    if (draft.allDay && draft.allDayReminderMode === "at" && !REMINDER_HHMM_RE.test(draft.allDayReminderTime.trim())) {
      return setFormError("请选择有效的全天提醒时刻（HH:MM）。")
    }

    if (draft.repeatMode === "weekly" && draft.repeatWeekdays.length === 0) return setFormError("请至少选择一个重复星期。")
    if (draft.repeatMode === "weekly" && draft.repeatUntil < draft.date) return setFormError("重复截止日期不能早于开始日期。")
    const dates = editingEvent ? [draft.date] : repeatDates(draft)
    if (dates.length === 0) return setFormError("当前规则没有可创建的日期。")
    if (dates.length > 104) return setFormError("单次最多批量创建 104 个日程，请缩短截止日期。")

    const baseValue = {
      title,
      tagId: tags.some((tag) => tag.id === draft.tagId) ? draft.tagId : tags[0]?.id ?? DEFAULT_TAGS[0].id,
      notes: draft.notes.trim(),
      completed: editingEvent?.completed ?? false,
      reminder: reminderFromDraft(draft),
    }
    const values = dates.map((date) => ({ ...baseValue, schedule: scheduleFromDraft(draft, date) }))
    setSaving(true)
    try {
      const saved = editingEvent
        ? [await updateServerCalendarEvent(editingEvent.id, editingEvent.version, values[0])]
        : draft.repeatMode === "weekly"
          ? await createServerCalendarEvents(values)
          : [await createServerCalendarEvent(values[0])]
      const nextEvents = saved.map(calendarEventFromApi)
      const nextIds = new Set(nextEvents.map((item) => item.id))
      setLocalEvents((current) => {
        const without = current.filter((item) => !nextIds.has(item.id))
        return [...without, ...nextEvents].sort(compareEvents)
      })
      const savedDate = parseLocalDate(nextEvents[0].start)
      setSelectedDate(savedDate)
      setCursor(savedDate)
      setCalendarError("")
      notifyRemindersChanged()
      closeDialog()
    } catch (error) {
      if (error instanceof PersonaApiError && error.status === 409) {
        await refreshCalendar().catch(() => undefined)
        setFormError("该日程已在另一设备更新，已刷新最新数据，请重新修改。")
      } else {
        setApiOnline(false)
        setFormError("保存失败，请确认 Persona API 正在运行。")
      }
    } finally {
      setSaving(false)
    }
  }

  async function deleteEvent(scope: CalendarDeleteScope = "single") {
    if (!editingEvent) return
    setSaving(true)
    try {
      const result = await deleteServerCalendarEvent(editingEvent.id, editingEvent.version, scope)
      const deletedIds = new Set(result.deletedIds)
      setLocalEvents((current) => current.filter((item) => !deletedIds.has(item.id)))
      notifyRemindersChanged()
      closeDialog()
    } catch (error) {
      if (error instanceof PersonaApiError && error.status === 409) {
        await refreshCalendar().catch(() => undefined)
        setFormError("该日程已在另一设备更新，已刷新最新数据。")
      } else {
        setApiOnline(false)
        setFormError("删除失败，请确认 Persona API 正在运行。")
      }
    } finally {
      setSaving(false)
    }
  }

  function toggleTag(tagId: string) {
    setHiddenTagIds((current) => {
      const next = new Set(current)
      if (next.has(tagId)) next.delete(tagId)
      else next.add(tagId)
      return next
    })
  }

  async function addTag(label: string, tone: CalendarTone) {
    const normalized = label.trim()
    if (!normalized || tags.some((tag) => tag.label === normalized)) return false
    try {
      const tag = await createServerCalendarTag(normalized.slice(0, 16), tone)
      setTags((current) => [...current, tag].sort((left, right) => left.sortOrder - right.sortOrder))
      return true
    } catch {
      setApiOnline(false)
      setCalendarError("标签保存失败，请确认 Persona API 正在运行。")
      return false
    }
  }

  async function updateTag(id: string, label: string, tone: CalendarTone) {
    const normalized = label.trim()
    if (!normalized || tags.some((tag) => tag.id !== id && tag.label === normalized)) return false
    const currentTag = tags.find((tag) => tag.id === id)
    if (!currentTag) return false
    try {
      const updated = await updateServerCalendarTag(id, currentTag.version, normalized.slice(0, 16), tone)
      setTags((current) => current.map((tag) => tag.id === id ? updated : tag))
      return true
    } catch (error) {
      if (error instanceof PersonaApiError && error.status === 409) await refreshCalendar().catch(() => undefined)
      else setApiOnline(false)
      setCalendarError("标签已变化或保存失败，请重试。")
      return false
    }
  }

  async function deleteTag(id: string) {
    if (tags.length <= 1) return false
    const fallback = tags.find((tag) => tag.id !== id)
    if (!fallback) return false
    const currentTag = tags.find((tag) => tag.id === id)
    if (!currentTag) return false
    try {
      await deleteServerCalendarTag(id, currentTag.version, fallback.id)
      setLocalEvents((current) => current.map((event) => event.tagId === id ? { ...event, tagId: fallback.id, version: event.version + 1 } : event))
      setTags((current) => current.filter((tag) => tag.id !== id))
      setHiddenTagIds((current) => {
        const next = new Set(current)
        next.delete(id)
        return next
      })
      return true
    } catch (error) {
      if (error instanceof PersonaApiError && error.status === 409) await refreshCalendar().catch(() => undefined)
      else setApiOnline(false)
      setCalendarError("标签删除失败，已保留现有数据。")
      return false
    }
  }

  return (
    <main className="calendar-page demo-calendar-page">
      <header className="page-heading compact-page-heading calendar-compact-bar">
        <div className="compact-heading-inline">
          <h1>日历</h1>
          <div className="segmented-control" role="group" aria-label="日历视图">
            {VIEW_OPTIONS.map((option) => (
              <button key={option.value} type="button" className={view === option.value ? "active" : ""} aria-pressed={view === option.value} onClick={() => setView(option.value)}>{option.label}</button>
            ))}
          </div>
          {currentStudyDate ? (
            <span
              className="study-cutoff-badge tabular-nums"
              data-study-cutoff-hour={studyCutoffHour}
              data-study-current-date={currentStudyDate}
              title={`学习块按每日 ${String(studyCutoffHour).padStart(2, "0")}:00 切日，当前学习日 ${currentStudyDate}`}
            >
              {formatStudyCutoffBadge(studyCutoffHour)}
            </span>
          ) : null}
          <button className="quiet-button" type="button" onClick={jumpToday}><CalendarDays size={13} />今天</button>
        </div>
        <div className="heading-actions">
          <button type="button" className="outline-button" aria-expanded={filtersOpen} aria-controls="calendar-filter-panel" onClick={() => setFiltersOpen(current => !current)}><Filter size={13} />过滤{hiddenTagIds.size || query ? <span className="calendar-filter-count">已启用</span> : null}</button>
          <button className="primary-button page-action" type="button" disabled={!apiOnline} onClick={() => openCreate()}><Plus size={13} />新事件</button>
        </div>
      </header>
      {filtersOpen && <section id="calendar-filter-panel" className="module-card calendar-demo-filters" aria-label="日历过滤与标签管理">
        <label className="inline-search"><Search size={14} /><input value={query} placeholder="搜索日程" aria-label="搜索日程" onChange={event => setQuery(event.target.value)} />{query && <button className="icon-button" type="button" aria-label="清空搜索" onClick={() => setQuery("")}><X size={13} /></button>}</label>
        <TagManager tags={tags} events={allEvents} hiddenTagIds={hiddenTagIds} writable={apiOnline} onToggle={toggleTag} onAdd={addTag} onUpdate={updateTag} onDelete={deleteTag} />
      </section>}
      {calendarError && <p className="calendar-demo-notice" role="status"><CircleAlert size={13} />{calendarError}</p>}
      <div className="calendar-demo-layout"><div className="calendar-page-grid">
        <article className={`module-card calendar-large-card ${view !== "month" ? "calendar-schedule-card" : ""}`}>
          <div className="module-title">
            <h3>{formatCursorTitle(cursor, view)}</h3>
            <div className="calendar-navigation"><button className="icon-button" type="button" aria-label="上一时段" onClick={() => moveCursor(-1)}><ChevronLeft size={15} /></button><button className="icon-button" type="button" aria-label="下一时段" onClick={() => moveCursor(1)}><ChevronRight size={15} /></button></div>
          </div>
        <section className="calendar-demo-surface" aria-label={`${formatCursorTitle(cursor, view)}日历`}>
          {!dataReady ? <div className="calendar-loading"><LoaderCircle className="spinning" size={16} />加载中…</div> : null}
          {dataReady && view === "month" ? (
            <MonthView
              cursor={cursor}
              selectedDate={selectedDate}
              today={today}
              events={visibleEvents}
              studyCourses={visibleStudyCourses}
              studyBlocks={visibleStudyBlocks}
              studySubjectColors={studySubjectColors}
              onSelectDate={selectDateFromCalendar}
            />
          ) : null}
          {dataReady && view === "week" ? (
            <TimeView
              dates={weekDates(cursor)}
              today={today}
              events={visibleEvents}
              studyCourses={visibleStudyCourses}
              studyBlocks={visibleStudyBlocks}
              studySubjectColors={studySubjectColors}
              tags={tags}
              onSelect={chooseDate}
              onSelectDate={selectDateFromCalendar}
              onCreate={openCreate}
              onOpenEvent={openEvent}
              onSelectStudyBlock={handleSelectStudyBlock}
            />
          ) : null}
          {dataReady && view === "day" ? (
            <TimeView
              dates={[startOfDay(cursor)]}
              today={today}
              events={visibleEvents}
              studyCourses={visibleStudyCourses}
              studyBlocks={visibleStudyBlocks}
              studySubjectColors={studySubjectColors}
              tags={tags}
              onSelect={chooseDate}
              onSelectDate={selectDateFromCalendar}
              onCreate={openCreate}
              onOpenEvent={openEvent}
              onSelectStudyBlock={handleSelectStudyBlock}
            />
          ) : null}
        </section>
        </article>
        <article className="module-card agenda-card">
          <div className="module-title">
            <h3>{agendaAll ? "全部日程" : `${selectedDate.getMonth() + 1}月${selectedDate.getDate()}日${sameDay(selectedDate, today) ? " · 今天" : ""}`}</h3>
            <button type="button" className="text-button" aria-pressed={agendaAll} onClick={() => setAgendaAll(current => !current)}>{agendaAll ? "选中日期" : "全部"}<ChevronRight size={13} /></button>
          </div>
          {agendaStudyDuration.scheduledBlocks > 0 ? (
            <div className="calendar-agenda-study-summary tabular-nums">
              <span>考研计划 {agendaStudyDuration.plannedMinutes} 分钟</span>
              <span>已完成 {agendaStudyDuration.doneBlocks}/{agendaStudyDuration.scheduledBlocks} 块</span>
            </div>
          ) : null}
          {focusedStudyBlock ? (
            <div className="calendar-study-quickbar" role="region" aria-label="学习块快捷操作">
              <div className="calendar-study-quickbar-head">
                <span
                  className="study-color-dot"
                  style={{ backgroundColor: studySubjectColors[focusedStudyBlock.subjectId] ?? "#4A6349" }}
                  aria-hidden="true"
                />
                <strong>{focusedStudyBlock.title}</strong>
                <span className="tabular-nums">
                  {formatStudyBlockTimeRange(focusedStudyBlock)}
                </span>
                <button
                  type="button"
                  className="calendar-study-quickbar-close"
                  aria-label="关闭学习块操作"
                  onClick={() => setFocusedStudyBlockId(null)}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
              <div className="calendar-study-quickbar-actions">
                {focusedStudyBlock.status === "scheduled" ? (
                  <>
                    <button
                      type="button"
                      className="study-action-chip is-done"
                      disabled={busyStudyBlockId === focusedStudyBlock.id}
                      onClick={() => void handleStudyBlockStatus(focusedStudyBlock, "done")}
                    >
                      <Check size={11} aria-hidden="true" />
                      完成
                    </button>
                    <button
                      type="button"
                      className="study-action-chip"
                      disabled={busyStudyBlockId === focusedStudyBlock.id}
                      onClick={() => void handleStudyBlockStatus(focusedStudyBlock, "skipped")}
                    >
                      <SkipForward size={11} aria-hidden="true" />
                      跳过
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="study-action-chip"
                    disabled={busyStudyBlockId === focusedStudyBlock.id}
                    onClick={() => void handleStudyBlockStatus(focusedStudyBlock, "scheduled")}
                  >
                    <RotateCcw size={11} aria-hidden="true" />
                    重开
                  </button>
                )}
                <button
                  type="button"
                  className="study-action-chip is-danger"
                  disabled={busyStudyBlockId === focusedStudyBlock.id}
                  onClick={() => void handleDeleteStudyBlock(focusedStudyBlock)}
                >
                  <Trash2 size={11} aria-hidden="true" />
                  删除
                </button>
              </div>
            </div>
          ) : null}
          <div className="calendar-demo-agenda" aria-live="polite">
            {!dataReady ? (
              <p className="today-empty">加载中…</p>
            ) : agendaItems.length === 0 ? (
              <div className="calendar-agenda-empty"><Clock3 size={16} /><p>{agendaAll ? "当前视图暂无日程" : "暂无日程"}</p></div>
            ) : (
              agendaItems.map((item) => {
                if (item.kind === "event") {
                  return <AgendaItem key={`ev-${item.event.id}`} event={item.event} tags={tags} onOpen={openEvent} showDate={agendaAll} />
                }
                if (item.kind === "course") {
                  const { course } = item
                  return (
                    <div
                      key={`course-${course.occurrenceId}`}
                      className="agenda-row agenda-study-course"
                      style={{ "--item-color": course.color } as CSSProperties}
                      data-calendar-course-id={course.occurrenceId}
                    >
                      <span className="agenda-dot" style={{ backgroundColor: course.color }} aria-hidden="true" />
                      <time className="tabular-nums">{formatStudyClockHm(course.startsAt)}</time>
                      <div>
                        <strong className="agenda-study-title">
                          <span className="study-course-badge">课程</span>
                          <span>{course.name}</span>
                        </strong>
                        <span>
                          {agendaAll ? `${course.date.slice(5).replace("-", "月")}日 · ` : ""}
                          {formatStudyClockHm(course.startsAt)}–{formatStudyClockHm(course.endsAt)}
                          {course.location ? ` · ${course.location}` : ""}
                        </span>
                      </div>
                    </div>
                  )
                }
                const { block } = item
                const color = studySubjectColors[block.subjectId] ?? "#4A6349"
                const isBusy = busyStudyBlockId === block.id
                return (
                  <div
                    key={`block-${block.id}`}
                    className={`agenda-row agenda-study-block status-${block.status}${block.dayOffset > 0 ? " is-overnight" : ""}${focusedStudyBlockId === block.id ? " is-focused" : ""}`}
                    data-calendar-study-block-id={block.id}
                    data-study-day-offset={block.dayOffset}
                  >
                    <span className="agenda-dot" style={{ backgroundColor: color }} aria-hidden="true" />
                    <time className="tabular-nums">{formatStudyBlockStartLabel(block)}</time>
                    <div>
                      <strong>{block.title}</strong>
                      <span>
                        {agendaAll ? `${block.date.slice(5).replace("-", "月")}日 · ` : ""}
                        {block.dayOffset > 0 ? `${formatStudyBlockTimeRange(block)} · ` : ""}
                        {formatStudyMinutes(block.durationMinutes)}
                        {block.outlineStep ? ` · ${studyOutlineStepLabel(block.outlineStep)}` : ""}
                        {" · "}
                        {block.status === "done" ? "已完成" : block.status === "skipped" ? "已跳过" : "考研"}
                      </span>
                    </div>
                    <div className="agenda-study-actions">
                      {block.status === "scheduled" ? (
                        <>
                          <button
                            type="button"
                            className="study-action-chip is-done"
                            title="标记完成"
                            aria-label={`完成学习块：${block.title}`}
                            disabled={isBusy}
                            onClick={() => void handleStudyBlockStatus(block, "done")}
                          >
                            <Check size={10} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="study-action-chip"
                            title="跳过"
                            aria-label={`跳过学习块：${block.title}`}
                            disabled={isBusy}
                            onClick={() => void handleStudyBlockStatus(block, "skipped")}
                          >
                            <SkipForward size={10} aria-hidden="true" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="study-action-chip"
                          title="重开"
                          aria-label={`重开学习块：${block.title}`}
                          disabled={isBusy}
                          onClick={() => void handleStudyBlockStatus(block, "scheduled")}
                        >
                          <RotateCcw size={10} aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="study-action-chip is-danger"
                        title="删除学习块"
                        aria-label={`删除学习块：${block.title}`}
                        disabled={isBusy}
                        onClick={() => void handleDeleteStudyBlock(block)}
                      >
                        <Trash2 size={10} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
          <button className="module-link" type="button" disabled={!apiOnline} onClick={() => openCreate(selectedDate)}><Plus size={13} />添加日程</button>
        </article>
      </div></div>
      <article className="activity-module calendar-note">
        <div className="module-title">
          <div>
            <h3>{apiOnline ? rhythmTotal ? `本周已安排 ${Number((rhythmTotal / 60).toFixed(1))} 小时` : "本周暂无计时日程" : "本周日程"}</h3>
            <p className="calendar-rhythm-copy">本月 {monthCount} 项 · {!dataReady ? "同步中" : apiOnline ? "已同步" : "离线"}</p>
          </div>
        </div>
        <div className="rhythm-bars" role="img" aria-label={rhythmMinutes.map((minutes,index)=>`星期${WEEKDAYS[index]} ${minutes} 分钟`).join("，")}>{rhythmMinutes.map((minutes,index)=><div key={dateKey(rhythmDates[index])} className="rhythm-column" title={`${dateKey(rhythmDates[index])} · ${minutes} 分钟`}><i className={minutes ? "" : "empty"} style={{height:`${minutes ? Math.max(4, minutes / rhythmMax * 36) : 2}px`}} /><span>{WEEKDAYS[index]}</span></div>)}</div>
      </article>

      {dialogOpen ? (
        <EventDialog
          event={editingEvent}
          draft={draft}
          error={formError}
          saving={saving}
          tags={tags}
          onDraftChange={setDraft}
          onClose={closeDialog}
          onDelete={deleteEvent}
          onSubmit={saveEvent}
        />
      ) : null}
    </main>
  )
}

function MonthView({ cursor, selectedDate, today, events, studyCourses, studyBlocks, studySubjectColors, onSelectDate }: {
  cursor: Date
  selectedDate: Date
  today: Date
  events: CalendarEvent[]
  studyCourses: StudyCourseOccurrence[]
  studyBlocks: StudyBlock[]
  studySubjectColors: Record<string, string>
  onSelectDate: (date: Date) => void
}) {
  const cells = useMemo(() => monthCells(cursor), [cursor])
  const eventsByDay = useMemo(() => groupEventsByDay(events), [events])
  const coursesByDay = useMemo(() => {
    const map = new Map<string, StudyCourseOccurrence[]>()
    for (const course of studyCourses) {
      map.set(course.date, [...(map.get(course.date) ?? []), course])
    }
    return map
  }, [studyCourses])
  const blocksByDay = useMemo(() => {
    const map = new Map<string, StudyBlock[]>()
    for (const block of studyBlocks) {
      map.set(block.date, [...(map.get(block.date) ?? []), block])
    }
    return map
  }, [studyBlocks])
  return (
    <div className="large-calendar">
      <div className="calendar-week">{WEEKDAYS.map((day) => <span key={day}>{day}</span>)}</div>
      <div className="calendar-days">
        {cells.map((date) => {
          const key = dateKey(date)
          const dayEvents = eventsByDay.get(key) ?? []
          const dayCourses = coursesByDay.get(key) ?? []
          const dayBlocks = blocksByDay.get(key) ?? []
          const totalCount = dayEvents.length + dayCourses.length + dayBlocks.length
          const dots: Array<{ key: string; className?: string; color?: string }> = [
            ...dayEvents.map((event) => ({ key: `ev-${event.id}`, className: event.completed ? "completed" : "" })),
            ...dayCourses.map((course) => ({ key: `cr-${course.occurrenceId}`, color: course.color })),
            ...dayBlocks.map((block) => ({
              key: `sb-${block.id}`,
              className: block.status === "done" || block.status === "skipped" ? "completed" : "",
              color: studySubjectColors[block.subjectId] ?? "#4A6349",
            })),
          ]
          return (
            <button
              key={key}
              type="button"
              className={`calendar-demo-day ${date.getMonth() === cursor.getMonth() ? "" : "muted-day"} ${sameDay(date, today) ? "today" : ""} ${sameDay(date, selectedDate) ? "selected" : ""}`}
              aria-label={`打开${date.toLocaleDateString("zh-CN")}${totalCount ? `，${totalCount} 项安排` : ""}`}
              aria-pressed={sameDay(date, selectedDate)}
              onClick={() => onSelectDate(date)}
            >
              <span className="calendar-demo-number">{date.getDate()}</span>
              <span className="calendar-demo-dots" aria-hidden="true">
                {dots.slice(0, 4).map((dot) => (
                  <i
                    key={dot.key}
                    className={dot.className}
                    style={dot.color ? { backgroundColor: dot.color } : undefined}
                  />
                ))}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function TimeView({ dates, today, events, studyCourses, studyBlocks, studySubjectColors, tags, onSelect, onSelectDate, onCreate, onOpenEvent, onSelectStudyBlock }: {
  dates: Date[]
  today: Date
  events: CalendarEvent[]
  studyCourses: StudyCourseOccurrence[]
  studyBlocks: StudyBlock[]
  studySubjectColors: Record<string, string>
  tags: CalendarTag[]
  onSelect: (date: Date) => void
  onSelectDate: (date: Date) => void
  onCreate: (date: Date, hour?: number) => void
  onOpenEvent: (event: CalendarEvent) => void
  onSelectStudyBlock: (block: StudyBlock) => void
}) {
  const byDay = useMemo(() => groupEventsByDay(events), [events])
  const coursesByDay = useMemo(() => {
    const map = new Map<string, StudyCourseOccurrence[]>()
    for (const course of studyCourses) {
      map.set(course.date, [...(map.get(course.date) ?? []), course])
    }
    return map
  }, [studyCourses])
  const blocksByDay = useMemo(() => {
    const map = new Map<string, StudyBlock[]>()
    for (const block of studyBlocks) {
      map.set(block.date, [...(map.get(block.date) ?? []), block])
    }
    return map
  }, [studyBlocks])
  const hasOvernightBlocks = useMemo(
    () => dates.some((date) => (blocksByDay.get(dateKey(date)) ?? []).some((block) => block.dayOffset > 0)),
    [dates, blocksByDay],
  )
  const columns = `54px repeat(${dates.length}, minmax(${dates.length === 1 ? "0" : "116px"}, 1fr))`
  return (
    <div className={`calendar-time-view ${dates.length === 1 ? "single" : "week"}`}>
      <div className="calendar-time-header" style={{ gridTemplateColumns: columns }}>
        <span />
        {dates.map((date) => <button key={dateKey(date)} type="button" className={sameDay(date, today) ? "today" : ""} onClick={() => onSelectDate(date)}><small>{WEEKDAYS[(date.getDay() + 6) % 7]}</small><strong>{date.getDate()}</strong></button>)}
      </div>
      <div className="calendar-all-day-row" style={{ gridTemplateColumns: columns }}>
        <span>全天</span>
        {dates.map((date) => (
          <div key={dateKey(date)}>
            {(byDay.get(dateKey(date)) ?? []).filter((event) => event.allDay).map((event) => <EventChip key={event.id} event={event} tags={tags} onOpen={onOpenEvent} />)}
          </div>
        ))}
      </div>
      <div className="calendar-time-body" style={{ gridTemplateColumns: columns }}>
        <div className="calendar-hour-labels">{HOURS.map((hour) => <span key={hour}>{String(hour).padStart(2, "0")}:00</span>)}</div>
        {dates.map((date) => {
          const key = dateKey(date)
          const timedEvents = (byDay.get(key) ?? []).filter((event) => !event.allDay)
          const dayCourses = coursesByDay.get(key) ?? []
          const dayBlocks = (blocksByDay.get(key) ?? []).filter((block) => block.dayOffset <= 0)
          return (
            <div key={key} className={`calendar-time-column ${sameDay(date, today) ? "today" : ""}`}>
              {HOURS.map((hour) => <button key={hour} type="button" title={`${hour}:00 新建日程`} aria-label={`${date.toLocaleDateString("zh-CN")} ${hour}:00`} onDoubleClick={() => onCreate(date, hour)} onClick={() => onSelect(date)} />)}
              {timedEvents.map((event) => {
                const position = timePosition(event)
                const tag = getEventTag(event, tags)
                return (
                  <button key={event.id} type="button" className={`calendar-time-event tone-${tag.tone} ${event.completed ? "completed" : ""}`} style={{ top: position.top, height: position.height }} onClick={() => onOpenEvent(event)}>
                    <strong>{event.title}</strong><span>{formatEventTime(event)}</span>
                  </button>
                )
              })}
              {dayCourses.map((course) => {
                const position = isoTimePosition(course.startsAt, course.endsAt)
                return (
                  <div
                    key={`course-${course.occurrenceId}`}
                    className="calendar-time-event calendar-time-study-course"
                    style={{ top: position.top, height: position.height, "--item-color": course.color } as CSSProperties}
                    title={`${course.name} ${formatStudyClockHm(course.startsAt)}-${formatStudyClockHm(course.endsAt)}${course.location ? ` · ${course.location}` : ""}`}
                    onClick={() => onSelectDate(date)}
                  >
                    <strong><em className="study-course-badge">课程</em> {course.name}</strong>
                    <span>{formatStudyClockHm(course.startsAt)}-{formatStudyClockHm(course.endsAt)}</span>
                  </div>
                )
              })}
              {dayBlocks.map((block) => {
                const position = isoTimePosition(block.startsAt, block.endsAt)
                const color = studySubjectColors[block.subjectId] ?? "#4A6349"
                return (
                  <button
                    key={`block-${block.id}`}
                    type="button"
                    className={`calendar-time-event calendar-time-study-block status-${block.status}`}
                    style={{ top: position.top, height: position.height, "--item-color": color } as CSSProperties}
                    onClick={() => onSelectStudyBlock(block)}
                  >
                    <strong>
                      <i className="study-color-dot" style={{ backgroundColor: color }} aria-hidden="true" />
                      {block.title}
                    </strong>
                    <span>{formatStudyBlockTimeRange(block)}</span>
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
      {hasOvernightBlocks ? (
        <div className="calendar-overnight-row" style={{ gridTemplateColumns: columns }}>
          <span>次日</span>
          {dates.map((date) => {
            const overnightBlocks = (blocksByDay.get(dateKey(date)) ?? []).filter((block) => block.dayOffset > 0)
            return (
              <div key={dateKey(date)}>
                {overnightBlocks.map((block) => {
                  const color = studySubjectColors[block.subjectId] ?? "#4A6349"
                  return (
                    <button
                      key={`overnight-${block.id}`}
                      type="button"
                      className={`calendar-overnight-chip status-${block.status}`}
                      style={{ "--item-color": color } as CSSProperties}
                      onClick={() => onSelectStudyBlock(block)}
                    >
                      <span className="study-color-dot" style={{ backgroundColor: color }} aria-hidden="true" />
                      <time className="tabular-nums">{formatStudyBlockTimeRange(block)}</time>
                      <strong>{block.title}</strong>
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

function EventChip({ event, tags, onOpen }: { event: CalendarEvent; tags: CalendarTag[]; onOpen: (event: CalendarEvent) => void }) {
  const tag = getEventTag(event, tags)
  return (
    <button type="button" className={`calendar-event-chip tone-${tag.tone} ${event.completed ? "completed" : ""}`} title={event.title} onClick={(clickEvent) => { clickEvent.stopPropagation(); onOpen(event) }}>
      <span className={`calendar-color-dot ${tag.tone}`} />
      <span>{event.allDay ? "" : formatEventTime(event)} {event.title}</span>
    </button>
  )
}

function AgendaItem({ event, tags, onOpen, showDate = false }: { event: CalendarEvent; tags: CalendarTag[]; onOpen: (event: CalendarEvent) => void; showDate?: boolean }) {
  const tag = getEventTag(event, tags)
  const duration = Math.max(0, Math.round((new Date(event.end).getTime() - new Date(event.start).getTime()) / 60_000))
  const reminderLabel = formatCalendarReminderBadge(event.reminder)
  return (
    <button type="button" className={`agenda-row ${event.completed ? "completed" : ""}`} onClick={() => onOpen(event)}>
      <span className={`agenda-dot ${event.completed ? "muted" : "blue"}`} />
      <time>{event.allDay ? "全天" : event.start.slice(11,16)}</time>
      <div>
        <strong className="agenda-row-title-line">
          <span>{event.title}</span>
          {reminderLabel ? (
            <span className="calendar-reminder-badge" data-calendar-reminder-badge="true" title={`日程提醒：${reminderLabel}`}>
              <Bell size={10} aria-hidden="true" />
              <span>{reminderLabel}</span>
            </span>
          ) : null}
        </strong>
        <span>{showDate ? `${event.start.slice(5,10).replace("-","月")}日 · ` : ""}{event.allDay ? "全天事项" : `${duration} 分钟`} · {tag.label}{event.completed ? " · 已完成" : ""}</span>
      </div>
      <ChevronRight size={15} />
    </button>
  )
}

function TagManager({ tags, events, hiddenTagIds, writable, onToggle, onAdd, onUpdate, onDelete }: {
  tags: CalendarTag[]
  events: CalendarEvent[]
  hiddenTagIds: Set<string>
  writable: boolean
  onToggle: (tagId: string) => void
  onAdd: (label: string, tone: CalendarTone) => Promise<boolean>
  onUpdate: (id: string, label: string, tone: CalendarTone) => Promise<boolean>
  onDelete: (id: string) => Promise<boolean>
}) {
  const [editor, setEditor] = useState<{ id: string; label: string; tone: CalendarTone } | null>(null)
  const [editorError, setEditorError] = useState("")
  const [confirmDeleteTag, setConfirmDeleteTag] = useState(false)

  async function saveTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor) return
    const saved = await (editor.id ? onUpdate(editor.id, editor.label, editor.tone) : onAdd(editor.label, editor.tone))
    if (!saved) {
      setEditorError("标签名称不能为空或重复。")
      return
    }
    setEditor(null)
    setEditorError("")
    setConfirmDeleteTag(false)
  }

  function editTag(tag: CalendarTag) {
    setEditor({ ...tag })
    setEditorError("")
    setConfirmDeleteTag(false)
  }

  const editingAffectedCount = editor?.id ? events.filter((event) => event.tagId === editor.id).length : 0
  const fallbackTag = editor?.id ? tags.find((tag) => tag.id !== editor.id) ?? null : null

  return (
    <section className="calendar-inspector-section calendar-filters">
      <header>
        <div><Tags size={15} /><strong>日历标签</strong></div>
        <button type="button" title="新建标签" aria-label="新建标签" disabled={Boolean(editor) || !writable} onClick={() => setEditor({ id: "", label: "", tone: "green" })}><Plus size={14} /></button>
      </header>
      <div className="calendar-tag-list">
        {tags.map((tag) => {
          const active = !hiddenTagIds.has(tag.id)
          const count = events.filter((event) => event.tagId === tag.id).length
          return (
            <div key={tag.id} className="calendar-tag-row">
              <button type="button" className={active ? "active" : ""} aria-pressed={active} onClick={() => onToggle(tag.id)}>
                <span className={`calendar-color-dot ${tag.tone}`} /><span>{tag.label}</span><small>{count}</small><span className="calendar-filter-check">{active ? <Check size={12} /> : null}</span>
              </button>
              <button className="calendar-tag-edit" type="button" title={`编辑${tag.label}`} aria-label={`编辑${tag.label}`} disabled={Boolean(editor) || !writable} onClick={() => editTag(tag)}><Pencil size={13} /></button>
            </div>
          )
        })}
      </div>
      {editor ? (
        <form className="calendar-tag-editor" onSubmit={saveTag}>
          <div>
            <input autoFocus value={editor.label} maxLength={16} placeholder="标签名称" aria-label="标签名称" onChange={(event) => setEditor({ ...editor, label: event.target.value })} />
            <div className="calendar-tag-tones" role="group" aria-label="标签颜色">
              {TAG_TONES.map((tone) => <button key={tone} type="button" className={editor.tone === tone ? "active" : ""} title={toneLabel(tone)} aria-label={toneLabel(tone)} aria-pressed={editor.tone === tone} onClick={() => setEditor({ ...editor, tone })}><span className={`calendar-color-dot ${tone}`} /></button>)}
            </div>
          </div>
          {editorError ? <p role="alert">{editorError}</p> : null}
          {confirmDeleteTag && editor.id && fallbackTag ? (
            <p role="status">删除后，{editingAffectedCount} 个日程将移动到“{fallbackTag.label}”。</p>
          ) : null}
          <footer>
            {editor.id && tags.length > 1 ? (
              confirmDeleteTag ? (
                <button
                  className="delete"
                  type="button"
                  onClick={() => {
                    void onDelete(editor.id).then((deleted) => {
                      if (deleted) {
                        setEditor(null)
                        setConfirmDeleteTag(false)
                      }
                    })
                  }}
                >
                  <Trash2 size={13} />确认删除
                </button>
              ) : (
                <button
                  className="delete"
                  type="button"
                  onClick={() => {
                    if (editingAffectedCount > 0) {
                      setConfirmDeleteTag(true)
                      return
                    }
                    void onDelete(editor.id).then((deleted) => {
                      if (deleted) {
                        setEditor(null)
                        setConfirmDeleteTag(false)
                      }
                    })
                  }}
                >
                  <Trash2 size={13} />删除
                </button>
              )
            ) : <span />}
            <div><button type="button" title="取消" aria-label="取消标签编辑" onClick={() => { setEditor(null); setEditorError(""); setConfirmDeleteTag(false) }}><X size={14} /></button><button type="submit">保存</button></div>
          </footer>
        </form>
      ) : null}
    </section>
  )
}

function EventDialog({ event, draft, error, saving, tags, onDraftChange, onClose, onDelete, onSubmit }: {
  event: CalendarEvent | null
  draft: EventDraft
  error: string
  saving: boolean
  tags: CalendarTag[]
  onDraftChange: (draft: EventDraft) => void
  onClose: () => void
  onDelete: (scope: CalendarDeleteScope) => void | Promise<void>
  onSubmit: (event: FormEvent<HTMLFormElement>) => void | Promise<void>
}) {
  const [deleteScopeOpen, setDeleteScopeOpen] = useState(false)
  const batchCount = !event && draft.repeatMode === "weekly" ? repeatDates(draft).length : 1
  const toggleWeekday = (weekday: number) => {
    const selected = draft.repeatWeekdays.includes(weekday)
      ? draft.repeatWeekdays.filter((item) => item !== weekday)
      : [...draft.repeatWeekdays, weekday].sort((left, right) => left - right)
    onDraftChange({ ...draft, repeatWeekdays: selected })
  }
  return (
    <div className="calendar-dialog-backdrop" role="presentation" onMouseDown={(mouseEvent) => { if (mouseEvent.target === mouseEvent.currentTarget) onClose() }}>
      <div className="calendar-dialog" role="dialog" aria-modal="true" aria-labelledby="calendar-dialog-title">
        <header>
          <div><span>{event ? "编辑日程" : "新建日程"}</span><h2 id="calendar-dialog-title">{event ? "调整日程" : "安排新事项"}</h2></div>
          <button type="button" title="关闭" aria-label="关闭" onClick={onClose}><X size={17} /></button>
        </header>
        <form onSubmit={onSubmit}>
            <label className="calendar-form-field"><span>标题</span><input autoFocus value={draft.title} maxLength={80} placeholder="日程名称" onChange={(inputEvent) => onDraftChange({ ...draft, title: inputEvent.target.value })} /></label>
            <div className="calendar-form-row">
              <label className="calendar-form-field"><span>开始日期</span><input type="date" required value={draft.date} onChange={(inputEvent) => onDraftChange(updateDraftStartDate(draft, inputEvent.target.value))} /></label>
              <label className="calendar-form-field"><span>结束日期</span><input type="date" required min={draft.date} value={draft.endDate} onChange={(inputEvent) => onDraftChange({ ...draft, endDate: inputEvent.target.value })} /></label>
            </div>
            <label className="calendar-all-day-toggle"><span>全天</span><button type="button" role="switch" aria-checked={draft.allDay} className={draft.allDay ? "on" : ""} onClick={() => onDraftChange({ ...draft, allDay: !draft.allDay })}><span /></button></label>
            {!draft.allDay ? <div className="calendar-form-row">
              <label className="calendar-form-field"><span>开始</span><input type="time" required value={draft.startTime} onChange={(inputEvent) => onDraftChange({ ...draft, startTime: inputEvent.target.value })} /></label>
              <label className="calendar-form-field"><span>结束</span><input type="time" required value={draft.endTime} onChange={(inputEvent) => onDraftChange({ ...draft, endTime: inputEvent.target.value })} /></label>
            </div> : null}
            <fieldset className="calendar-reminder-field" data-calendar-reminder-field="true">
              <legend>提醒</legend>
              {!draft.allDay ? (
                <label className="calendar-form-field">
                  <span className="sr-only">定时日程提醒</span>
                  <select
                    aria-label="定时日程提醒"
                    value={draft.timedReminder}
                    onChange={(selectEvent) =>
                      onDraftChange({
                        ...draft,
                        timedReminder: selectEvent.target.value as TimedReminderOptionValue,
                      })
                    }
                  >
                    {TIMED_REMINDER_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="calendar-allday-reminder-row">
                  <div className="calendar-repeat-mode" role="group" aria-label="全天日程提醒方式">
                    <button
                      type="button"
                      className={draft.allDayReminderMode === "none" ? "active" : ""}
                      aria-pressed={draft.allDayReminderMode === "none"}
                      onClick={() => onDraftChange({ ...draft, allDayReminderMode: "none" })}
                    >
                      无提醒
                    </button>
                    <button
                      type="button"
                      className={draft.allDayReminderMode === "at" ? "active" : ""}
                      aria-pressed={draft.allDayReminderMode === "at"}
                      onClick={() => onDraftChange({ ...draft, allDayReminderMode: "at" })}
                    >
                      指定时刻
                    </button>
                  </div>
                  {draft.allDayReminderMode === "at" ? (
                    <input
                      type="time"
                      required
                      aria-label="全天日程提醒时刻"
                      value={draft.allDayReminderTime}
                      onChange={(inputEvent) =>
                        onDraftChange({ ...draft, allDayReminderTime: inputEvent.target.value })
                      }
                    />
                  ) : null}
                </div>
              )}
            </fieldset>
            {!event ? (
              <fieldset className="calendar-repeat-field">
                <legend>重复</legend>
                <div className="calendar-repeat-mode" role="group" aria-label="重复方式">
                  <button type="button" className={draft.repeatMode === "none" ? "active" : ""} aria-pressed={draft.repeatMode === "none"} onClick={() => onDraftChange({ ...draft, repeatMode: "none" })}>不重复</button>
                  <button type="button" className={draft.repeatMode === "weekly" ? "active" : ""} aria-pressed={draft.repeatMode === "weekly"} onClick={() => onDraftChange({ ...draft, repeatMode: "weekly" })}>每周</button>
                </div>
                {draft.repeatMode === "weekly" ? (
                  <div className="calendar-repeat-options">
                    <div className="calendar-weekday-picker" role="group" aria-label="重复星期">
                      {WEEKDAYS.map((label, index) => {
                        const weekday = index + 1
                        const active = draft.repeatWeekdays.includes(weekday)
                        return <button key={label} type="button" className={active ? "active" : ""} aria-pressed={active} aria-label={`星期${label}`} onClick={() => toggleWeekday(weekday)}>{label}</button>
                      })}
                    </div>
                    <label className="calendar-form-field"><span>重复至</span><input type="date" required min={draft.date} value={draft.repeatUntil} onChange={(inputEvent) => onDraftChange({ ...draft, repeatUntil: inputEvent.target.value })} /></label>
                    <p className={batchCount > 104 ? "error" : ""}>{batchCount > 104 ? "超过单次 104 项限制，请缩短日期" : `将批量创建 ${batchCount} 个日程`}</p>
                  </div>
                ) : null}
              </fieldset>
            ) : null}
            <fieldset className="calendar-category-field">
              <legend>标签</legend>
              <div>{tags.map((tag) => <button key={tag.id} type="button" className={draft.tagId === tag.id ? "active" : ""} onClick={() => onDraftChange({ ...draft, tagId: tag.id })}><span className={`calendar-color-dot ${tag.tone}`} />{tag.label}</button>)}</div>
            </fieldset>
            <label className="calendar-form-field"><span>备注</span><textarea rows={4} maxLength={500} value={draft.notes} placeholder="地点、准备事项或补充说明" onChange={(inputEvent) => onDraftChange({ ...draft, notes: inputEvent.target.value })} /></label>
            {error ? <p className="calendar-form-error" role="alert"><CircleAlert size={14} />{error}</p> : null}
            <footer>
              {event ? <button className="calendar-delete-action" type="button" title="删除日程" disabled={saving} onClick={() => event.seriesId ? setDeleteScopeOpen(true) : void onDelete("single")}><Trash2 size={15} /><span>删除</span></button> : <span />}
              <div><button className="calendar-secondary-action" type="button" disabled={saving} onClick={onClose}>取消</button><button className="calendar-primary-action" type="submit" disabled={saving || batchCount > 104}>{saving ? "保存中" : !event && draft.repeatMode === "weekly" ? `批量添加 ${batchCount} 项` : "保存日程"}</button></div>
            </footer>
          </form>
        {deleteScopeOpen && event?.seriesId ? (
          <div className="calendar-delete-scope-backdrop" role="presentation" onMouseDown={(mouseEvent) => { if (mouseEvent.target === mouseEvent.currentTarget) setDeleteScopeOpen(false) }}>
            <section className="calendar-delete-scope" role="dialog" aria-modal="true" aria-labelledby="calendar-delete-scope-title">
              <header><strong id="calendar-delete-scope-title">删除重复日程</strong><button type="button" title="关闭" aria-label="关闭删除选项" onClick={() => setDeleteScopeOpen(false)}><X size={16} /></button></header>
              <button type="button" disabled={saving} onClick={() => { setDeleteScopeOpen(false); void onDelete("single") }}>仅删除本次</button>
              <button type="button" disabled={saving} onClick={() => { setDeleteScopeOpen(false); void onDelete("future") }}>删除本次及以后</button>
              <button type="button" disabled={saving} onClick={() => { setDeleteScopeOpen(false); void onDelete("series") }}>删除整组日程</button>
              <button className="cancel" type="button" onClick={() => setDeleteScopeOpen(false)}>取消</button>
            </section>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function createDraft(date: Date, hour = 9, tagId = DEFAULT_TAGS[0].id): EventDraft {
  const startDate = dateKey(date)
  return {
    title: "",
    date: startDate,
    endDate: startDate,
    startTime: `${String(hour).padStart(2, "0")}:00`,
    endTime: `${String(Math.min(hour + 1, 23)).padStart(2, "0")}:00`,
    allDay: false,
    tagId,
    notes: "",
    timedReminder: "none",
    allDayReminderMode: "none",
    allDayReminderTime: "09:00",
    repeatMode: "none",
    repeatWeekdays: [isoWeekday(date)],
    repeatUntil: dateKey(addDays(date, 28)),
  }
}

function draftFromEvent(event: CalendarEvent, fallbackTagId: string): EventDraft {
  const timedReminder: TimedReminderOptionValue =
    !event.allDay && event.reminder.kind === "before"
      ? (String(event.reminder.minutes) as TimedReminderOptionValue)
      : "none"
  const allDayReminderMode: AllDayReminderMode =
    event.allDay && event.reminder.kind === "allDayAt" ? "at" : "none"
  const allDayReminderTime =
    event.allDay && event.reminder.kind === "allDayAt" ? event.reminder.time : "09:00"
  return {
    title: event.title,
    date: event.start.slice(0, 10),
    endDate: event.end.slice(0, 10),
    startTime: event.start.slice(11, 16) || "09:00",
    endTime: event.end.slice(11, 16) || "10:00",
    allDay: event.allDay,
    tagId: event.tagId || fallbackTagId,
    notes: event.notes,
    timedReminder,
    allDayReminderMode,
    allDayReminderTime,
    repeatMode: "none",
    repeatWeekdays: [isoWeekday(parseLocalDate(event.start))],
    repeatUntil: event.start.slice(0, 10),
  }
}

function reminderFromDraft(draft: EventDraft): CalendarApiReminder {
  if (draft.allDay) {
    if (draft.allDayReminderMode === "at" && REMINDER_HHMM_RE.test(draft.allDayReminderTime.trim())) {
      return { kind: "allDayAt", time: draft.allDayReminderTime.trim() }
    }
    return { kind: "none" }
  }
  if (draft.timedReminder === "none") {
    return { kind: "none" }
  }
  const minutes = Number(draft.timedReminder)
  if (VALID_TIMED_REMINDER_MINUTES.has(minutes)) {
    return { kind: "before", minutes: minutes as 0 | 5 | 15 | 30 | 60 | 1440 }
  }
  return { kind: "none" }
}

function calendarEventFromApi(event: CalendarApiEvent): CalendarEvent {
  if (event.schedule.kind === "allDay") {
    const inclusiveEnd = getInclusiveAllDayEndDate(event.schedule.startDate, event.schedule.endDate)
    return {
      id: event.id,
      title: event.title,
      start: `${event.schedule.startDate}T00:00`,
      end: `${inclusiveEnd}T23:59`,
      allDay: true,
      tagId: event.tagId,
      notes: event.notes,
      reminder: normalizeCalendarReminderForSchedule(event.reminder, true),
      completed: event.completed,
      version: event.version,
      seriesId: event.seriesId,
    }
  }
  return {
    id: event.id,
    title: event.title,
    start: localDateTime(event.schedule.startsAt),
    end: localDateTime(event.schedule.endsAt),
    allDay: false,
    tagId: event.tagId,
    notes: event.notes,
    reminder: normalizeCalendarReminderForSchedule(event.reminder, false),
    completed: event.completed,
    version: event.version,
    seriesId: event.seriesId,
  }
}

function scheduleFromDraft(draft: EventDraft, occurrenceDate = draft.date): CalendarApiSchedule {
  const durationDays = dayDistance(parseLocalDate(draft.date), parseLocalDate(draft.endDate))
  const occurrenceEndDate = addDays(parseLocalDate(occurrenceDate), durationDays)
  if (draft.allDay) {
    return {
      kind: "allDay",
      startDate: occurrenceDate,
      endDate: dateKey(addDays(occurrenceEndDate, 1)),
    }
  }
  const [year, month, day] = occurrenceDate.split("-").map(Number)
  const [endYear, endMonth, endDay] = dateKey(occurrenceEndDate).split("-").map(Number)
  const [startHour, startMinute] = draft.startTime.split(":").map(Number)
  const [endHour, endMinute] = draft.endTime.split(":").map(Number)
  return {
    kind: "timed",
    startsAt: new Date(year, month - 1, day, startHour, startMinute).toISOString(),
    endsAt: new Date(endYear, endMonth - 1, endDay, endHour, endMinute).toISOString(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  }
}

function repeatDates(draft: EventDraft): string[] {
  if (draft.repeatMode === "none") return [draft.date]
  if (draft.repeatWeekdays.length === 0 || draft.repeatUntil < draft.date) return []
  const selected = new Set(draft.repeatWeekdays)
  const until = parseLocalDate(draft.repeatUntil)
  const dates: string[] = []
  let current = parseLocalDate(draft.date)
  while (current <= until && dates.length <= 104) {
    if (selected.has(isoWeekday(current))) dates.push(dateKey(current))
    current = addDays(current, 1)
  }
  return dates
}

function updateDraftStartDate(draft: EventDraft, nextDate: string): EventDraft {
  const durationDays = dayDistance(parseLocalDate(draft.date), parseLocalDate(draft.endDate))
  const next = parseLocalDate(nextDate)
  return {
    ...draft,
    date: nextDate,
    endDate: dateKey(addDays(next, Math.max(0, durationDays))),
    repeatWeekdays: draft.repeatMode === "none" ? [isoWeekday(next)] : draft.repeatWeekdays,
    repeatUntil: draft.repeatUntil < nextDate ? dateKey(addDays(next, 28)) : draft.repeatUntil,
  }
}

function isoWeekday(date: Date): number {
  return ((date.getDay() + 6) % 7) + 1
}

function dayDistance(from: Date, to: Date): number {
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate())
  return Math.round((toUtc - fromUtc) / 86_400_000)
}

function localDateTime(value: string): string {
  const date = new Date(value)
  return `${dateKey(date)}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
}

function calendarRange(cursor: Date, view: CalendarView): { from: string; to: string } {
  if (view === "month") {
    const cells = monthCells(cursor)
    return { from: dateKey(cells[0]), to: dateKey(cells[cells.length - 1]) }
  }
  if (view === "week") {
    const dates = weekDates(cursor)
    return { from: dateKey(dates[0]), to: dateKey(dates[dates.length - 1]) }
  }
  // Day view also loads the surrounding week for the work-rhythm summary.
  const dates = weekDates(cursor)
  return { from: dateKey(dates[0]), to: dateKey(dates[dates.length - 1]) }
}

function getEventTag(event: CalendarEvent, tags: CalendarTag[]): CalendarTag {
  return tags.find((tag) => tag.id === event.tagId) ?? tags[0] ?? DEFAULT_TAGS[0]
}

function toneLabel(tone: CalendarTone): string {
  return { green: "绿色", blue: "蓝色", amber: "琥珀色", red: "红色", gray: "灰色" }[tone]
}

function monthCells(cursor: Date): Date[] {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
  const start = addDays(first, -((first.getDay() + 6) % 7))
  return Array.from({ length: 42 }, (_, index) => addDays(start, index))
}

function weekDates(cursor: Date): Date[] {
  const start = addDays(startOfDay(cursor), -((cursor.getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, index) => addDays(start, index))
}

function groupEventsByDay(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const result = new Map<string, CalendarEvent[]>()
  for (const event of events) {
    for (const key of eventDateKeys(event)) {
      result.set(key, [...(result.get(key) ?? []), event])
    }
  }
  return result
}

function timePosition(event: CalendarEvent): { top: string; height: string } {
  const startMinutes = timeMinutes(event.start)
  const endMinutes = timeMinutes(event.end)
  const visibleStart = Math.max(startMinutes, HOURS[0] * 60)
  const visibleEnd = Math.min(Math.max(endMinutes, visibleStart + 30), (HOURS[HOURS.length - 1] + 1) * 60)
  return { top: `${((visibleStart - HOURS[0] * 60) / 60) * 48}px`, height: `${Math.max(24, ((visibleEnd - visibleStart) / 60) * 48)}px` }
}

function isoTimePosition(startsAt: string, endsAt: string): { top: string; height: string } {
  const startHm = formatStudyClockHm(startsAt)
  const endHm = formatStudyClockHm(endsAt)
  const [sh, sm] = startHm.split(":").map(Number)
  const [eh, em] = endHm.split(":").map(Number)
  const startMinutes = (sh || 0) * 60 + (sm || 0)
  const endMinutes = (eh || 0) * 60 + (em || 0)
  const visibleStart = Math.max(startMinutes, HOURS[0] * 60)
  const visibleEnd = Math.min(Math.max(endMinutes, visibleStart + 30), (HOURS[HOURS.length - 1] + 1) * 60)
  return { top: `${((visibleStart - HOURS[0] * 60) / 60) * 48}px`, height: `${Math.max(24, ((visibleEnd - visibleStart) / 60) * 48)}px` }
}

function timeMinutes(value: string): number {
  const [hour, minute] = value.slice(11, 16).split(":").map(Number)
  return hour * 60 + minute
}

function formatEventTime(event: CalendarEvent): string {
  return `${event.start.slice(11, 16)}-${event.end.slice(11, 16)}`
}

function formatCursorTitle(cursor: Date, view: CalendarView): string {
  if (view === "month") return cursor.toLocaleDateString("zh-CN", { year: "numeric", month: "long" })
  if (view === "day") return cursor.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" })
  const dates = weekDates(cursor)
  const first = dates[0]
  const last = dates[6]
  if (first.getFullYear() !== last.getFullYear()) return `${first.getFullYear()}年${first.getMonth() + 1}月${first.getDate()}日 - ${last.getFullYear()}年${last.getMonth() + 1}月${last.getDate()}日`
  return `${first.getFullYear()}年${first.getMonth() + 1}月${first.getDate()}日 - ${last.getMonth() + 1}月${last.getDate()}日`
}

function compareEvents(left: CalendarEvent, right: CalendarEvent): number {
  return left.start.localeCompare(right.start) || Number(right.allDay) - Number(left.allDay) || left.title.localeCompare(right.title, "zh-CN")
}

function parseLocalDate(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number)
  return new Date(year, month - 1, day)
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount)
}

function sameDay(left: Date, right: Date): boolean {
  return dateKey(left) === dateKey(right)
}

function dateKey(date: Date): string {
  return toLocalDateKey(date)
}

function eventDateKey(event: CalendarEvent): string {
  return event.start.slice(0, 10)
}

function eventDateKeys(event: CalendarEvent): string[] {
  const startKey = event.start.slice(0, 10)
  if (!event.allDay) return [startKey]
  const endKey = event.end.slice(0, 10)
  return enumerateDateKeys(startKey, endKey >= startKey ? endKey : startKey)
}

function eventOccursOnDate(event: CalendarEvent, targetDateKey: string): boolean {
  const startKey = event.start.slice(0, 10)
  if (!event.allDay) return startKey === targetDateKey
  const endKey = event.end.slice(0, 10)
  return targetDateKey >= startKey && targetDateKey <= (endKey >= startKey ? endKey : startKey)
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
}
