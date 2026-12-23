import { randomUUID } from "node:crypto"
import { z } from "zod"
import { query, queryOne, run } from "../../infra/db/pool.js"
import { addDays, colorField, dateField, daysBetween, localInterval, monday, nameField, StudyError, timeField } from "./time.js"

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const period = z.int().min(1).max(32)
const week = z.int().min(1).max(52)
const text = z.string().trim().max(120)
const periodTime = z.strictObject({ period, startTime: timeField, endTime: timeField })
const semesterInput = z.strictObject({
  id: id.optional(), name: nameField, startDate: dateField, totalWeeks: week.default(16),
  periodTimes: z.array(periodTime).max(32).default([]),
})
const courseInput = z.strictObject({
  id: id.optional(), name: nameField, teacher: text.default(""), location: text.default(""),
  dayOfWeek: z.int().min(1).max(7), startPeriod: period.nullish(), endPeriod: period.nullish(),
  startTime: timeField.optional(), endTime: timeField.optional(), startWeek: week.default(1), endWeek: week.optional(),
  weekParity: z.enum(["all", "odd", "even"]).default("all"),
  weeks: z.array(week).min(1).max(52).nullish(), color: colorField.default("#4A6349"),
})
const timetableInput = z.strictObject({
  semester: semesterInput, courses: z.array(courseInput).max(200),
})
const overrideInput = z.strictObject({
  courseId: id, date: dateField, action: z.enum(["cancel", "reschedule"]),
  newDate: dateField.optional(), newStartTime: timeField.optional(), newEndTime: timeField.optional(),
  newLocation: text.optional(), reason: z.string().trim().max(300).default(""),
})

type Semester = Required<z.infer<typeof semesterInput>> & { isActive: boolean; createdAt: string; updatedAt: string }
type Course = Required<Omit<z.infer<typeof courseInput>, "startPeriod" | "endPeriod" | "weeks">> & {
  semesterId: string; startPeriod: number | null; endPeriod: number | null; weeks: number[] | null
}
type Override = {
  id: string; courseId: string; date: string; action: "cancel" | "reschedule"; reason: string
  newDate: string | null; newStartTime: string | null; newEndTime: string | null; newLocation: string | null
}

export function activeSemester(): Semester | null {
  const row = queryOne<Omit<Semester, "periodTimes" | "isActive"> & { times: string }>(
    `SELECT id,name,start_date AS startDate,total_weeks AS totalWeeks,period_times_json AS times,
      created_at AS createdAt,updated_at AS updatedAt FROM semesters WHERE is_active=1`)
  if (!row) return null
  const { times, ...semester } = row
  return { ...semester, isActive: true, periodTimes: JSON.parse(times) }
}

export function readTimetable() {
  const semester = activeSemester()
  const courses: Course[] = semester ? query<Omit<Course, "weeks"> & { weeks: string | null }>(
    `SELECT id,semester_id AS semesterId,name,teacher,location,day_of_week AS dayOfWeek,start_period AS startPeriod,
      end_period AS endPeriod,start_time AS startTime,end_time AS endTime,start_week AS startWeek,end_week AS endWeek,
      week_parity AS weekParity,weeks_json AS weeks,color FROM timetable_courses WHERE semester_id=?
      ORDER BY day_of_week,start_time,id`, [semester.id],
  ).map(row => ({ ...row, weeks: row.weeks ? JSON.parse(row.weeks) : null })) : []
  const overrides = semester ? query<Override>(`SELECT o.id,course_id AS courseId,date,action,new_date AS newDate,
    new_start_time AS newStartTime,new_end_time AS newEndTime,new_location AS newLocation,reason
    FROM timetable_overrides o JOIN timetable_courses c ON c.id=o.course_id
    WHERE c.semester_id=? ORDER BY date,course_id`, [semester.id]) : []
  return { activeSemester: semester, courses, overrides }
}

function occurs(c: Course, w: number) {
  if (c.weeks) return c.weeks.includes(w)
  return w >= c.startWeek && w <= c.endWeek &&
    (c.weekParity === "all" || (w % 2 === 1 ? "odd" : "even") === c.weekParity)
}

function nominalDate(start: string, c: Course, w: number) {
  return addDays(start, (w - 1) * 7 + c.dayOfWeek - 1)
}

export function projectTimetableRange(startDate: string, endDate: string, table = readTimetable()) {
  const { activeSemester: semester, courses, overrides } = table
  if (!semester) return []
  const changes = new Map(overrides.map(o => [o.courseId + ":" + o.date, o]))
  // Bound by the semester, not the viewport. Filter after applying each move.
  return courses.flatMap(c => {
    const instances = []
    for (let weekNumber = 1; weekNumber <= semester.totalWeeks; weekNumber++) {
      if (!occurs(c, weekNumber)) continue
      const original = nominalDate(semester.startDate, c, weekNumber)
      const occurrenceId = c.id + ":" + original
      const change = changes.get(occurrenceId)
      const date = change?.newDate ?? original
      if (change?.action === "cancel" || date < startDate || date > endDate) continue
      instances.push({
        occurrenceId, courseId: c.id, name: c.name, location: change?.newLocation ?? c.location,
        teacher: c.teacher, date, weekNumber, overridden: Boolean(change), color: c.color,
        ...localInterval(date, change?.newStartTime ?? c.startTime, change?.newEndTime ?? c.endTime),
      })
    }
    return instances
  }).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.occurrenceId.localeCompare(b.occurrenceId))
}

