"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react"
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CalendarDays,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  Flame,
  Link2,
  NotebookPen,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from "lucide-react"
import {
  buildLocalRfc3339,
  carryStudyBlock,
  createStudyBlock,
  deleteStudyBlock,
  describeStudyConflict,
  extractStudyBlockConflicts,
  extractStudyCarryoverErrorMessage,
  fetchMaimemoDiagnosis,
  fetchMaimemoProgress,
  fetchStudyBlocks,
  fetchStudyOutline,
  fetchStudyOverview,
  fetchStudyVocabPlan,
  flattenStudyOutlineNodes,
  formatCarryoverBatchSummary,
  formatStudyBlockTimeRange,
  formatStudyClockHm,
  formatStudyCutoffBadge,
  formatStudyMinutes,
  generateStudySchedule,
  getStudyEntrySortKey,
  getWeekEndSunday,
  getWeekStartMonday,
  partitionSubjectsByActivation,
  patchStudyBlock,
  patchStudyPlan,
  patchStudySubject,
  rescheduleStudyCarryoverBatch,
  resolveEffectiveStudyDate,
  resolveStudyVocabPercent,
  resolveStudyWeekTargetMinutes,
  STUDY_DATA_CHANGED_EVENT,
  STUDY_OUTLINE_STEP_OPTIONS,
  studyOutlineStepLabel,
  summarizeStudyBlocksDuration,
  type CarryoverBatchRescheduleResponse,
  type CreateStudyBlockInput,
  type GenerateStudyScheduleInput,
  type MaimemoDiagnosisResponse,
  type MaimemoProgressResponse,
  type StudyBlock,
  type StudyCarryoverAction,
  type StudyCarryoverBlock,
  type StudyConflictItem,
  type StudyCourseOccurrence,
  type StudyFreeSlot,
  type StudyOutlineResponse,
  type StudyOutlineStep,
  type StudyOverviewResponse,
  type StudyScheduleGenerateResponse,
  type PatchStudyPlanInput,
  type StudySubject,
  type StudySubjectActivationState,
  type VocabPlanResponse,
} from "./studyApi"
import { StageNavigation } from "./StageNavigation"
import { MaimemoDiagnosisPanel } from "./MaimemoDiagnosisPanel"
import { SmartVocabPlanCard } from "./SmartVocabPlanCard"
import { StudyOutlinePanel } from "./StudyOutlinePanel"
import { StudyMistakeReviewPanel } from "./mistake-review"
import { StudyLearningStatsPanel } from "./learning-stats"
import { parseLocalDateKey, shiftLocalDateKey, toLocalDateKey } from "@/features/workspace/dateUtils"
import { useLocalNow } from "@/features/workspace/useLocalNow"

type StudyViewMode = "day" | "week"
const STUDY_SECONDARY_TABS = [
  { id: "outline", label: "知识大纲", icon: BookOpen },
  { id: "diagnosis", label: "墨墨背词", icon: Activity },
  { id: "schedule", label: "排程与课表", icon: CalendarDays },
  { id: "mistakes", label: "错题与复习", icon: NotebookPen },
  { id: "stats", label: "学习统计", icon: ChartColumn },
] as const
export type StudySecondaryTab = (typeof STUDY_SECONDARY_TABS)[number]["id"]

type TimelineEntry =
  | { kind: "course"; sortKey: string; orderIndex: number; date: string; course: StudyCourseOccurrence }
  | { kind: "block"; sortKey: string; orderIndex: number; date: string; block: StudyBlock }

interface PlanDraft {
  targetSchool: string
  examDate: string
  dailyTargetMinutes: string
}

interface SubjectDraft {
  id: string
  weeklyTargetMinutes: string
  currentFocus: string
}

interface BlockDraft {
  subjectId: string
  date: string
  startTime: string
  endTime: string
  title: string
  notes: string
  outlineNodeId: string
  outlineStep: StudyOutlineStep
}

interface BlockEditDraft {
  id: string
  subjectId: string
  title: string
  notes: string
  outlineNodeId: string
  outlineStep: StudyOutlineStep
}

const WEEKDAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]

