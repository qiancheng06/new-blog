"use client"

import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowDown, ArrowLeftRight, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, ExternalLink, GripVertical, Maximize2, Minimize2, PanelRightClose, PanelRightOpen, Plus, RefreshCw, RotateCcw, Trash2 } from "lucide-react"
import { getCalendarRange, type CalendarApiEvent } from "@/features/calendar/calendarApi"
import { DailySummaryPanel } from "@/features/daily-summary/DailySummaryPanel"
import { HOTKEY_FOCUS_TODO_EVENT } from "@/features/hotkeys/hotkeys"
import { LifeQuickAdd, LifeVideos, useLifeDay } from "@/features/life/LifeTodos"
import { deferLifeTodo, lifeDueDate } from "@/features/life/lifeTodoApi"
import { WeatherCard } from "@/features/life/weather"
import { useDesktopSession } from "./DesktopPairingGate"
import lifeStyles from "@/features/life/life.module.css"
import {
  fetchOrcaSnapshot,
  shouldRenderHomeOrcaSection,
  type OrcaSnapshotResponse,
} from "@/features/orca/orcaSnapshotApi"
import { TodayOrcaFollowUpSection } from "@/features/orca/TodayOrcaFollowUpSection"
import {
  carryStudyBlock,
  extractStudyCarryoverErrorMessage,
  fetchMaimemoProgress,
  fetchStudyOverview,
  formatStudyBlockTimeRange,
  formatVocabPlanModeBadge,
  partitionSubjectsByActivation,
  patchStudyBlock,
  resolveEffectiveStudyDate,
  resolveMaimemoDisplay,
  STUDY_DATA_CHANGED_EVENT,
  studyOutlineStepLabel,
  summarizeStudyBlocksDuration,
  type MaimemoProgressResponse,
  type StudyBlock,
  type StudyCarryoverAction,
  type StudyCarryoverBlock,
  type StudyOverviewResponse,
} from "@/features/study/studyApi"
import {
  moveTodayCard,
  RIGHT_RAIL_WIDTH_MAX,
  RIGHT_RAIL_WIDTH_MIN,
  TODAY_CARD_HEIGHT_LIMITS,
  TODAY_SPLIT_PERCENT_MAX,
  TODAY_SPLIT_PERCENT_MIN,
  type TodayCardId,
  type WorkspaceTodayCardKey,
} from "./appearance"
import { useWorkspaceShellControls } from "./ApplicationFrame"
import { findEditableTarget, writeClipboardText } from "./clipboardUtils"
import { PaneResizeHandle } from "./PaneResizeHandle"
import {
  compareCalendarApiEvents,
  getCalendarEventLocalDateKeys,
  isCalendarEventOnLocalDate,
  isCalendarEventUpcoming,
  shiftLocalDateKey,
  toLocalDateKey,
} from "./dateUtils"
import {
  buildTodoStatusReason,
  changeRuntimeTodoStatus,
  createRuntimeTodo,
  RUNTIME_WORK_CHANGED_EVENT,
  runtimeApiErrorMessage,
  type RuntimeTodo,
} from "./runtimeWorkApi"
import { HomeLayoutSwapIcon, TodayAgentCanvas } from "./TodayAgentCanvas"
import { TodayFocus } from "./TodayFocus"
import { TodayFollowUpCard } from "./TodayFollowUpCard"
import { useLocalNow } from "./useLocalNow"
import {
  computeVerticalDropTarget,
  usePointerReorder,
  type PointerContainerRect,
  type PointerDropTarget,
  type PointerReorderTargetRect,
} from "./usePointerReorder"
import { useWorkspaceContextMenu } from "./WorkspaceContextMenu"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

const TODAY_CARD_FULL_PAGE_LINKS: Record<TodayCardId, { href: string; label: string }> = {
  todos: { href: "/plan?tab=actions", label: "打开计划与待办" },
  study: { href: "/study", label: "打开 28 考研" },
  followup: { href: "/plan?tab=waiting", label: "打开等待队列" },
  calendar: { href: "/calendar", label: "打开完整日历" },
  summary: { href: "/ai/review", label: "打开复盘与记忆" },
}

const TODAY_CARD_LABELS: Record<TodayCardId, string> = {
  todos: "今日待办",
  study: "28 考研",
  followup: "待跟进",
  calendar: "日程",
  summary: "每日总结",
}

