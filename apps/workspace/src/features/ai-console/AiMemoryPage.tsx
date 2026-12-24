"use client"

import {
  Archive,
  BrainCircuit,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Database,
  EyeOff,
  History,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  X,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react"
import { PersonaApiError } from "@/shared/api/personaApi"
import { WorkingStatePage } from "@/features/focus/WorkingStatePage"
import {
  changeMemoryState,
  correctMemoryProfile,
  createMemoryProfile,
  createMemoryTimeline,
  DEFAULT_MEMORY_PAGE_SIZE,
  DEFAULT_MEMORY_SEARCH_SIZE,
  describeMemoryApiError,
  formatMemoryJsonValue,
  formatMemoryValueForEdit,
  getMemoryEventSource,
  getMemoryOverview,
  isMemoryPinned,
  listMemoryProfile,
  listMemoryProposals,
  listMemoryTimeline,
  listMemoryTopics,
  MEMORY_OVERVIEW_CHANGED_EVENT,
  memoryEntityTypeLabel,
  memoryProposalStatusLabel,
  memoryStateLabel,
  memoryTimelineTypeLabel,
  parseMemoryValueInput,
  pinMemoryProfile,
  pinMemoryTimeline,
  pinMemoryTopic,
  QUICK_PROPOSAL_REASONS,
  QUICK_STATE_REASONS,
  reviewMemoryProposal,
  saveMemoryTopic,
  searchMemory,
  updateMemoryTimeline,
  type MemoryEventSource,
  type MemoryGovernanceTarget,
  type MemoryOverviewCounts,
  type MemoryProfileRow,
  type MemoryProjectionState,
  type MemoryProposalRow,
  type MemorySearchItem,
  type MemoryStateFilter,
  type MemoryTimelineRow,
  type MemoryTimelineType,
  type MemoryTopicRow,
} from "@/features/memory/memoryApi"
import { MemoryOverviewStrip, type MemoryPanoramaTab } from "@/features/memory/MemoryOverviewStrip"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
import { toLocalDateKey } from "@/features/workspace/dateUtils"
import { MEMORY_PROPOSALS_CHANGED_EVENT } from "@/features/workspace/followUpApi"

const MEMORY_TABS = [
  ["profile", "画像"],
  ["topics", "主题"],
  ["timeline", "时间线"],
  ["proposals", "待审核"],
  ["history", "已审历史"],
  ["focus", "短期专注"],
] as const

type MemoryTab = typeof MEMORY_TABS[number][0]

const STATE_FILTERS: readonly MemoryStateFilter[] = ["active", "archived", "suppressed", "all"]

type CreateKind = "profile" | "topics" | "timeline"

interface PendingStateAction {
  target: MemoryGovernanceTarget
  id: string
  label: string
  nextState: MemoryProjectionState
}

interface ProposalDraft {
  key: string
  valueText: string
  reason: string
}

function parseMemoryTab(value: string | null | undefined): MemoryTab {
  if (
    value === "profile"
    || value === "topics"
    || value === "timeline"
    || value === "proposals"
    || value === "history"
    || value === "focus"
  ) {
    return value
  }
  return "profile"
}

export function AiMemoryPage() {
  return (
    <Suspense fallback={<div className="ai-page ai-memory-page memory-v2-page"><div className="ai-memory-state">正在加载四层记忆…</div></div>}>
      <AiMemoryPageInner />
    </Suspense>
  )
}

function AiMemoryPageInner() {
  const router = useRouter()
  const pathname = normalizeWorkspacePathname(usePathname())
  const searchParams = useSearchParams()
  const queryTab = searchParams.get("tab")
  const [tab, setTab] = useState<MemoryTab>(() => parseMemoryTab(queryTab))
  const [stateFilter, setStateFilter] = useState<MemoryStateFilter>("active")
  const [historyStatus, setHistoryStatus] = useState<"accepted" | "rejected">("accepted")

  // 4-tier panorama overview counts
  const [overviewCounts, setOverviewCounts] = useState<MemoryOverviewCounts | null>(null)
  const [overviewDegraded, setOverviewDegraded] = useState(false)
  const [overviewLoading, setOverviewLoading] = useState(true)

  useEffect(() => {
    if (queryTab) {
      setTab(parseMemoryTab(queryTab))
    }
  }, [queryTab])

  // Server-side debounced search
  const [searchInput, setSearchInput] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")
  const [searchOffset, setSearchOffset] = useState(0)
  const [searchResults, setSearchResults] = useState<MemorySearchItem[]>([])
  const [searchTotal, setSearchTotal] = useState(0)
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState("")

  // Tab paged lists + real totals
  const [profileItems, setProfileItems] = useState<MemoryProfileRow[]>([])
  const [profileTotal, setProfileTotal] = useState(0)
  const [profileOffset, setProfileOffset] = useState(0)

  const [topicItems, setTopicItems] = useState<MemoryTopicRow[]>([])
  const [topicTotal, setTopicTotal] = useState(0)
  const [topicOffset, setTopicOffset] = useState(0)

  const [timelineItems, setTimelineItems] = useState<MemoryTimelineRow[]>([])
  const [timelineTotal, setTimelineTotal] = useState(0)
  const [timelineOffset, setTimelineOffset] = useState(0)

  const [proposalItems, setProposalItems] = useState<MemoryProposalRow[]>([])
  const [proposalTotal, setProposalTotal] = useState(0)
  const [proposalOffset, setProposalOffset] = useState(0)

  const [historyItems, setHistoryItems] = useState<MemoryProposalRow[]>([])
  const [historyTotal, setHistoryTotal] = useState(0)
  const [historyOffset, setHistoryOffset] = useState(0)

  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState("")
  const [statusBanner, setStatusBanner] = useState("")
  const [statusBannerTone, setStatusBannerTone] = useState<"ok" | "error">("ok")

  // Create form state
  const [createOpen, setCreateOpen] = useState(false)
  const [createKind, setCreateKind] = useState<CreateKind>("profile")
  const [createKey, setCreateKey] = useState("")
  const [createValue, setCreateValue] = useState("")
  const [createPinned, setCreatePinned] = useState(false)
  const [createDate, setCreateDate] = useState(() => toLocalDateKey(new Date()))
  const [createTimelineType, setCreateTimelineType] = useState<MemoryTimelineType>("insight")
  const [createReason, setCreateReason] = useState("")
  const [createSaving, setCreateSaving] = useState(false)
  const [createError, setCreateError] = useState("")

  // Inline edit state for profile / topic
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null)
  const [editProfileValue, setEditProfileValue] = useState("")
  const [editProfilePinned, setEditProfilePinned] = useState(false)
  const [editProfileReason, setEditProfileReason] = useState("")

  const [editingTopicId, setEditingTopicId] = useState<string | null>(null)
  const [editTopicSummary, setEditTopicSummary] = useState("")
  const [editTopicPinned, setEditTopicPinned] = useState(false)
  const [editTopicReason, setEditTopicReason] = useState("")

  const [editingTimelineId, setEditingTimelineId] = useState<string | null>(null)
  const [editTimelineDate, setEditTimelineDate] = useState("")
  const [editTimelineType, setEditTimelineType] = useState<MemoryTimelineType>("insight")
  const [editTimelineSummary, setEditTimelineSummary] = useState("")
  const [editTimelinePinned, setEditTimelinePinned] = useState(false)
  const [editTimelineReason, setEditTimelineReason] = useState("")

  const [mutatingId, setMutatingId] = useState<string | null>(null)

  // Inline state governance confirmation bar (ZERO window.confirm)
  const [stateAction, setStateAction] = useState<PendingStateAction | null>(null)
  const [stateActionReason, setStateActionReason] = useState("")
  const [stateActionError, setStateActionError] = useState("")

  // Proposal drafts (inline editable key / value + optional reason)
  const [proposalDrafts, setProposalDrafts] = useState<Record<string, ProposalDraft>>({})
  const [proposalErrors, setProposalErrors] = useState<Record<string, string>>({})

  // Provenance event source cache & expansion
  const [sourceEvents, setSourceEvents] = useState<Record<string, MemoryEventSource | null>>({})
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({})
  const [loadingSourceId, setLoadingSourceId] = useState<string | null>(null)

  const listReqSeqRef = useRef(0)
  const searchReqSeqRef = useRef(0)

  const isSearching = debouncedQuery.length > 0

  function showBanner(message: string, tone: "ok" | "error" = "ok") {
    setStatusBanner(message)
    setStatusBannerTone(tone)
  }

  // Debounce server-side search query
  useEffect(() => {
    const trimmed = searchInput.trim()
    if (!trimmed) {
      setDebouncedQuery("")
      setSearchOffset(0)
      setSearchResults([])
      setSearchTotal(0)
      setSearchError("")
      return
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed)
      setSearchOffset(0)
    }, 240)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  // Always keep 4-tier overview + pending proposals count fresh
  const refreshOverview = useCallback(async () => {
    setOverviewLoading(true)
    try {
      const res = await getMemoryOverview()
      setOverviewCounts(res.counts)
      setOverviewDegraded(res.degraded)
      setProposalTotal(res.counts.pendingProposals)
    } catch {
      // Ignore overview refresh failures when offline.
    } finally {
      setOverviewLoading(false)
    }
  }, [])

  const refreshPendingBadgeCount = useCallback(async () => {
    await refreshOverview()
  }, [refreshOverview])

  const loadActiveTab = useCallback(async () => {
    if (tab === "focus") {
      setListLoading(false)
      setListError("")
      return
    }
    const seq = ++listReqSeqRef.current
    setListLoading(true)
    setListError("")
    try {
      if (tab === "profile") {
        const res = await listMemoryProfile({
          state: stateFilter,
          limit: DEFAULT_MEMORY_PAGE_SIZE,
          offset: profileOffset,
        })
        if (seq !== listReqSeqRef.current) return
        setProfileItems(res.items)
        setProfileTotal(res.total)
      } else if (tab === "topics") {
        const res = await listMemoryTopics({
          state: stateFilter,
          limit: DEFAULT_MEMORY_PAGE_SIZE,
          offset: topicOffset,
        })
        if (seq !== listReqSeqRef.current) return
        setTopicItems(res.items)
        setTopicTotal(res.total)
      } else if (tab === "timeline") {
        const res = await listMemoryTimeline({
          state: stateFilter,
          limit: DEFAULT_MEMORY_PAGE_SIZE,
          offset: timelineOffset,
        })
        if (seq !== listReqSeqRef.current) return
        setTimelineItems(res.items)
        setTimelineTotal(res.total)
      } else if (tab === "proposals") {
        const res = await listMemoryProposals({
          status: "pending",
          limit: DEFAULT_MEMORY_PAGE_SIZE,
          offset: proposalOffset,
        })
        if (seq !== listReqSeqRef.current) return
        setProposalItems(res.items)
        setProposalTotal(res.total)
      } else if (tab === "history") {
        const res = await listMemoryProposals({
          status: historyStatus,
          limit: DEFAULT_MEMORY_PAGE_SIZE,
          offset: historyOffset,
        })
        if (seq !== listReqSeqRef.current) return
        setHistoryItems(res.items)
        setHistoryTotal(res.total)
      }
    } catch {
      if (seq !== listReqSeqRef.current) return
      setListError("无法读取记忆数据，请确认 Persona API 在线。")
    } finally {
      if (seq === listReqSeqRef.current) {
        setListLoading(false)
      }
    }
  }, [tab, stateFilter, profileOffset, topicOffset, timelineOffset, proposalOffset, historyStatus, historyOffset])

  const loadSearch = useCallback(async () => {
    if (!debouncedQuery) return
    const seq = ++searchReqSeqRef.current
    setSearchLoading(true)
    setSearchError("")
    try {
      const res = await searchMemory({
        q: debouncedQuery,
        state: stateFilter,
        limit: DEFAULT_MEMORY_SEARCH_SIZE,
        offset: searchOffset,
      })
      if (seq !== searchReqSeqRef.current) return
      setSearchResults(res.items)
      setSearchTotal(res.total)
    } catch (error) {
      if (seq !== searchReqSeqRef.current) return
      setSearchError(describeMemoryApiError(error, "搜索失败，请确认 Persona API 在线。"))
    } finally {
      if (seq === searchReqSeqRef.current) {
        setSearchLoading(false)
      }
    }
  }, [debouncedQuery, stateFilter, searchOffset])

  useEffect(() => {
    void loadActiveTab()
  }, [loadActiveTab])

  useEffect(() => {
    void refreshPendingBadgeCount()
  }, [refreshPendingBadgeCount])

  useEffect(() => {
    if (debouncedQuery) {
      void loadSearch()
    }
  }, [debouncedQuery, loadSearch])

  useEffect(() => {
    const onProposalsChanged = () => {
      void refreshPendingBadgeCount()
      if (tab === "proposals" || tab === "history" || tab === "profile") {
        void loadActiveTab()
      }
    }
    const onOverviewChanged = () => {
      void refreshOverview()
    }
    window.addEventListener(MEMORY_PROPOSALS_CHANGED_EVENT, onProposalsChanged)
    window.addEventListener(MEMORY_OVERVIEW_CHANGED_EVENT, onOverviewChanged)
    return () => {
      window.removeEventListener(MEMORY_PROPOSALS_CHANGED_EVENT, onProposalsChanged)
      window.removeEventListener(MEMORY_OVERVIEW_CHANGED_EVENT, onOverviewChanged)
    }
  }, [tab, loadActiveTab, refreshPendingBadgeCount, refreshOverview])

  function handleSelectTab(nextTab: MemoryTab) {
    setTab(nextTab)
    setStateAction(null)
    setEditingProfileId(null)
    setEditingTopicId(null)
    setEditingTimelineId(null)
    if (nextTab === "profile" || nextTab === "topics" || nextTab === "timeline") {
      setCreateKind(nextTab)
    }
    if (pathname === "/ai/memory") {
      router.replace(`/ai/memory?tab=${nextTab}`, { scroll: false })
    }
  }

  function handleSelectStateFilter(nextState: MemoryStateFilter) {
    setStateFilter(nextState)
    setProfileOffset(0)
    setTopicOffset(0)
    setTimelineOffset(0)
    setSearchOffset(0)
    setStateAction(null)
  }

  function openCreateForm() {
    const defaultKind: CreateKind = tab === "topics" || tab === "timeline" ? tab : "profile"
    setCreateKind(defaultKind)
    setCreateKey("")
    setCreateValue("")
    setCreatePinned(false)
    setCreateDate(toLocalDateKey(new Date()))
    setCreateTimelineType("insight")
    setCreateReason("")
    setCreateError("")
    setCreateOpen(true)
  }

  async function handleCreateSubmit(event: FormEvent) {
    event.preventDefault()
    if (createSaving) return
    setCreateError("")

    if (createKind === "profile") {
      const key = createKey.trim()
      const parsedVal = parseMemoryValueInput(createValue)
      if (!key) {
        setCreateError("请填写画像键名。")
        return
      }
      if (parsedVal === "" || (Array.isArray(parsedVal) && parsedVal.length === 0)) {
        setCreateError("请填写画像内容。")
        return
      }
      setCreateSaving(true)
      try {
        await createMemoryProfile({
          key,
          value: parsedVal,
          pinned: createPinned,
          reason: createReason.trim() || undefined,
        })
        setCreateOpen(false)
        setTab("profile")
        setProfileOffset(0)
        showBanner(`已保存画像「${key}」`)
        await loadActiveTab()
      } catch (error) {
        setCreateError(describeMemoryApiError(error, "新增画像失败，请检查键名和内容格式。"))
      } finally {
        setCreateSaving(false)
      }
      return
    }

    if (createKind === "topics") {
      const name = createKey.trim()
      const summary = createValue.trim()
      if (!name || !summary) {
        setCreateError("请填写主题名称和摘要。")
        return
      }
      setCreateSaving(true)
      try {
        await saveMemoryTopic({
          name,
          summary,
          pinned: createPinned,
          reason: createReason.trim() || undefined,
        })
        setCreateOpen(false)
        setTab("topics")
        setTopicOffset(0)
        showBanner(`已保存主题「${name}」`)
        await loadActiveTab()
      } catch (error) {
        setCreateError(describeMemoryApiError(error, "新增主题失败，请检查输入后重试。"))
      } finally {
        setCreateSaving(false)
      }
      return
    }

    const summary = createValue.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(createDate.trim()) || !summary) {
      setCreateError("请填写有效日期（YYYY-MM-DD）和事件摘要。")
      return
    }
    setCreateSaving(true)
    try {
      await createMemoryTimeline({
        date: createDate.trim(),
        type: createTimelineType,
        summary,
        pinned: createPinned,
        reason: createReason.trim() || undefined,
      })
      setCreateOpen(false)
      setTab("timeline")
      setTimelineOffset(0)
      showBanner("已新增时间线记录")
      await Promise.all([loadActiveTab(), refreshOverview()])
    } catch (error) {
      setCreateError(describeMemoryApiError(error, "新增时间线失败，请检查输入后重试。"))
    } finally {
      setCreateSaving(false)
    }
  }

  async function handleToggleProfilePin(item: MemoryProfileRow) {
    if (mutatingId) return
    setMutatingId(item.id)
    try {
      const nextPinned = !isMemoryPinned(item.pinned)
      await pinMemoryProfile({ key: item.key, pinned: nextPinned })
      showBanner(nextPinned ? `已置顶画像「${item.key}」` : `已取消置顶「${item.key}」`)
      await loadActiveTab()
    } catch (error) {
      showBanner(describeMemoryApiError(error, "置顶状态更新失败。"), "error")
    } finally {
      setMutatingId(null)
    }
  }

  async function handleToggleTopicPin(item: MemoryTopicRow) {
    if (mutatingId) return
    setMutatingId(item.id)
    try {
      const nextPinned = !isMemoryPinned(item.pinned)
      await pinMemoryTopic({ id: item.id, pinned: nextPinned })
      showBanner(nextPinned ? `已置顶主题「${item.name}」` : `已取消置顶「${item.name}」`)
      await loadActiveTab()
    } catch (error) {
      showBanner(describeMemoryApiError(error, "主题置顶状态更新失败。"), "error")
    } finally {
      setMutatingId(null)
    }
  }

  function startEditProfile(item: MemoryProfileRow) {
    setStateAction(null)
    setEditingProfileId(item.id)
    setEditProfileValue(formatMemoryValueForEdit(item.value))
    setEditProfilePinned(isMemoryPinned(item.pinned))
    setEditProfileReason("")
  }

  async function handleSaveProfileEdit(item: MemoryProfileRow) {
    if (mutatingId) return
    const parsedVal = parseMemoryValueInput(editProfileValue)
    if (parsedVal === "" || (Array.isArray(parsedVal) && parsedVal.length === 0)) {
      showBanner("画像值不能为空。", "error")
      return
    }
    setMutatingId(item.id)
    try {
      await correctMemoryProfile({
        key: item.key,
        value: parsedVal,
        pinned: editProfilePinned,
        reason: editProfileReason.trim() || undefined,
      })
      setEditingProfileId(null)
      showBanner(`已更新画像「${item.key}」`)
      await loadActiveTab()
    } catch (error) {
      showBanner(describeMemoryApiError(error, "保存画像修正失败。"), "error")
    } finally {
      setMutatingId(null)
    }
  }

  function startEditTopic(item: MemoryTopicRow) {
    setStateAction(null)
    setEditingTopicId(item.id)
    setEditTopicSummary(item.summary)
    setEditTopicPinned(isMemoryPinned(item.pinned))
    setEditTopicReason("")
  }

  async function handleSaveTopicEdit(item: MemoryTopicRow) {
    if (mutatingId) return
    const summary = editTopicSummary.trim()
    if (!summary) {
      showBanner("主题摘要不能为空。", "error")
      return
    }
    setMutatingId(item.id)
    try {
      await saveMemoryTopic({
        name: item.name,
        summary,
        pinned: editTopicPinned,
        reason: editTopicReason.trim() || undefined,
      })
      setEditingTopicId(null)
      showBanner(`已更新主题「${item.name}」`)
      await Promise.all([loadActiveTab(), refreshOverview()])
    } catch (error) {
      showBanner(describeMemoryApiError(error, "保存主题更新失败。"), "error")
    } finally {
      setMutatingId(null)
    }
  }

  function startEditTimeline(item: MemoryTimelineRow) {
    setStateAction(null)
    setEditingProfileId(null)
    setEditingTopicId(null)
    setEditingTimelineId(item.id)
    setEditTimelineDate(item.date || toLocalDateKey(new Date()))
    setEditTimelineType(item.type)
    setEditTimelineSummary(item.summary)
    setEditTimelinePinned(isMemoryPinned(item.pinned))
    setEditTimelineReason("")
  }

  async function handleSaveTimelineEdit(item: MemoryTimelineRow) {
    if (mutatingId) return
    const date = editTimelineDate.trim()
    const summary = editTimelineSummary.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !summary) {
      showBanner("请填写有效日期（YYYY-MM-DD）与事件摘要。", "error")
      return
    }
    setMutatingId(item.id)
    try {
      await updateMemoryTimeline(item.id, {
        date,
        type: editTimelineType,
        summary,
        pinned: editTimelinePinned,
        reason: editTimelineReason.trim() || undefined,
      })
      setEditingTimelineId(null)
      showBanner("已更新时间线事件")
      await Promise.all([loadActiveTab(), refreshOverview()])
    } catch (error) {
      showBanner(describeMemoryApiError(error, "保存时间线更新失败。"), "error")
    } finally {
      setMutatingId(null)
    }
  }

  async function handleToggleTimelinePin(item: MemoryTimelineRow) {
    if (mutatingId) return
    setMutatingId(item.id)
    try {
      const nextPinned = !isMemoryPinned(item.pinned)
      await pinMemoryTimeline({ id: item.id, pinned: nextPinned })
      showBanner(nextPinned ? "已置顶时间线事件" : "已取消时间线置顶")
      await loadActiveTab()
    } catch (error) {
      showBanner(describeMemoryApiError(error, "时间线置顶状态更新失败。"), "error")
    } finally {
      setMutatingId(null)
    }
  }

  function openStateAction(target: MemoryGovernanceTarget, id: string, label: string, nextState: MemoryProjectionState) {
    setEditingProfileId(null)
    setEditingTopicId(null)
    setEditingTimelineId(null)
    setStateAction({ target, id, label, nextState })
    setStateActionReason(QUICK_STATE_REASONS[nextState][0] ?? "")
    setStateActionError("")
  }

  async function submitStateAction(event: FormEvent) {
    event.preventDefault()
    if (!stateAction || mutatingId) return
    const reason = stateActionReason.trim()
    if (!reason) {
      setStateActionError("请填写变更原因。")
      return
    }
    setMutatingId(stateAction.id)
    setStateActionError("")
    try {
      await changeMemoryState(stateAction.target, {
        id: stateAction.id,
        state: stateAction.nextState,
        reason,
      })
      const doneLabel = memoryStateLabel(stateAction.nextState)
      showBanner(`已将「${stateAction.label}」设为${doneLabel}`)
      setStateAction(null)
      setStateActionReason("")
      await loadActiveTab()
      if (isSearching) await loadSearch()
    } catch (error) {
      setStateActionError(describeMemoryApiError(error, "状态变更失败，请重试。"))
    } finally {
      setMutatingId(null)
    }
  }

  function getProposalDraft(item: MemoryProposalRow): ProposalDraft {
    return proposalDrafts[item.id] ?? {
      key: item.proposal_key,
      valueText: formatMemoryValueForEdit(item.proposed_value),
      reason: "",
    }
  }

  function updateProposalDraft(item: MemoryProposalRow, patch: Partial<ProposalDraft>) {
    setProposalDrafts((current) => {
      const base = current[item.id] ?? {
        key: item.proposal_key,
        valueText: formatMemoryValueForEdit(item.proposed_value),
        reason: "",
      }
      return { ...current, [item.id]: { ...base, ...patch } }
    })
    setProposalErrors((current) => (current[item.id] ? { ...current, [item.id]: "" } : current))
  }

  async function handleReviewProposal(item: MemoryProposalRow, decision: "accept" | "reject", overrideReason?: string) {
    if (mutatingId) return
    const draft = getProposalDraft(item)
    const reason = (overrideReason ?? draft.reason).trim()
    const trimmedKey = draft.key.trim()
    const origValueEdit = formatMemoryValueForEdit(item.proposed_value)

    let revisedKey: string | undefined
    let revisedValue: unknown
    if (decision === "accept") {
      if (!trimmedKey) {
        setProposalErrors((current) => ({ ...current, [item.id]: "画像键名不能为空。" }))
        return
      }
      if (trimmedKey !== item.proposal_key) {
        revisedKey = trimmedKey
      }
      if (draft.valueText.trim() !== origValueEdit.trim()) {
        const parsed = parseMemoryValueInput(draft.valueText)
        if (parsed === "" || (Array.isArray(parsed) && parsed.length === 0)) {
          setProposalErrors((current) => ({ ...current, [item.id]: "拟写入值不能为空。" }))
          return
        }
        revisedValue = parsed
      }
    }

    setMutatingId(item.id)
    setProposalErrors((current) => ({ ...current, [item.id]: "" }))
    try {
      await reviewMemoryProposal(item.id, {
        decision,
        ...(reason ? { reason } : {}),
        ...(revisedKey ? { key: revisedKey } : {}),
        ...(revisedValue !== undefined ? { proposedValue: revisedValue } : {}),
      })
      showBanner(decision === "accept" ? `已接受并写入画像「${trimmedKey || item.proposal_key}」` : `已拒绝提案「${item.proposal_key}」`)
    } catch (error) {
      if (error instanceof PersonaApiError && (error.status === 409 || error.status === 404)) {
        showBanner("该提案已被处理或已移除。")
      } else {
        setProposalErrors((current) => ({
          ...current,
          [item.id]: describeMemoryApiError(error, "审核失败，请检查输入或服务状态。"),
        }))
        setMutatingId(null)
        return
      }
    }

    setProposalDrafts((current) => {
      const next = { ...current }
      delete next[item.id]
      return next
    })
    try {
      await Promise.all([loadActiveTab(), refreshPendingBadgeCount()])
    } finally {
      setMutatingId(null)
    }
  }

  async function toggleSourceEvent(eventId: string) {
    const key = eventId.trim()
    if (!key) return
    if (expandedSources[key]) {
      setExpandedSources((current) => ({ ...current, [key]: false }))
      return
    }
    setExpandedSources((current) => ({ ...current, [key]: true }))
    if (sourceEvents[key] !== undefined || loadingSourceId === key) return
    setLoadingSourceId(key)
    try {
      const event = await getMemoryEventSource(key)
      setSourceEvents((current) => ({ ...current, [key]: event }))
    } catch {
      setSourceEvents((current) => ({ ...current, [key]: null }))
    } finally {
      setLoadingSourceId(null)
    }
  }

  const showStateFilter = isSearching || tab === "profile" || tab === "topics" || tab === "timeline"
  const activeBusy = listLoading || searchLoading || mutatingId !== null

  const currentPaging = getCurrentPaging()

  function getCurrentPaging(): { total: number; offset: number; limit: number; setOffset: (n: number) => void } | null {
    if (isSearching) {
      return { total: searchTotal, offset: searchOffset, limit: DEFAULT_MEMORY_SEARCH_SIZE, setOffset: setSearchOffset }
    }
    if (tab === "profile") {
      return { total: profileTotal, offset: profileOffset, limit: DEFAULT_MEMORY_PAGE_SIZE, setOffset: setProfileOffset }
    }
    if (tab === "topics") {
      return { total: topicTotal, offset: topicOffset, limit: DEFAULT_MEMORY_PAGE_SIZE, setOffset: setTopicOffset }
    }
    if (tab === "timeline") {
      return { total: timelineTotal, offset: timelineOffset, limit: DEFAULT_MEMORY_PAGE_SIZE, setOffset: setTimelineOffset }
    }
    if (tab === "proposals") {
      return { total: proposalTotal, offset: proposalOffset, limit: DEFAULT_MEMORY_PAGE_SIZE, setOffset: setProposalOffset }
    }
    if (tab === "history") {
      return { total: historyTotal, offset: historyOffset, limit: DEFAULT_MEMORY_PAGE_SIZE, setOffset: setHistoryOffset }
    }
    return null
  }

  const totalPages = currentPaging ? Math.max(1, Math.ceil(currentPaging.total / currentPaging.limit)) : 1
  const currentPage = currentPaging ? Math.floor(currentPaging.offset / currentPaging.limit) + 1 : 1

  return (
    <div className="ai-page ai-memory-page memory-v2-page">
      <header className="ai-page-header ai-page-header-compact memory-v2-header">
        <div className="compact-heading-inline">
          <h1>记忆</h1>
          <div className="ai-memory-tabs memory-v2-tabs" role="tablist" aria-label="记忆治理分类">
            {MEMORY_TABS.map(([key, label]) => (
              <button
                key={key}
                id={`memory-tab-${key}`}
                data-memory-tab={key}
                type="button"
                role="tab"
                aria-controls="memory-panel"
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                className={tab === key ? "active" : ""}
                onKeyDown={(event) => handleTabKeyDown(event, handleSelectTab)}
                onClick={() => handleSelectTab(key)}
              >
                {label}
                {key === "proposals" && proposalTotal > 0 ? (
                  <span className="ai-memory-tab-count">{proposalTotal}</span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
        <div className="memory-v2-header-actions">
          <Link href="/ai/review" className="memory-v2-ghost-btn">
            <CalendarClock size={12} aria-hidden="true" />
            <span>每日复盘</span>
          </Link>
          <button
            type="button"
            className="memory-v2-primary-btn"
            onClick={() => (createOpen ? setCreateOpen(false) : openCreateForm())}
          >
            <Plus size={12} aria-hidden="true" />
            <span>新增</span>
          </button>
          <button
            className="ai-secondary-button memory-v2-refresh-btn"
            type="button"
            disabled={activeBusy}
            onClick={() => {
              void loadActiveTab()
              void refreshOverview()
              if (isSearching) void loadSearch()
            }}
          >
            <RefreshCw size={12} aria-hidden="true" />
            <span>刷新</span>
          </button>
        </div>
      </header>

      <MemoryOverviewStrip
        counts={overviewCounts}
        activeTab={tab}
        loading={overviewLoading}
        degraded={overviewDegraded}
        onSelectTab={(nextTab: MemoryPanoramaTab) => handleSelectTab(nextTab)}
      />

      <section className="ai-memory-browser memory-v2-browser">
        <header className="memory-v2-toolbar">
          <label className="ai-memory-search memory-v2-search">
            <Search size={13} aria-hidden="true" />
            <input
              value={searchInput}
              placeholder="跨层搜索画像、主题、时间线…"
              aria-label="服务端搜索记忆"
              onChange={(event) => setSearchInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  const trimmed = searchInput.trim()
                  setDebouncedQuery(trimmed)
                  setSearchOffset(0)
                } else if (event.key === "Escape" && searchInput) {
                  setSearchInput("")
                }
              }}
            />
            {searchInput ? (
              <button
                type="button"
                className="memory-v2-search-clear"
                aria-label="清空搜索"
                onClick={() => setSearchInput("")}
              >
                <X size={12} aria-hidden="true" />
              </button>
            ) : null}
          </label>

          {showStateFilter ? (
            <div className="memory-v2-filter-group" role="group" aria-label="记忆状态筛选">
              {STATE_FILTERS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  className={`memory-v2-pill${stateFilter === opt ? " active" : ""}`}
                  aria-pressed={stateFilter === opt}
                  onClick={() => handleSelectStateFilter(opt)}
                >
                  {memoryStateLabel(opt)}
                </button>
              ))}
            </div>
          ) : tab === "history" ? (
            <div className="memory-v2-filter-group" role="group" aria-label="历史状态筛选">
              <button
                type="button"
                className={`memory-v2-pill${historyStatus === "accepted" ? " active" : ""}`}
                aria-pressed={historyStatus === "accepted"}
                onClick={() => { setHistoryStatus("accepted"); setHistoryOffset(0) }}
              >
                已通过
              </button>
              <button
                type="button"
                className={`memory-v2-pill${historyStatus === "rejected" ? " active" : ""}`}
                aria-pressed={historyStatus === "rejected"}
                onClick={() => { setHistoryStatus("rejected"); setHistoryOffset(0) }}
              >
                已拒绝
              </button>
            </div>
          ) : null}

          {currentPaging ? (
            <span className="memory-v2-total-meta" aria-live="polite">
              {isSearching ? `命中 ${searchTotal} 条` : `共 ${currentPaging.total} 条`}
            </span>
          ) : null}
        </header>

        {createOpen ? (
          <form className="memory-v2-create-form" onSubmit={(event) => void handleCreateSubmit(event)}>
            <div className="memory-v2-create-head">
              <div className="memory-v2-filter-group" role="group" aria-label="新增记忆类型">
                {(["profile", "topics", "timeline"] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className={`memory-v2-pill${createKind === kind ? " active" : ""}`}
                    onClick={() => { setCreateKind(kind); setCreateError("") }}
                  >
                    {kind === "profile" ? "画像" : kind === "topics" ? "主题" : "时间线"}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="memory-v2-icon-btn"
                aria-label="关闭新增表单"
                onClick={() => setCreateOpen(false)}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>

            {createKind === "profile" ? (
              <div className="memory-v2-form-grid">
                <input
                  value={createKey}
                  placeholder="键名（如 work_style）"
                  aria-label="画像键名"
                  maxLength={255}
                  disabled={createSaving}
                  onChange={(event) => setCreateKey(event.target.value)}
                />
                <input
                  value={createValue}
                  placeholder="值（文本或 JSON 数组/对象）"
                  aria-label="画像值"
                  disabled={createSaving}
                  onChange={(event) => setCreateValue(event.target.value)}
                />
                <input
                  value={createReason}
                  placeholder="原因（可选）"
                  aria-label="新增原因"
                  maxLength={1000}
                  disabled={createSaving}
                  onChange={(event) => setCreateReason(event.target.value)}
                />
                <label className="memory-v2-checkbox">
                  <input
                    type="checkbox"
                    checked={createPinned}
                    disabled={createSaving}
                    onChange={(event) => setCreatePinned(event.target.checked)}
                  />
                  <span>置顶</span>
                </label>
              </div>
            ) : createKind === "topics" ? (
              <div className="memory-v2-form-grid">
                <input
                  value={createKey}
                  placeholder="主题名称"
                  aria-label="主题名称"
                  maxLength={255}
                  disabled={createSaving}
                  onChange={(event) => setCreateKey(event.target.value)}
                />
                <input
                  value={createValue}
                  placeholder="主题摘要"
                  aria-label="主题摘要"
                  maxLength={4000}
                  disabled={createSaving}
                  onChange={(event) => setCreateValue(event.target.value)}
                />
                <input
                  value={createReason}
                  placeholder="原因（可选）"
                  aria-label="新增原因"
                  maxLength={1000}
                  disabled={createSaving}
                  onChange={(event) => setCreateReason(event.target.value)}
                />
                <label className="memory-v2-checkbox">
                  <input
                    type="checkbox"
                    checked={createPinned}
                    disabled={createSaving}
                    onChange={(event) => setCreatePinned(event.target.checked)}
                  />
                  <span>置顶</span>
                </label>
              </div>
            ) : (
              <div className="memory-v2-form-grid">
                <input
                  type="date"
                  value={createDate}
                  aria-label="时间线日期"
                  disabled={createSaving}
                  onChange={(event) => setCreateDate(event.target.value)}
                />
                <select
                  value={createTimelineType}
                  aria-label="时间线类型"
                  disabled={createSaving}
                  onChange={(event) => setCreateTimelineType(event.target.value as MemoryTimelineType)}
                >
                  <option value="insight">洞察</option>
                  <option value="shift">转变</option>
                  <option value="milestone">里程碑</option>
                </select>
                <input
                  value={createValue}
                  placeholder="事件摘要"
                  aria-label="事件摘要"
                  maxLength={4000}
                  disabled={createSaving}
                  onChange={(event) => setCreateValue(event.target.value)}
                />
                <input
                  value={createReason}
                  placeholder="原因（可选）"
                  aria-label="新增原因"
                  maxLength={1000}
                  disabled={createSaving}
                  onChange={(event) => setCreateReason(event.target.value)}
                />
                <label className="memory-v2-checkbox">
                  <input
                    type="checkbox"
                    checked={createPinned}
                    disabled={createSaving}
                    onChange={(event) => setCreatePinned(event.target.checked)}
                  />
                  <span>置顶</span>
                </label>
              </div>
            )}

            <div className="memory-v2-create-foot">
              {createError ? <span className="memory-v2-inline-error" role="alert">{createError}</span> : <span />}
              <div className="memory-v2-inline-btns">
                <button type="button" className="memory-v2-ghost-btn" onClick={() => setCreateOpen(false)}>取消</button>
                <button type="submit" className="memory-v2-primary-btn" disabled={createSaving}>
                  {createSaving ? "保存中…" : "保存"}
                </button>
              </div>
            </div>
          </form>
        ) : null}

        {statusBanner ? (
          <div className={`memory-v2-banner${statusBannerTone === "error" ? " is-error" : ""}`} role={statusBannerTone === "error" ? "alert" : "status"}>
            <span>{statusBanner}</span>
            <button type="button" aria-label="关闭提示" onClick={() => setStatusBanner("")}>
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <div id="memory-panel" className="ai-memory-list memory-v2-list" role="tabpanel" aria-labelledby={`memory-tab-${tab}`} tabIndex={0}>
          {isSearching ? (
            <>
              {searchLoading ? <div className="ai-memory-state">搜索中…</div> : null}
              {!searchLoading && searchError ? <div className="ai-memory-state error" role="alert">{searchError}</div> : null}
              {!searchLoading && !searchError && searchResults.length === 0 ? (
                <div className="ai-memory-state">未找到匹配「{debouncedQuery}」的记忆</div>
              ) : null}
              {!searchLoading && !searchError && searchResults.map((hit) => (
                <article key={`${hit.entityType}-${hit.entityId}`} className="memory-v2-item">
                  <div className="memory-v2-item-main">
                    <div className="memory-v2-item-head">
                      <span className={`memory-v2-tier-tag tier-${hit.entityType}`}>{memoryEntityTypeLabel(hit.entityType)}</span>
                      <strong className="memory-v2-item-title">{hit.title}</strong>
                      <span className={`ai-memory-badge ${hit.state}`}>{memoryStateLabel(hit.state)}</span>
                      {hit.date ? <time className="memory-v2-time">{formatShortDate(hit.date)}</time> : null}
                    </div>
                    <p className="memory-v2-item-body">{formatMemoryJsonValue(hit.text)}</p>
                    {hit.sourceEventId && expandedSources[hit.sourceEventId] ? (
                      <SourceEventPreview
                        eventId={hit.sourceEventId}
                        event={sourceEvents[hit.sourceEventId]}
                        loading={loadingSourceId === hit.sourceEventId}
                      />
                    ) : null}
                  </div>
                  <div className="memory-v2-item-actions">
                    {hit.sourceEventId ? (
                      <button
                        type="button"
                        className="memory-v2-action-btn"
                        onClick={() => void toggleSourceEvent(hit.sourceEventId!)}
                      >
                        <Database size={11} aria-hidden="true" />
                        <span>{expandedSources[hit.sourceEventId] ? "收起来源" : "来源"}</span>
                      </button>
                    ) : null}
                    {hit.entityType !== "daily_note" ? (
                      <StateActionTriggers
                        target={hit.entityType === "topic" ? "topics" : hit.entityType}
                        id={hit.entityId}
                        label={hit.title}
                        state={hit.state}
                        disabled={mutatingId !== null}
                        onTrigger={openStateAction}
                      />
                    ) : null}
                  </div>
                  {stateAction && stateAction.id === hit.entityId ? (
                    <StateConfirmBar
                      action={stateAction}
                      reason={stateActionReason}
                      error={stateActionError}
                      busy={mutatingId === hit.entityId}
                      onReasonChange={(val) => { setStateActionReason(val); setStateActionError("") }}
                      onCancel={() => setStateAction(null)}
                      onSubmit={submitStateAction}
                    />
                  ) : null}
                </article>
              ))}
            </>
          ) : tab === "focus" ? (
            <WorkingStatePage embedded />
          ) : (
            <>
              {listLoading ? <div className="ai-memory-state">加载中…</div> : null}
              {!listLoading && listError ? <div className="ai-memory-state error" role="alert">{listError}</div> : null}

              {/* Tab 1: Profile */}
              {!listLoading && !listError && tab === "profile" ? (
                profileItems.length === 0 ? (
                  <div className="ai-memory-state">暂无{memoryStateLabel(stateFilter)}画像</div>
                ) : (
                  profileItems.map((item) => {
                    const pinned = isMemoryPinned(item.pinned)
                    const isEditing = editingProfileId === item.id
                    return (
                      <article key={item.id} className={`memory-v2-item${pinned ? " is-pinned" : ""}`} data-memory-id={item.id}>
                        <div className="memory-v2-item-main">
                          <div className="memory-v2-item-head">
                            <span className="memory-v2-icon profile"><BrainCircuit size={13} aria-hidden="true" /></span>
                            <strong className="memory-v2-item-title">{item.key}</strong>
                            {pinned ? <span className="memory-v2-pin-badge">置顶</span> : null}
                            <span className={`ai-memory-badge ${item.state}`}>{memoryStateLabel(item.state)}</span>
                            <span className="memory-v2-meta-chip">{Math.round(item.confidence * 100)}%</span>
                            {item.manual === 1 ? <span className="memory-v2-meta-chip">手动</span> : null}
                            {item.reference_count > 0 ? <span className="memory-v2-meta-chip">引用 {item.reference_count}</span> : null}
                            <time className="memory-v2-time">{formatShortDate(item.updated_at)}</time>
                          </div>

                          {isEditing ? (
                            <div className="memory-v2-inline-edit">
                              <textarea
                                rows={2}
                                value={editProfileValue}
                                aria-label={`编辑画像 ${item.key} 的值`}
                                disabled={mutatingId === item.id}
                                onChange={(event) => setEditProfileValue(event.target.value)}
                              />
                              <div className="memory-v2-inline-edit-row">
                                <input
                                  value={editProfileReason}
                                  placeholder="修正原因（可选）"
                                  aria-label="修正原因"
                                  disabled={mutatingId === item.id}
                                  onChange={(event) => setEditProfileReason(event.target.value)}
                                />
                                <label className="memory-v2-checkbox">
                                  <input
                                    type="checkbox"
                                    checked={editProfilePinned}
                                    disabled={mutatingId === item.id}
                                    onChange={(event) => setEditProfilePinned(event.target.checked)}
                                  />
                                  <span>置顶</span>
                                </label>
                                <button type="button" className="memory-v2-ghost-btn" onClick={() => setEditingProfileId(null)}>取消</button>
                                <button type="button" className="memory-v2-primary-btn" disabled={mutatingId === item.id} onClick={() => void handleSaveProfileEdit(item)}>
                                  {mutatingId === item.id ? "保存中…" : "保存"}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="memory-v2-item-body">{formatMemoryJsonValue(item.value)}</p>
                          )}

                          {item.state !== "active" && item.state_reason ? (
                            <p className="memory-v2-state-reason">原因：{item.state_reason}</p>
                          ) : null}

                          {item.source_event_id && expandedSources[item.source_event_id] ? (
                            <SourceEventPreview
                              eventId={item.source_event_id}
                              event={sourceEvents[item.source_event_id]}
                              loading={loadingSourceId === item.source_event_id}
                            />
                          ) : null}
                        </div>

                        <div className="memory-v2-item-actions">
                          <button
                            type="button"
                            className={`memory-v2-action-btn${pinned ? " active" : ""}`}
                            title={pinned ? "取消置顶" : "置顶画像"}
                            disabled={mutatingId !== null}
                            onClick={() => void handleToggleProfilePin(item)}
                          >
                            {pinned ? <PinOff size={11} aria-hidden="true" /> : <Pin size={11} aria-hidden="true" />}
                            <span>{pinned ? "取消置顶" : "置顶"}</span>
                          </button>
                          <button
                            type="button"
                            className="memory-v2-action-btn"
                            disabled={mutatingId !== null}
                            onClick={() => (isEditing ? setEditingProfileId(null) : startEditProfile(item))}
                          >
                            <Pencil size={11} aria-hidden="true" />
                            <span>编辑</span>
                          </button>
                          <StateActionTriggers
                            target="profile"
                            id={item.id}
                            label={item.key}
                            state={item.state}
                            disabled={mutatingId !== null}
                            onTrigger={openStateAction}
                          />
                          {item.source_event_id ? (
                            <button
                              type="button"
                              className="memory-v2-action-btn"
                              onClick={() => void toggleSourceEvent(item.source_event_id!)}
                            >
                              <Database size={11} aria-hidden="true" />
                              <span>{expandedSources[item.source_event_id] ? "收起" : "来源"}</span>
                            </button>
                          ) : null}
                        </div>

                        {stateAction && stateAction.target === "profile" && stateAction.id === item.id ? (
                          <StateConfirmBar
                            action={stateAction}
                            reason={stateActionReason}
                            error={stateActionError}
                            busy={mutatingId === item.id}
                            onReasonChange={(val) => { setStateActionReason(val); setStateActionError("") }}
                            onCancel={() => setStateAction(null)}
                            onSubmit={submitStateAction}
                          />
                        ) : null}
                      </article>
                    )
                  })
                )
              ) : null}

              {/* Tab 2: Topics */}
              {!listLoading && !listError && tab === "topics" ? (
                topicItems.length === 0 ? (
                  <div className="ai-memory-state">暂无{memoryStateLabel(stateFilter)}主题</div>
                ) : (
                  topicItems.map((item) => {
                    const pinned = isMemoryPinned(item.pinned)
                    const isEditing = editingTopicId === item.id
                    return (
                      <article key={item.id} className={`memory-v2-item${pinned ? " is-pinned" : ""}`} data-memory-id={item.id}>
                        <div className="memory-v2-item-main">
                          <div className="memory-v2-item-head">
                            <span className="memory-v2-icon topic"><Tag size={13} aria-hidden="true" /></span>
                            <strong className="memory-v2-item-title">{item.name}</strong>
                            {pinned ? <span className="memory-v2-pin-badge">置顶</span> : null}
                            <span className={`ai-memory-badge ${item.state}`}>{memoryStateLabel(item.state)}</span>
                            <span className="memory-v2-meta-chip">{item.message_count} 消息</span>
                            {item.reference_count > 0 ? <span className="memory-v2-meta-chip">引用 {item.reference_count}</span> : null}
                            <time className="memory-v2-time">{formatShortDate(item.last_active_at)}</time>
                          </div>

                          {isEditing ? (
                            <div className="memory-v2-inline-edit">
                              <textarea
                                rows={2}
                                value={editTopicSummary}
                                aria-label={`编辑主题 ${item.name} 摘要`}
                                disabled={mutatingId === item.id}
                                onChange={(event) => setEditTopicSummary(event.target.value)}
                              />
                              <div className="memory-v2-inline-edit-row">
                                <input
                                  value={editTopicReason}
                                  placeholder="原因（可选）"
                                  aria-label="编辑原因"
                                  disabled={mutatingId === item.id}
                                  onChange={(event) => setEditTopicReason(event.target.value)}
                                />
                                <label className="memory-v2-checkbox">
                                  <input
                                    type="checkbox"
                                    checked={editTopicPinned}
                                    disabled={mutatingId === item.id}
                                    onChange={(event) => setEditTopicPinned(event.target.checked)}
                                  />
                                  <span>置顶</span>
                                </label>
                                <button type="button" className="memory-v2-ghost-btn" onClick={() => setEditingTopicId(null)}>取消</button>
                                <button type="button" className="memory-v2-primary-btn" disabled={mutatingId === item.id} onClick={() => void handleSaveTopicEdit(item)}>
                                  {mutatingId === item.id ? "保存中…" : "保存"}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="memory-v2-item-body">{item.summary || "暂无摘要"}</p>
                          )}

                          {item.state !== "active" && item.state_reason ? (
                            <p className="memory-v2-state-reason">原因：{item.state_reason}</p>
                          ) : null}

                          {item.source_event_id && expandedSources[item.source_event_id] ? (
                            <SourceEventPreview
                              eventId={item.source_event_id}
                              event={sourceEvents[item.source_event_id]}
                              loading={loadingSourceId === item.source_event_id}
                            />
                          ) : null}
                        </div>

                        <div className="memory-v2-item-actions">
                          <button
                            type="button"
                            className={`memory-v2-action-btn${pinned ? " active" : ""}`}
                            disabled={mutatingId !== null}
                            onClick={() => void handleToggleTopicPin(item)}
                          >
                            {pinned ? <PinOff size={11} aria-hidden="true" /> : <Pin size={11} aria-hidden="true" />}
                            <span>{pinned ? "取消置顶" : "置顶"}</span>
                          </button>
                          <button
                            type="button"
                            className="memory-v2-action-btn"
                            disabled={mutatingId !== null}
                            onClick={() => (isEditing ? setEditingTopicId(null) : startEditTopic(item))}
                          >
                            <Pencil size={11} aria-hidden="true" />
                            <span>编辑</span>
                          </button>
                          <StateActionTriggers
                            target="topics"
                            id={item.id}
                            label={item.name}
                            state={item.state}
                            disabled={mutatingId !== null}
                            onTrigger={openStateAction}
                          />
                          {item.source_event_id ? (
                            <button
                              type="button"
                              className="memory-v2-action-btn"
                              onClick={() => void toggleSourceEvent(item.source_event_id!)}
                            >
                              <Database size={11} aria-hidden="true" />
                              <span>{expandedSources[item.source_event_id] ? "收起" : "来源"}</span>
                            </button>
                          ) : null}
                        </div>

                        {stateAction && stateAction.target === "topics" && stateAction.id === item.id ? (
                          <StateConfirmBar
                            action={stateAction}
                            reason={stateActionReason}
                            error={stateActionError}
                            busy={mutatingId === item.id}
                            onReasonChange={(val) => { setStateActionReason(val); setStateActionError("") }}
                            onCancel={() => setStateAction(null)}
                            onSubmit={submitStateAction}
                          />
                        ) : null}
                      </article>
                    )
                  })
                )
              ) : null}

              {/* Tab 3: Timeline */}
              {!listLoading && !listError && tab === "timeline" ? (
                timelineItems.length === 0 ? (
                  <div className="ai-memory-state">暂无{memoryStateLabel(stateFilter)}时间线</div>
                ) : (
                  timelineItems.map((item) => {
                    const pinned = isMemoryPinned(item.pinned)
                    const isEditing = editingTimelineId === item.id
                    return (
                      <article key={item.id} className={`memory-v2-item${pinned ? " is-pinned" : ""}`} data-memory-id={item.id}>
                        <div className="memory-v2-item-main">
                          <div className="memory-v2-item-head">
                            <span className="memory-v2-icon timeline"><History size={13} aria-hidden="true" /></span>
                            <strong className="memory-v2-item-title">{memoryTimelineTypeLabel(item.type)}</strong>
                            {pinned ? <span className="memory-v2-pin-badge">置顶</span> : null}
                            <span className={`ai-memory-badge ${item.state}`}>{memoryStateLabel(item.state)}</span>
                            {item.reference_count > 0 ? <span className="memory-v2-meta-chip">引用 {item.reference_count}</span> : null}
                            <time className="memory-v2-time">{item.date || formatShortDate(item.created_at)}</time>
                          </div>

                          {isEditing ? (
                            <div className="memory-v2-inline-edit">
                              <div className="memory-v2-inline-edit-row">
                                <input
                                  type="date"
                                  value={editTimelineDate}
                                  aria-label={`编辑时间线 ${item.id} 日期`}
                                  disabled={mutatingId === item.id}
                                  onChange={(event) => setEditTimelineDate(event.target.value)}
                                />
                                <select
                                  value={editTimelineType}
                                  aria-label={`编辑时间线 ${item.id} 类型`}
                                  disabled={mutatingId === item.id}
                                  onChange={(event) => setEditTimelineType(event.target.value as MemoryTimelineType)}
                                >
                                  <option value="insight">洞察</option>
                                  <option value="shift">转变</option>
                                  <option value="milestone">里程碑</option>
                                </select>
                              </div>
                              <textarea
                                rows={2}
                                value={editTimelineSummary}
                                aria-label={`编辑时间线 ${item.id} 摘要`}
                                maxLength={4000}
                                disabled={mutatingId === item.id}
                                onChange={(event) => setEditTimelineSummary(event.target.value)}
                              />
                              <div className="memory-v2-inline-edit-row">
                                <input
                                  value={editTimelineReason}
                                  placeholder="编辑原因（可选）"
                                  aria-label="编辑原因"
                                  disabled={mutatingId === item.id}
                                  onChange={(event) => setEditTimelineReason(event.target.value)}
                                />
                                <label className="memory-v2-checkbox">
                                  <input
                                    type="checkbox"
                                    checked={editTimelinePinned}
                                    disabled={mutatingId === item.id}
                                    onChange={(event) => setEditTimelinePinned(event.target.checked)}
                                  />
                                  <span>置顶</span>
                                </label>
                                <button type="button" className="memory-v2-ghost-btn" onClick={() => setEditingTimelineId(null)}>取消</button>
                                <button
                                  type="button"
                                  className="memory-v2-primary-btn"
                                  disabled={mutatingId === item.id}
                                  onClick={() => void handleSaveTimelineEdit(item)}
                                >
                                  {mutatingId === item.id ? "保存中…" : "保存"}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="memory-v2-item-body">{item.summary}</p>
                          )}

                          {item.state !== "active" && item.state_reason ? (
                            <p className="memory-v2-state-reason">原因：{item.state_reason}</p>
                          ) : null}
                          {item.source_event_id && expandedSources[item.source_event_id] ? (
                            <SourceEventPreview
                              eventId={item.source_event_id}
                              event={sourceEvents[item.source_event_id]}
                              loading={loadingSourceId === item.source_event_id}
                            />
                          ) : null}
                        </div>

                        <div className="memory-v2-item-actions">
                          <button
                            type="button"
                            className={`memory-v2-action-btn${pinned ? " active" : ""}`}
                            disabled={mutatingId !== null}
                            onClick={() => void handleToggleTimelinePin(item)}
                          >
                            {pinned ? <PinOff size={11} aria-hidden="true" /> : <Pin size={11} aria-hidden="true" />}
                            <span>{pinned ? "取消置顶" : "置顶"}</span>
                          </button>
                          <button
                            type="button"
                            className="memory-v2-action-btn"
                            disabled={mutatingId !== null}
                            onClick={() => (isEditing ? setEditingTimelineId(null) : startEditTimeline(item))}
                          >
                            <Pencil size={11} aria-hidden="true" />
                            <span>编辑</span>
                          </button>
                          <StateActionTriggers
                            target="timeline"
                            id={item.id}
                            label={`${memoryTimelineTypeLabel(item.type)} ${item.date}`}
                            state={item.state}
                            disabled={mutatingId !== null}
                            onTrigger={openStateAction}
                          />
                          {item.source_event_id ? (
                            <button
                              type="button"
                              className="memory-v2-action-btn"
                              onClick={() => void toggleSourceEvent(item.source_event_id!)}
                            >
                              <Database size={11} aria-hidden="true" />
                              <span>{expandedSources[item.source_event_id] ? "收起" : "来源"}</span>
                            </button>
                          ) : null}
                        </div>

                        {stateAction && stateAction.target === "timeline" && stateAction.id === item.id ? (
                          <StateConfirmBar
                            action={stateAction}
                            reason={stateActionReason}
                            error={stateActionError}
                            busy={mutatingId === item.id}
                            onReasonChange={(val) => { setStateActionReason(val); setStateActionError("") }}
                            onCancel={() => setStateAction(null)}
                            onSubmit={submitStateAction}
                          />
                        ) : null}
                      </article>
                    )
                  })
                )
              ) : null}

              {/* Tab 4: Pending Proposals */}
              {!listLoading && !listError && tab === "proposals" ? (
                proposalItems.length === 0 ? (
                  <div className="ai-memory-state">暂无待审核提案</div>
                ) : (
                  proposalItems.map((item) => {
                    const draft = getProposalDraft(item)
                    const isBusy = mutatingId !== null
                    const isCurrent = mutatingId === item.id
                    const isModified = draft.key.trim() !== item.proposal_key
                      || draft.valueText.trim() !== formatMemoryValueForEdit(item.proposed_value).trim()
                    const err = proposalErrors[item.id] ?? ""
                    return (
                      <article key={item.id} className="memory-v2-proposal-card" data-proposal-id={item.id}>
                        <div className="memory-v2-item-head">
                          <span className="memory-v2-icon proposal"><ClipboardCheck size={13} aria-hidden="true" /></span>
                          <strong className="memory-v2-item-title">{item.proposal_key}</strong>
                          <span className="ai-memory-badge pending">待审核</span>
                          <span className="memory-v2-meta-chip">{Math.round(item.confidence * 100)}%</span>
                          {isModified ? <span className="memory-v2-pin-badge">已修订</span> : null}
                          <time className="memory-v2-time">{formatShortDate(item.created_at)}</time>
                        </div>

                        {item.conflict_reason || item.previous_value ? (
                          <div className="memory-v2-conflict-note">
                            {item.conflict_reason ? <span>冲突：{item.conflict_reason}</span> : null}
                            {item.previous_value ? <span>原值：{formatMemoryJsonValue(item.previous_value)}</span> : null}
                          </div>
                        ) : null}

                        <div className="memory-v2-proposal-edit-grid">
                          <label>
                            <span>键名</span>
                            <input
                              value={draft.key}
                              aria-label={`提案 ${item.id} 画像键名`}
                              disabled={isBusy}
                              onChange={(event) => updateProposalDraft(item, { key: event.target.value })}
                            />
                          </label>
                          <label>
                            <span>拟写入值</span>
                            <input
                              value={draft.valueText}
                              aria-label={`提案 ${item.id} 拟写入值`}
                              disabled={isBusy}
                              onChange={(event) => updateProposalDraft(item, { valueText: event.target.value })}
                            />
                          </label>
                        </div>

                        {item.source_text?.trim() ? (
                          <p className="memory-v2-proposal-source">来源：{item.source_text.trim()}</p>
                        ) : null}

                        <div className="memory-v2-proposal-review-row">
                          <div className="memory-v2-quick-pills" role="group" aria-label="快捷原因">
                            {QUICK_PROPOSAL_REASONS.map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                className={`memory-v2-quick-pill${draft.reason === preset ? " active" : ""}`}
                                disabled={isBusy}
                                onClick={() => updateProposalDraft(item, { reason: draft.reason === preset ? "" : preset })}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                          <input
                            className="memory-v2-reason-input"
                            value={draft.reason}
                            placeholder="审核原因（可选）"
                            aria-label={`提案 ${item.proposal_key} 审核原因`}
                            disabled={isBusy}
                            onChange={(event) => updateProposalDraft(item, { reason: event.target.value })}
                          />
                          <div className="memory-v2-inline-btns">
                            <button
                              type="button"
                              className="memory-v2-primary-btn"
                              disabled={isBusy}
                              onClick={() => void handleReviewProposal(item, "accept")}
                            >
                              <Check size={12} aria-hidden="true" />
                              <span>{isCurrent ? "提交中…" : "接受"}</span>
                            </button>
                            <button
                              type="button"
                              className="memory-v2-danger-btn"
                              disabled={isBusy}
                              onClick={() => void handleReviewProposal(item, "reject")}
                            >
                              <X size={12} aria-hidden="true" />
                              <span>拒绝</span>
                            </button>
                          </div>
                        </div>

                        {err ? <p className="memory-v2-inline-error" role="alert">{err}</p> : null}
                      </article>
                    )
                  })
                )
              ) : null}

              {/* Tab 5: Reviewed History */}
              {!listLoading && !listError && tab === "history" ? (
                historyItems.length === 0 ? (
                  <div className="ai-memory-state">暂无{memoryProposalStatusLabel(historyStatus)}记录</div>
                ) : (
                  historyItems.map((item) => (
                    <article key={item.id} className="memory-v2-item" data-proposal-id={item.id}>
                      <div className="memory-v2-item-main">
                        <div className="memory-v2-item-head">
                          <span className="memory-v2-icon proposal"><Sparkles size={13} aria-hidden="true" /></span>
                          <strong className="memory-v2-item-title">{item.proposal_key}</strong>
                          <span className={`ai-memory-badge ${item.status === "accepted" ? "active" : "suppressed"}`}>
                            {memoryProposalStatusLabel(item.status)}
                          </span>
                          <span className="memory-v2-meta-chip">{Math.round(item.confidence * 100)}%</span>
                          <time className="memory-v2-time">{formatShortDate(item.reviewed_at || item.created_at)}</time>
                        </div>
                        <p className="memory-v2-item-body">{formatMemoryJsonValue(item.proposed_value)}</p>
                        {item.review_reason ? (
                          <p className="memory-v2-state-reason">审核说明：{item.review_reason}</p>
                        ) : null}
                        {item.source_text?.trim() ? (
                          <p className="memory-v2-proposal-source">来源：{item.source_text.trim()}</p>
                        ) : null}
                      </div>
                    </article>
                  ))
                )
              ) : null}
            </>
          )}
        </div>

        {currentPaging && currentPaging.total > 0 ? (
          <footer className="memory-v2-pagination" aria-label="分页控制">
            <span>
              第 {currentPage} / {totalPages} 页 · 共 {currentPaging.total} 条
            </span>
            <div className="memory-v2-inline-btns">
              <button
                type="button"
                className="memory-v2-ghost-btn"
                disabled={currentPaging.offset <= 0 || activeBusy}
                onClick={() => currentPaging.setOffset(Math.max(0, currentPaging.offset - currentPaging.limit))}
              >
                <ChevronLeft size={12} aria-hidden="true" />
                <span>上一页</span>
              </button>
              <button
                type="button"
                className="memory-v2-ghost-btn"
                disabled={currentPaging.offset + currentPaging.limit >= currentPaging.total || activeBusy}
                onClick={() => currentPaging.setOffset(currentPaging.offset + currentPaging.limit)}
              >
                <span>下一页</span>
                <ChevronRight size={12} aria-hidden="true" />
              </button>
            </div>
          </footer>
        ) : null}
      </section>
    </div>
  )
}

function StateActionTriggers({
  target,
  id,
  label,
  state,
  disabled,
  onTrigger,
}: {
  target: MemoryGovernanceTarget
  id: string
  label: string
  state: MemoryProjectionState
  disabled: boolean
  onTrigger: (target: MemoryGovernanceTarget, id: string, label: string, nextState: MemoryProjectionState) => void
}) {
  return (
    <>
      {state !== "archived" ? (
        <button
          type="button"
          className="memory-v2-action-btn"
          disabled={disabled}
          onClick={() => onTrigger(target, id, label, "archived")}
        >
          <Archive size={11} aria-hidden="true" />
          <span>归档</span>
        </button>
      ) : null}
      {state !== "suppressed" ? (
        <button
          type="button"
          className="memory-v2-action-btn warn"
          disabled={disabled}
          onClick={() => onTrigger(target, id, label, "suppressed")}
        >
          <EyeOff size={11} aria-hidden="true" />
          <span>抑制</span>
        </button>
      ) : null}
      {state !== "active" ? (
        <button
          type="button"
          className="memory-v2-action-btn good"
          disabled={disabled}
          onClick={() => onTrigger(target, id, label, "active")}
        >
          <RotateCcw size={11} aria-hidden="true" />
          <span>恢复</span>
        </button>
      ) : null}
    </>
  )
}

function StateConfirmBar({
  action,
  reason,
  error,
  busy,
  onReasonChange,
  onCancel,
  onSubmit,
}: {
  action: PendingStateAction
  reason: string
  error: string
  busy: boolean
  onReasonChange: (value: string) => void
  onCancel: () => void
  onSubmit: (event: FormEvent) => Promise<void>
}) {
  const presets = QUICK_STATE_REASONS[action.nextState]
  return (
    <form className="memory-v2-state-confirm" onSubmit={(event) => void onSubmit(event)}>
      <span className="memory-v2-state-confirm-label">
        设为{memoryStateLabel(action.nextState)}：
      </span>
      <div className="memory-v2-quick-pills">
        {presets.map((preset) => (
          <button
            key={preset}
            type="button"
            className={`memory-v2-quick-pill${reason === preset ? " active" : ""}`}
            disabled={busy}
            onClick={() => onReasonChange(preset)}
          >
            {preset}
          </button>
        ))}
      </div>
      <input
        className="memory-v2-reason-input"
        value={reason}
        placeholder="填写变更原因"
        aria-label="状态变更原因"
        disabled={busy}
        onChange={(event) => onReasonChange(event.target.value)}
      />
      <div className="memory-v2-inline-btns">
        <button type="button" className="memory-v2-ghost-btn" disabled={busy} onClick={onCancel}>取消</button>
        <button type="submit" className="memory-v2-primary-btn" disabled={busy || !reason.trim()}>
          {busy ? "提交中…" : "确认"}
        </button>
      </div>
      {error ? <span className="memory-v2-inline-error" role="alert">{error}</span> : null}
    </form>
  )
}

function SourceEventPreview({
  eventId,
  event,
  loading,
}: {
  eventId: string
  event: MemoryEventSource | null | undefined
  loading: boolean
}) {
  return (
    <div className="memory-v2-source-preview">
      {loading ? (
        <span>正在读取来源事件…</span>
      ) : event ? (
        <>
          <span>{event.source} / {event.type} · {formatShortDate(event.timestamp)}</span>
          <p>{event.preview || "该事件暂无可展示的安全摘要。"}</p>
        </>
      ) : (
        <span>来源事件（{eventId}）暂不可读取。</span>
      )}
    </div>
  )
}

function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, setTab: (tab: MemoryTab) => void) {
  if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return
  const buttons = Array.from(
    event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
  )
  const currentIndex = buttons.indexOf(event.currentTarget)
  if (currentIndex < 0 || buttons.length === 0) return
  const nextIndex = event.key === "Home"
    ? 0
    : event.key === "End"
      ? buttons.length - 1
      : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length
  const nextButton = buttons[nextIndex]
  const nextTab = nextButton.dataset.memoryTab as MemoryTab | undefined
  if (!nextTab) return
  event.preventDefault()
  setTab(nextTab)
  nextButton.focus()
}

function formatShortDate(value: string): string {
  if (!value) return ""
  const normalized = value.includes("T") || value.endsWith("Z")
    ? value
    : value.includes(" ")
      ? `${value.replace(" ", "T")}Z`
      : value
  const date = new Date(normalized)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" })
}