export function StudyWorkspacePage() {
  const [todayKey, setTodayKey] = useState(() => toLocalDateKey(new Date()))
  const [anchorDate, setAnchorDate] = useState(() => toLocalDateKey(new Date()))
  const userPinnedDateRef = useRef(false)

  useLocalNow((nextDateKey) => {
    setTodayKey(nextDateKey)
    if (!userPinnedDateRef.current) {
      setAnchorDate(nextDateKey)
    }
  })

  const [viewMode, setViewMode] = useState<StudyViewMode>("day")
  const [overview, setOverview] = useState<StudyOverviewResponse | null>(null)
  const [blocks, setBlocks] = useState<StudyBlock[]>([])
  const [courses, setCourses] = useState<StudyCourseOccurrence[]>([])
  const [freeSlots, setFreeSlots] = useState<StudyFreeSlot[]>([])
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const [banner, setBanner] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("")
  const [activeTab, setActiveTab] = useState<StudySecondaryTab>("outline")
  const [subjectPopoverOpen, setSubjectPopoverOpen] = useState(false)
  const [outlineBySubject, setOutlineBySubject] = useState<Record<string, StudyOutlineResponse>>({})
  const [outlineLoading, setOutlineLoading] = useState(false)

  const subjectPopoverRef = useRef<HTMLDivElement>(null)
  const diagnosisRef = useRef<HTMLDivElement>(null)
  const tabBtnRefs = useRef<Partial<Record<StudySecondaryTab, HTMLButtonElement | null>>>({})

  const [planEditing, setPlanEditing] = useState(false)
  const [planDraft, setPlanDraft] = useState<PlanDraft>({
    targetSchool: "",
    examDate: "2027-12-18",
    dailyTargetMinutes: "360",
  })
  const [savingPlan, setSavingPlan] = useState(false)

  const [editingSubject, setEditingSubject] = useState<SubjectDraft | null>(null)
  const [busySubjectId, setBusySubjectId] = useState<string | null>(null)

  const [replaceAuto, setReplaceAuto] = useState(false)
  const [previewRequest, setPreviewRequest] = useState<GenerateStudyScheduleInput | null>(null)
  const [previewResult, setPreviewResult] = useState<StudyScheduleGenerateResponse | null>(null)
  const [generating, setGenerating] = useState(false)
  const [committingPreview, setCommittingPreview] = useState(false)

  const [blockFormOpen, setBlockFormOpen] = useState(false)
  const [blockDraft, setBlockDraft] = useState<BlockDraft>(() => ({
    subjectId: "",
    date: toLocalDateKey(new Date()),
    startTime: "08:30",
    endTime: "10:00",
    title: "",
    notes: "",
    outlineNodeId: "",
    outlineStep: "lecture",
  }))
  const [blockSubmitting, setBlockSubmitting] = useState(false)
  const [blockFormError, setBlockFormError] = useState("")
  const [blockConflicts, setBlockConflicts] = useState<StudyConflictItem[]>([])
  const [editingBlock, setEditingBlock] = useState<BlockEditDraft | null>(null)

  const [busyBlockId, setBusyBlockId] = useState<string | null>(null)
  const [reopenConflict, setReopenConflict] = useState<{ blockId: string; conflicts: StudyConflictItem[] } | null>(null)
  const [busyCarryoverId, setBusyCarryoverId] = useState<string | null>(null)
  const [batchCarryoverBusy, setBatchCarryoverBusy] = useState(false)
  const [carryoverError, setCarryoverError] = useState<string | null>(null)
  const [batchCarryoverResult, setBatchCarryoverResult] = useState<CarryoverBatchRescheduleResponse | null>(null)

  const [maimemo, setMaimemo] = useState<MaimemoProgressResponse | null>(null)
  const [maimemoLoading, setMaimemoLoading] = useState(true)
  const [maimemoRefreshing, setMaimemoRefreshing] = useState(false)

  const [diagnosis, setDiagnosis] = useState<MaimemoDiagnosisResponse | null>(null)
  const [diagnosisLoading, setDiagnosisLoading] = useState(true)
  const [diagnosisRefreshing, setDiagnosisRefreshing] = useState(false)

  useEffect(() => {
    if (!subjectPopoverOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (subjectPopoverRef.current && !subjectPopoverRef.current.contains(event.target as Node)) {
        setSubjectPopoverOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSubjectPopoverOpen(false)
      }
    }
    window.addEventListener("mousedown", onPointerDown)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("mousedown", onPointerDown)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [subjectPopoverOpen])

  const [vocabPlan, setVocabPlan] = useState<VocabPlanResponse | null>(null)
  const [vocabPlanLoading, setVocabPlanLoading] = useState(true)
  const [vocabPlanRefreshing, setVocabPlanRefreshing] = useState(false)

  const requestSeqRef = useRef(0)
  const outlineSeqRef = useRef(0)

  const weekStart = useMemo(() => getWeekStartMonday(anchorDate), [anchorDate])
  const weekEnd = useMemo(() => getWeekEndSunday(anchorDate), [anchorDate])
  const rangeStart = viewMode === "week" ? weekStart : anchorDate
  const rangeEnd = viewMode === "week" ? weekEnd : anchorDate

  const loadMaimemo = useCallback(async (refresh: boolean) => {
    if (refresh) {
      setMaimemoRefreshing(true)
    } else {
      setMaimemoLoading(true)
    }
    try {
      const next = await fetchMaimemoProgress({ refresh })
      setMaimemo(next)
    } catch {
      setMaimemo((prev) =>
        prev && prev.progress
          ? {
              ...prev,
              stale: true,
              cached: true,
              errorMessage: "墨墨进度暂时不可用，请稍后重试",
            }
          : {
              configured: true,
              status: "error",
              source: "none",
              progress: null,
              fetchedAt: null,
              cached: false,
              stale: false,
              errorMessage: "墨墨进度暂时不可用，请稍后重试",
              carryover: prev?.carryover ?? null,
            },
      )
    } finally {
      setMaimemoLoading(false)
      setMaimemoRefreshing(false)
    }
  }, [])

  const loadDiagnosis = useCallback(async (refresh: boolean) => {
    if (refresh) {
      setDiagnosisRefreshing(true)
    } else {
      setDiagnosisLoading(true)
    }
    try {
      const next = await fetchMaimemoDiagnosis({
        refresh,
        onConfigurationChanged: () => {
          setDiagnosis(null)
        },
      })
      setDiagnosis(next)
    } catch {
      setDiagnosis((prev) =>
        prev && prev.summary
          ? {
              ...prev,
              stale: true,
              cached: true,
              errorMessage: "墨墨诊断暂时不可用，请稍后重试",
            }
          : {
              configured: true,
              status: "error",
              cached: false,
              stale: false,
              errorMessage: "墨墨诊断暂时不可用，请稍后重试",
              asOf: null,
              partial: false,
              summary: null,
              batches: [],
              forecast: null,
              cognateClusters: [],
              recommendations: [],
            },
      )
    } finally {
      setDiagnosisLoading(false)
      setDiagnosisRefreshing(false)
    }
  }, [])

  const loadVocabPlan = useCallback(async (refresh: boolean) => {
    if (refresh) {
      setVocabPlanRefreshing(true)
    } else {
      setVocabPlanLoading(true)
    }
    try {
      const next = await fetchStudyVocabPlan({
        refresh,
        onConfigurationChanged: () => {
          setVocabPlan(null)
        },
      })
      setVocabPlan(next)
    } catch {
      // Keep previous plan when request transiently fails.
    } finally {
      setVocabPlanLoading(false)
      setVocabPlanRefreshing(false)
    }
  }, [])

  const loadOutlineForSubject = useCallback(async (subjectId: string, showSpinner = true) => {
    if (!subjectId) return
    const seq = ++outlineSeqRef.current
    if (showSpinner) setOutlineLoading(true)
    try {
      const next = await fetchStudyOutline(subjectId)
      setOutlineBySubject((prev) => ({ ...prev, [subjectId]: next }))
    } catch {
      /* Keep existing outline cache when request fails transiently. */
    } finally {
      if (seq === outlineSeqRef.current) {
        setOutlineLoading(false)
      }
    }
  }, [])

  const loadData = useCallback(async () => {
    const seq = ++requestSeqRef.current
    setLoading(true)
    try {
      const overviewParams = userPinnedDateRef.current ? { date: todayKey, weekStart } : {}
      const nextOverview = await fetchStudyOverview(overviewParams)
      if (seq !== requestSeqRef.current) return
      const effectiveToday = resolveEffectiveStudyDate(nextOverview, todayKey)
      const effectiveAnchor = userPinnedDateRef.current ? anchorDate : effectiveToday
      const effectiveWeekStart = getWeekStartMonday(effectiveAnchor)
      const effectiveRangeStart = viewMode === "week" ? effectiveWeekStart : effectiveAnchor
      const effectiveRangeEnd = viewMode === "week" ? getWeekEndSunday(effectiveAnchor) : effectiveAnchor
      const nextRange = await fetchStudyBlocks({ startDate: effectiveRangeStart, endDate: effectiveRangeEnd })
      if (seq !== requestSeqRef.current) return
      if (effectiveToday !== todayKey) {
        setTodayKey(effectiveToday)
      }
      if (!userPinnedDateRef.current && effectiveAnchor !== anchorDate) {
        setAnchorDate(effectiveAnchor)
      }
      setOverview(nextOverview)
      if (nextOverview.maimemo && nextOverview.maimemo.configured) {
        setMaimemo((prev) => prev ?? nextOverview.maimemo)
      }
      setBlocks(nextRange.blocks)
      setCourses(nextRange.courses)
      setFreeSlots(nextRange.freeSlots)
      setUnavailable(false)
    } catch {
      if (seq !== requestSeqRef.current) return
      setUnavailable(true)
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false)
      }
    }
  }, [todayKey, anchorDate, viewMode, weekStart])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    void loadMaimemo(false)
    void loadDiagnosis(false)
    void loadVocabPlan(false)
  }, [loadMaimemo, loadDiagnosis, loadVocabPlan, todayKey])

  const allNonArchivedSubjects = useMemo(
    () => (overview?.subjects ?? []).filter((item) => !item.archived),
    [overview?.subjects],
  )

  const partitionedSubjects = useMemo(
    () => partitionSubjectsByActivation(overview?.subjects ?? []),
    [overview?.subjects],
  )

  const subjectById = useMemo(() => {
    const map = new Map<string, StudySubject>()
    for (const item of overview?.subjects ?? []) {
      map.set(item.id, item)
    }
    return map
  }, [overview?.subjects])

  // Select first active subject (e.g. 英语一) by default, falling back to planned/completed.
  useEffect(() => {
    if (allNonArchivedSubjects.length === 0) return
    if (selectedSubjectId && allNonArchivedSubjects.some((item) => item.id === selectedSubjectId)) {
      return
    }
    const preferred =
      partitionedSubjects.active[0]
      ?? partitionedSubjects.planned[0]
      ?? partitionedSubjects.completed[0]
      ?? allNonArchivedSubjects[0]
    if (preferred) {
      setSelectedSubjectId(preferred.id)
    }
  }, [allNonArchivedSubjects, partitionedSubjects, selectedSubjectId])

  useEffect(() => {
    if (!selectedSubjectId) return
    void loadOutlineForSubject(selectedSubjectId, !outlineBySubject[selectedSubjectId])
  }, [selectedSubjectId, loadOutlineForSubject])

  // Also ensure outlines for subjects referenced in block forms or bound timeline blocks are cached.
  useEffect(() => {
    const needed = new Set<string>()
    if (blockFormOpen && blockDraft.subjectId) needed.add(blockDraft.subjectId)
    if (editingBlock?.subjectId) needed.add(editingBlock.subjectId)
    for (const block of blocks) {
      if (block.outlineNodeId) needed.add(block.subjectId)
    }
    for (const item of overview?.carryover.blocks ?? []) {
      if (item.outlineNodeId) needed.add(item.subjectId)
    }
    for (const subjectId of needed) {
      if (!outlineBySubject[subjectId]) {
        void fetchStudyOutline(subjectId)
          .then((res) => {
            setOutlineBySubject((prev) => ({ ...prev, [subjectId]: res }))
          })
          .catch(() => {
            /* Non-blocking background outline lookup for badge titles. */
          })
      }
    }
  }, [blockFormOpen, blockDraft.subjectId, editingBlock?.subjectId, blocks, overview?.carryover.blocks, outlineBySubject])

  useEffect(() => {
    const onChanged = () => {
      void loadData()
      if (selectedSubjectId) {
        void loadOutlineForSubject(selectedSubjectId, false)
      }
    }
    window.addEventListener(STUDY_DATA_CHANGED_EVENT, onChanged)
    return () => window.removeEventListener(STUDY_DATA_CHANGED_EVENT, onChanged)
  }, [loadData, loadOutlineForSubject, selectedSubjectId])

  const selectedSubject = useMemo(
    () => (selectedSubjectId ? subjectById.get(selectedSubjectId) ?? null : null),
    [selectedSubjectId, subjectById],
  )

  const selectedOutline = selectedSubjectId ? outlineBySubject[selectedSubjectId] ?? null : null

  const outlineNodeTitleById = useMemo(() => {
    const map = new Map<string, string>()
    for (const outline of Object.values(outlineBySubject)) {
      for (const node of flattenStudyOutlineNodes(outline.nodes)) {
        map.set(node.id, node.title)
      }
    }
    return map
  }, [outlineBySubject])

  const blockFormOutlineOptions = useMemo(() => {
    const outline = blockDraft.subjectId ? outlineBySubject[blockDraft.subjectId] : null
    return outline ? flattenStudyOutlineNodes(outline.nodes) : []
  }, [blockDraft.subjectId, outlineBySubject])

  const editBlockOutlineOptions = useMemo(() => {
    const outline = editingBlock?.subjectId ? outlineBySubject[editingBlock.subjectId] : null
    return outline ? flattenStudyOutlineNodes(outline.nodes) : []
  }, [editingBlock?.subjectId, outlineBySubject])

  const visibleDates = useMemo(() => {
    if (viewMode === "day") return [anchorDate]
    return Array.from({ length: 7 }, (_, index) => shiftLocalDateKey(weekStart, index))
  }, [viewMode, anchorDate, weekStart])

  const timelineByDate = useMemo(() => {
    const grouped = new Map<string, TimelineEntry[]>()
    for (const date of visibleDates) {
      grouped.set(date, [])
    }
    courses.forEach((course, index) => {
      const bucket = grouped.get(course.date)
      if (bucket) {
        bucket.push({
          kind: "course",
          sortKey: getStudyEntrySortKey({ date: course.date, startsAt: course.startsAt, dayOffset: 0 }),
          orderIndex: index,
          date: course.date,
          course,
        })
      }
    })
    blocks.forEach((block, index) => {
      const bucket = grouped.get(block.date)
      if (bucket) {
        bucket.push({
          kind: "block",
          sortKey: getStudyEntrySortKey({
            date: block.date,
            startsAt: block.startsAt,
            dayOffset: block.dayOffset,
          }),
          orderIndex: courses.length + index,
          date: block.date,
          block,
        })
      }
    })
    for (const entries of grouped.values()) {
      entries.sort((left, right) => left.sortKey.localeCompare(right.sortKey) || left.orderIndex - right.orderIndex)
    }
    return grouped
  }, [visibleDates, courses, blocks])

  const dayDurationSummaryByDate = useMemo(() => {
    const map = new Map<string, ReturnType<typeof summarizeStudyBlocksDuration>>()
    for (const date of visibleDates) {
      const dayBlocks = blocks.filter((block) => block.date === date)
      map.set(date, summarizeStudyBlocksDuration(dayBlocks))
    }
    return map
  }, [visibleDates, blocks])

  const activeFreeSlots = useMemo(
    () => freeSlots.filter((slot) => (viewMode === "day" ? slot.date === anchorDate : true)),
    [freeSlots, viewMode, anchorDate],
  )

  const hasNoTimetable = Boolean(overview && !overview.activeSemester && courses.length === 0)
  const carryover = overview?.carryover ?? null
  const hasCarryover = Boolean(carryover && carryover.unfinishedCount > 0)
  const carryoverTargetDate = anchorDate >= todayKey ? anchorDate : todayKey
  const unplacedReasonById = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of batchCarryoverResult?.unplaced ?? []) {
      map.set(item.id, item.reason)
    }
    return map
  }, [batchCarryoverResult])
  const batchSummary = useMemo(
    () => (batchCarryoverResult ? formatCarryoverBatchSummary(batchCarryoverResult) : null),
    [batchCarryoverResult],
  )

  const vocabPercent = vocabPlanLoading ? null : resolveStudyVocabPercent(vocabPlan, maimemo)

  async function handleCarryoverSingle(block: StudyCarryoverBlock, action: StudyCarryoverAction) {
    if (busyCarryoverId || batchCarryoverBusy) return
    setBusyCarryoverId(block.id)
    setCarryoverError(null)
    setBanner(null)
    try {
      await carryStudyBlock(
        block.id,
        action === "reschedule"
          ? { action, targetDate: carryoverTargetDate }
          : { action },
      )
      setBatchCarryoverResult((prev) => {
        if (!prev) return null
        const remainingUnplaced = prev.unplaced.filter((item) => item.id !== block.id)
        return remainingUnplaced.length > 0
          ? { ...prev, unplaced: remainingUnplaced, unplacedCount: remainingUnplaced.length }
          : null
      })
      setBanner({
        tone: "ok",
        text: action === "reschedule"
          ? `已顺延「${block.title}」`
          : action === "complete"
            ? `已补完「${block.title}」`
            : `已放下「${block.title}」`,
      })
    } catch (error) {
      setCarryoverError(extractStudyCarryoverErrorMessage(error, "弹性补学处理失败，请重试"))
    } finally {
      setBusyCarryoverId(null)
    }
  }

  async function handleCarryoverBatchReschedule() {
    if (batchCarryoverBusy || busyCarryoverId || !hasCarryover) return
    setBatchCarryoverBusy(true)
    setCarryoverError(null)
    setBanner(null)
    try {
      const result = await rescheduleStudyCarryoverBatch({ targetDate: carryoverTargetDate })
      const summary = formatCarryoverBatchSummary(result)
      if (result.unplacedCount > 0) {
        setBatchCarryoverResult(result)
      } else {
        setBatchCarryoverResult(null)
        setBanner({ tone: "ok", text: summary.text })
      }
    } catch (error) {
      setCarryoverError(extractStudyCarryoverErrorMessage(error, "批量顺延失败，请稍后重试"))
    } finally {
      setBatchCarryoverBusy(false)
    }
  }

  function openPlanEditor() {
    if (!overview) return
    setPlanDraft({
      targetSchool: overview.plan.targetSchool ?? "",
      examDate: overview.plan.examDate,
      dailyTargetMinutes: String(overview.plan.dailyTargetMinutes),
    })
    setPlanEditing(true)
  }

  async function saveStages(change: PatchStudyPlanInput) {
    if (!overview || savingPlan) return false
    setSavingPlan(true)
    setBanner(null)
    try {
      const plan = await patchStudyPlan(change)
      setOverview(previous => previous && { ...previous, plan })
      return true
    } catch {
      setBanner({ tone: "error", text: "阶段更新失败，请刷新后重试" })
      return false
    } finally {
      setSavingPlan(false)
    }
  }

  async function handleSavePlan(event: FormEvent) {
    event.preventDefault()
    if (!overview || savingPlan) return
    const dailyMinutes = Number(planDraft.dailyTargetMinutes)
    if (!Number.isInteger(dailyMinutes) || dailyMinutes < 0 || dailyMinutes > 1440) {
      setBanner({ tone: "error", text: "每日目标分钟须为 0–1440 整数" })
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(planDraft.examDate)) {
      setBanner({ tone: "error", text: "初试日期格式须为 YYYY-MM-DD" })
      return
    }
    setSavingPlan(true)
    setBanner(null)
    try {
      const trimmedSchool = planDraft.targetSchool.trim()
      await patchStudyPlan({
        targetSchool: trimmedSchool ? trimmedSchool.slice(0, 80) : null,
        examDate: planDraft.examDate,
        dailyTargetMinutes: dailyMinutes,
      })
      setPlanEditing(false)
      setBanner({ tone: "ok", text: "已保存计划目标" })
    } catch {
      setBanner({ tone: "error", text: "保存计划目标失败" })
    } finally {
      setSavingPlan(false)
    }
  }

  function startEditSubject(subject: StudySubject) {
    setEditingSubject({
      id: subject.id,
      weeklyTargetMinutes: String(subject.weeklyTargetMinutes),
      currentFocus: subject.currentFocus,
    })
  }

  async function handleSaveSubject(event: FormEvent) {
    event.preventDefault()
    if (!editingSubject || busySubjectId) return
    const weeklyTargetMinutes = Number(editingSubject.weeklyTargetMinutes)
    if (!Number.isInteger(weeklyTargetMinutes) || weeklyTargetMinutes < 0 || weeklyTargetMinutes > 10080) {
      setBanner({ tone: "error", text: "周目标分钟须为 0–10080 整数" })
      return
    }
    setBusySubjectId(editingSubject.id)
    setBanner(null)
    try {
      await patchStudySubject(editingSubject.id, {
        weeklyTargetMinutes,
        currentFocus: editingSubject.currentFocus.trim().slice(0, 300),
      })
      setEditingSubject(null)
      setBanner({ tone: "ok", text: "已更新科目设置" })
    } catch {
      setBanner({ tone: "error", text: "保存科目设置失败" })
    } finally {
      setBusySubjectId(null)
    }
  }

  async function handleChangeSubjectActivation(subject: StudySubject, nextState: StudySubjectActivationState) {
    if (busySubjectId || subject.activationState === nextState) return
    setBusySubjectId(subject.id)
    setBanner(null)
    try {
      await patchStudySubject(subject.id, { activationState: nextState })
      if (nextState === "active") {
        setSelectedSubjectId(subject.id)
      }
      setBanner({
        tone: "ok",
        text: nextState === "active"
          ? `已开启「${subject.name}」学习`
          : nextState === "completed"
            ? `已将「${subject.name}」归入已完成`
            : `已将「${subject.name}」移回待开启`,
      })
    } catch {
      setBanner({ tone: "error", text: `切换「${subject.name}」状态失败` })
    } finally {
      setBusySubjectId(null)
    }
  }

  async function handlePreviewSchedule(scope: "today" | "week") {
    if (generating || unavailable) return
    const targetStart = scope === "today" ? anchorDate : weekStart
    const targetEnd = scope === "today" ? anchorDate : weekEnd
    const input: GenerateStudyScheduleInput = {
      startDate: targetStart,
      endDate: targetEnd,
      dryRun: true,
      replaceAuto,
    }
    setGenerating(true)
    setBanner(null)
    try {
      const result = await generateStudySchedule(input)
      setPreviewRequest(input)
      setPreviewResult(result)
    } catch {
      setBanner({ tone: "error", text: "排程预览失败，请确认 Persona API 在线" })
    } finally {
      setGenerating(false)
    }
  }

  async function handleConfirmSchedule() {
    if (!previewRequest || committingPreview) return
    setCommittingPreview(true)
    setBanner(null)
    try {
      const committed = await generateStudySchedule({
        ...previewRequest,
        dryRun: false,
      })
      setPreviewResult(null)
      setPreviewRequest(null)
      setBanner({
        tone: "ok",
        text: committed.blocks.length > 0
          ? `已排入 ${committed.blocks.length} 块（${formatStudyMinutes(committed.generatedMinutes)}）`
          : committed.replacedIds.length > 0
            ? `已移除 ${committed.replacedIds.length} 块未完成自动块`
            : "当前窗口无可新增块",
      })
    } catch {
      setBanner({ tone: "error", text: "确认排入失败，请稍后重试" })
    } finally {
      setCommittingPreview(false)
    }
  }

  function openBlockForm(prefill?: { date?: string; startTime?: string; endTime?: string }) {
    const defaultSubjectId =
      (selectedSubjectId && subjectById.has(selectedSubjectId) ? selectedSubjectId : "")
      || partitionedSubjects.active[0]?.id
      || allNonArchivedSubjects[0]?.id
      || ""
    setBlockDraft({
      subjectId: defaultSubjectId,
      date: prefill?.date ?? anchorDate,
      startTime: prefill?.startTime ?? "08:30",
      endTime: prefill?.endTime ?? "10:00",
      title: "",
      notes: "",
      outlineNodeId: "",
      outlineStep: "lecture",
    })
    setBlockFormError("")
    setBlockConflicts([])
    setBlockFormOpen(true)
  }

  async function submitNewBlock(allowOverlap: boolean) {
    if (blockSubmitting) return
    if (!blockDraft.subjectId) {
      setBlockFormError("请选择科目")
      return
    }
    if (!blockDraft.date || !blockDraft.startTime || !blockDraft.endTime) {
      setBlockFormError("请填写日期与起止时间")
      return
    }
    if (blockDraft.endTime <= blockDraft.startTime) {
      setBlockFormError("结束时间须晚于开始时间")
      return
    }
    const payload: CreateStudyBlockInput = {
      subjectId: blockDraft.subjectId,
      date: blockDraft.date,
      startsAt: buildLocalRfc3339(blockDraft.date, blockDraft.startTime),
      endsAt: buildLocalRfc3339(blockDraft.date, blockDraft.endTime),
      ...(blockDraft.title.trim() ? { title: blockDraft.title.trim().slice(0, 80) } : {}),
      ...(blockDraft.notes.trim() ? { notes: blockDraft.notes.trim().slice(0, 1000) } : {}),
      ...(blockDraft.outlineNodeId
        ? { outlineNodeId: blockDraft.outlineNodeId, outlineStep: blockDraft.outlineStep }
        : {}),
      ...(allowOverlap ? { allowOverlap: true } : {}),
    }
    setBlockSubmitting(true)
    setBlockFormError("")
    if (!allowOverlap) setBlockConflicts([])
    try {
      await createStudyBlock(payload)
      setBlockFormOpen(false)
      setBlockConflicts([])
      setBanner({ tone: "ok", text: allowOverlap ? "已强制重叠写入时间块" : "已新增学习时间块" })
    } catch (error) {
      const conflicts = extractStudyBlockConflicts(error)
      if (conflicts.length > 0) {
        setBlockConflicts(conflicts)
        setBlockFormError("时段与现有安排冲突，可修改时段或强制重叠写入")
      } else {
        setBlockFormError("写入失败，请检查时段或服务状态")
      }
    } finally {
      setBlockSubmitting(false)
    }
  }

  async function handleSaveBlockEdit(event: FormEvent) {
    event.preventDefault()
    if (!editingBlock || busyBlockId) return
    setBusyBlockId(editingBlock.id)
    setBanner(null)
    try {
      await patchStudyBlock(editingBlock.id, {
        title: editingBlock.title.trim().slice(0, 80) || undefined,
        notes: editingBlock.notes.trim().slice(0, 1000),
        ...(editingBlock.outlineNodeId
          ? { outlineNodeId: editingBlock.outlineNodeId, outlineStep: editingBlock.outlineStep }
          : { outlineNodeId: null, outlineStep: null }),
      })
      setEditingBlock(null)
      setBanner({ tone: "ok", text: "已更新学习块与大纲绑定" })
    } catch {
      setBanner({ tone: "error", text: "保存学习块失败，请检查绑定节点是否同科" })
    } finally {
      setBusyBlockId(null)
    }
  }

  async function handleCompleteBlock(block: StudyBlock) {
    if (busyBlockId) return
    setBusyBlockId(block.id)
    setBanner(null)
    try {
      await patchStudyBlock(block.id, { status: "done" })
      if (block.subjectId) {
        void loadOutlineForSubject(block.subjectId, false)
      }
    } catch {
      setBanner({ tone: "error", text: "打卡失败，请重试" })
    } finally {
      setBusyBlockId(null)
    }
  }

  async function handleSkipBlock(block: StudyBlock) {
    if (busyBlockId) return
    setBusyBlockId(block.id)
    setBanner(null)
    try {
      await patchStudyBlock(block.id, { status: "skipped" })
    } catch {
      setBanner({ tone: "error", text: "标记跳过失败" })
    } finally {
      setBusyBlockId(null)
    }
  }

  async function handleReopenBlock(block: StudyBlock, allowOverlap = false) {
    if (busyBlockId) return
    setBusyBlockId(block.id)
    setBanner(null)
    setReopenConflict(null)
    try {
      await patchStudyBlock(block.id, {
        status: "scheduled",
        ...(allowOverlap ? { allowOverlap: true } : {}),
      })
    } catch (error) {
      const conflicts = extractStudyBlockConflicts(error)
      if (conflicts.length > 0) {
        setReopenConflict({ blockId: block.id, conflicts })
      } else {
        setBanner({ tone: "error", text: "重开时间块失败" })
      }
    } finally {
      setBusyBlockId(null)
    }
  }

  async function handleDeleteBlock(block: StudyBlock) {
    if (busyBlockId) return
    setBusyBlockId(block.id)
    setBanner(null)
    try {
      await deleteStudyBlock(block.id)
    } catch {
      setBanner({ tone: "error", text: "删除时间块失败" })
    } finally {
      setBusyBlockId(null)
    }
  }

  function stepAnchorDate(delta: number) {
    const next = shiftLocalDateKey(anchorDate, viewMode === "week" ? delta * 7 : delta)
    userPinnedDateRef.current = next !== todayKey
    setAnchorDate(next)
  }

  function jumpToday() {
    userPinnedDateRef.current = false
    setAnchorDate(todayKey)
  }

  const previewGapItems = useMemo(() => {
    if (!previewResult) return []
    const totals = new Map<string, number>()
    for (const week of previewResult.weeks) {
      for (const item of week.bySubject) {
        if (item.remainingMinutes > 0) {
          totals.set(item.subjectId, (totals.get(item.subjectId) ?? 0) + item.remainingMinutes)
        }
      }
    }
    return Array.from(totals.entries()).map(([subjectId, remainingMinutes]) => ({
      subjectId,
      name: subjectById.get(subjectId)?.name ?? subjectId,
      remainingMinutes,
    }))
  }, [previewResult, subjectById])

  const examCountdownLabel = overview
    ? overview.daysUntilExam >= 0
      ? `距初试 ${overview.daysUntilExam} 天`
      : `已过初试 ${Math.abs(overview.daysUntilExam)} 天`
    : "距初试 -- 天"

  const activeSubjects = partitionedSubjects.active
  const plannedSubjects = partitionedSubjects.planned
  const completedSubjects = partitionedSubjects.completed
  const weekDoneMinutes = overview?.weekSummary.doneMinutes ?? 0
  const weekTargetMinutes = useMemo(
    () => resolveStudyWeekTargetMinutes(overview?.weekSummary, overview?.subjects ?? []),
    [overview?.weekSummary, overview?.subjects],
  )
  const hasSecondarySubjects = plannedSubjects.length > 0 || completedSubjects.length > 0
  const previewingInactiveSubject =
    selectedSubject && selectedSubject.activationState !== "active" ? selectedSubject : null

  // Keep the original diagnosis tab ID for existing links and restored views.
  useEffect(() => {
    function restoreTab() {
      const { hash, search } = window.location
      const requested = hash.match(/^#study-tab(?:panel)?-(.+)$/)?.[1] ?? new URLSearchParams(search).get("tab")
      setActiveTab(STUDY_SECONDARY_TABS.find(tab => tab.id === requested)?.id ?? "outline")
    }
    restoreTab()
    window.addEventListener("hashchange", restoreTab)
    window.addEventListener("popstate", restoreTab)
    return () => {
      window.removeEventListener("hashchange", restoreTab)
      window.removeEventListener("popstate", restoreTab)
    }
  }, [])

  function selectTab(tab: StudySecondaryTab) {
    setActiveTab(tab)
    const url = new URL(window.location.href)
    if (url.hash.startsWith("#study-tab")) url.hash = ""
    if (tab === "outline") url.searchParams.delete("tab")
    else url.searchParams.set("tab", tab)
    window.history.replaceState(window.history.state, "", url)
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, currentIdx: number) {
    let nextIdx = currentIdx
    if (event.key === "ArrowRight") {
      nextIdx = (currentIdx + 1) % STUDY_SECONDARY_TABS.length
    } else if (event.key === "ArrowLeft") {
      nextIdx = (currentIdx - 1 + STUDY_SECONDARY_TABS.length) % STUDY_SECONDARY_TABS.length
    } else if (event.key === "Home") {
      nextIdx = 0
    } else if (event.key === "End") {
      nextIdx = STUDY_SECONDARY_TABS.length - 1
    } else {
      return
    }
    event.preventDefault()
    const nextTab = STUDY_SECONDARY_TABS[nextIdx]!
    selectTab(nextTab.id)
    tabBtnRefs.current[nextTab.id]?.focus()
  }

  return (
    <main className="study-page" aria-label="28 考研大纲与强时间盒工作台">
      <header className="study-hero-bar study-hero-single-line" data-study-single-header="true">
        <div className="study-hero-left">
          <h1>{overview?.plan.title ?? "2028 考研"}</h1>
          <span className="study-countdown-pill tabular-nums">{examCountdownLabel}</span>
          {overview?.dayCutoffHour != null ? (
            <span
              className="study-cutoff-badge tabular-nums"
              data-study-cutoff-hour={overview.dayCutoffHour}
              data-study-current-date={overview.currentStudyDate ?? todayKey}
              title={`按上海时间每日 ${String(overview.dayCutoffHour).padStart(2, "0")}:00 切日`}
            >
              {formatStudyCutoffBadge(overview.dayCutoffHour)}
            </span>
          ) : null}

          {overview && <StageNavigation plan={overview.plan} saving={savingPlan} save={saveStages} />}

          <span className="study-header-divider" aria-hidden="true" />

          {/* 行内科目切换胶囊 + +N 待开启轻量浮层 */}
          <div
            ref={subjectPopoverRef}
            className="study-inline-subjects"
            data-study-subject-switcher="true"
            role="group"
            aria-label="科目切换"
          >
            {activeSubjects.map((subject) => {
              const isSelected = selectedSubjectId === subject.id
              return (
                <button
                  key={subject.id}
                  type="button"
                  className={`study-inline-subject-pill${isSelected ? " is-active" : ""}`}
                  style={{ "--subject-color": subject.color } as CSSProperties}
                  aria-pressed={isSelected}
                  data-subject-pill-id={subject.id}
                  title={`${subject.name} · 大纲 ${subject.weightedProgressPercent}% · 周目标 ${formatStudyMinutes(subject.weeklyTargetMinutes)}`}
                  onClick={() => setSelectedSubjectId(subject.id)}
                >
                  <span className="study-color-dot" style={{ backgroundColor: subject.color }} aria-hidden="true" />
                  <span>{subject.name}</span>
                  <small className="tabular-nums">{subject.weightedProgressPercent}%</small>
                </button>
              )
            })}

            {previewingInactiveSubject ? (
              <button
                type="button"
                className="study-inline-subject-pill is-active is-preview"
                style={{ "--subject-color": previewingInactiveSubject.color } as CSSProperties}
                aria-pressed={true}
                data-subject-pill-id={previewingInactiveSubject.id}
                onClick={() => setSelectedSubjectId(previewingInactiveSubject.id)}
              >
                <span className="study-color-dot" style={{ backgroundColor: previewingInactiveSubject.color }} aria-hidden="true" />
                <span>{previewingInactiveSubject.name}</span>
                <small>{previewingInactiveSubject.activationState === "planned" ? "预览" : "已完成"}</small>
              </button>
            ) : null}

            {hasSecondarySubjects ? (
              <div className="study-planned-popover-anchor">
                <button
                  type="button"
                  className={`study-planned-trigger-pill${subjectPopoverOpen ? " is-open" : ""}`}
                  data-study-planned-popover-trigger="true"
                  aria-expanded={subjectPopoverOpen}
                  aria-haspopup="dialog"
                  onClick={() => setSubjectPopoverOpen((curr) => !curr)}
                >
                  <span className="tabular-nums">
                    {plannedSubjects.length > 0
                      ? `+${plannedSubjects.length} 待开启`
                      : `已完成 ${completedSubjects.length}`}
                  </span>
                  <ChevronDown size={10.5} aria-hidden="true" />
                </button>

                {subjectPopoverOpen ? (
                  <div
                    className="study-planned-popover"
                    data-study-planned-popover="true"
                    role="dialog"
                    aria-label="待开启与已完成科目"
                  >
                    {plannedSubjects.length > 0 ? (
                      <div className="study-popover-group">
                        <div className="study-popover-group-head">
                          <strong>待开启科目</strong>
                          <span className="tabular-nums">{plannedSubjects.length} 科</span>
                        </div>
                        <ul className="study-popover-list">
                          {plannedSubjects.map((subject) => (
                            <li key={subject.id} className="study-popover-item" data-subject-id={subject.id}>
                              <div className="study-popover-item-info">
                                <span className="study-color-dot" style={{ backgroundColor: subject.color }} aria-hidden="true" />
                                <div>
                                  <strong>{subject.name}</strong>
                                  <small className="tabular-nums">
                                    骨架 {subject.totalNodes} 节点 · 周目标 {formatStudyMinutes(subject.weeklyTargetMinutes)}
                                  </small>
                                </div>
                              </div>
                              <div className="study-popover-item-actions">
                                <button
                                  type="button"
                                  className="study-action-chip"
                                  onClick={() => {
                                    setSelectedSubjectId(subject.id)
                                    selectTab("outline")
                                    setSubjectPopoverOpen(false)
                                  }}
                                >
                                  <BookOpen size={10} aria-hidden="true" />
                                  预览
                                </button>
                                <button
                                  type="button"
                                  className="study-action-chip is-done"
                                  disabled={busySubjectId === subject.id}
                                  onClick={() => {
                                    void handleChangeSubjectActivation(subject, "active")
                                    setSubjectPopoverOpen(false)
                                  }}
                                >
                                  <Play size={10} aria-hidden="true" />
                                  开启
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {completedSubjects.length > 0 ? (
                      <div className="study-popover-group">
                        <div className="study-popover-group-head">
                          <strong>已完成科目</strong>
                          <span className="tabular-nums">{completedSubjects.length} 科</span>
                        </div>
                        <ul className="study-popover-list">
                          {completedSubjects.map((subject) => (
                            <li key={subject.id} className="study-popover-item" data-subject-id={subject.id}>
                              <div className="study-popover-item-info">
                                <span className="study-color-dot" style={{ backgroundColor: subject.color }} aria-hidden="true" />
                                <div>
                                  <strong>{subject.name}</strong>
                                  <small className="tabular-nums">三步进度 {subject.weightedProgressPercent}%</small>
                                </div>
                              </div>
                              <div className="study-popover-item-actions">
                                <button
                                  type="button"
                                  className="study-action-chip"
                                  onClick={() => {
                                    setSelectedSubjectId(subject.id)
                                    selectTab("outline")
                                    setSubjectPopoverOpen(false)
                                  }}
                                >
                                  查看
                                </button>
                                <button
                                  type="button"
                                  className="study-action-chip is-done"
                                  disabled={busySubjectId === subject.id}
                                  onClick={() => {
                                    void handleChangeSubjectActivation(subject, "active")
                                    setSubjectPopoverOpen(false)
                                  }}
                                >
                                  <RotateCcw size={10} aria-hidden="true" />
                                  恢复
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {selectedSubject && selectedSubject.activationState === "active" ? (
                      <div className="study-popover-foot">
                        <button
                          type="button"
                          className="study-btn-quiet"
                          onClick={() => {
                            startEditSubject(selectedSubject)
                            setSubjectPopoverOpen(false)
                          }}
                        >
                          <Pencil size={10.5} aria-hidden="true" />
                          调整「{selectedSubject.name}」周目标
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className="study-hero-stats">
          <div
            className="study-stat-chip tabular-nums"
            data-study-week-summary="true"
            title={`本周已完成 ${formatStudyMinutes(weekDoneMinutes)} / 目标 ${formatStudyMinutes(weekTargetMinutes)}`}
          >
            <Clock3 size={12} aria-hidden="true" />
            <span>本周</span>
            <strong>
              {formatStudyMinutes(weekDoneMinutes)} / {formatStudyMinutes(weekTargetMinutes)}
            </strong>
          </div>
          <div className="study-stat-chip is-streak tabular-nums" title="连续打卡天数">
            <Flame size={12} aria-hidden="true" />
            <span>连续</span>
            <strong>{overview?.streakDays ?? 0} 天</strong>
          </div>
          <button
            type="button"
            className="study-icon-btn"
            aria-label="编辑考研目标"
            title={`目标：${overview?.plan.targetSchool || "择校中"} · 初试 ${overview?.plan.examDate ?? "2027-12-18"} · 点击编辑`}
            disabled={!overview}
            onClick={() => (planEditing ? setPlanEditing(false) : openPlanEditor())}
          >
            <Pencil size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="study-icon-btn"
            aria-label="刷新考研计划"
            title="刷新"
            disabled={loading}
            onClick={() => {
              void loadData()
              void loadMaimemo(true)
              void loadDiagnosis(true)
              void loadVocabPlan(true)
              if (selectedSubjectId) {
                void loadOutlineForSubject(selectedSubjectId, false)
              }
            }}
          >
            <RefreshCw size={12.5} aria-hidden="true" />
          </button>
        </div>
      </header>

      {planEditing ? (
        <form className="study-inline-form study-plan-editor" onSubmit={(event) => void handleSavePlan(event)}>
          <label>
            <span>目标院校</span>
            <input
              type="text"
              maxLength={80}
              value={planDraft.targetSchool}
              placeholder="择校中"
              aria-label="目标院校"
              onChange={(event) => setPlanDraft((prev) => ({ ...prev, targetSchool: event.target.value }))}
            />
          </label>
          <label>
            <span>初试日期</span>
            <input
              type="date"
              required
              value={planDraft.examDate}
              aria-label="初试日期"
              onChange={(event) => setPlanDraft((prev) => ({ ...prev, examDate: event.target.value }))}
            />
          </label>
          <label>
            <span>每日目标（分钟）</span>
            <input
              type="number"
              min={0}
              max={1440}
              step={15}
              required
              value={planDraft.dailyTargetMinutes}
              aria-label="每日目标分钟"
              onChange={(event) => setPlanDraft((prev) => ({ ...prev, dailyTargetMinutes: event.target.value }))}
            />
          </label>
          <div className="study-inline-form-actions">
            <button type="submit" className="study-btn-primary" disabled={savingPlan}>
              <Check size={12} aria-hidden="true" />
              保存
            </button>
            <button type="button" className="study-btn-quiet" onClick={() => setPlanEditing(false)}>
              取消
            </button>
          </div>
        </form>
      ) : null}

      {editingSubject ? (
        <form className="study-inline-form study-plan-editor" onSubmit={(event) => void handleSaveSubject(event)}>
          <label>
            <span>周目标（分钟）</span>
            <input
              type="number"
              min={0}
              max={10080}
              step={30}
              value={editingSubject.weeklyTargetMinutes}
              aria-label="科目周目标分钟"
              onChange={(event) => setEditingSubject((prev) => prev ? { ...prev, weeklyTargetMinutes: event.target.value } : null)}
            />
          </label>
          <label>
            <span>当前重点</span>
            <input
              type="text"
              maxLength={300}
              value={editingSubject.currentFocus}
              placeholder="如：长难句与阅读"
              aria-label="科目当前重点"
              onChange={(event) => setEditingSubject((prev) => prev ? { ...prev, currentFocus: event.target.value } : null)}
            />
          </label>
          <div className="study-inline-form-actions">
            <button type="submit" className="study-btn-primary" disabled={busySubjectId === editingSubject.id}>
              <Check size={12} aria-hidden="true" />
              保存
            </button>
            <button type="button" className="study-btn-quiet" onClick={() => setEditingSubject(null)}>
              取消
            </button>
          </div>
        </form>
      ) : null}

      {unavailable ? (
        <p className="study-banner error" role="alert">
          Persona API 暂未连接，请启动后端后刷新重试。
        </p>
      ) : null}
      {banner ? (
        <p className={`study-banner${banner.tone === "error" ? " error" : ""}`} role={banner.tone === "error" ? "alert" : "status"}>
          {banner.text}
        </p>
      ) : null}

      <div className="study-secondary-tabs" data-study-tabs="true" role="tablist" aria-label="考研次级视图">
        {STUDY_SECONDARY_TABS.map((tab, idx) => {
          const isSelected = activeTab === tab.id
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabBtnRefs.current[tab.id] = el
              }}
              id={`study-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`study-tabpanel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              data-study-tab={tab.id}
              className={`study-secondary-tab${isSelected ? " is-active" : ""}`}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, idx)}
            >
              <tab.icon size={12.5} aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.id === "diagnosis" && !isSelected && vocabPercent !== null ? (
                <span className="study-tab-badge tabular-nums" data-study-tab-vocab-badge="true" title="今日背词进度">
                  {vocabPercent}%
                </span>
              ) : null}
              {tab.id === "schedule" && hasCarryover && carryover ? (
                <span
                  className="study-tab-badge tabular-nums"
                  data-study-tab-carryover-badge="true"
                  title={`待弹性补学 ${carryover.unfinishedCount} 项`}
                >
                  {carryover.unfinishedCount}
                </span>
              ) : null}
            </button>
          )
        })}
        <button
          type="button"
          className="study-secondary-tab"
          role="tab"
          disabled
          aria-selected={false}
          title="暂未开放"
        >
          <ClipboardList size={12.5} aria-hidden="true" />
          <span>真题与模考</span>
        </button>
      </div>

      <div
        id={`study-tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`study-tab-${activeTab}`}
        className="study-secondary-tabpanel"
        data-study-active-tab={activeTab}
      >
        {activeTab === "outline" ? (
          selectedSubject ? (
            <StudyOutlinePanel
              subject={selectedSubject}
              outline={selectedOutline}
              loading={outlineLoading}
              busyActivation={busySubjectId === selectedSubject.id}
              onChangeActivationState={(nextState) => handleChangeSubjectActivation(selectedSubject, nextState)}
              onMutated={async () => {
                await Promise.all([
                  loadOutlineForSubject(selectedSubject.id, false),
                  loadData(),
                ])
              }}
            />
          ) : (
            <div className="study-no-active-note">
              <span>当前暂无可选科目，点击顶栏「待开启」即可一键开启科目。</span>
            </div>
          )
        ) : null}

        {activeTab === "diagnosis" ? (
          <>
            <SmartVocabPlanCard
              plan={vocabPlan}
              maimemo={maimemo}
              maimemoCarryover={maimemo?.carryover ?? overview?.maimemoCarryover ?? null}
              maimemoLoading={maimemoLoading}
              studyDate={anchorDate}
              onOpenDiagnosis={() => {
                diagnosisRef.current?.focus({ preventScroll: true })
                diagnosisRef.current?.scrollIntoView({ block: "start" })
              }}
              loading={vocabPlanLoading}
              refreshing={vocabPlanRefreshing || maimemoRefreshing}
              onRefresh={() => {
                void loadVocabPlan(true)
                void loadMaimemo(true)
                void loadDiagnosis(true)
              }}
              onUpdated={async (next) => {
                setVocabPlan(next)
                await Promise.all([
                  loadData(),
                  selectedSubjectId ? loadOutlineForSubject(selectedSubjectId, false) : Promise.resolve(),
                ])
              }}
            />
            <div ref={diagnosisRef} tabIndex={-1} role="region" aria-label="墨墨深度诊断">
              <MaimemoDiagnosisPanel
                diagnosis={diagnosis}
                todayPlan={vocabPlan?.config.enabled ? vocabPlan.todayPlan : undefined}
                loading={diagnosisLoading}
                refreshing={diagnosisRefreshing}
                onRefresh={() => void loadDiagnosis(true)}
              />
            </div>
          </>
        ) : null}

        {activeTab === "schedule" ? (
          <div className="study-schedule-tab-stack">
            {/* 考研弹性结转区（零未完成时完全隐藏） */}
            {hasCarryover && carryover ? (
              <section className="study-carryover-panel" aria-label="待弹性补学">
          <div className="study-carryover-head">
            <div className="study-carryover-title-group">
              <strong className="tabular-nums">
                待弹性补学 · {carryover.unfinishedCount} 项（{carryover.unfinishedMinutes}分）
              </strong>
              {carryover.bySubject.length > 0 ? (
                <div className="study-carryover-subject-pills tabular-nums">
                  {carryover.bySubject.map((sub) => (
                    <span key={sub.subjectId} className="study-carryover-subject-pill">
                      {sub.subjectName} {sub.unfinishedCount}项
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
            <button
              type="button"
              className="study-btn-primary study-carryover-batch-btn"
              disabled={batchCarryoverBusy || Boolean(busyCarryoverId)}
              onClick={() => void handleCarryoverBatchReschedule()}
            >
              {batchCarryoverBusy
                ? "顺延中…"
                : carryoverTargetDate === todayKey
                  ? "全部顺延今日"
                  : `全部顺延至 ${carryoverTargetDate.slice(5)}`}
            </button>
          </div>

          {carryoverError ? (
            <div className="study-carryover-alert is-error" role="alert">
              <span>{carryoverError}</span>
              <button
                type="button"
                className="study-carryover-alert-close"
                aria-label="关闭补学错误提示"
                onClick={() => setCarryoverError(null)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          {batchCarryoverResult && batchSummary && batchCarryoverResult.unplacedCount > 0 ? (
            <div className="study-carryover-alert is-warn" role="status">
              <div className="study-carryover-alert-main">
                <strong className="tabular-nums">{batchSummary.text}</strong>
                {batchCarryoverResult.unplaced.some((item) => !carryover.blocks.some((b) => b.id === item.id)) ? (
                  <ul className="study-carryover-unplaced-summary">
                    {batchCarryoverResult.unplaced
                      .filter((item) => !carryover.blocks.some((b) => b.id === item.id))
                      .map((item) => (
                        <li key={item.id}>{item.reason}</li>
                      ))}
                  </ul>
                ) : null}
              </div>
              <button
                type="button"
                className="study-carryover-alert-close"
                aria-label="关闭批量顺延提示"
                onClick={() => setBatchCarryoverResult(null)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          <ul className="study-carryover-list">
            {carryover.blocks.map((item) => {
              const subject = subjectById.get(item.subjectId)
              const isBusy = busyCarryoverId === item.id
              const unplacedReason = unplacedReasonById.get(item.id)
              const boundTitle = item.outlineNodeId ? outlineNodeTitleById.get(item.outlineNodeId) : null
              return (
                <li
                  key={item.id}
                  className={`study-carryover-row${unplacedReason ? " is-unplaced" : ""}`}
                  data-carryover-block-id={item.id}
                >
                  <span
                    className="study-color-dot"
                    style={{ backgroundColor: subject?.color ?? "#4A6349" }}
                    aria-hidden="true"
                  />
                  <div className="study-carryover-row-main">
                    <div className="study-carryover-row-top">
                      <span className="study-carryover-date tabular-nums">{item.date.slice(5)}</span>
                      <span className="study-carryover-sub-tag">{item.subjectName}</span>
                      <strong className="study-carryover-title">{item.title}</strong>
                      <span className="study-meta-pill tabular-nums">{item.durationMinutes}分</span>
                      {item.outlineNodeId && item.outlineStep ? (
                        <span className="study-block-outline-badge">
                          <Link2 size={9.5} aria-hidden="true" />
                          {boundTitle || "大纲节点"} · {studyOutlineStepLabel(item.outlineStep)}
                        </span>
                      ) : null}
                      {item.dayOffset === 1 ? (
                        <span className="study-carryover-overnight-tag">次日</span>
                      ) : null}
                    </div>
                    {unplacedReason ? (
                      <p className="study-carryover-unplaced-reason" role="status">
                        {unplacedReason}
                      </p>
                    ) : null}
                  </div>
                  <div className="study-carryover-row-actions">
                    <button
                      type="button"
                      className="study-action-chip is-done"
                      disabled={batchCarryoverBusy || Boolean(busyCarryoverId)}
                      onClick={() => void handleCarryoverSingle(item, "reschedule")}
                    >
                      {isBusy ? "处理中" : carryoverTargetDate === todayKey ? "顺延今日" : "顺延"}
                    </button>
                    <button
                      type="button"
                      className="study-action-chip"
                      disabled={batchCarryoverBusy || Boolean(busyCarryoverId)}
                      onClick={() => void handleCarryoverSingle(item, "complete")}
                    >
                      补完
                    </button>
                    <button
                      type="button"
                      className="study-action-chip"
                      disabled={batchCarryoverBusy || Boolean(busyCarryoverId)}
                      onClick={() => void handleCarryoverSingle(item, "dismiss")}
                    >
                      放下
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      {/* 6. 强时间盒日程与排程区 */}
      <section className="study-schedule-panel" aria-label="强时间盒日程与排程">
        <div className="study-schedule-toolbar">
          <div className="study-toolbar-left">
            <div className="segmented-control" role="group" aria-label="时间盒视图">
              <button
                type="button"
                className={viewMode === "day" ? "active" : ""}
                aria-pressed={viewMode === "day"}
                onClick={() => setViewMode("day")}
              >
                日
              </button>
              <button
                type="button"
                className={viewMode === "week" ? "active" : ""}
                aria-pressed={viewMode === "week"}
                onClick={() => setViewMode("week")}
              >
                周
              </button>
            </div>

            <div className="study-date-nav">
              <button
                type="button"
                className="study-icon-btn"
                aria-label={viewMode === "week" ? "上一周" : "前一天"}
                onClick={() => stepAnchorDate(-1)}
              >
                <ChevronLeft size={13} aria-hidden="true" />
              </button>
              <span className="study-date-range-label tabular-nums">
                {viewMode === "week" ? `${weekStart.slice(5)} – ${weekEnd.slice(5)}` : formatDateWithWeekday(anchorDate)}
              </span>
              <button
                type="button"
                className="study-icon-btn"
                aria-label={viewMode === "week" ? "下一周" : "后一天"}
                onClick={() => stepAnchorDate(1)}
              >
                <ChevronRight size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="study-btn-quiet"
                disabled={anchorDate === todayKey}
                onClick={jumpToday}
              >
                <CalendarDays size={12} aria-hidden="true" />
                今天
              </button>
            </div>
          </div>

          <div className="study-toolbar-right">
            <label className="study-replace-toggle">
              <input
                type="checkbox"
                checked={replaceAuto}
                onChange={(event) => setReplaceAuto(event.target.checked)}
              />
              <span>替换未完成自动块</span>
            </label>
            <button
              type="button"
              className="study-btn-quiet"
              disabled={generating || unavailable}
              onClick={() => void handlePreviewSchedule("today")}
            >
              <Sparkles size={12} aria-hidden="true" />
              一键排今日
            </button>
            <button
              type="button"
              className="study-btn-quiet"
              disabled={generating || unavailable}
              onClick={() => void handlePreviewSchedule("week")}
            >
              <Sparkles size={12} aria-hidden="true" />
              一键排本周
            </button>
            <button
              type="button"
              className="study-btn-primary"
              disabled={unavailable || allNonArchivedSubjects.length === 0}
              onClick={() => openBlockForm()}
            >
              <Plus size={12} aria-hidden="true" />
              新增时间块
            </button>
          </div>
        </div>

        {/* Dry-run 预览条 */}
        {previewResult ? (
          <div className="study-preview-panel" role="region" aria-label="排程预览">
            <div className="study-preview-head">
              <div className="study-preview-summary">
                <strong>排程预览</strong>
                <span className="tabular-nums">
                  {previewResult.startDate === previewResult.endDate
                    ? previewResult.startDate
                    : `${previewResult.startDate} 至 ${previewResult.endDate}`}
                </span>
                <span className="study-preview-badge tabular-nums">
                  拟排 {previewResult.blocks.length} 块 · {formatStudyMinutes(previewResult.generatedMinutes)}
                </span>
                {previewResult.replacedIds.length > 0 ? (
                  <span className="study-preview-warn tabular-nums">
                    将替换 {previewResult.replacedIds.length} 块自动块
                  </span>
                ) : null}
              </div>
              <div className="study-preview-actions">
                <button
                  type="button"
                  className="study-btn-primary"
                  disabled={committingPreview}
                  onClick={() => void handleConfirmSchedule()}
                >
                  <Check size={12} aria-hidden="true" />
                  {committingPreview ? "排入中…" : "确认排入"}
                </button>
                <button
                  type="button"
                  className="study-btn-quiet"
                  disabled={committingPreview}
                  onClick={() => {
                    setPreviewResult(null)
                    setPreviewRequest(null)
                  }}
                >
                  取消
                </button>
              </div>
            </div>

            {previewResult.blocks.length > 0 ? (
              <ul className="study-preview-list">
                {previewResult.blocks.map((item, idx) => {
                  const sub = subjectById.get(item.subjectId)
                  return (
                    <li key={`${item.date}-${item.startsAt}-${idx}`} className="study-preview-item">
                      <span
                        className="study-color-dot"
                        style={{ backgroundColor: sub?.color ?? "#4A6349" }}
                        aria-hidden="true"
                      />
                      <span className="tabular-nums study-preview-time">
                        {item.date.slice(5)} {formatStudyClockHm(item.startsAt)}–{formatStudyClockHm(item.endsAt)}
                      </span>
                      <strong>{item.title}</strong>
                      <span className="tabular-nums study-preview-dur">{formatStudyMinutes(item.durationMinutes)}</span>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="study-preview-empty">当前窗口暂无可排空档或目标已达上限。</p>
            )}

            {previewGapItems.length > 0 ? (
              <div className="study-preview-gaps">
                <span>本周剩余缺口：</span>
                {previewGapItems.map((gap) => (
                  <span key={gap.subjectId} className="study-gap-pill tabular-nums">
                    {gap.name} {formatStudyMinutes(gap.remainingMinutes)}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* 新增时间块内联表单 + 大纲节点绑定 + 409 冲突展示 */}
        {blockFormOpen ? (
          <form
            className="study-block-form"
            onSubmit={(event) => {
              event.preventDefault()
              void submitNewBlock(false)
            }}
          >
            <div className="study-block-form-head">
              <strong>新增时间块</strong>
              <button
                type="button"
                className="study-icon-btn"
                aria-label="关闭新增表单"
                onClick={() => {
                  setBlockFormOpen(false)
                  setBlockConflicts([])
                  setBlockFormError("")
                }}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>

            <div className="study-block-form-grid">
              <label>
                <span>科目</span>
                <select
                  value={blockDraft.subjectId}
                  aria-label="学习科目"
                  onChange={(event) => setBlockDraft((prev) => ({
                    ...prev,
                    subjectId: event.target.value,
                    outlineNodeId: "",
                  }))}
                >
                  {allNonArchivedSubjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>{sub.name}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>日期</span>
                <input
                  type="date"
                  required
                  value={blockDraft.date}
                  aria-label="时间块日期"
                  onChange={(event) => setBlockDraft((prev) => ({ ...prev, date: event.target.value }))}
                />
              </label>
              <label>
                <span>开始</span>
                <input
                  type="time"
                  required
                  value={blockDraft.startTime}
                  aria-label="开始时间"
                  onChange={(event) => setBlockDraft((prev) => ({ ...prev, startTime: event.target.value }))}
                />
              </label>
              <label>
                <span>结束</span>
                <input
                  type="time"
                  required
                  value={blockDraft.endTime}
                  aria-label="结束时间"
                  onChange={(event) => setBlockDraft((prev) => ({ ...prev, endTime: event.target.value }))}
                />
              </label>
              <label>
                <span>标题（可选）</span>
                <input
                  type="text"
                  maxLength={80}
                  value={blockDraft.title}
                  placeholder="默认使用科目名"
                  aria-label="时间块标题"
                  onChange={(event) => setBlockDraft((prev) => ({ ...prev, title: event.target.value }))}
                />
              </label>
            </div>

            <div className="study-block-binding-row">
              <label className="study-block-binding-node">
                <span>绑定大纲节点（可选）</span>
                <select
                  value={blockDraft.outlineNodeId}
                  aria-label="绑定大纲节点"
                  onChange={(event) => setBlockDraft((prev) => ({ ...prev, outlineNodeId: event.target.value }))}
                >
                  <option value="">不绑定大纲节点</option>
                  {blockFormOutlineOptions.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.depth === 1 ? `└ ${node.title}（${node.parentTitle ?? ""}）` : node.title}
                    </option>
                  ))}
                </select>
              </label>
              {blockDraft.outlineNodeId ? (
                <label className="study-block-binding-step">
                  <span>打卡步骤</span>
                  <select
                    value={blockDraft.outlineStep}
                    aria-label="绑定大纲步骤"
                    onChange={(event) => setBlockDraft((prev) => ({
                      ...prev,
                      outlineStep: event.target.value as StudyOutlineStep,
                    }))}
                  >
                    {STUDY_OUTLINE_STEP_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>

            {blockConflicts.length > 0 ? (
              <div className="study-conflict-box" role="alert">
                <div className="study-conflict-title">
                  <AlertTriangle size={13} aria-hidden="true" />
                  <span>检测到时段冲突（409）</span>
                </div>
                <ul className="study-conflict-list">
                  {blockConflicts.map((item) => {
                    const described = describeStudyConflict(item, { courses, blocks })
                    return (
                      <li key={`${item.type}-${item.id}-${item.startsAt}`}>
                        <span className="study-conflict-type">{described.typeLabel}</span>
                        <strong>{described.name}</strong>
                        <span className="tabular-nums">{described.timeRange}</span>
                      </li>
                    )
                  })}
                </ul>
                <div className="study-conflict-actions">
                  <button
                    type="button"
                    className="study-btn-warn"
                    disabled={blockSubmitting}
                    onClick={() => void submitNewBlock(true)}
                  >
                    仍强制重叠写入
                  </button>
                </div>
              </div>
            ) : blockFormError ? (
              <p className="study-form-error" role="alert">{blockFormError}</p>
            ) : null}

            <div className="study-inline-form-actions">
              <button type="submit" className="study-btn-primary" disabled={blockSubmitting}>
                <Check size={12} aria-hidden="true" />
                {blockSubmitting ? "写入中…" : "保存时间块"}
              </button>
              <button
                type="button"
                className="study-btn-quiet"
                onClick={() => {
                  setBlockFormOpen(false)
                  setBlockConflicts([])
                  setBlockFormError("")
                }}
              >
                取消
              </button>
            </div>
          </form>
        ) : null}

        {/* 可用空档轻量提示条 */}
        {activeFreeSlots.length > 0 ? (
          <div className="study-freeslots-strip" aria-label="可用空档">
            <span className="study-freeslots-label">可用空档</span>
            <div className="study-freeslots-chips">
              {activeFreeSlots.slice(0, 10).map((slot, index) => (
                <button
                  key={`${slot.date}-${slot.startsAt}-${index}`}
                  type="button"
                  className="study-freeslot-chip tabular-nums"
                  title="点击此空档新建学习块"
                  onClick={() => openBlockForm({
                    date: slot.date,
                    startTime: formatStudyClockHm(slot.startsAt),
                    endTime: formatStudyClockHm(slot.endsAt),
                  })}
                >
                  {viewMode === "week" ? `${slot.date.slice(5)} ` : ""}
                  {formatStudyClockHm(slot.startsAt)}–{formatStudyClockHm(slot.endsAt)}
                  <small>{formatStudyMinutes(slot.durationMinutes)}</small>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* 无课表轻提示（严格只读，零导入入口） */}
        {hasNoTimetable ? (
          <div className="study-timetable-empty-note" role="status">
            <span>课表待写入</span>
          </div>
        ) : null}

        {/* 混排时间轴（只读课程 + 强时间盒学习块） */}
        <div className={`study-timeline-wrap${viewMode === "week" ? " is-week" : ""}`}>
          {loading && !overview ? (
            <p className="today-empty">加载中…</p>
          ) : (
            visibleDates.map((date) => {
              const entries = timelineByDate.get(date) ?? []
              const daySummary = dayDurationSummaryByDate.get(date)
              const isToday = date === todayKey
              return (
                <div key={date} className={`study-day-group${isToday ? " is-today" : ""}`}>
                  {viewMode === "week" || (daySummary && daySummary.scheduledBlocks > 0) ? (
                    <div className="study-day-group-head">
                      {viewMode === "week" ? (
                        <>
                          <strong>{formatDateWithWeekday(date)}</strong>
                          {isToday ? <span className="study-today-badge">今天</span> : null}
                        </>
                      ) : (
                        <strong>{isToday ? "今日计划" : formatDateWithWeekday(date)}</strong>
                      )}
                      {daySummary && daySummary.scheduledBlocks > 0 ? (
                        <span className="study-day-duration-pill tabular-nums">
                          {daySummary.doneMinutes > 0
                            ? `已完成 ${daySummary.doneMinutes} / ${daySummary.plannedMinutes} 分钟`
                            : `计划 ${daySummary.plannedMinutes} 分钟`}
                          {" · "}
                          {daySummary.doneBlocks}/{daySummary.scheduledBlocks} 块
                        </span>
                      ) : null}
                      <span className="study-day-count tabular-nums">{entries.length} 项</span>
                    </div>
                  ) : null}

                  {entries.length === 0 ? (
                    <p className="study-day-empty">暂无安排</p>
                  ) : (
                    <ul className="study-timeline-list">
                      {entries.map((entry) => {
                        if (entry.kind === "course") {
                          const { course } = entry
                          return (
                            <li
                              key={`course-${course.occurrenceId}`}
                              className="study-timeline-item is-course"
                              style={{ "--item-color": course.color } as CSSProperties}
                              data-study-course-id={course.occurrenceId}
                            >
                              <span className="study-item-bar" aria-hidden="true" />
                              <time className="study-item-time tabular-nums">
                                {formatStudyClockHm(course.startsAt)}–{formatStudyClockHm(course.endsAt)}
                              </time>
                              <div className="study-item-main">
                                <div className="study-item-title-row">
                                  <span className="study-course-badge">课程</span>
                                  <strong>{course.name}</strong>
                                  {course.overridden ? <span className="study-meta-pill">调课</span> : null}
                                </div>
                                {course.location || course.teacher ? (
                                  <span className="study-item-sub">
                                    {[course.location, course.teacher].filter(Boolean).join(" · ")}
                                  </span>
                                ) : null}
                              </div>
                            </li>
                          )
                        }

                        const { block } = entry
                        const subject = subjectById.get(block.subjectId)
                        const isBusy = busyBlockId === block.id
                        const hasReopenConflict = reopenConflict?.blockId === block.id
                        const isEditingThis = editingBlock?.id === block.id
                        const boundTitle = block.outlineNodeId ? outlineNodeTitleById.get(block.outlineNodeId) : null

                        return (
                          <li
                            key={`block-${block.id}`}
                            className={`study-timeline-item is-block status-${block.status}${block.dayOffset > 0 ? " is-overnight" : ""}`}
                            style={{ "--item-color": subject?.color ?? "#4A6349" } as CSSProperties}
                            data-study-block-id={block.id}
                            data-study-day-offset={block.dayOffset}
                          >
                            <span className="study-item-bar" aria-hidden="true" />
                            <time className="study-item-time tabular-nums">
                              {formatStudyBlockTimeRange(block)}
                            </time>
                            <div className="study-item-main">
                              {isEditingThis && editingBlock ? (
                                <form
                                  className="study-block-inline-edit"
                                  onSubmit={(event) => void handleSaveBlockEdit(event)}
                                >
                                  <div className="study-block-inline-edit-fields">
                                    <input
                                      type="text"
                                      maxLength={80}
                                      value={editingBlock.title}
                                      placeholder="标题"
                                      aria-label="编辑学习块标题"
                                      onChange={(event) => setEditingBlock((prev) => prev ? { ...prev, title: event.target.value } : null)}
                                    />
                                    <select
                                      value={editingBlock.outlineNodeId}
                                      aria-label="编辑绑定大纲节点"
                                      onChange={(event) => setEditingBlock((prev) => prev ? { ...prev, outlineNodeId: event.target.value } : null)}
                                    >
                                      <option value="">不绑定大纲节点</option>
                                      {editBlockOutlineOptions.map((node) => (
                                        <option key={node.id} value={node.id}>
                                          {node.depth === 1 ? `└ ${node.title}` : node.title}
                                        </option>
                                      ))}
                                    </select>
                                    {editingBlock.outlineNodeId ? (
                                      <select
                                        value={editingBlock.outlineStep}
                                        aria-label="编辑绑定大纲步骤"
                                        onChange={(event) => setEditingBlock((prev) => prev ? { ...prev, outlineStep: event.target.value as StudyOutlineStep } : null)}
                                      >
                                        {STUDY_OUTLINE_STEP_OPTIONS.map((opt) => (
                                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                      </select>
                                    ) : null}
                                  </div>
                                  <div className="study-inline-form-actions">
                                    <button type="submit" className="study-btn-primary" disabled={isBusy}>
                                      <Check size={11} aria-hidden="true" />
                                      保存
                                    </button>
                                    <button type="button" className="study-btn-quiet" onClick={() => setEditingBlock(null)}>
                                      取消
                                    </button>
                                  </div>
                                </form>
                              ) : (
                                <>
                                  <div className="study-item-title-row">
                                    <strong>{block.title}</strong>
                                    <span className="study-meta-pill tabular-nums">{formatStudyMinutes(block.durationMinutes)}</span>
                                    {block.source === "auto" ? <span className="study-meta-pill">自动</span> : null}
                                    {block.outlineNodeId && block.outlineStep ? (
                                      <span
                                        className="study-block-outline-badge"
                                        data-bound-outline-node={block.outlineNodeId}
                                        data-bound-outline-step={block.outlineStep}
                                      >
                                        <Link2 size={9.5} aria-hidden="true" />
                                        {boundTitle || "大纲节点"} · {studyOutlineStepLabel(block.outlineStep)}
                                      </span>
                                    ) : null}
                                    <span className={`study-status-pill status-${block.status}`}>
                                      {block.status === "done" ? "已完成" : block.status === "skipped" ? "已跳过" : "待学"}
                                    </span>
                                  </div>
                                  {block.notes ? <span className="study-item-sub">{block.notes}</span> : null}
                                  {hasReopenConflict && reopenConflict ? (
                                    <div className="study-reopen-conflict" role="alert">
                                      <span>时段冲突，无法直接重开</span>
                                      <button
                                        type="button"
                                        className="study-btn-warn"
                                        disabled={isBusy}
                                        onClick={() => void handleReopenBlock(block, true)}
                                      >
                                        强制重开
                                      </button>
                                    </div>
                                  ) : null}
                                </>
                              )}
                            </div>
                            <div className="study-item-actions">
                              {block.status === "scheduled" ? (
                                <>
                                  <button
                                    type="button"
                                    className="study-action-chip is-done"
                                    disabled={isBusy}
                                    onClick={() => void handleCompleteBlock(block)}
                                  >
                                    <Check size={11} aria-hidden="true" />
                                    完成
                                  </button>
                                  <button
                                    type="button"
                                    className="study-action-chip"
                                    disabled={isBusy}
                                    onClick={() => void handleSkipBlock(block)}
                                  >
                                    <SkipForward size={11} aria-hidden="true" />
                                    跳过
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="study-action-chip"
                                  disabled={isBusy}
                                  onClick={() => void handleReopenBlock(block)}
                                >
                                  <RotateCcw size={11} aria-hidden="true" />
                                  重开
                                </button>
                              )}
                              <button
                                type="button"
                                className="study-action-chip"
                                aria-label={`编辑 ${block.title}`}
                                title="编辑与大纲绑定"
                                disabled={isBusy}
                                onClick={() => setEditingBlock(
                                  isEditingThis
                                    ? null
                                    : {
                                        id: block.id,
                                        subjectId: block.subjectId,
                                        title: block.title,
                                        notes: block.notes,
                                        outlineNodeId: block.outlineNodeId ?? "",
                                        outlineStep: block.outlineStep ?? "lecture",
                                      },
                                )}
                              >
                                <Pencil size={10.5} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="study-action-chip is-danger"
                                aria-label={`删除 ${block.title}`}
                                title="删除"
                                disabled={isBusy}
                                onClick={() => void handleDeleteBlock(block)}
                              >
                                <Trash2 size={11} aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )
            })
          )}
        </div>
      </section>
          </div>
        ) : null}

        {activeTab === "mistakes" ? (
          loading ? (
            <div className="study-no-active-note" role="status">正在加载考研计划…</div>
          ) : unavailable || !overview?.currentStudyDate || (selectedSubject && selectedSubject.planId !== overview.plan.id) ? (
            <div className="study-no-active-note" role="status">考研计划或学习日尚未就绪，请刷新后再访问本机错题。</div>
          ) : (
            <StudyMistakeReviewPanel subject={selectedSubject} outline={selectedOutline} todayKey={todayKey} />
          )
        ) : null}

        {activeTab === "stats" ? (
          <StudyLearningStatsPanel overview={overview} loading={loading} unavailable={unavailable} />
        ) : null}
      </div>
    </main>
  )
}

function formatDateWithWeekday(dateKey: string): string {
  const date = parseLocalDateKey(dateKey)
  const weekday = WEEKDAY_NAMES[(date.getDay() + 6) % 7] ?? ""
  return `${date.getMonth() + 1}月${date.getDate()}日 ${weekday}`
}