/** Plan B Today home workspace: dual-mode layout (default Today-center + Agent rail, toggleable to Agent-center + Today rail). */
export function WorkspaceOverview() {
  const router = useRouter()
  const { openContextMenu } = useWorkspaceContextMenu()
  const {
    runtimeTodos,
    runtimeLoading,
    runtimeErrors,
    refreshRuntime,
  } = useWorkspaceSnapshot()
  const {
    todayRailOpen,
    toggleTodayRail,
    homeLayout,
    toggleHomeLayout,
    effectiveRightWidth,
    previewRightWidth,
    commitRightWidth,
    resetRightWidth,
    restoreShellCssVars,
    setIsResizing,
    todayCenterSplitPercent,
    commitTodayCenterSplitPercent,
    resetTodayCenterSplitPercent,
    todayCardHeights,
    commitTodayCardHeight,
    todayColumnCards,
    commitTodayColumnCards,
    collapsedTodayCards,
    toggleTodayCardCollapsed,
  } = useWorkspaceShellControls()
  const now = useLocalNow(() => {
    void refreshRuntime()
  })

  const centerGridRef = useRef<HTMLDivElement>(null)
  const leftColRef = useRef<HTMLDivElement>(null)
  const rightColRef = useRef<HTMLDivElement>(null)
  const todosCardRef = useRef<HTMLElement>(null)
  const studyCardRef = useRef<HTMLElement>(null)
  const calendarCardRef = useRef<HTMLElement>(null)
  const quickAddInputRef = useRef<HTMLInputElement>(null)
  const dragStartRightRef = useRef<number>(effectiveRightWidth)
  const liveRightWidthRef = useRef<number>(effectiveRightWidth)
  const liveSplitPercentRef = useRef<number>(todayCenterSplitPercent)
  const dragStartCardHeightRef = useRef<number>(120)
  const liveCardHeightRef = useRef<number>(120)

  const [newTitle, setNewTitle] = useState("")
  const [creating, setCreating] = useState(false)
  const [busyTodoId, setBusyTodoId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState("")
  const [feedbackError, setFeedbackError] = useState("")
  const [refreshTick, setRefreshTick] = useState(0)
  const [orcaSnapshot, setOrcaSnapshot] = useState<OrcaSnapshotResponse | null>(null)

  const cardDrag = usePointerReorder<
    { cardId: TodayCardId; label: string },
    PointerDropTarget<"left" | "right">
  >({
    resolveTarget: (clientX, clientY, payload) => {
      const grid = centerGridRef.current
      if (!grid) return { target: null }
      const containers: PointerContainerRect<"left" | "right">[] = []
      if (leftColRef.current) {
        containers.push({ containerId: "left", rect: leftColRef.current.getBoundingClientRect() })
      }
      if (rightColRef.current) {
        containers.push({ containerId: "right", rect: rightColRef.current.getBoundingClientRect() })
      }
      const items: PointerReorderTargetRect<"left" | "right">[] = []
      const cardNodes = Array.from(grid.querySelectorAll<HTMLElement>("[data-today-card]"))
      for (const node of cardNodes) {
        const id = node.dataset.todayCard
        const col = node.dataset.todayCol
        if (!id || (col !== "left" && col !== "right")) continue
        items.push({ id, containerId: col, rect: node.getBoundingClientRect() })
      }
      return {
        target: computeVerticalDropTarget({
          clientX,
          clientY,
          sourceId: payload.cardId,
          items,
          containers,
          matchContainerAxis: true,
        }),
      }
    },
    onCommit: (payload, target) => {
      const next = moveTodayCard(todayColumnCards, payload.cardId, target.containerId, target.insertIndex)
      commitTodayColumnCards(next)
    },
  })

  const collapsedSet = useMemo(() => new Set<TodayCardId>(collapsedTodayCards), [collapsedTodayCards])
  const todosCollapsed = collapsedSet.has("todos")
  const studyCollapsed = collapsedSet.has("study")
  const followUpCollapsed = collapsedSet.has("followup")
  const calendarCollapsed = collapsedSet.has("calendar")
  const summaryCollapsed = collapsedSet.has("summary")

  useEffect(() => {
    let active = true
    void fetchOrcaSnapshot().then((next) => {
      if (active) setOrcaSnapshot(next)
    })
    return () => {
      active = false
    }
  }, [refreshTick])

  useEffect(() => {
    const onFocusTodo = () => {
      quickAddInputRef.current?.focus()
    }
    window.addEventListener(HOTKEY_FOCUS_TODO_EVENT, onFocusTodo)
    return () => window.removeEventListener(HOTKEY_FOCUS_TODO_EVENT, onFocusTodo)
  }, [])

  const showOrcaFollowUp = shouldRenderHomeOrcaSection(orcaSnapshot)
  const orcaOpenCount = showOrcaFollowUp && orcaSnapshot?.snapshot
    ? orcaSnapshot.snapshot.items.length
    : 0

  const todayKey = now ? toLocalDateKey(now) : ""
  const studyDay = useLifeDay()
  const lifeAdd = studyDay && <><LifeVideos /><LifeQuickAdd today={studyDay} onSaved={message => {
    setFeedbackError("")
    setFeedback(message)
  }} /></>

  const { open, waiting } = useMemo(() => {
    const openItems = runtimeTodos
      .filter((todo) => todo.status === "open" &&
        (!studyDay || !todo.life_kind || !todo.due_date || todo.due_date <= lifeDueDate(todo, studyDay)))
      .sort((a, b) => (a.due_date || "9999-99-99").localeCompare(b.due_date || "9999-99-99"))
    const waitingItems = runtimeTodos.filter((todo) => todo.status === "waiting")
    return {
      open: openItems,
      waiting: waitingItems,
    }
  }, [runtimeTodos, studyDay])

  const runtimeErrorBanner = runtimeErrors.projects && runtimeErrors.todos
    ? "Persona API 未连接，暂无法读取待办。"
    : runtimeErrors.todos || runtimeErrors.projects || ""

  async function handleQuickAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = newTitle.trim()
    if (!trimmed || creating) return
    setCreating(true)
    setFeedback("")
    setFeedbackError("")
    try {
      await createRuntimeTodo({ title: trimmed })
      setNewTitle("")
      setFeedback("已添加待办")
    } catch (cause) {
      setFeedbackError(runtimeApiErrorMessage(cause, "创建失败，请确认 Persona API 在线。"))
    } finally {
      setCreating(false)
    }
  }

  async function handleCompleteTodo(todo: RuntimeTodo) {
    if (busyTodoId) return
    setBusyTodoId(todo.id)
    setFeedback("")
    setFeedbackError("")
    try {
      await changeRuntimeTodoStatus({
        id: todo.id,
        status: "done",
        reason: buildTodoStatusReason(todo.title, "done"),
      })
      setFeedback(`已完成「${todo.title.slice(0, 18)}${todo.title.length > 18 ? "…" : ""}」`)
    } catch (cause) {
      setFeedbackError(runtimeApiErrorMessage(cause, "更新失败，请刷新重试。"))
    } finally {
      setBusyTodoId(null)
    }
  }

  async function handleDefer(todo: RuntimeTodo) {
    if (!studyDay || busyTodoId) return
    setBusyTodoId(todo.id)
    setFeedback("")
    setFeedbackError("")
    try {
      const next = await deferLifeTodo(todo, shiftLocalDateKey(lifeDueDate(todo, studyDay), 1))
      setFeedback(`${next.title} · 已顺延至 ${next.due_date}`)
    } catch {
      setFeedbackError("未能确认顺延，正在刷新待办。若仍未改期，请重试。")
      await refreshRuntime()
    } finally { setBusyTodoId(null) }
  }

  async function handleCancelTodo(todo: RuntimeTodo) {
    if (busyTodoId) return
    setBusyTodoId(todo.id)
    setFeedback("")
    setFeedbackError("")
    try {
      await changeRuntimeTodoStatus({
        id: todo.id,
        status: "cancelled",
        reason: buildTodoStatusReason(todo.title, "cancelled"),
      })
      setFeedback(`已取消「${todo.title.slice(0, 18)}${todo.title.length > 18 ? "…" : ""}」`)
    } catch (cause) {
      setFeedbackError(runtimeApiErrorMessage(cause, "取消失败，请刷新重试。"))
    } finally {
      setBusyTodoId(null)
    }
  }

  function handleTodayTodoContextMenu(event: ReactMouseEvent<HTMLElement>, todo: RuntimeTodo) {
    openContextMenu(
      event,
      [
        {
          id: "home-todo-complete",
          label: "标记完成",
          icon: <Check size={12.5} />,
          disabled: busyTodoId === todo.id,
          onSelect: () => void handleCompleteTodo(todo),
        },
        {
          id: "home-todo-copy",
          label: "复制内容",
          icon: <Copy size={12.5} />,
          onSelect: () => writeClipboardText(todo.title),
        },
        { type: "separator", id: "home-todo-sep-1" },
        {
          id: "home-todo-cancel",
          label: "取消待办",
          icon: <Trash2 size={12.5} />,
          danger: true,
          disabled: busyTodoId === todo.id,
          onSelect: () => void handleCancelTodo(todo),
        },
      ],
      { label: `待办操作：${todo.title}` },
    )
  }

  function handleTodayCardContextMenu(
    event: ReactMouseEvent<HTMLElement>,
    cardId: TodayCardId,
    col: "left" | "right",
    index: number,
    colLength: number,
  ) {
    // Let editable fields (e.g. DailySummaryPanel textarea) use the global edit context menu
    if (findEditableTarget(event.target)) return
    const selectedText = window.getSelection()?.toString() ?? ""
    const isCollapsed = collapsedSet.has(cardId)
    const targetCol = col === "left" ? "right" : "left"
    const resizableKey: WorkspaceTodayCardKey | null =
      cardId === "todos" || cardId === "study" || cardId === "calendar" ? cardId : null
    const hasCustomHeight = resizableKey ? Boolean(todayCardHeights[resizableKey]) : false
    const fullLink = TODAY_CARD_FULL_PAGE_LINKS[cardId]

    openContextMenu(
      event,
      [
        ...(selectedText.trim().length > 0
          ? [
              {
                id: "card-copy-selection",
                label: "复制选中文本",
                shortcut: "Ctrl+C",
                icon: <Copy size={12.5} />,
                onSelect: () => writeClipboardText(selectedText),
              },
              { type: "separator" as const, id: "card-sep-0" },
            ]
          : []),
        {
          id: "card-toggle-collapse",
          label: isCollapsed ? "展开卡片" : "折叠卡片",
          icon: isCollapsed ? <Maximize2 size={12.5} /> : <Minimize2 size={12.5} />,
          onSelect: () => toggleTodayCardCollapsed(cardId),
        },
        { type: "separator", id: "card-sep-1" },
        {
          id: "card-move-up",
          label: "上移",
          icon: <ArrowUp size={12.5} />,
          disabled: index <= 0,
          onSelect: () => {
            if (index > 0) {
              commitTodayColumnCards(moveTodayCard(todayColumnCards, cardId, col, index - 1))
            }
          },
        },
        {
          id: "card-move-down",
          label: "下移",
          icon: <ArrowDown size={12.5} />,
          disabled: index >= colLength - 1,
          onSelect: () => {
            if (index < colLength - 1) {
              commitTodayColumnCards(moveTodayCard(todayColumnCards, cardId, col, index + 1))
            }
          },
        },
        {
          id: "card-move-col",
          label: targetCol === "right" ? "移至右列" : "移至左列",
          icon: <ArrowLeftRight size={12.5} />,
          onSelect: () => commitTodayColumnCards(moveTodayCard(todayColumnCards, cardId, targetCol)),
        },
        ...(resizableKey
          ? [
              {
                id: "card-reset-height",
                label: "重置高度",
                icon: <RotateCcw size={12.5} />,
                disabled: !hasCustomHeight,
                onSelect: () => {
                  const refMap: Record<WorkspaceTodayCardKey, RefObject<HTMLElement | null>> = {
                    todos: todosCardRef,
                    study: studyCardRef,
                    calendar: calendarCardRef,
                  }
                  resetCardHeight(resizableKey, refMap[resizableKey])
                },
              },
            ]
          : []),
        { type: "separator", id: "card-sep-2" },
        {
          id: "card-open-page",
          label: fullLink.label,
          icon: <ExternalLink size={12.5} />,
          onSelect: () => router.push(fullLink.href),
        },
      ],
      { label: `卡片操作：${TODAY_CARD_LABELS[cardId]}` },
    )
  }

  function handleRefreshAll() {
    void refreshRuntime()
    setRefreshTick((current) => current + 1)
  }

  const dateLabel = now
    ? now.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "short" })
    : "今天"

  const isTodayCenter = homeLayout === "today-center"
  const todoDensity: "empty" | "sparse" | "normal" = open.length === 0
    ? "empty"
    : open.length <= 3
      ? "sparse"
      : "normal"

  function beginCardResize(
    cardKey: WorkspaceTodayCardKey,
    cardRef: RefObject<HTMLElement | null>,
    fallbackHeight: number,
  ) {
    const measured = Math.round(cardRef.current?.getBoundingClientRect().height ?? fallbackHeight)
    const { min, max } = TODAY_CARD_HEIGHT_LIMITS[cardKey]
    const initial = Math.min(max, Math.max(min, measured))
    dragStartCardHeightRef.current = initial
    liveCardHeightRef.current = initial
    setIsResizing(true)
  }

  function moveCardResize(
    cardKey: WorkspaceTodayCardKey,
    cardRef: RefObject<HTMLElement | null>,
    _colRef: RefObject<HTMLDivElement | null>,
    _reserveBelowPx: number,
    clientY: number,
    startY: number,
  ) {
    const card = cardRef.current
    if (!card) return
    const { min, max } = TODAY_CARD_HEIGHT_LIMITS[cardKey]
    const nextHeight = Math.round(Math.min(max, Math.max(min, dragStartCardHeightRef.current + (clientY - startY))))
    liveCardHeightRef.current = nextHeight
    card.classList.add("has-custom-height")
    card.style.setProperty("--card-custom-height", `${nextHeight}px`)
  }

  function endCardResize(
    cardKey: WorkspaceTodayCardKey,
    cardRef: RefObject<HTMLElement | null>,
    committed: boolean,
  ) {
    setIsResizing(false)
    if (committed) {
      commitTodayCardHeight(cardKey, liveCardHeightRef.current)
      return
    }
    const card = cardRef.current
    if (!card) return
    const persisted = todayCardHeights[cardKey]
    if (persisted) {
      card.classList.add("has-custom-height")
      card.style.setProperty("--card-custom-height", `${persisted}px`)
    } else {
      card.classList.remove("has-custom-height")
      card.style.removeProperty("--card-custom-height")
    }
  }

  function stepCardHeight(
    cardKey: WorkspaceTodayCardKey,
    cardRef: RefObject<HTMLElement | null>,
    fallbackHeight: number,
    delta: number,
  ) {
    const current = todayCardHeights[cardKey] ?? Math.round(cardRef.current?.getBoundingClientRect().height ?? fallbackHeight)
    commitTodayCardHeight(cardKey, current + delta)
  }

  function resetCardHeight(
    cardKey: WorkspaceTodayCardKey,
    cardRef: RefObject<HTMLElement | null>,
  ) {
    const card = cardRef.current
    if (card) {
      card.classList.remove("has-custom-height")
      card.style.removeProperty("--card-custom-height")
    }
    commitTodayCardHeight(cardKey, null)
  }

  const renderHomeRightResizeHandle = () => (
    <PaneResizeHandle
      orientation="vertical"
      label={isTodayCenter ? "调整右侧 Agent 栏宽度" : "调整右侧今日上下文栏宽度"}
      value={effectiveRightWidth}
      min={RIGHT_RAIL_WIDTH_MIN}
      max={RIGHT_RAIL_WIDTH_MAX}
      step={8}
      unit="px"
      className="today-right-handle"
      dataHandleId={isTodayCenter ? "home-right-agent" : "home-right-today"}
      onResizeStart={() => {
        dragStartRightRef.current = effectiveRightWidth
        liveRightWidthRef.current = effectiveRightWidth
        setIsResizing(true)
      }}
      onResizeMove={(clientX, startX) => {
        liveRightWidthRef.current = previewRightWidth(dragStartRightRef.current + (startX - clientX))
      }}
      onResizeEnd={(_clientX, _startX, committed) => {
        setIsResizing(false)
        if (committed) {
          commitRightWidth(liveRightWidthRef.current)
        } else {
          restoreShellCssVars()
        }
      }}
      onStep={(delta) => {
        commitRightWidth(effectiveRightWidth - delta)
      }}
      onReset={resetRightWidth}
    />
  )

  const todoListContent = (
    <>
      <ul className="today-todo-list">
        {open.slice(0, 30).map((todo) => (
          <li
            key={todo.id}
            data-home-todo-id={todo.id}
            onContextMenu={(event) => handleTodayTodoContextMenu(event, todo)}
          >
            <button
              type="button"
              className="check today-inline-check"
              aria-label={`勾选完成：${todo.title}`}
              disabled={busyTodoId === todo.id}
              onClick={() => void handleCompleteTodo(todo)}
            >
              <Check size={9} aria-hidden="true" />
            </button>
            <Link href="/plan?tab=actions" title={todo.title}>{todo.title}</Link>
            <span>
              {studyDay && todo.life_kind && todo.due_date && (
                <button type="button" className={lifeStyles.action} disabled={Boolean(busyTodoId)}
                  aria-label={`顺延到明天：${todo.title}`} onClick={() => void handleDefer(todo)}>延至明天</button>
              )}
              <time className={`today-due-pill ${todayKey && todo.due_date && todo.due_date < (todo.life_kind && studyDay ? lifeDueDate(todo, studyDay) : todayKey) ? "overdue-time" : ""}`}>
                {todo.due_date ? todo.due_date.slice(5) + (todo.reminder_time ? " " + todo.reminder_time : "") : "未排期"}
              </time>
            </span>
          </li>
        ))}
      </ul>
      {!runtimeLoading && open.length === 0 ? <p className="today-empty">暂无待办</p> : null}
    </>
  )

  function renderCardDragHandle(cardId: TodayCardId, label: string) {
    const isDragging = cardDrag.activeDrag?.payload.cardId === cardId
    return (
      <span
        className={`today-card-drag-grip${isDragging ? " is-active" : ""}`}
        data-today-card-grip={cardId}
        title={`拖拽调整「${label}」位置或跨列换位`}
        aria-label={`拖拽「${label}」卡片`}
        onPointerDown={(event) => cardDrag.beginDrag(event, { cardId, label })}
      >
        <GripVertical size={11} strokeWidth={1.9} aria-hidden="true" />
      </span>
    )
  }

  function renderMoveColumnButton(cardId: TodayCardId, col: "left" | "right") {
    const targetCol = col === "left" ? "right" : "left"
    const label = targetCol === "right" ? "移至右列" : "移至左列"
    return (
      <button
        type="button"
        className="today-card-move-col-btn"
        data-move-card-col={cardId}
        title={label}
        aria-label={label}
        onClick={() => commitTodayColumnCards(moveTodayCard(todayColumnCards, cardId, targetCol))}
      >
        <ArrowLeftRight size={10.5} aria-hidden="true" />
      </button>
    )
  }

  function renderTodayStageColumn(col: "left" | "right") {
    const colRef = col === "left" ? leftColRef : rightColRef
    const cards = todayColumnCards[col]
    const activeTarget = cardDrag.activeDrag?.target ?? null
    const isColDropActive = activeTarget?.containerId === col
    const isColDropEmpty = isColDropActive && activeTarget?.edge === "empty"

    return (
      <div
        ref={colRef}
        data-today-col={col}
        className={`today-center-col today-center-col-${col}${isColDropActive ? " is-col-drop-active" : ""}${isColDropEmpty ? " is-col-drop-empty" : ""}`}
      >
        {cards.length === 0 ? (
          <div
            className={`today-col-empty-dropzone${isColDropEmpty ? " is-drop-empty" : ""}`}
            aria-label={col === "left" ? "左列空白拖放区" : "右列空白拖放区"}
          >
            {isColDropEmpty ? "松手放置到此列" : "拖放卡片到此列"}
          </div>
        ) : (
          cards.map((cardId, idx) => {
            const isLast = idx === cards.length - 1
            const isCollapsed = collapsedSet.has(cardId)
            const nextCard = cards[idx + 1]
            const nextCollapsed = nextCard ? collapsedSet.has(nextCard) : true
            const isDraggingCard = cardDrag.activeDrag?.payload.cardId === cardId
            const cardDropEdge =
              activeTarget?.containerId === col
              && activeTarget.targetId === cardId
              && activeTarget.edge !== "empty"
                ? activeTarget.edge
                : null
            const dropStateClass = `${isDraggingCard ? " is-pointer-dragging" : ""}${cardDropEdge ? ` is-drop-${cardDropEdge}` : ""}`

            const cardMetaProps = {
              "data-today-card": cardId,
              "data-today-col": col,
              onContextMenu: (event: ReactMouseEvent<HTMLElement>) =>
                handleTodayCardContextMenu(event, cardId, col, idx, cards.length),
            }

            let cardElement: ReactNode = null
            let resizeHandle: ReactNode = null

            if (cardId === "todos") {
              cardElement = (
                <section
                  ref={todosCardRef}
                  {...cardMetaProps}
                  className={`today-stage-card today-stage-todos is-${todoDensity}${!isCollapsed && todayCardHeights.todos ? " has-custom-height" : ""}${isCollapsed ? " is-collapsed" : ""}${dropStateClass}`}
                  data-todo-density={todoDensity}
                  style={
                    !isCollapsed && todayCardHeights.todos
                      ? ({ "--card-custom-height": `${todayCardHeights.todos}px` } as CSSProperties)
                      : undefined
                  }
                  aria-label="今日待办"
                >
                  <header className="today-rail-sec-head">
                    <div className="today-card-title">
                      {renderCardDragHandle("todos", "今日待办")}
                      <button
                        type="button"
                        className="today-collapse-trigger"
                        aria-expanded={!isCollapsed}
                        aria-label={isCollapsed ? "展开今日待办" : "收起今日待办"}
                        onClick={() => toggleTodayCardCollapsed("todos")}
                      >
                        {isCollapsed ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
                        <h2>今日待办</h2>
                      </button>
                      <span className="today-count-pill">{open.length}</span>
                    </div>
                    <div className="today-card-head-tools">
                      {renderMoveColumnButton("todos", col)}
                      {lifeAdd}
                      <Link href="/plan?tab=actions" className="text-button">
                        全部<ChevronRight size={12} aria-hidden="true" />
                      </Link>
                    </div>
                  </header>
                  {!isCollapsed ? (
                    <div className="today-rail-scroll">
                      {todoListContent}
                    </div>
                  ) : null}
                </section>
              )
              if (!isLast && !isCollapsed && !nextCollapsed) {
                resizeHandle = (
                  <PaneResizeHandle
                    orientation="horizontal"
                    label="调整今日待办卡片高度"
                    value={todayCardHeights.todos ?? (todoDensity === "empty" ? 64 : todoDensity === "sparse" ? 116 : 190)}
                    min={TODAY_CARD_HEIGHT_LIMITS.todos.min}
                    max={TODAY_CARD_HEIGHT_LIMITS.todos.max}
                    step={12}
                    unit="px"
                    className="today-card-resize-handle"
                    dataHandleId="today-card-todos"
                    onResizeStart={() => beginCardResize("todos", todosCardRef, 120)}
                    onResizeMove={(clientY, startY) => moveCardResize("todos", todosCardRef, colRef, 160, clientY, startY)}
                    onResizeEnd={(_y, _sy, committed) => endCardResize("todos", todosCardRef, committed)}
                    onStep={(delta) => stepCardHeight("todos", todosCardRef, 120, delta)}
                    onReset={() => resetCardHeight("todos", todosCardRef)}
                  />
                )
              }
            } else if (cardId === "study") {
              cardElement = (
                <div {...cardMetaProps} className={`today-stage-card-slot${isCollapsed ? " is-collapsed" : ""}${dropStateClass}`}>
                  <OverviewStudyStrip
                    todayKey={todayKey}
                    refreshTick={refreshTick}
                    collapsed={isCollapsed}
                    onToggleCollapse={() => toggleTodayCardCollapsed("study")}
                    variant="stage"
                    cardRef={studyCardRef}
                    customHeight={todayCardHeights.study ?? null}
                    headerPrefix={renderCardDragHandle("study", "28 考研")}
                    headerExtra={renderMoveColumnButton("study", col)}
                  />
                </div>
              )
              if (!isLast && !isCollapsed && !nextCollapsed) {
                resizeHandle = (
                  <PaneResizeHandle
                    orientation="horizontal"
                    label="调整 28 考研卡片高度"
                    value={todayCardHeights.study ?? 240}
                    min={TODAY_CARD_HEIGHT_LIMITS.study.min}
                    max={TODAY_CARD_HEIGHT_LIMITS.study.max}
                    step={12}
                    unit="px"
                    className="today-card-resize-handle"
                    dataHandleId="today-card-study"
                    onResizeStart={() => beginCardResize("study", studyCardRef, 240)}
                    onResizeMove={(clientY, startY) => moveCardResize("study", studyCardRef, colRef, 148, clientY, startY)}
                    onResizeEnd={(_y, _sy, committed) => endCardResize("study", studyCardRef, committed)}
                    onStep={(delta) => stepCardHeight("study", studyCardRef, 240, delta)}
                    onReset={() => resetCardHeight("study", studyCardRef)}
                  />
                )
              }
            } else if (cardId === "followup") {
              cardElement = (
                <div
                  {...cardMetaProps}
                  className={`today-stage-followup-wrap${isCollapsed ? " is-collapsed" : ""}${dropStateClass}`}
                >
                  <TodayFollowUpCard
                    waitingTodos={waiting}
                    runtimeLoading={runtimeLoading}
                    refreshTick={refreshTick}
                    collapsible
                    collapsed={isCollapsed}
                    onToggleCollapse={() => toggleTodayCardCollapsed("followup")}
                    headerPrefix={renderCardDragHandle("followup", "待跟进")}
                    headerExtra={renderMoveColumnButton("followup", col)}
                    extraSlot={showOrcaFollowUp && orcaSnapshot ? <TodayOrcaFollowUpSection data={orcaSnapshot} /> : undefined}
                    extraCount={orcaOpenCount}
                  />
                </div>
              )
            } else if (cardId === "calendar") {
              cardElement = (
                <div {...cardMetaProps} className={`today-stage-card-slot${isCollapsed ? " is-collapsed" : ""}${dropStateClass}`}>
                  <OverviewCalendar
                    now={now}
                    refreshTick={refreshTick}
                    variant="stage"
                    cardRef={calendarCardRef}
                    customHeight={todayCardHeights.calendar ?? null}
                    collapsible
                    collapsed={isCollapsed}
                    onToggleCollapse={() => toggleTodayCardCollapsed("calendar")}
                    headerPrefix={renderCardDragHandle("calendar", "日程")}
                    headerExtra={renderMoveColumnButton("calendar", col)}
                  />
                </div>
              )
              if (!isLast && !isCollapsed && !nextCollapsed) {
                resizeHandle = (
                  <PaneResizeHandle
                    orientation="horizontal"
                    label="调整日程卡片高度"
                    value={todayCardHeights.calendar ?? 320}
                    min={TODAY_CARD_HEIGHT_LIMITS.calendar.min}
                    max={TODAY_CARD_HEIGHT_LIMITS.calendar.max}
                    step={12}
                    unit="px"
                    className="today-card-resize-handle"
                    dataHandleId="today-card-calendar"
                    onResizeStart={() => beginCardResize("calendar", calendarCardRef, 320)}
                    onResizeMove={(clientY, startY) => moveCardResize("calendar", calendarCardRef, colRef, 110, clientY, startY)}
                    onResizeEnd={(_y, _sy, committed) => endCardResize("calendar", calendarCardRef, committed)}
                    onStep={(delta) => stepCardHeight("calendar", calendarCardRef, 320, delta)}
                    onReset={() => resetCardHeight("calendar", calendarCardRef)}
                  />
                )
              }
            } else if (cardId === "summary") {
              cardElement = (
                <div
                  id="daily-note"
                  {...cardMetaProps}
                  className={`today-stage-summary-wrap${isCollapsed ? " is-collapsed" : ""}${dropStateClass}`}
                >
                  <DailySummaryPanel
                    compact
                    refreshTick={refreshTick}
                    collapsible
                    collapsed={isCollapsed}
                    onToggleCollapse={() => toggleTodayCardCollapsed("summary")}
                    headerPrefix={renderCardDragHandle("summary", "每日总结")}
                    headerExtra={renderMoveColumnButton("summary", col)}
                  />
                </div>
              )
            }

            return (
              <Fragment key={cardId}>
                {cardElement}
                {!isLast ? (
                  resizeHandle ?? <div className="today-card-resize-spacer" aria-hidden="true" />
                ) : null}
              </Fragment>
            )
          })
        )}
      </div>
    )
  }

  return (
    <main
      id="overview"
      data-home-layout={homeLayout}
      className={`today-dashboard today-planb-layout layout-${homeLayout} ${todayRailOpen ? "rail-open" : "rail-collapsed"}`}
    >
      {isTodayCenter ? (
        <>
          <section id="today-main-stage" className="today-center-stage" aria-label="今日总览主画布">
            <header className="today-center-header">
              <div className="today-center-header-left">
                <h1>今日</h1>
                <span className="today-date">{dateLabel}</span>
                <TodayFocus />
              </div>
              <div className="today-center-header-right">
                <button
                  type="button"
                  className="today-card-icon-btn home-layout-swap-btn"
                  data-home-layout-swap="to-agent-center"
                  onClick={toggleHomeLayout}
                  title="换位：Agent 居中"
                  aria-label="换位：Agent 居中"
                >
                  <HomeLayoutSwapIcon size={13} />
                </button>
                <button
                  type="button"
                  className="today-card-icon-btn"
                  onClick={handleRefreshAll}
                  disabled={runtimeLoading}
                  title="刷新"
                  aria-label="刷新"
                >
                  <RefreshCw size={12} aria-hidden="true" />
                </button>
                {!todayRailOpen ? (
                  <button
                    type="button"
                    className="agent-expand-rail-btn"
                    onClick={toggleTodayRail}
                    aria-label="展开 Agent 栏"
                  >
                    <PanelRightOpen size={12} aria-hidden="true" />
                    <span>Agent 栏</span>
                  </button>
                ) : null}
              </div>
            </header>

            <form className="today-center-quick-add" onSubmit={(event) => void handleQuickAdd(event)}>
              <input
                ref={quickAddInputRef}
                type="text"
                maxLength={500}
                value={newTitle}
                placeholder="新建待办…"
                aria-label="新建今日待办"
                disabled={creating}
                onChange={(event) => setNewTitle(event.target.value)}
              />
              <button
                type="submit"
                className="today-rail-add-btn"
                disabled={creating || !newTitle.trim()}
                aria-label="添加待办"
                title="回车添加"
              >
                <Plus size={13} aria-hidden="true" />
              </button>
            </form>

            {runtimeErrorBanner ? (
              <p className="today-rail-banner error" role="status">{runtimeErrorBanner}</p>
            ) : null}
            {feedback ? <p className="today-rail-banner" role="status">{feedback}</p> : null}
            {feedbackError ? <p className="today-rail-banner error" role="alert">{feedbackError}</p> : null}

            <div
              ref={centerGridRef}
              className="today-center-grid"
              data-independent-cols="true"
              data-split-percent={todayCenterSplitPercent}
              style={{
                "--today-split-left": `${todayCenterSplitPercent}fr`,
                "--today-split-right": `${100 - todayCenterSplitPercent}fr`,
                "--today-split-left-weight": String(todayCenterSplitPercent),
                "--today-split-right-weight": String(100 - todayCenterSplitPercent),
              } as CSSProperties}
            >
              {renderTodayStageColumn("left")}

              <PaneResizeHandle
                orientation="vertical"
                label="调整今日左列与右列宽度比例"
                value={todayCenterSplitPercent}
                min={TODAY_SPLIT_PERCENT_MIN}
                max={TODAY_SPLIT_PERCENT_MAX}
                step={2}
                unit="%"
                className="today-split-handle"
                dataHandleId="today-center-split"
                onResizeStart={() => {
                  liveSplitPercentRef.current = todayCenterSplitPercent
                  setIsResizing(true)
                }}
                onResizeMove={(clientX) => {
                  const grid = centerGridRef.current
                  if (!grid) return
                  const rect = grid.getBoundingClientRect()
                  const styles = window.getComputedStyle(grid)
                  const padLeft = parseFloat(styles.paddingLeft) || 0
                  const padRight = parseFloat(styles.paddingRight) || 0
                  const innerWidth = Math.max(1, rect.width - padLeft - padRight - 10)
                  const rawPct = ((clientX - rect.left - padLeft) / innerWidth) * 100
                  const clampedPct = Math.round(
                    Math.min(TODAY_SPLIT_PERCENT_MAX, Math.max(TODAY_SPLIT_PERCENT_MIN, rawPct)),
                  )
                  liveSplitPercentRef.current = clampedPct
                  grid.style.setProperty("--today-split-left", `${clampedPct}fr`)
                  grid.style.setProperty("--today-split-right", `${100 - clampedPct}fr`)
                  grid.style.setProperty("--today-split-left-weight", String(clampedPct))
                  grid.style.setProperty("--today-split-right-weight", String(100 - clampedPct))
                }}
                onResizeEnd={(_x, _sx, committed) => {
                  setIsResizing(false)
                  if (committed) {
                    commitTodayCenterSplitPercent(liveSplitPercentRef.current)
                  } else if (centerGridRef.current) {
                    centerGridRef.current.style.setProperty("--today-split-left", `${todayCenterSplitPercent}fr`)
                    centerGridRef.current.style.setProperty("--today-split-right", `${100 - todayCenterSplitPercent}fr`)
                    centerGridRef.current.style.setProperty("--today-split-left-weight", String(todayCenterSplitPercent))
                    centerGridRef.current.style.setProperty("--today-split-right-weight", String(100 - todayCenterSplitPercent))
                  }
                }}
                onStep={(delta) => {
                  commitTodayCenterSplitPercent(todayCenterSplitPercent + delta)
                }}
                onReset={resetTodayCenterSplitPercent}
              />

              {renderTodayStageColumn("right")}
            </div>
          </section>

          {todayRailOpen ? (
            <>
              {renderHomeRightResizeHandle()}
              <TodayAgentCanvas
                now={now}
                runtimeLoading={runtimeLoading}
                onRefreshAll={handleRefreshAll}
                placement="rail"
              />
            </>
          ) : null}
        </>
      ) : (
        <>
          <TodayAgentCanvas
            now={now}
            runtimeLoading={runtimeLoading}
            onRefreshAll={handleRefreshAll}
            placement="center"
          />

          {todayRailOpen ? (
            <>
              {renderHomeRightResizeHandle()}
              <aside id="today-context-rail" className="today-context-rail" aria-label="今日上下文栏">
              <header className="today-rail-header">
                <div className="today-rail-header-title">
                  <strong>今日上下文</strong>
                </div>
                <div className="today-rail-header-actions">
                  <button
                    type="button"
                    className="today-card-icon-btn home-layout-swap-btn"
                    data-home-layout-swap="to-today-center"
                    onClick={toggleHomeLayout}
                    title="换位：今日居中"
                    aria-label="换位：今日居中"
                  >
                    <HomeLayoutSwapIcon size={12.5} />
                  </button>
                  <button
                    type="button"
                    className="today-card-icon-btn"
                    onClick={toggleTodayRail}
                    title="收起今日上下文栏"
                    aria-label="收起今日上下文栏"
                  >
                    <PanelRightClose size={13} aria-hidden="true" />
                  </button>
                </div>
              </header>

              <form className="today-rail-quick-add" onSubmit={(event) => void handleQuickAdd(event)}>
                <input
                  ref={quickAddInputRef}
                  type="text"
                  maxLength={500}
                  value={newTitle}
                  placeholder="新建待办…"
                  aria-label="新建今日待办"
                  disabled={creating}
                  onChange={(event) => setNewTitle(event.target.value)}
                />
                <button
                  type="submit"
                  className="today-rail-add-btn"
                  disabled={creating || !newTitle.trim()}
                  aria-label="添加待办"
                  title="回车添加"
                >
                  <Plus size={13} aria-hidden="true" />
                </button>
              </form>

              {runtimeErrorBanner ? (
                <p className="today-rail-banner error" role="status">{runtimeErrorBanner}</p>
              ) : null}
              {feedback ? <p className="today-rail-banner" role="status">{feedback}</p> : null}
              {feedbackError ? <p className="today-rail-banner error" role="alert">{feedbackError}</p> : null}

              <div className="today-rail-stack">
                <section className="today-rail-section today-rail-todos" aria-label="今日待办">
                  <header className="today-rail-sec-head">
                    <div className="today-card-title">
                      <h2>今日待办</h2>
                      <span className="today-count-pill">{open.length}</span>
                      {lifeAdd}
                    </div>
                    <Link href="/plan?tab=actions" className="text-button">
                      全部<ChevronRight size={12} aria-hidden="true" />
                    </Link>
                  </header>
                  <div className="today-rail-scroll">
                    {todoListContent}
                  </div>
                </section>

                <OverviewCalendar now={now} refreshTick={refreshTick} variant="rail" />

                <OverviewStudyStrip
                  todayKey={todayKey}
                  refreshTick={refreshTick}
                  collapsed={studyCollapsed}
                  onToggleCollapse={() => toggleTodayCardCollapsed("study")}
                  variant="rail"
                />

                <section id="daily-note" className="today-rail-bottom" aria-label="总结与待跟进">
                  <DailySummaryPanel
                    compact
                    refreshTick={refreshTick}
                    collapsible
                    collapsed={summaryCollapsed}
                    onToggleCollapse={() => toggleTodayCardCollapsed("summary")}
                  />
                  <TodayFollowUpCard
                    waitingTodos={waiting}
                    runtimeLoading={runtimeLoading}
                    refreshTick={refreshTick}
                    collapsible
                    collapsed={followUpCollapsed}
                    onToggleCollapse={() => toggleTodayCardCollapsed("followup")}
                    extraSlot={showOrcaFollowUp && orcaSnapshot ? <TodayOrcaFollowUpSection data={orcaSnapshot} /> : undefined}
                    extraCount={orcaOpenCount}
                  />
                </section>
              </div>
            </aside>
            </>
          ) : null}
        </>
      )}
      {cardDrag.activeDrag ? (
        <div
          className="pointer-drag-preview"
          data-pointer-drag-preview="today-card"
          role="status"
          aria-live="polite"
          style={{
            transform: `translate3d(${Math.round(cardDrag.activeDrag.clientX + 12)}px, ${Math.round(cardDrag.activeDrag.clientY + 12)}px, 0)`,
          }}
        >
          <GripVertical size={11} aria-hidden="true" />
          <span className="pointer-drag-preview-label">{cardDrag.activeDrag.payload.label}</span>
        </div>
      ) : null}
    </main>
  )
}