export function replaceTimetable(input: unknown) {
  const { semester: s, courses } = timetableInput.parse(input)
  if (monday(s.startDate) !== s.startDate) throw new StudyError("semester must start on Monday")
  s.periodTimes.sort((a, b) => a.period - b.period)
  const times = new Map(s.periodTimes.map(t => [t.period, t]))
  if (times.size !== s.periodTimes.length || s.periodTimes.some((t, i) =>
    t.endTime <= t.startTime || (i > 0 && s.periodTimes[i - 1].endTime > t.startTime))) {
    throw new StudyError("invalid or overlapping periods")
  }
  const current = activeSemester()
  const semesterId = s.id ?? (current?.startDate === s.startDate ? current.id : randomUUID())
  const normalized: Course[] = courses.map(c => {
    const startPeriod = c.startPeriod ?? null
    const endPeriod = c.endPeriod ?? null
    if ((startPeriod === null) !== (endPeriod === null)) throw new StudyError("incomplete period range")
    if (startPeriod !== null && endPeriod !== null) {
      if (startPeriod > endPeriod) throw new StudyError("invalid period order")
      for (let p = startPeriod; p <= endPeriod; p++) {
        if (!times.has(p)) throw new StudyError("unknown period")
      }
    }
    const startTime = startPeriod ? times.get(startPeriod)?.startTime : c.startTime
    const endTime = endPeriod ? times.get(endPeriod)?.endTime : c.endTime
    if (!startTime || !endTime || startTime >= endTime || (c.startTime === undefined) !== (c.endTime === undefined)
        || (c.startTime && c.startTime !== startTime) || (c.endTime && c.endTime !== endTime)) {
      throw new StudyError("invalid or inconsistent course times")
    }
    const endWeek = c.endWeek ?? s.totalWeeks
    const weeks = c.weeks?.sort((a, b) => a - b) ?? null
    if (c.startWeek > endWeek || endWeek > s.totalWeeks ||
        (weeks && (new Set(weeks).size !== weeks.length || weeks.some(w => w > s.totalWeeks)))) {
      throw new StudyError("invalid semester weeks")
    }
    const course = { ...c, semesterId, id: c.id ?? randomUUID(), startPeriod, endPeriod, startTime, endTime, endWeek, weeks }
    let valid = false
    for (let w = 1; w <= s.totalWeeks; w++) {
      if (!occurs(course, w)) continue
      localInterval(nominalDate(s.startDate, course, w), startTime, endTime)
      valid = true
    }
    if (!valid) throw new StudyError("course has no occurrence")
    return course
  })

  run("UPDATE semesters SET is_active=0, updated_at=? WHERE is_active=1 AND id<>?", [new Date().toISOString(), semesterId])
  run(`INSERT INTO semesters (id,name,start_date,total_weeks,period_times_json)
    VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,start_date=excluded.start_date,
    total_weeks=excluded.total_weeks,period_times_json=excluded.period_times_json,is_active=1,updated_at=?`,
  [semesterId, s.name, s.startDate, s.totalWeeks, JSON.stringify(s.periodTimes), new Date().toISOString()])
  run("DELETE FROM timetable_courses WHERE semester_id=?", [semesterId])
  for (const c of normalized) {
    if (queryOne("SELECT 1 FROM timetable_courses WHERE id=?", [c.id])) throw new StudyError("duplicate course id")
    run(`INSERT INTO timetable_courses (id,semester_id,name,teacher,location,day_of_week,start_period,end_period,
      start_time,end_time,start_week,end_week,week_parity,weeks_json,color) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [c.id, semesterId, c.name, c.teacher, c.location, c.dayOfWeek, c.startPeriod, c.endPeriod, c.startTime, c.endTime,
      c.startWeek, c.endWeek, c.weekParity, c.weeks && JSON.stringify(c.weeks), c.color])
  }
  return readTimetable()
}

export function saveOverride(input: unknown) {
  const o = overrideInput.parse(input)
  const { activeSemester: semester, courses } = readTimetable()
  const course = courses.find(c => c.id === o.courseId)
  if (!semester || !course) throw new StudyError("active course not found", 404)
  const weekNumber = 1 + Math.floor(daysBetween(semester.startDate, o.date) / 7)
  if (!occurs(course, weekNumber) || nominalDate(semester.startDate, course, weekNumber) !== o.date) {
    throw new StudyError("date is not an original occurrence")
  }
  if (o.action === "cancel") {
    if (o.newDate || o.newStartTime || o.newEndTime || o.newLocation !== undefined) {
      throw new StudyError("cancel cannot include a destination")
    }
  } else {
    if (!o.newDate || !o.newStartTime || !o.newEndTime) throw new StudyError("missing reschedule destination")
    localInterval(o.newDate, o.newStartTime, o.newEndTime)
  }
  run(`INSERT INTO timetable_overrides(id,course_id,date,action,new_date,new_start_time,new_end_time,new_location,reason)
    VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(course_id,date) DO UPDATE SET action=excluded.action,
    new_date=excluded.new_date,new_start_time=excluded.new_start_time,new_end_time=excluded.new_end_time,
    new_location=excluded.new_location,reason=excluded.reason`,
  [randomUUID(), o.courseId, o.date, o.action, o.newDate ?? null, o.newStartTime ?? null, o.newEndTime ?? null,
    o.newLocation ?? null, o.reason])
  return readTimetable().overrides.find(row => row.courseId === o.courseId && row.date === o.date)!
}
