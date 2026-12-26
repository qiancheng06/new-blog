import { z } from "zod"
import { outlineProgress } from "./outline.js"
import { carryover } from "./carryover.js"
import { remainingWords } from "./maimemo.js"
import { getVocabPlanOverview, isEnglish1Subject, listQualifiedVocabDays } from "./vocab-plan.js"
import { query } from "../../infra/db/pool.js"
import { isReviewableText } from "../event/visibility.js"
import { type Block, findPlan, listBlocks, requirePlan, subjects } from "./plan.js"
import { projectTimetableRange, readTimetable } from "./timetable.js"
import { addDays, dateField, daysBetween, monday, StudyError, today, studyDay, dayCutoffHour } from "./time.js"

function summarize(blocks: Block[]) {
  const counts = { scheduledBlocks: 0, doneBlocks: 0, scheduledMinutes: 0, doneMinutes: 0 }
  for (const b of blocks) {
    if (b.status === "skipped") continue
    counts.scheduledBlocks++
    counts.scheduledMinutes += b.durationMinutes
    if (b.status === "done") {
      counts.doneBlocks++
      counts.doneMinutes += b.durationMinutes
    }
  }
  return counts
}

function progress(planId: string, date: string, weekStart: string) {
  const weekEnd = addDays(weekStart, 6)
  const week = listBlocks(planId, weekStart, weekEnd)
  const day = date >= weekStart && date <= weekEnd ? week.filter(b => b.date === date) : listBlocks(planId, date, date)
  const bySubject = subjects(planId).map(subject => ({
    subject,
    week: summarize(week.filter(b => b.subjectId === subject.id)),
  }))
  return { day, bySubject, weekSummary: { weekStart, weekEnd, ...summarize(week) } }
}

const overviewInput = z.strictObject({ date: dateField.optional(), weekStart: dateField.optional() })

export function overviewDates(input: unknown) {
  const currentStudyDate = studyDay()
  const parsed = overviewInput.parse(input)
  const { date = currentStudyDate, weekStart = monday(date) } = parsed
  if (monday(weekStart) !== weekStart) throw new StudyError("weekStart must be a Monday")
  return { date, weekStart, currentStudyDate, courseDate: parsed.date ?? today() }
}

export function overview({ date, weekStart, currentStudyDate, courseDate }: ReturnType<typeof overviewDates>) {
  const plan = requirePlan()
  const { day, bySubject, weekSummary } = progress(plan.id, date, weekStart)
  const totals = query<{ subjectId: string; minutes: number }>(`SELECT subject_id AS subjectId,
    sum(duration_minutes) AS minutes FROM study_blocks WHERE plan_id=? AND status='done' GROUP BY subject_id`, [plan.id])
  const dates = query<{ date: string }>(`SELECT DISTINCT date FROM study_blocks
    WHERE plan_id=? AND status='done' AND date<=? ORDER BY date DESC`, [plan.id, date])
  const qualifiedVocabDays = listQualifiedVocabDays(date)
  const allQualifiedVocabDays = listQualifiedVocabDays()
  const activeDates = new Set(dates.map(row => row.date))
  for (const vocabDate of qualifiedVocabDays.keys()) activeDates.add(vocabDate)
  let streakDays = 0
  while (activeDates.has(addDays(date, -streakDays))) streakDays++

  const weekEnd = addDays(weekStart, 6)
  const englishSubject = bySubject.find(({ subject }) => isEnglish1Subject(subject))?.subject
  const englishBlockMinutesByDay = new Map<string, number>()
  if (englishSubject && allQualifiedVocabDays.size > 0) {
    for (const row of query<{ date: string; minutes: number }>(
      `SELECT date, sum(duration_minutes) AS minutes FROM study_blocks
       WHERE plan_id=? AND subject_id=? AND status='done' GROUP BY date`,
      [plan.id, englishSubject.id],
    )) {
      englishBlockMinutesByDay.set(row.date, row.minutes)
    }
  }
  let englishExtraWeekMinutes = 0
  let englishExtraTotalMinutes = 0
  if (englishSubject && allQualifiedVocabDays.size > 0) {
    for (const [vocabDate, entry] of allQualifiedVocabDays.entries()) {
      const existingMinutes = englishBlockMinutesByDay.get(vocabDate) ?? 0
      const extra = Math.max(0, entry.studyMinutes - existingMinutes)
      englishExtraTotalMinutes += extra
      if (vocabDate >= weekStart && vocabDate <= weekEnd) englishExtraWeekMinutes += extra
    }
  }

  const table = readTimetable()
  const subjectViews = bySubject.map(({ subject, week }) => {
    const isEnglish = englishSubject?.id === subject.id
    return {
      ...subject, ...outlineProgress(subject.id),
      weekScheduledMinutes: week.scheduledMinutes,
      weekDoneMinutes: week.doneMinutes + (isEnglish ? englishExtraWeekMinutes : 0),
      totalDoneMinutes: (totals.find(row => row.subjectId === subject.id)?.minutes ?? 0) + (isEnglish ? englishExtraTotalMinutes : 0),
    }
  })
  const mergedWeekSummary = {
    ...weekSummary,
    doneMinutes: subjectViews.reduce((sum, subject) => sum + subject.weekDoneMinutes, 0),
    activeTargetMinutes: subjectViews
      .filter(subject => !subject.archived && subject.activationState === "active")
      .reduce((sum, subject) => sum + subject.weeklyTargetMinutes, 0),
  }
  return {
    plan, currentStudyDate, dayCutoffHour, daysUntilExam: daysBetween(date, plan.examDate),
    subjects: subjectViews,
    activeSemester: table.activeSemester, todayBlocks: day, todayCourses: projectTimetableRange(courseDate, courseDate, table),
    weekSummary: mergedWeekSummary, streakDays, carryover: carryover(plan.id, date),
    vocabPlan: getVocabPlanOverview(date),
  }
}