function OverviewCalendar({
  now,
  refreshTick,
  variant = "rail",
  cardRef,
  customHeight = null,
  collapsible = false,
  collapsed = false,
  onToggleCollapse,
  headerPrefix,
  headerExtra,
}: {
  now: Date | null
  refreshTick: number
  variant?: "rail" | "stage"
  cardRef?: RefObject<HTMLElement | null>
  customHeight?: number | null
  collapsible?: boolean
  collapsed?: boolean
  onToggleCollapse?: () => void
  headerPrefix?: ReactNode
  headerExtra?: ReactNode
}) {
  const todayKey = now ? toLocalDateKey(now) : ""
  const [cursor, setCursor] = useState<Date | null>(null)
  const { isDesktop, session } = useDesktopSession()
  const [events, setEvents] = useState<CalendarApiEvent[]>([])
  const [unavailable, setUnavailable] = useState(false)
  const [eventRefreshTick, setEventRefreshTick] = useState(0)

  useEffect(() => {
    const onRuntimeChanged = () => setEventRefreshTick((current) => current + 1)
    window.addEventListener(RUNTIME_WORK_CHANGED_EVENT, onRuntimeChanged)
    return () => window.removeEventListener(RUNTIME_WORK_CHANGED_EVENT, onRuntimeChanged)
  }, [])

  useEffect(() => {
    if (!now) return
    setCursor((current) => current ?? new Date(now.getFullYear(), now.getMonth(), 1))
  }, [now])

  const year = cursor?.getFullYear() ?? 2000
  const month = cursor?.getMonth() ?? 0

  useEffect(() => {
    if (!cursor) return
    let active = true
    const monthStart = toLocalDateKey(new Date(year, month, 1))
    const monthEnd = toLocalDateKey(new Date(year, month + 1, 0))
    void getCalendarRange(monthStart, monthEnd)
      .then((data) => {
        if (active) {
          setEvents(Array.isArray(data?.events) ? data.events : [])
          setUnavailable(false)
        }
      })
      .catch(() => {
        if (active) {
          setEvents([])
          setUnavailable(true)
        }
      })
    return () => {
      active = false
    }
  }, [year, month, Boolean(cursor), todayKey, refreshTick, eventRefreshTick])

  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const totalCells = offset + daysInMonth > 35 ? 42 : 35
  const cells = Array.from({ length: totalCells }, (_, index) => new Date(year, month, 1 - offset + index))

  const eventDateSet = useMemo(() => {
    const keys = new Set<string>()
    for (const event of events) {
      for (const key of getCalendarEventLocalDateKeys(event)) {
        keys.add(key)
      }
    }
    return keys
  }, [events])

  const todayEvents = useMemo(
    () => (todayKey ? events.filter((event) => !event.completed && isCalendarEventOnLocalDate(event, todayKey)).sort(compareCalendarApiEvents) : []),
    [events, todayKey],
  )

  const upcomingList = useMemo(() => {
    if (!now) return []
    return events
      .filter((event) => isCalendarEventUpcoming(event, now))
      .sort(compareCalendarApiEvents)
      .slice(0, 10)
  }, [events, now])

  function formatEventLabel(event: CalendarApiEvent): string {
    if (event.schedule.kind === "timed") {
      const start = new Date(event.schedule.startsAt)
      const isToday = todayKey && toLocalDateKey(start) === todayKey
      const hhmm = start.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })
      return isToday ? hhmm : `${toLocalDateKey(start).slice(5)} ${hhmm}`
    }
    return todayKey && isCalendarEventOnLocalDate(event, todayKey) ? "全天" : event.schedule.startDate.slice(5)
  }

  const isScheduleEmpty = upcomingList.length === 0

  return (
    <section
      ref={cardRef}
      className={`${variant === "stage" ? "today-stage-card today-stage-calendar" : "today-rail-section today-rail-calendar"}${collapsed ? " is-collapsed" : ""}${isScheduleEmpty ? " is-schedule-empty" : ""}${variant === "stage" && !collapsed && customHeight ? " has-custom-height" : ""}`}
      data-schedule-empty={isScheduleEmpty ? "true" : "false"}
      style={
        variant === "stage" && !collapsed && customHeight
          ? ({ "--card-custom-height": `${customHeight}px` } as CSSProperties)
          : undefined
      }
      aria-label="迷你日历与今日日程"
    >
      <header className="today-rail-sec-head">
        <div className="today-card-title">
          {headerPrefix}
          {collapsible ? (
            <button
              type="button"
              className="today-collapse-trigger"
              aria-expanded={!collapsed}
              aria-label={collapsed ? "展开日程卡片" : "收起日程卡片"}
              onClick={onToggleCollapse}
            >
              {collapsed ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
              <h2>日程</h2>
            </button>
          ) : (
            <h2>日程</h2>
          )}
          {todayEvents.length > 0 ? <span className="today-count-pill">今日 {todayEvents.length}</span> : null}
        </div>
        <div className="today-cal-controls">
          {headerExtra}
          {!collapsed ? (
            <>
              <button type="button" aria-label="上个月" onClick={() => setCursor(new Date(year, month - 1, 1))}>
                <ChevronLeft size={12} aria-hidden="true" />
              </button>
              <span>{cursor ? `${year}.${String(month + 1).padStart(2, "0")}` : ""}</span>
              <button type="button" aria-label="下个月" onClick={() => setCursor(new Date(year, month + 1, 1))}>
                <ChevronRight size={12} aria-hidden="true" />
              </button>
            </>
          ) : null}
          <Link href="/calendar" className="text-button">
            全部<ChevronRight size={12} aria-hidden="true" />
          </Link>
        </div>
      </header>

      {!collapsed ? (
        <>
          <div className="today-mini-cal">
            <div className="calendar-week">
              {["一", "二", "三", "四", "五", "六", "日"].map((day) => <span key={day}>{day}</span>)}
            </div>
            <div className="calendar-days">
              {cursor && cells.map((date) => {
                const key = toLocalDateKey(date)
                const isToday = Boolean(todayKey && key === todayKey)
                const hasEvent = eventDateSet.has(key)
                return (
                  <span
                    key={key}
                    className={`${isToday ? "today" : date.getMonth() !== month ? "muted-day" : ""}${hasEvent ? " has-event" : ""}`}
                  >
                    {date.getDate()}
                  </span>
                )
              })}
            </div>
          </div>

          <div className="today-upcoming-list today-rail-schedule-list">
            {isDesktop && session?.paired && <WeatherCard key={session.deviceId} />}
            {upcomingList.length > 0 ? (
              upcomingList.map((event) => (
                <Link key={event.id} href="/calendar" className="today-schedule-block">
                  <time>{formatEventLabel(event)}</time>
                  <strong title={event.title}>{event.title}</strong>
                </Link>
              ))
            ) : (
              <p className="today-empty">{unavailable ? "API 未连接" : "近期无日程"}</p>
            )}
          </div>
        </>
      ) : null}
    </section>
  )
}

