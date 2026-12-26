"use client"

import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react"
import {
  Archive,
  ArrowUpDown,
  BrainCircuit,
  CalendarDays,
  Check,
  ChevronRight,
  CirclePause,
  CirclePlay,
  Copy,
  ExternalLink,
  FolderKanban,
  GraduationCap,
  GripVertical,
  History,
  Home,
  ImagePlus,
  ListTodo,
  MessageSquare,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Settings,
  X,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import {
  isProtectedDefaultConversation,
  validateConversationTitle,
  type ChatConversationSummary,
} from "@/features/chat/chatSyncApi"
import { useWorkspaceChat } from "@/features/chat/useWorkspaceChat"
import { getPersonaJson } from "@/shared/api/personaApi"
import { DESKTOP_UPDATE_FOCUS_EVENT, DESKTOP_UPDATE_HREF } from "@/shared/desktop/desktopBridge"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
import {
  sortWithPinAndOrder,
  type SidebarSectionId,
} from "./appearance"
import {
  computeSectionSwapTarget,
  computeVerticalDropTarget,
  isHoveringDisallowedItem,
  reorderIdsByDropEdge,
  usePointerReorder,
  type PointerDropTarget,
  type PointerReorderTargetRect,
  type SectionSwapDropTarget,
} from "./usePointerReorder"
import { useWorkspaceShellControls } from "./ApplicationFrame"
import { writeClipboardText } from "./clipboardUtils"
import { useDesktopSession } from "./DesktopPairingGate"
import {
  fetchProfileAvatar,
  processAvatarFile,
  readLocalAvatarCache,
  resetProfileAvatar,
  subscribeProfileAvatarChanges,
  uploadProfileAvatar,
} from "./profileAvatarApi"
import {
  buildProjectStatusReason,
  changeRuntimeProjectStatus,
  type RuntimeProject,
  type RuntimeProjectStatus,
} from "./runtimeWorkApi"
import { useWorkspaceContextMenu } from "./WorkspaceContextMenu"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

export interface PrimaryNavItem {
  id: "today" | "plan" | "calendar" | "study" | "review"
  href: string
  label: string
  icon: typeof Home
  matches: (pathname: string, activeProjectId?: string) => boolean
}

export const PRIMARY_NAV_ITEMS: PrimaryNavItem[] = [
  {
    id: "today",
    href: "/",
    label: "今日",
    icon: Home,
    matches: (pathname) => {
      const normalized = normalizeWorkspacePathname(pathname)
      return normalized === "/" || normalized === "/focus"
    },
  },
  {
    id: "plan",
    href: "/plan",
    label: "计划",
    icon: ListTodo,
    matches: (pathname, activeProjectId) => {
      const normalized = normalizeWorkspacePathname(pathname)
      return !activeProjectId && (
        normalized === "/plan" ||
        normalized === "/projects" ||
        normalized === "/actions" ||
        normalized === "/waiting" ||
        normalized === "/archive"
      )
    },
  },
  {
    id: "calendar",
    href: "/calendar",
    label: "日历",
    icon: CalendarDays,
    matches: (pathname) => normalizeWorkspacePathname(pathname) === "/calendar",
  },
  {
    id: "study",
    href: "/study",
    label: "考研",
    icon: GraduationCap,
    matches: (pathname) => normalizeWorkspacePathname(pathname) === "/study",
  },
  {
    id: "review",
    href: "/ai/review",
    label: "复盘与记忆",
    icon: BrainCircuit,
    matches: (pathname) => {
      const normalized = normalizeWorkspacePathname(pathname)
      return (
        normalized === "/ai" ||
        normalized.startsWith("/ai/memory") ||
        normalized.startsWith("/ai/review") ||
        normalized === "/review"
      )
    },
  },
]

const MAX_SIDEBAR_PROJECTS = 6
const MAX_SIDEBAR_SESSIONS = 7

const SidebarForceExpandedContext = createContext(false)

/** Forces nested WorkspaceSidebar instances (e.g. inside mobile drawer) to stay expanded. */
export function SidebarExpandedScope({ children }: { children: ReactNode }) {
  return (
    <SidebarForceExpandedContext.Provider value={true}>
      {children}
    </SidebarForceExpandedContext.Provider>
  )
}

function isSystemRoute(pathname: string): boolean {
  const normalized = normalizeWorkspacePathname(pathname)
  return (
    normalized === "/system" ||
    normalized === "/tools" ||
    normalized.startsWith("/ai/settings") ||
    normalized.startsWith("/ai/models")
  )
}

function TodayBrandIcon() {
  const gradientId = useId()
  return (
    <svg
      className="brand-emblem"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="2" y1="1" x2="18" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--brand-badge-start, var(--accent, #4A6349))" />
          <stop offset="100%" stopColor="var(--brand-badge-end, var(--accent, #4A6349))" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="18" height="18" rx="5.25" fill={`url(#${gradientId})`} />
      <rect
        x="1.5"
        y="1.5"
        width="17"
        height="17"
        rx="4.75"
        stroke="var(--brand-badge-rim, rgba(255, 255, 255, 0.22))"
        strokeWidth="0.75"
      />
      <path
        d="M5.5 6.8H14.5M10 6.8V14.1"
        stroke="var(--brand-badge-fg, var(--accent-on, #FCFAF6))"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M14.1 11.65L14.52 12.78L15.65 13.2L14.52 13.62L14.1 14.75L13.68 13.62L12.55 13.2L13.68 12.78Z"
        fill="var(--brand-badge-fg, var(--accent-on, #FCFAF6))"
      />
    </svg>
  )
}

function SidebarContent({ activeProjectId }: { activeProjectId: string }) {
  const router = useRouter()
  const pathname = normalizeWorkspacePathname(usePathname())
  const forceExpanded = useContext(SidebarForceExpandedContext)
  const {
    aiSettings,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    sidebarSessionsCollapsed,
    toggleSidebarSessionsCollapsed,
    sidebarProjectsCollapsed,
    toggleSidebarProjectsCollapsed,
    sidebarSectionOrder,
    swapSidebarSections,
    pinnedSessionIds,
    sessionOrder,
    pinnedProjectIds,
    projectOrder,
    togglePinnedSession,
    commitSessionOrder,
    togglePinnedProject,
    commitProjectOrder,
  } = useWorkspaceShellControls()
  const {
    conversations,
    activeConversationId,
    selectConversation,
    createConversation,
    renameConversation,
    archiveConversation,
    restoreConversation,
    openHistoryModal,
    conversationMutating,
  } = useWorkspaceChat(aiSettings)
  const { openContextMenu } = useWorkspaceContextMenu()
  const collapsed = !forceExpanded && sidebarCollapsed
  const { isDesktop, updateCheck } = useDesktopSession()
  const {
    runtimeTodos,
    runtimeProjects,
    pendingProposalsCount,
    runtimeLoading,
    runtimeErrors,
    refreshRuntime,
  } = useWorkspaceSnapshot()
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null)
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarFeedback, setAvatarFeedback] = useState<{ tone: "info" | "error"; text: string } | null>(null)
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null)
  const [renameSessionDraft, setRenameSessionDraft] = useState("")
  const renameSessionInputRef = useRef<HTMLInputElement>(null)

  const sidebarScrollRef = useRef<HTMLDivElement>(null)
  const avatarSectionRef = useRef<HTMLDivElement>(null)
  const avatarTriggerRef = useRef<HTMLButtonElement>(null)
  const avatarFileInputRef = useRef<HTMLInputElement>(null)
  const sessionsListId = useId()
  const projectsListId = useId()

  const openRuntimeTodoCount = useMemo(
    () => runtimeTodos.filter((todo) => todo.status === "open").length,
    [runtimeTodos],
  )

  const sortedSessions = useMemo(() => {
    const active = conversations.filter((item) => !item.archivedAt)
    const sorted = sortWithPinAndOrder(
      active,
      (item) => item.conversationId,
      pinnedSessionIds,
      sessionOrder,
    )
    const pinnedSet = new Set(pinnedSessionIds)
    const pinnedCount = sorted.filter((item) => pinnedSet.has(item.conversationId)).length
    return sorted.slice(0, Math.max(MAX_SIDEBAR_SESSIONS, pinnedCount + 2))
  }, [conversations, pinnedSessionIds, sessionOrder])

  const sortedProjects = useMemo(() => {
    const active = runtimeProjects.filter((project) => project.status === "active")
    const sorted = sortWithPinAndOrder(
      active,
      (project) => project.id,
      pinnedProjectIds,
      projectOrder,
    )
    const pinnedSet = new Set(pinnedProjectIds)
    const pinnedCount = sorted.filter((project) => pinnedSet.has(project.id)).length
    return sorted.slice(0, Math.max(MAX_SIDEBAR_PROJECTS, pinnedCount + 2))
  }, [runtimeProjects, pinnedProjectIds, projectOrder])

  useEffect(() => {
    let active = true
    void getPersonaJson("/health").then(
      () => {
        if (active) setApiOnline(true)
      },
      () => {
        if (active) setApiOnline(false)
      },
    )
    return () => {
      active = false
    }
  }, [pathname])

  useEffect(() => {
    let active = true
    const cached = readLocalAvatarCache()
    if (cached) {
      setAvatarDataUrl(cached)
    }
    void fetchProfileAvatar().then((state) => {
      if (active) {
        setAvatarDataUrl(state.dataUrl)
      }
    })
    const unsubscribe = subscribeProfileAvatarChanges((nextDataUrl) => {
      if (active) {
        setAvatarDataUrl(nextDataUrl)
      }
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!avatarMenuOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (avatarSectionRef.current && !avatarSectionRef.current.contains(event.target as Node)) {
        setAvatarMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAvatarMenuOpen(false)
        window.requestAnimationFrame(() => avatarTriggerRef.current?.focus())
      }
    }
    window.addEventListener("mousedown", onPointerDown)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("mousedown", onPointerDown)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [avatarMenuOpen])

  useEffect(() => {
    if (!renamingSessionId) return
    const frame = window.requestAnimationFrame(() => {
      renameSessionInputRef.current?.focus()
      renameSessionInputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [renamingSessionId])

  async function submitSidebarSessionRename(event: FormEvent, conversationId: string) {
    event.preventDefault()
    const validation = validateConversationTitle(renameSessionDraft)
    if (!validation.valid) {
      setRenamingSessionId(null)
      return
    }
    await renameConversation(conversationId, validation.title)
    setRenamingSessionId(null)
  }

  function handleSessionContextMenu(
    event: ReactMouseEvent<HTMLElement>,
    conv: ChatConversationSummary,
    isPinned: boolean,
  ) {
    const isProtected = isProtectedDefaultConversation(conv.conversationId, conv)
    const isArchived = Boolean(conv.archivedAt)
    openContextMenu(
      event,
      [
        {
          id: "session-pin",
          label: isPinned ? "取消置顶" : "置顶对话",
          icon: isPinned ? <PinOff size={12.5} /> : <Pin size={12.5} />,
          onSelect: () => togglePinnedSession(conv.conversationId),
        },
        {
          id: "session-rename",
          label: "重命名",
          icon: <Pencil size={12.5} />,
          onSelect: () => {
            setRenamingSessionId(conv.conversationId)
            setRenameSessionDraft(conv.title)
          },
        },
        {
          id: "session-copy-title",
          label: "复制标题",
          icon: <Copy size={12.5} />,
          onSelect: () => writeClipboardText(conv.title),
        },
        { type: "separator", id: "session-sep-1" },
        isArchived
          ? {
              id: "session-restore",
              label: "恢复对话",
              icon: <RotateCcw size={12.5} />,
              disabled: conversationMutating,
              onSelect: () => void restoreConversation(conv.conversationId),
            }
          : {
              id: "session-archive",
              label: isProtected ? "默认对话不可归档" : "归档对话",
              icon: <Archive size={12.5} />,
              danger: !isProtected,
              disabled: isProtected || conversationMutating,
              onSelect: () => void archiveConversation(conv.conversationId, { switchIfActive: true }),
            },
      ],
      { label: `对话操作：${conv.title}` },
    )
  }

  async function handleSidebarProjectStatus(project: RuntimeProject, status: RuntimeProjectStatus) {
    try {
      await changeRuntimeProjectStatus({
        id: project.id,
        status,
        reason: buildProjectStatusReason(project.name, status),
      })
      await refreshRuntime()
    } catch {
      /* Keep sidebar quiet if status transition is blocked (e.g. open todos). */
    }
  }

  function handleProjectContextMenu(
    event: ReactMouseEvent<HTMLElement>,
    project: RuntimeProject,
    isPinned: boolean,
  ) {
    const openCount = runtimeTodos.filter(
      (todo) => todo.project_id === project.id && (todo.status === "open" || todo.status === "waiting"),
    ).length
    openContextMenu(
      event,
      [
        {
          id: "project-open",
          label: "打开详情",
          icon: <ExternalLink size={12.5} />,
          onSelect: () => router.push(`/plan?project=${encodeURIComponent(project.id)}`),
        },
        {
          id: "project-pin",
          label: isPinned ? "取消置顶" : "置顶项目",
          icon: isPinned ? <PinOff size={12.5} /> : <Pin size={12.5} />,
          onSelect: () => togglePinnedProject(project.id),
        },
        {
          id: "project-copy-name",
          label: "复制名称",
          icon: <Copy size={12.5} />,
          onSelect: () => writeClipboardText(project.name),
        },
        { type: "separator", id: "project-sep-1" },
        {
          id: "project-status-active",
          label: "设为进行中",
          icon: <CirclePlay size={12.5} />,
          disabled: project.status === "active",
          onSelect: () => handleSidebarProjectStatus(project, "active"),
        },
        {
          id: "project-status-paused",
          label: "暂停项目",
          icon: <CirclePause size={12.5} />,
          disabled: project.status === "paused",
          onSelect: () => handleSidebarProjectStatus(project, "paused"),
        },
        {
          id: "project-status-done",
          label: openCount > 0 ? `标记完成（尚有 ${openCount} 项待办）` : "标记完成",
          icon: <Check size={12.5} />,
          disabled: project.status === "done" || openCount > 0,
          onSelect: () => handleSidebarProjectStatus(project, "done"),
        },
      ],
      { label: `项目操作：${project.name}` },
    )
  }

  const effectiveOnline = apiOnline !== null ? apiOnline : !(runtimeErrors.todos && runtimeErrors.projects)
  const systemActive = isSystemRoute(pathname)
  const hasDesktopUpdate = isDesktop && Boolean(updateCheck?.available)
  const systemHref = hasDesktopUpdate ? DESKTOP_UPDATE_HREF : "/system"
  const systemTitle = hasDesktopUpdate ? "系统 · 有新版本" : "系统"
  const systemAriaLabel = hasDesktopUpdate ? "系统 · 有新版本" : "系统设置"
  const projectRouteActive = pathname === "/plan" && Boolean(activeProjectId)
  const chatRouteActive = pathname === "/" || pathname === "/ai"

  const handleAvatarFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file || avatarBusy) return

    setAvatarBusy(true)
    setAvatarFeedback(null)
    try {
      const processed = await processAvatarFile(file)
      const saved = await uploadProfileAvatar(processed.dataUrl)
      setAvatarDataUrl(saved.dataUrl)
      if (saved.degraded) {
        setAvatarFeedback({ tone: "info", text: "已保存到本地" })
      } else {
        setAvatarMenuOpen(false)
      }
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : "更换头像失败，请重试"
      setAvatarFeedback({ tone: "error", text: message })
    } finally {
      setAvatarBusy(false)
    }
  }

  const handleResetAvatar = async () => {
    if (avatarBusy) return
    setAvatarBusy(true)
    setAvatarFeedback(null)
    try {
      await resetProfileAvatar()
      setAvatarDataUrl(null)
      setAvatarMenuOpen(false)
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : "恢复默认头像失败"
      setAvatarFeedback({ tone: "error", text: message })
    } finally {
      setAvatarBusy(false)
    }
  }

  const sectionDrag = usePointerReorder<
    { sectionId: SidebarSectionId; label: string },
    SectionSwapDropTarget<SidebarSectionId>
  >({
    resolveTarget: (_clientX, clientY, payload) => {
      const container = sidebarScrollRef.current
      if (!container) return { target: null }
      const nodes = Array.from(container.querySelectorAll<HTMLElement>("[data-sidebar-section]"))
      const sections: Array<{ id: SidebarSectionId; rect: DOMRect }> = []
      for (const node of nodes) {
        const id = node.dataset.sidebarSection
        if (id === "sessions" || id === "projects") {
          sections.push({ id, rect: node.getBoundingClientRect() })
        }
      }
      return {
        target: computeSectionSwapTarget({
          clientY,
          sourceId: payload.sectionId,
          sections,
        }),
      }
    },
    onCommit: (payload, target) => {
      if (target.targetId !== payload.sectionId) {
        swapSidebarSections()
      }
    },
  })

  const itemDrag = usePointerReorder<
    { kind: SidebarSectionId; id: string; label: string; pinned: boolean },
    PointerDropTarget<SidebarSectionId>
  >({
    resolveTarget: (clientX, clientY, payload) => {
      const container = sidebarScrollRef.current
      if (!container) return { target: null }
      const attr = payload.kind === "sessions" ? "data-sidebar-session-id" : "data-sidebar-project-id"
      const nodes = Array.from(container.querySelectorAll<HTMLElement>(`[${attr}]`))
      const items: PointerReorderTargetRect<SidebarSectionId>[] = []
      for (const node of nodes) {
        const id = payload.kind === "sessions" ? node.dataset.sidebarSessionId : node.dataset.sidebarProjectId
        if (!id) continue
        items.push({ id, containerId: payload.kind, rect: node.getBoundingClientRect() })
      }
      const pinnedSet = new Set(payload.kind === "sessions" ? pinnedSessionIds : pinnedProjectIds)
      const canDropOnItem = (targetId: string) => pinnedSet.has(targetId) === payload.pinned

      if (isHoveringDisallowedItem(clientY, payload.id, items, canDropOnItem)) {
        return {
          target: null,
          blockedHint: payload.pinned ? "仅限置顶区内排序" : "仅限普通区内排序",
        }
      }

      return {
        target: computeVerticalDropTarget({
          clientX,
          clientY,
          sourceId: payload.id,
          items,
          canDropOnItem,
        }),
        blockedHint: null,
      }
    },
    onCommit: (payload, target) => {
      if (!target.targetId || target.edge === "empty") return
      if (payload.kind === "sessions") {
        const visibleIds = sortedSessions.map((item) => item.conversationId)
        const nextOrder = reorderIdsByDropEdge(
          visibleIds,
          pinnedSessionIds,
          payload.id,
          target.targetId,
          target.edge,
        )
        if (nextOrder) commitSessionOrder(nextOrder)
      } else {
        const visibleIds = sortedProjects.map((item) => item.id)
        const nextOrder = reorderIdsByDropEdge(
          visibleIds,
          pinnedProjectIds,
          payload.id,
          target.targetId,
          target.edge,
        )
        if (nextOrder) commitProjectOrder(nextOrder)
      }
    },
  })

  function renderSectionDragGrip(sectionId: SidebarSectionId) {
    const isSessions = sectionId === "sessions"
    const label = isSessions ? "对话分组" : "项目分组"
    const isActive = sectionDrag.activeDrag?.payload.sectionId === sectionId
    return (
      <span
        className={`sidebar-section-drag-grip${isActive ? " is-active" : ""}`}
        data-sidebar-section-grip={sectionId}
        title={isSessions ? "拖拽与项目分组互换顺序" : "拖拽与对话分组互换顺序"}
        aria-label={isSessions ? "拖拽调整对话分组顺序" : "拖拽调整项目分组顺序"}
        onPointerDown={(event) => sectionDrag.beginDrag(event, { sectionId, label })}
      >
        <GripVertical size={11} strokeWidth={1.9} aria-hidden="true" />
      </span>
    )
  }

  function renderItemDragGrip(kind: SidebarSectionId, id: string, title: string, pinned: boolean) {
    const isActive = itemDrag.activeDrag?.payload.kind === kind && itemDrag.activeDrag.payload.id === id
    return (
      <span
        className={`sidebar-item-drag-grip${isActive ? " is-active" : ""}`}
        data-sidebar-item-grip={kind}
        data-sidebar-item-id={id}
        title={pinned ? "拖拽调整置顶区排序（仅限置顶区内）" : "拖拽调整排序（仅限普通区内）"}
        aria-label={`拖拽排序：${title}`}
        onPointerDown={(event) => itemDrag.beginDrag(event, { kind, id, label: title, pinned })}
      >
        <GripVertical size={10} strokeWidth={1.9} aria-hidden="true" />
      </span>
    )
  }

  async function handleNewSessionClick() {
    if (conversationMutating) return
    const created = await createConversation()
    if (created && !chatRouteActive) {
      router.push("/")
    }
  }

  function renderSessionsSection() {
    if (collapsed) {
      return (
        <section
          key="sessions"
          className="sidebar-section sidebar-sessions-collapsed-section"
          data-sidebar-section="sessions"
          aria-label="对话"
        >
          <button
            type="button"
            title="对话与历史"
            aria-label="打开对话历史"
            className={`nav-item sidebar-collapsed-section-btn${chatRouteActive ? " active" : ""}`}
            onClick={openHistoryModal}
          >
            <MessageSquare size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </section>
      )
    }

    const pinnedSet = new Set(pinnedSessionIds)
    const isDraggingThisSection = sectionDrag.activeDrag?.payload.sectionId === "sessions"
    const sectionTargetEdge = sectionDrag.activeDrag?.target?.targetId === "sessions"
      ? sectionDrag.activeDrag.target.edge
      : null

    return (
      <section
        key="sessions"
        data-sidebar-section="sessions"
        className={`sidebar-section sidebar-sessions-section${sidebarSessionsCollapsed ? " is-collapsed" : ""}${isDraggingThisSection ? " is-pointer-dragging" : ""}${sectionTargetEdge ? ` is-section-drop-${sectionTargetEdge}` : ""}`}
        aria-label="对话列表"
      >
        <div className="sidebar-section-head">
          {renderSectionDragGrip("sessions")}
          <button
            type="button"
            className="sidebar-section-toggle"
            data-sidebar-sessions-toggle="true"
            aria-expanded={!sidebarSessionsCollapsed}
            aria-controls={sessionsListId}
            title={sidebarSessionsCollapsed ? "展开对话" : "收起对话"}
            onClick={toggleSidebarSessionsCollapsed}
          >
            <ChevronRight
              size={11}
              strokeWidth={2}
              className={`sidebar-section-chevron${sidebarSessionsCollapsed ? "" : " is-open"}`}
              aria-hidden="true"
            />
            <span>对话</span>
          </button>
          <div className="sidebar-section-actions">
            <button
              type="button"
              className="sidebar-section-action sidebar-section-swap-btn"
              data-sidebar-section-swap="sessions"
              title="与项目分组互换位置"
              aria-label="与项目分组互换位置"
              onClick={swapSidebarSections}
            >
              <ArrowUpDown size={10.5} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="sidebar-section-action"
              title="历史对话"
              aria-label="历史对话"
              onClick={openHistoryModal}
            >
              <History size={11.5} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="sidebar-section-action"
              title="新建对话"
              aria-label="新建对话"
              disabled={conversationMutating}
              onClick={() => void handleNewSessionClick()}
            >
              <Plus size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </div>

        {!sidebarSessionsCollapsed ? (
          <nav id={sessionsListId} className="nav-group sidebar-sessions-list" aria-label="近期对话">
            {sortedSessions.length > 0 ? (
              sortedSessions.map((conv) => {
                const isPinned = pinnedSet.has(conv.conversationId)
                const isActive = chatRouteActive && activeConversationId === conv.conversationId
                const isDraggingRow =
                  itemDrag.activeDrag?.payload.kind === "sessions"
                  && itemDrag.activeDrag.payload.id === conv.conversationId
                const rowDropEdge =
                  itemDrag.activeDrag?.payload.kind === "sessions"
                  && itemDrag.activeDrag.target?.targetId === conv.conversationId
                  && itemDrag.activeDrag.target.edge !== "empty"
                    ? itemDrag.activeDrag.target.edge
                    : null
                const isRenaming = renamingSessionId === conv.conversationId
                return (
                  <div
                    key={conv.conversationId}
                    data-sidebar-session-id={conv.conversationId}
                    data-pinned={isPinned ? "true" : "false"}
                    className={`sidebar-sortable-row${isActive ? " active" : ""}${isPinned ? " is-pinned" : ""}${isDraggingRow ? " is-pointer-dragging" : ""}${rowDropEdge ? ` is-drop-${rowDropEdge}` : ""}`}
                    onContextMenu={(event) => {
                      if (isRenaming) return
                      handleSessionContextMenu(event, conv, isPinned)
                    }}
                  >
                    {isRenaming ? (
                      <form
                        className="sidebar-inline-rename-form"
                        onSubmit={(event) => void submitSidebarSessionRename(event, conv.conversationId)}
                      >
                        <input
                          ref={renameSessionInputRef}
                          type="text"
                          maxLength={60}
                          value={renameSessionDraft}
                          aria-label="重命名对话"
                          onChange={(event) => setRenameSessionDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              event.preventDefault()
                              setRenamingSessionId(null)
                            }
                          }}
                        />
                        <button type="submit" className="sidebar-inline-rename-btn" aria-label="保存标题">
                          <Check size={10.5} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="sidebar-inline-rename-btn"
                          aria-label="取消重命名"
                          onClick={() => setRenamingSessionId(null)}
                        >
                          <X size={10.5} aria-hidden="true" />
                        </button>
                      </form>
                    ) : (
                      <>
                        {renderItemDragGrip("sessions", conv.conversationId, conv.title, isPinned)}
                        <button
                          type="button"
                          className={`nav-item sidebar-session-item${isActive ? " active" : ""}`}
                          title={conv.title}
                          aria-current={isActive ? "page" : undefined}
                          onClick={() => {
                            selectConversation(conv.conversationId, conv)
                            if (!chatRouteActive) router.push("/")
                          }}
                        >
                          <MessageSquare size={12.5} strokeWidth={1.7} aria-hidden="true" />
                          <span className="sidebar-item-ellipsis">{conv.title}</span>
                        </button>
                        <button
                          type="button"
                          className={`sidebar-pin-btn${isPinned ? " is-pinned" : ""}`}
                          data-pin-toggle="session"
                          aria-pressed={isPinned}
                          title={isPinned ? "取消置顶" : "置顶对话"}
                          aria-label={isPinned ? `取消置顶对话：${conv.title}` : `置顶对话：${conv.title}`}
                          onClick={(event) => {
                            event.stopPropagation()
                            togglePinnedSession(conv.conversationId)
                          }}
                        >
                          <Pin size={10.5} strokeWidth={1.9} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                )
              })
            ) : (
              <button
                type="button"
                className="nav-item sidebar-project-empty"
                disabled={conversationMutating}
                onClick={() => void handleNewSessionClick()}
              >
                <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>新建对话</span>
              </button>
            )}
          </nav>
        ) : null}
      </section>
    )
  }

  function renderProjectsSection() {
    if (collapsed) {
      return (
        <section
          key="projects"
          className="sidebar-section sidebar-projects-collapsed-section"
          data-sidebar-section="projects"
          aria-label="项目"
        >
          <Link
            href="/plan?tab=projects"
            title="项目"
            aria-label="项目"
            aria-current={projectRouteActive ? "page" : undefined}
            className={`nav-item sidebar-projects-collapsed-link${projectRouteActive ? " active" : ""}`}
          >
            <FolderKanban size={15} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </section>
      )
    }

    const pinnedSet = new Set(pinnedProjectIds)
    const isDraggingThisSection = sectionDrag.activeDrag?.payload.sectionId === "projects"
    const sectionTargetEdge = sectionDrag.activeDrag?.target?.targetId === "projects"
      ? sectionDrag.activeDrag.target.edge
      : null

    return (
      <section
        key="projects"
        data-sidebar-section="projects"
        className={`sidebar-section sidebar-projects-section${sidebarProjectsCollapsed ? " is-collapsed" : ""}${isDraggingThisSection ? " is-pointer-dragging" : ""}${sectionTargetEdge ? ` is-section-drop-${sectionTargetEdge}` : ""}`}
        aria-label="活跃项目"
      >
        <div className="sidebar-section-head">
          {renderSectionDragGrip("projects")}
          <button
            type="button"
            className="sidebar-section-toggle"
            data-sidebar-projects-toggle="true"
            aria-expanded={!sidebarProjectsCollapsed}
            aria-controls={projectsListId}
            title={sidebarProjectsCollapsed ? "展开项目" : "收起项目"}
            onClick={toggleSidebarProjectsCollapsed}
          >
            <ChevronRight
              size={11}
              strokeWidth={2}
              className={`sidebar-section-chevron${sidebarProjectsCollapsed ? "" : " is-open"}`}
              aria-hidden="true"
            />
            <span>项目</span>
          </button>
          <div className="sidebar-section-actions">
            <button
              type="button"
              className="sidebar-section-action sidebar-section-swap-btn"
              data-sidebar-section-swap="projects"
              title="与对话分组互换位置"
              aria-label="与对话分组互换位置"
              onClick={swapSidebarSections}
            >
              <ArrowUpDown size={10.5} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <Link
              href="/plan?tab=projects&new=1"
              className="sidebar-section-action"
              title="新建项目"
              aria-label="新建项目"
            >
              <Plus size={12} strokeWidth={2} aria-hidden="true" />
            </Link>
          </div>
        </div>
        {!sidebarProjectsCollapsed ? (
          <nav id={projectsListId} className="nav-group sidebar-projects-list" aria-label="项目列表">
            {sortedProjects.length > 0 ? (
              sortedProjects.map((project) => {
                const selected = pathname === "/plan" && activeProjectId === project.id
                const isPinned = pinnedSet.has(project.id)
                const isDraggingRow =
                  itemDrag.activeDrag?.payload.kind === "projects"
                  && itemDrag.activeDrag.payload.id === project.id
                const rowDropEdge =
                  itemDrag.activeDrag?.payload.kind === "projects"
                  && itemDrag.activeDrag.target?.targetId === project.id
                  && itemDrag.activeDrag.target.edge !== "empty"
                    ? itemDrag.activeDrag.target.edge
                    : null
                return (
                  <div
                    key={project.id}
                    data-sidebar-project-id={project.id}
                    data-pinned={isPinned ? "true" : "false"}
                    className={`sidebar-sortable-row${selected ? " active" : ""}${isPinned ? " is-pinned" : ""}${isDraggingRow ? " is-pointer-dragging" : ""}${rowDropEdge ? ` is-drop-${rowDropEdge}` : ""}`}
                    onContextMenu={(event) => handleProjectContextMenu(event, project, isPinned)}
                  >
                    {renderItemDragGrip("projects", project.id, project.name, isPinned)}
                    <Link
                      href={`/plan?project=${encodeURIComponent(project.id)}`}
                      title={project.name}
                      aria-current={selected ? "page" : undefined}
                      className={`nav-item sidebar-project-item ${selected ? "active" : ""}`}
                    >
                      <FolderKanban size={13} strokeWidth={1.7} aria-hidden="true" />
                      <span className="sidebar-item-ellipsis">{project.name}</span>
                    </Link>
                    <button
                      type="button"
                      className={`sidebar-pin-btn${isPinned ? " is-pinned" : ""}`}
                      data-pin-toggle="project"
                      aria-pressed={isPinned}
                      title={isPinned ? "取消置顶" : "置顶项目"}
                      aria-label={isPinned ? `取消置顶项目：${project.name}` : `置顶项目：${project.name}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        togglePinnedProject(project.id)
                      }}
                    >
                      <Pin size={10.5} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  </div>
                )
              })
            ) : !runtimeLoading ? (
              <Link href="/plan?tab=projects&new=1" className="nav-item sidebar-project-empty">
                <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>新建项目</span>
              </Link>
            ) : null}
          </nav>
        ) : null}
      </section>
    )
  }

  return (
    <aside
      className={`sidebar left-sidebar workspace-sidebar${collapsed ? " is-collapsed" : ""}`}
      data-collapsed={collapsed ? "true" : "false"}
      aria-label="主导航"
    >
      <div className="sidebar-brand-row">
        <Link
          href="/"
          className="brand-mark"
          aria-label="返回工作台首页"
          title="Today"
        >
          <TodayBrandIcon />
          {!collapsed ? <span className="brand-wordmark">Today</span> : null}
        </Link>
        {!collapsed && !forceExpanded ? (
          <button
            type="button"
            className="sidebar-collapse-btn"
            data-sidebar-toggle="collapse"
            title="收起侧栏"
            aria-label="收起侧栏"
            aria-expanded={true}
            onClick={toggleSidebarCollapsed}
          >
            <PanelLeftClose size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div ref={sidebarScrollRef} className="sidebar-scroll">
        {/* Section 1: 5 Core Primary Navigation Items */}
        <nav className="nav-group sidebar-core-nav" aria-label="日常核心">
          {PRIMARY_NAV_ITEMS.map(({ id, href, label, icon: Icon, matches }) => {
            const active = matches(pathname, activeProjectId)
            const badge = id === "plan" && !runtimeLoading
              ? openRuntimeTodoCount
              : id === "review" && pendingProposalsCount > 0
                ? pendingProposalsCount
                : null
            const compactBadgeText = badge !== null && badge > 0
              ? (badge > 99 ? "99+" : String(badge))
              : null
            const accessibleLabel = id === "plan" && badge !== null
              ? `${label}，${badge} 项待处理`
              : id === "review" && badge !== null
                ? `${label}，${badge} 项待审提案`
                : label
            return (
              <Link
                key={id}
                href={href}
                aria-label={accessibleLabel}
                title={accessibleLabel}
                aria-current={active ? "page" : undefined}
                className={`nav-item ${active ? "active" : ""}`}
              >
                <Icon size={collapsed ? 15 : 14} strokeWidth={1.75} aria-hidden="true" />
                {!collapsed ? <span>{label}</span> : null}
                {!collapsed && badge !== null ? (
                  <span
                    className={`nav-count ${id === "review" ? "nav-count-accent" : ""}`}
                    aria-hidden="true"
                  >
                    {badge}
                  </span>
                ) : null}
                {collapsed && compactBadgeText !== null ? (
                  <span
                    className={`nav-count-compact ${id === "review" ? "nav-count-accent" : ""}`}
                    aria-hidden="true"
                  >
                    {compactBadgeText}
                  </span>
                ) : null}
              </Link>
            )
          })}
        </nav>

        {/* Section 2 & 3: Reorderable Collapsible Sessions & Active Projects (no Devices section) */}
        {sidebarSectionOrder.map((sectionId) =>
          sectionId === "sessions" ? renderSessionsSection() : renderProjectsSection(),
        )}
      </div>

      {/* Bottom fixed footer: personal avatar with 7px online status dot + System settings */}
      <div ref={avatarSectionRef} className="sidebar-footer sidebar-bottom-row">
        <button
          ref={avatarTriggerRef}
          type="button"
          className={`sidebar-avatar-trigger${avatarMenuOpen ? " active" : ""}`}
          aria-label={`个人头像（${effectiveOnline ? "在线" : "离线"}），点击更换头像`}
          title={`个人头像 · ${effectiveOnline ? "在线" : "离线"}`}
          aria-expanded={avatarMenuOpen}
          aria-haspopup="menu"
          onClick={() => {
            setAvatarFeedback(null)
            setAvatarMenuOpen((current) => !current)
          }}
        >
          <span className="sidebar-avatar-circle">
            {avatarDataUrl ? (
              <img src={avatarDataUrl} alt="个人头像" className="sidebar-avatar-img" />
            ) : (
              <span className="sidebar-avatar-fallback" aria-hidden="true">我</span>
            )}
          </span>
          <span
            className={`sidebar-avatar-status-dot ${effectiveOnline ? "online" : "offline"}`}
            aria-hidden="true"
          />
        </button>

        <Link
          href={systemHref}
          aria-current={systemActive ? "page" : undefined}
          aria-label={systemAriaLabel}
          title={systemTitle}
          className={`sidebar-bottom-system-link ${systemActive ? "active" : ""}${hasDesktopUpdate ? " has-update" : ""}`}
          onClick={() => {
            if (hasDesktopUpdate && typeof window !== "undefined") {
              window.dispatchEvent(new Event(DESKTOP_UPDATE_FOCUS_EVENT))
            }
          }}
        >
          <Settings size={collapsed ? 14 : 13} strokeWidth={1.75} aria-hidden="true" />
          {!collapsed ? <span>系统</span> : null}
          {hasDesktopUpdate ? (
            <span className="sidebar-system-update-dot" aria-hidden="true" />
          ) : null}
        </Link>

        <input
          ref={avatarFileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(event) => void handleAvatarFileSelected(event)}
        />

        {avatarMenuOpen ? (
          <div className="sidebar-avatar-popover" role="menu" aria-label="个人头像菜单">
            <div className="sidebar-avatar-popover-head">
              <span className="sidebar-avatar-preview">
                {avatarDataUrl ? (
                  <img src={avatarDataUrl} alt="当前头像" className="sidebar-avatar-img" />
                ) : (
                  <span className="sidebar-avatar-fallback" aria-hidden="true">我</span>
                )}
              </span>
              <span className="sidebar-avatar-popover-status">
                <span className={`sidebar-status-dot ${effectiveOnline ? "online" : "offline"}`} aria-hidden="true" />
                <span>{effectiveOnline ? "在线" : "离线"}</span>
              </span>
            </div>

            <div className="sidebar-avatar-popover-actions">
              <button
                type="button"
                role="menuitem"
                className="sidebar-avatar-menu-item"
                disabled={avatarBusy}
                onClick={() => {
                  setAvatarFeedback(null)
                  avatarFileInputRef.current?.click()
                }}
              >
                <ImagePlus size={12.5} strokeWidth={1.75} aria-hidden="true" />
                <span>{avatarBusy ? "处理中…" : "更换头像"}</span>
              </button>

              {avatarDataUrl ? (
                <button
                  type="button"
                  role="menuitem"
                  className="sidebar-avatar-menu-item danger"
                  disabled={avatarBusy}
                  onClick={() => void handleResetAvatar()}
                >
                  <RotateCcw size={12.5} strokeWidth={1.75} aria-hidden="true" />
                  <span>恢复默认</span>
                </button>
              ) : null}
            </div>

            {avatarFeedback ? (
              <p
                className={`sidebar-avatar-feedback${avatarFeedback.tone === "error" ? " is-error" : ""}`}
                role={avatarFeedback.tone === "error" ? "alert" : "status"}
              >
                {avatarFeedback.text}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {sectionDrag.activeDrag ? (
        <div
          className="pointer-drag-preview"
          data-pointer-drag-preview="sidebar-section"
          role="status"
          aria-live="polite"
          style={{
            transform: `translate3d(${Math.round(sectionDrag.activeDrag.clientX + 12)}px, ${Math.round(sectionDrag.activeDrag.clientY + 12)}px, 0)`,
          }}
        >
          <GripVertical size={11} aria-hidden="true" />
          <span className="pointer-drag-preview-label">{sectionDrag.activeDrag.payload.label}</span>
        </div>
      ) : null}

      {itemDrag.activeDrag ? (
        <div
          className={`pointer-drag-preview${itemDrag.activeDrag.blockedHint ? " is-blocked" : ""}`}
          data-pointer-drag-preview="sidebar-item"
          role="status"
          aria-live="polite"
          style={{
            transform: `translate3d(${Math.round(itemDrag.activeDrag.clientX + 12)}px, ${Math.round(itemDrag.activeDrag.clientY + 12)}px, 0)`,
          }}
        >
          <GripVertical size={11} aria-hidden="true" />
          <span className="pointer-drag-preview-label">{itemDrag.activeDrag.payload.label}</span>
          {itemDrag.activeDrag.blockedHint ? (
            <small className="pointer-drag-preview-hint">{itemDrag.activeDrag.blockedHint}</small>
          ) : null}
        </div>
      ) : null}
    </aside>
  )
}

function SidebarWithParams() {
  const searchParams = useSearchParams()
  const activeProjectId = searchParams.get("project") ?? ""
  return <SidebarContent activeProjectId={activeProjectId} />
}

/** Plan B/v1.5.0 collapsible workspace sidebar: Core 5 + Reorderable Collapsible Sessions & Projects with Pinning + Avatar/System footer. */
export function WorkspaceSidebar() {
  return (
    <Suspense fallback={<SidebarContent activeProjectId="" />}>
      <SidebarWithParams />
    </Suspense>
  )
}