function carrySummary(planId: string, date: string, wordDate?: string) {
  const { unfinishedCount, unfinishedMinutes } = carryover(planId, date)
  return { unfinishedCount, unfinishedMinutes, yesterdayRemaining: remainingWords(wordDate).yesterdayRemaining }
}

export function studySummary(date: string, safe: (name: string) => boolean) {
  const plan = findPlan()
  if (!plan) return undefined
  const day = listBlocks(plan.id, date, date)
  const { scheduledBlocks, doneBlocks, doneMinutes } = summarize(day)
  return {
    daysUntilExam: daysBetween(date, plan.examDate), stage: plan.stage, scheduledBlocks, doneBlocks, doneMinutes,
    targetMinutes: plan.dailyTargetMinutes, carryover: carrySummary(plan.id, date, date),
    bySubject: subjects(plan.id).flatMap(s => {
      const counts = summarize(day.filter(b => b.subjectId === s.id))
      return counts.scheduledBlocks ? [{ subjectId: s.id, name: safe(s.name) ? s.name : "科目", ...counts }] : []
    }),
  }
}

export function studyContext() {
  const plan = findPlan()
  if (!plan) return ""
  const date = studyDay()
  const { day, bySubject } = progress(plan.id, date, monday(date))
  const { scheduledBlocks, doneBlocks, doneMinutes } = summarize(day)
  const recent = new Set(listBlocks(plan.id, addDays(date, -2), date).filter(b => b.status === "done").map(b => b.subjectId))
  const stage = { foundation: "基础", reinforcement: "强化", sprint: "冲刺" }[plan.stage]
  let text = `28 考研进度（只读） 距初试${daysBetween(date, plan.examDate)}天，${stage}阶段。` +
    `今日时间盒${doneBlocks}/${scheduledBlocks}，${doneMinutes}/${plan.dailyTargetMinutes}分钟。本周已完成（* 连续3日未推进）`
  for (const { subject, week } of bySubject) {
    if (subject.archived || subject.activationState !== "active") continue
    const label = isReviewableText(subject.name) && /^[\p{L}\p{N} _-]+$/u.test(subject.name)
      ? subject.name.slice(0, 12) : "科目"
    const item = ` ${label}${week.doneMinutes}分${recent.has(subject.id) ? "" : "*"}`
    if (text.length + item.length >= 300) return text + "…"
    text += item
  }
  return text
}

export function studyRecall() {
  const date = studyDay()
  const plan = findPlan()
  const blocks = plan ? listBlocks(plan.id, date, date).filter(b => isReviewableText(b.title))
    .map(b => `${b.startsAt} ${b.title} ${b.durationMinutes}分钟 ${b.status}`) : []
  const courseDate = today()
  const courses = projectTimetableRange(courseDate, courseDate).filter(c => isReviewableText(c.name))
    .map(c => `${c.startsAt}–${c.endsAt} ${c.name}`)
  const summary = plan && carrySummary(plan.id, date)
  const backlog = summary ? "近7天待补学" + summary.unfinishedCount + "块共" + summary.unfinishedMinutes +
    "分钟，墨墨昨日余词" + summary.yesterdayRemaining : ""
  return [backlog, studyContext(), blocks.length ? "今日学习块 " + blocks.join("；").slice(0, 450) : "",
    courses.length ? "今日课次 " + courses.join("；").slice(0, 450) : ""].filter(Boolean).join("\n")
}