function OverviewStudyStrip({
  todayKey,
  refreshTick,
  collapsed,
  onToggleCollapse,
  variant = "rail",
  cardRef,
  customHeight = null,
  headerPrefix,
  headerExtra,
}: {
  todayKey: string
  refreshTick: number
  collapsed: boolean
  onToggleCollapse: () => void
  variant?: "rail" | "stage"
  cardRef?: RefObject<HTMLElement | null>
  customHeight?: number | null
  headerPrefix?: ReactNode
  headerExtra?: ReactNode
}) {
  const [overview, setOverview] = useState<StudyOverviewResponse | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [studyTick, setStudyTick] = useState(0)
  const [busyBlockId, setBusyBlockId] = useState<string | null>(null)
  const [carryoverOpen, setCarryoverOpen] = useState(false)
  const [busyCarryoverId, setBusyCarryoverId] = useState<string | null>(null)
  const [carryoverError, setCarryoverError] = useState<string | null>(null)
  const [maimemo, setMaimemo] = useState<MaimemoProgressResponse | null>(null)
  const [maimemoLoading, setMaimemoLoading] = useState(true)
  const [maimemoRefreshing, setMaimemoRefreshing] = useState(false)

  useEffect(() => {
    const onStudyChanged = () => setStudyTick((current) => current + 1)
    window.addEventListener(STUDY_DATA_CHANGED_EVENT, onStudyChanged)
    return () => window.removeEventListener(STUDY_DATA_CHANGED_EVENT, onStudyChanged)
  }, [])

  useEffect(() => {
    let active = true
    void fetchStudyOverview({})
      .then((next) => {
        if (!active) return
        setOverview(next)
        setUnavailable(false)
        if (next.carryover.unfinishedCount === 0) {
          setCarryoverOpen(false)
          setCarryoverError(null)
        }
        // Use overview.maimemo only as an optimistic cached placeholder when it carries full status;
        // cold-start `{ carryover: {...} }` stays null here while `next.maimemoCarryover` seeds the hint.
        if (next.maimemo && next.maimemo.configured) {
          setMaimemo((prev) => prev ?? next.maimemo)
        }
      })
      .catch(() => {
        if (!active) return
        setOverview(null)
        setUnavailable(true)
      })
    return () => {
      active = false
    }
  }, [todayKey, refreshTick, studyTick])

  useEffect(() => {
    let active = true
    setMaimemoLoading(true)
    void fetchMaimemoProgress({ refresh: false })
      .then((next) => {
        if (!active) return
        setMaimemo(next)
      })
      .catch(() => {
        if (!active) return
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
      })
      .finally(() => {
        if (active) setMaimemoLoading(false)
      })
    return () => {
      active = false
    }
  }, [todayKey, refreshTick])

  async function handleRefreshMaimemo() {
    if (maimemoRefreshing) return
    setMaimemoRefreshing(true)
    try {
      const next = await fetchMaimemoProgress({ refresh: true })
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
      setMaimemoRefreshing(false)
      setMaimemoLoading(false)
    }
  }

  const subjectColors = useMemo(() => {
    const map: Record<string, string> = {}
    for (const sub of overview?.subjects ?? []) {
      map[sub.id] = sub.color
    }
    return map
  }, [overview?.subjects])

  // Preserve exact backend order (dayOffset === 1 stays after same-day evening slots).
  const effectiveStudyDate = resolveEffectiveStudyDate(overview, todayKey)
  const todayBlocks = overview?.todayBlocks ?? []
  const todayCoursesCount = overview?.todayCourses.length ?? 0
  const durationSummary = useMemo(() => summarizeStudyBlocksDuration(todayBlocks), [todayBlocks])
  const carryover = overview?.carryover ?? null
  const hasCarryover = Boolean(carryover && carryover.unfinishedCount > 0)
  const vocabPlan = overview?.vocabPlan ?? null
  const vocabPlanBadge = useMemo(
    () => (vocabPlan && vocabPlan.enabled
      ? formatVocabPlanModeBadge(vocabPlan.mode, {
          enabled: vocabPlan.enabled,
          dataStatus: vocabPlan.dataStatus,
        })
      : null),
    [vocabPlan],
  )
  const activeFocusSummary = useMemo(() => {
    const active = partitionSubjectsByActivation(overview?.subjects ?? []).active
    if (active.length === 0) return null
    const primary = active[0]!
    const totalNeedsReview = active.reduce((sum, sub) => sum + sub.needsReviewCount, 0)
    return {
      label: active.length === 1
        ? `${primary.name} ${primary.weightedProgressPercent}%`
        : `${active.length}科在学`,
      title: active
        .map((sub) => `${sub.name} 三步进度 ${sub.weightedProgressPercent}%${sub.needsReviewCount > 0 ? `（薄弱 ${sub.needsReviewCount}）` : ""}`)
        .join(" · "),
      needsReview: totalNeedsReview,
    }
  }, [overview?.subjects])

  async function handleToggleComplete(block: StudyBlock) {
    if (busyBlockId || block.status === "done") return
    setBusyBlockId(block.id)
    try {
      await patchStudyBlock(block.id, { status: "done" })
    } catch {
      /* Keep home rail quiet when backend is unreachable. */
    } finally {
      setBusyBlockId(null)
    }
  }

  async function handleCarryoverAction(block: StudyCarryoverBlock, action: StudyCarryoverAction) {
    if (busyCarryoverId) return
    setBusyCarryoverId(block.id)
    setCarryoverError(null)
    try {
      await carryStudyBlock(
        block.id,
        action === "reschedule"
          ? { action, ...(effectiveStudyDate ? { targetDate: effectiveStudyDate } : {}) }
          : { action },
      )
    } catch (error) {
      setCarryoverError(extractStudyCarryoverErrorMessage(error, "补学处理失败，请稍后重试"))
    } finally {
      setBusyCarryoverId(null)
    }
  }

  const titleText = overview
    ? overview.daysUntilExam >= 0
      ? `28 考研 · 距初试 ${overview.daysUntilExam} 天`
      : `28 考研 · 已过初试 ${Math.abs(overview.daysUntilExam)} 天`
    : "28 考研"

  return (
    <section
      ref={cardRef}
      className={`${variant === "stage" ? "today-stage-card today-stage-study" : "today-rail-section today-rail-study"}${collapsed ? " is-collapsed" : ""}${carryoverOpen && hasCarryover ? " has-carryover-open" : ""}${variant === "stage" && !collapsed && customHeight ? " has-custom-height" : ""}`}
      style={
        variant === "stage" && !collapsed && customHeight
          ? ({ "--card-custom-height": `${customHeight}px` } as CSSProperties)
          : undefined
      }
      aria-label="28 考研今日条"
    >
      <header className="today-rail-sec-head">
        <div className="today-card-title today-study-head-left">
          {headerPrefix}
          <button
            type="button"
            className="today-collapse-trigger"
            aria-expanded={!collapsed}
            aria-label={collapsed ? "展开 28 考研条" : "收起 28 考研条"}
            onClick={onToggleCollapse}
          >
            {collapsed ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
          </button>
          <Link href="/study" className="today-study-title-link tabular-nums" title="进入 28 考研时间盒">
            {titleText}
          </Link>
        </div>
        <div className="today-study-head-pills tabular-nums">
          {headerExtra}
          {overview ? (
            <>
              {activeFocusSummary ? (
                <span className="today-count-pill" title={activeFocusSummary.title}>
                  {activeFocusSummary.label}
                </span>
              ) : null}
              {todayCoursesCount > 0 ? <span className="today-count-pill">课 {todayCoursesCount}</span> : null}
              {durationSummary.plannedMinutes > 0 ? (
                <span
                  className="today-count-pill"
                  title={`今日计划 ${durationSummary.plannedMinutes} 分钟，已完成 ${durationSummary.doneMinutes} 分钟`}
                >
                  {durationSummary.plannedMinutes}分
                </span>
              ) : null}
              <span className="today-count-pill">
                成 {durationSummary.doneBlocks}/{durationSummary.scheduledBlocks}
              </span>
            </>
          ) : null}
        </div>
      </header>

      {!collapsed ? (
        <>
          {(() => {
            const maimemoDisplay = resolveMaimemoDisplay(maimemo, { loading: maimemoLoading })
            const hasActivePlan = Boolean(vocabPlan && vocabPlan.enabled && vocabPlanBadge)
            const auto = hasActivePlan ? vocabPlan!.autoCompletion : null
            const totalWords =
              auto && auto.totalPlannedWords > 0
                ? auto.totalPlannedWords
                : (auto?.maimemoTotalWords && auto.maimemoTotalWords > 0
                    ? auto.maimemoTotalWords
                    : maimemo?.progress?.total ?? 0)
            const finishedWords = auto
              ? auto.finishedWords
              : maimemo?.progress?.finished ?? 0
            const studyMinutes =
              auto && auto.studyMinutes > 0
                ? auto.studyMinutes
                : maimemo?.progress?.studyMinutes ?? 0
            const barPercent =
              auto && auto.totalPlannedWords > 0
                ? Math.max(0, Math.min(100, auto.percent))
                : maimemoDisplay.percent
            const streakDays = (overview?.streakDays ?? 0) > 0
              ? overview!.streakDays
              : (vocabPlan?.checkedInDays ?? 0)
            const toneClass = vocabPlanBadge
              ? `tone-${vocabPlanBadge.tone}`
              : maimemoDisplay.mode === "ok"
                ? "tone-active"
                : maimemoDisplay.mode === "stale"
                  ? "tone-review"
                  : "tone-muted"
            const modeLabel = vocabPlanBadge ? vocabPlanBadge.label : "墨墨背单词"
            const metricsText =
              totalWords > 0
                ? `${finishedWords}/${totalWords} 词${studyMinutes > 0 ? ` · ${studyMinutes}分` : ""}`
                : maimemoDisplay.headline

            return (
              <div
                className={`today-study-unified-vocab mode-${maimemoDisplay.mode} tabular-nums`}
                data-overview-vocab-summary="true"
                data-overview-vocab-plan={hasActivePlan ? "true" : undefined}
                data-vocab-plan-mode={vocabPlan?.mode}
                data-maimemo-mode={maimemoDisplay.mode}
              >
                <div className="today-study-unified-top">
                  <Link
                    href="/study"
                    className="today-study-unified-main"
                    title={vocabPlan?.headline || maimemoDisplay.headline}
                  >
                    <span className={`today-vocab-mode-dot ${toneClass}`} aria-hidden="true" />
                    <span className="today-vocab-mode-label">{modeLabel}</span>
                    <span className="today-study-unified-metrics">{metricsText}</span>
                    {barPercent !== null ? (
                      <span className="today-study-unified-pct">{barPercent}%</span>
                    ) : null}
                  </Link>
                  <div className="today-study-unified-right">
                    {vocabPlan?.checkedInToday ? (
                      <span className="today-vocab-checkin-badge is-today" data-vocab-checked-in-today="true">
                        今日已自动打卡
                      </span>
                    ) : null}
                    {streakDays > 0 ? (
                      <span
                        className="today-vocab-streak-badge"
                        data-vocab-checked-in-days={vocabPlan?.checkedInDays ?? streakDays}
                      >
                        连卡 {streakDays} 天
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className="today-maimemo-refresh-btn"
                      aria-label="刷新墨墨进度"
                      title={maimemoDisplay.fetchedTimeLabel ? `刷新墨墨进度（${maimemoDisplay.fetchedTimeLabel}）` : "刷新墨墨进度"}
                      disabled={maimemoRefreshing}
                      onClick={() => void handleRefreshMaimemo()}
                    >
                      <RefreshCw size={10.5} className={maimemoRefreshing ? "spinning" : undefined} aria-hidden="true" />
                    </button>
                    <Link href="/study" className="today-study-unified-link">
                      考研页<ChevronRight size={11} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
                {barPercent !== null ? (
                  <div className="today-maimemo-bar-track" aria-hidden="true">
                    <i style={{ width: `${barPercent}%` }} />
                  </div>
                ) : null}
              </div>
            )
          })()}
          <div className="today-rail-scroll today-study-scroll">
            {hasCarryover && carryover ? (
              <div className="today-study-carryover" data-carryover-count={carryover.unfinishedCount}>
                <button
                  type="button"
                  className="today-study-carryover-toggle tabular-nums"
                  aria-expanded={carryoverOpen}
                  onClick={() => setCarryoverOpen((current) => !current)}
                >
                  {carryoverOpen ? <ChevronDown size={11} aria-hidden="true" /> : <ChevronRight size={11} aria-hidden="true" />}
                  <span>待弹性补学 · {carryover.unfinishedCount} 项（{carryover.unfinishedMinutes}分）</span>
                </button>
                {carryoverOpen ? (
                  <div className="today-study-carryover-body">
                    {carryoverError ? (
                      <div className="today-study-carryover-error" role="alert">
                        <span>{carryoverError}</span>
                        <button
                          type="button"
                          className="today-study-carryover-dismiss-err"
                          aria-label="关闭补学提示"
                          onClick={() => setCarryoverError(null)}
                        >
                          ×
                        </button>
                      </div>
                    ) : null}
                    <ul className="today-study-carryover-list">
                      {carryover.blocks.map((item) => {
                        const isBusy = busyCarryoverId === item.id
                        return (
                          <li
                            key={item.id}
                            className="today-study-carryover-item"
                            data-carryover-block-id={item.id}
                          >
                            <div className="today-study-carryover-meta tabular-nums">
                              <span className="today-study-carryover-date">{item.date.slice(5)}</span>
                              <span className="today-study-carryover-sub">{item.subjectName}</span>
                              {item.dayOffset === 1 ? (
                                <span className="today-study-carryover-overnight">次日</span>
                              ) : null}
                              <span className="today-study-carryover-dur">{item.durationMinutes}分</span>
                            </div>
                            <div className="today-study-carryover-row">
                              <span className="today-study-carryover-title" title={item.title}>
                                {item.title}
                              </span>
                              <div className="today-study-carryover-actions">
                                <button
                                  type="button"
                                  className="today-carryover-btn is-primary"
                                  disabled={Boolean(busyCarryoverId)}
                                  onClick={() => void handleCarryoverAction(item, "reschedule")}
                                >
                                  {isBusy ? "…" : "顺延今日"}
                                </button>
                                <button
                                  type="button"
                                  className="today-carryover-btn"
                                  disabled={Boolean(busyCarryoverId)}
                                  onClick={() => void handleCarryoverAction(item, "complete")}
                                >
                                  补完
                                </button>
                                <button
                                  type="button"
                                  className="today-carryover-btn is-quiet"
                                  disabled={Boolean(busyCarryoverId)}
                                  onClick={() => void handleCarryoverAction(item, "dismiss")}
                                >
                                  放下
                                </button>
                              </div>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}

            {todayBlocks.length > 0 ? (
              <ul className="today-study-block-list">
                {todayBlocks.slice(0, 8).map((block) => {
                  const isDone = block.status === "done"
                  const isSkipped = block.status === "skipped"
                  return (
                    <li
                      key={block.id}
                      className={`today-study-block-row status-${block.status}${block.dayOffset > 0 ? " is-overnight" : ""}`}
                      data-study-day-offset={block.dayOffset}
                    >
                      <button
                        type="button"
                        className={`check today-inline-check${isDone ? " checked" : ""}`}
                        aria-label={isDone ? `已完成：${block.title}` : `勾选完成：${block.title}`}
                        disabled={busyBlockId === block.id || isDone || isSkipped}
                        onClick={() => void handleToggleComplete(block)}
                      >
                        <Check size={8.5} aria-hidden="true" />
                      </button>
                      <span
                        className="study-color-dot"
                        style={{ backgroundColor: subjectColors[block.subjectId] ?? "#4A6349" }}
                        aria-hidden="true"
                      />
                      <time className="tabular-nums">{formatStudyBlockTimeRange(block)}</time>
                      <Link
                        href="/study"
                        title={`${block.title}（${block.durationMinutes} 分钟${block.outlineStep ? ` · ${studyOutlineStepLabel(block.outlineStep)}` : ""}）`}
                      >
                        {block.title}
                        {block.outlineStep ? ` · ${studyOutlineStepLabel(block.outlineStep)}` : ""}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="today-empty">{unavailable ? "API 未连接" : "今日暂无学习块"}</p>
            )}
          </div>
        </>
      ) : null}
    </section>
  )
}
