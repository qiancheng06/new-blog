"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import {
  Download,
  Keyboard,
  MessageCircle,
  Moon,
  PanelLeftOpen,
  PanelRight,
  Search,
  Sparkles,
  Sun,
  X,
} from "lucide-react"
import { GlobalQuickCapture } from "@/features/captures/GlobalQuickCapture"
import { ReminderBellPopover } from "@/features/reminders/ReminderBellPopover"
import { CommandPaletteModal } from "@/features/hotkeys/CommandPaletteModal"
import { HotkeysHelpModal } from "@/features/hotkeys/HotkeysHelpModal"
import {
  detectHotkeyPlatform,
  formatHotkeyDisplay,
  getEffectiveHotkeys,
  HOTKEY_FOCUS_AGENT_EVENT,
  HOTKEY_FOCUS_TODO_EVENT,
  HOTKEY_QUICK_CAPTURE_EVENT,
  matchHotkeyCommand,
  readHotkeyOverrides,
  WORKSPACE_HOTKEYS_CHANGE_EVENT,
  type HotkeyCommandId,
  type HotkeyOverrides,
  type HotkeyPlatform,
} from "@/features/hotkeys/hotkeys"
import { ChatDock } from "@/features/chat/ChatDock"
import { ConversationHistoryModal } from "@/features/chat/ConversationHistoryModal"
import { WorkspaceChatProvider } from "@/features/chat/WorkspaceChatProvider"
import {
  AI_API_KEY_SESSION_KEY,
  AI_SETTINGS_KEY,
  defaultAiSettings,
  parseAiSettings,
  type AiSettingsConfig,
} from "@/features/chat/aiSettings"
import { CLIENT_DOWNLOADS_FOCUS_EVENT, CLIENT_DOWNLOADS_HREF } from "@/features/releases/releasesApi"
import {
  isDesktopBundleBuild,
  isLegacyRemoteDesktopShell,
  listenDesktopQuickCapture,
} from "@/shared/desktop/desktopBridge"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
import {
  detectClientWorkspaceRuntimeMode,
  getBuildWorkspaceRuntimeMode,
  type WorkspaceRuntimeMode,
} from "@/shared/runtime/workspaceRuntime"
import {
  computeEffectiveShellWidths,
  defaultWorkspaceAppearance,
  parseWorkspaceAppearance,
  readWorkspaceAppearance,
  RIGHT_RAIL_WIDTH_AGENT_DEFAULT,
  RIGHT_RAIL_WIDTH_MAX,
  RIGHT_RAIL_WIDTH_MIN,
  RIGHT_RAIL_WIDTH_TODAY_DEFAULT,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  swapSidebarSectionOrder,
  TODAY_SPLIT_PERCENT_DEFAULT,
  toggleWorkspaceHomeLayoutValue,
  toggleWorkspaceSidebarPin,
  toggleWorkspaceTodayCardCollapsed,
  updateWorkspaceHomeLayout,
  updateWorkspacePaneLayout,
  updateWorkspaceSidebarCollapsed,
  updateWorkspaceSidebarItemOrder,
  updateWorkspaceSidebarProjectsCollapsed,
  updateWorkspaceSidebarSectionOrder,
  updateWorkspaceSidebarSessionsCollapsed,
  updateWorkspaceTodayCardHeight,
  updateWorkspaceTodayColumnCards,
  WORKSPACE_APPEARANCE_CHANGE_EVENT,
  WORKSPACE_APPEARANCE_KEY,
  type SidebarSectionId,
  type TodayCardId,
  type TodayColumnCards,
  type WorkspaceHomeLayout,
  type WorkspaceTodayCardHeights,
  type WorkspaceTodayCardKey,
} from "./appearance"
import { DesktopPairingGate, useDesktopSession } from "./DesktopPairingGate"
import { KnowledgeEntry } from "../knowledge-library/KnowledgeLibrary"
import {
  closeWindow,
  getWindowMaximized,
  isTauriDesktop,
  minimizeWindow,
  resolveTopbarMouseDownAction,
  startWindowDragging,
  subscribeWindowMaximized,
  toggleMaximizeWindow,
} from "./desktopWindowControls"
import { MobileWorkspaceNav } from "./MobileWorkspaceNav"
import { PaneResizeHandle } from "./PaneResizeHandle"
import { WebMinimalPortal } from "./WebMinimalPortal"
import { WorkspaceContextMenuProvider } from "./WorkspaceContextMenu"
import { WorkspaceDataProvider } from "./WorkspaceDataProvider"
import { WorkspaceSidebar } from "./WorkspaceSidebar"

interface ApplicationFrameProps {
  children: ReactNode
  className?: string
}

export interface WorkspaceShellControls {
  aiSettings: AiSettingsConfig
  todayRailOpen: boolean
  setTodayRailOpen: (next: boolean | ((current: boolean) => boolean)) => void
  toggleTodayRail: () => void
  homeLayout: WorkspaceHomeLayout
  setHomeLayout: (next: WorkspaceHomeLayout) => void
  toggleHomeLayout: () => void
  sidebarCollapsed: boolean
  setSidebarCollapsed: (next: boolean) => void
  toggleSidebarCollapsed: () => void
  sidebarSessionsCollapsed: boolean
  toggleSidebarSessionsCollapsed: () => void
  sidebarProjectsCollapsed: boolean
  setSidebarProjectsCollapsed: (next: boolean) => void
  toggleSidebarProjectsCollapsed: () => void
  sidebarSectionOrder: SidebarSectionId[]
  setSidebarSectionOrder: (next: SidebarSectionId[]) => void
  swapSidebarSections: () => void
  pinnedSessionIds: string[]
  sessionOrder: string[]
  pinnedProjectIds: string[]
  projectOrder: string[]
  togglePinnedSession: (sessionId: string) => void
  commitSessionOrder: (orderedIds: string[]) => void
  togglePinnedProject: (projectId: string) => void
  commitProjectOrder: (orderedIds: string[]) => void
  effectiveRightWidth: number
  requestedRightWidth: number
  previewRightWidth: (nextWidth: number) => number
  commitRightWidth: (nextWidth: number) => void
  resetRightWidth: () => void
  restoreShellCssVars: () => void
  setIsResizing: (resizing: boolean) => void
  todayCenterSplitPercent: number
  commitTodayCenterSplitPercent: (nextPercent: number) => void
  resetTodayCenterSplitPercent: () => void
  todayCardHeights: WorkspaceTodayCardHeights
  commitTodayCardHeight: (cardKey: WorkspaceTodayCardKey, heightPx: number | null) => void
  todayColumnCards: TodayColumnCards
  commitTodayColumnCards: (next: TodayColumnCards) => void
  collapsedTodayCards: TodayCardId[]
  toggleTodayCardCollapsed: (cardId: TodayCardId) => void
}

const WorkspaceShellControlsContext = createContext<WorkspaceShellControls | null>(null)

export function useWorkspaceShellControls(): WorkspaceShellControls {
  const ctx = useContext(WorkspaceShellControlsContext)
  if (!ctx) {
    return {
      aiSettings: defaultAiSettings,
      todayRailOpen: true,
      setTodayRailOpen: () => {},
      toggleTodayRail: () => {},
      homeLayout: defaultWorkspaceAppearance.homeLayout,
      setHomeLayout: () => {},
      toggleHomeLayout: () => {},
      sidebarCollapsed: defaultWorkspaceAppearance.sidebarCollapsed,
      setSidebarCollapsed: () => {},
      toggleSidebarCollapsed: () => {},
      sidebarSessionsCollapsed: defaultWorkspaceAppearance.sidebarSessionsCollapsed,
      toggleSidebarSessionsCollapsed: () => {},
      sidebarProjectsCollapsed: defaultWorkspaceAppearance.sidebarProjectsCollapsed,
      setSidebarProjectsCollapsed: () => {},
      toggleSidebarProjectsCollapsed: () => {},
      sidebarSectionOrder: defaultWorkspaceAppearance.sidebarSectionOrder,
      setSidebarSectionOrder: () => {},
      swapSidebarSections: () => {},
      pinnedSessionIds: [],
      sessionOrder: [],
      pinnedProjectIds: [],
      projectOrder: [],
      togglePinnedSession: () => {},
      commitSessionOrder: () => {},
      togglePinnedProject: () => {},
      commitProjectOrder: () => {},
      effectiveRightWidth: RIGHT_RAIL_WIDTH_TODAY_DEFAULT,
      requestedRightWidth: RIGHT_RAIL_WIDTH_TODAY_DEFAULT,
      previewRightWidth: (nextWidth) => nextWidth,
      commitRightWidth: () => {},
      resetRightWidth: () => {},
      restoreShellCssVars: () => {},
      setIsResizing: () => {},
      todayCenterSplitPercent: TODAY_SPLIT_PERCENT_DEFAULT,
      commitTodayCenterSplitPercent: () => {},
      resetTodayCenterSplitPercent: () => {},
      todayCardHeights: {},
      commitTodayCardHeight: () => {},
      todayColumnCards: defaultWorkspaceAppearance.todayColumnCards,
      commitTodayColumnCards: () => {},
      collapsedTodayCards: [],
      toggleTodayCardCollapsed: () => {},
    }
  }
  return ctx
}

const LEGACY_DESKTOP_BANNER_DISMISSED_KEY = "persona.workspace.legacyDesktopBannerDismissed"
const COLLAPSED_LEFT_WIDTH = 56

function sameCardHeights(a: WorkspaceTodayCardHeights, b: WorkspaceTodayCardHeights): boolean {
  return a.todos === b.todos && a.study === b.study && a.calendar === b.calendar
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function sameTodayColumnCards(a: TodayColumnCards, b: TodayColumnCards): boolean {
  return sameStringArray(a.left, b.left) && sameStringArray(a.right, b.right)
}

export function ApplicationFrame(props: ApplicationFrameProps) {
  const [runtimeMode, setRuntimeMode] = useState<WorkspaceRuntimeMode>(() => getBuildWorkspaceRuntimeMode())

  useEffect(() => {
    const detected = detectClientWorkspaceRuntimeMode()
    setRuntimeMode((current) => (current === detected ? current : detected))
  }, [])

  if (runtimeMode === "web-portal") {
    return <WebMinimalPortal />
  }

  return (
    <DesktopPairingGate>
      <WorkspaceDataProvider>
        <WorkspaceFrame {...props} />
      </WorkspaceDataProvider>
    </DesktopPairingGate>
  )
}

/** Plan B unified warm-sage desktop shell with resizable panes, narrow-window clamping, & default-collapsed module dock. */
function WorkspaceFrame({ children, className = "" }: ApplicationFrameProps) {
  const { isDesktop } = useDesktopSession()
  const router = useRouter()
  const pathname = normalizeWorkspacePathname(usePathname())
  const isHome = pathname === "/"
  const isFullAiChat = pathname === "/ai"
  const allowRightCompanionDock = !isHome && !isFullAiChat

  const [dark, setDark] = useState(false)
  const [hotkeyPlatform, setHotkeyPlatform] = useState<HotkeyPlatform>("windows")
  const [hotkeyOverrides, setHotkeyOverrides] = useState<HotkeyOverrides>({})
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [hotkeysHelpOpen, setHotkeysHelpOpen] = useState(false)
  const [tauriDesktop, setTauriDesktop] = useState(() => isDesktopBundleBuild())
  const [legacyRemoteDesktopBannerOpen, setLegacyRemoteDesktopBannerOpen] = useState(false)
  const [windowMaximized, setWindowMaximized] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [desktopAssistantOpen, setDesktopAssistantOpen] = useState(false)
  const [todayRailOpen, setTodayRailOpen] = useState(true)
  const [homeLayout, setHomeLayoutState] = useState<WorkspaceHomeLayout>(defaultWorkspaceAppearance.homeLayout)
  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(defaultWorkspaceAppearance.sidebarCollapsed)
  const [sidebarSessionsCollapsed, setSidebarSessionsCollapsedState] = useState<boolean>(
    defaultWorkspaceAppearance.sidebarSessionsCollapsed,
  )
  const [sidebarProjectsCollapsed, setSidebarProjectsCollapsedState] = useState<boolean>(
    defaultWorkspaceAppearance.sidebarProjectsCollapsed,
  )
  const [sidebarSectionOrder, setSidebarSectionOrderState] = useState<SidebarSectionId[]>(
    defaultWorkspaceAppearance.sidebarSectionOrder,
  )
  const [pinnedSessionIds, setPinnedSessionIds] = useState<string[]>([])
  const [sessionOrder, setSessionOrder] = useState<string[]>([])
  const [pinnedProjectIds, setPinnedProjectIds] = useState<string[]>([])
  const [projectOrder, setProjectOrder] = useState<string[]>([])
  const [sidebarWidth, setSidebarWidth] = useState<number>(defaultWorkspaceAppearance.sidebarWidth)
  const [rightRailWidthToday, setRightRailWidthToday] = useState<number>(defaultWorkspaceAppearance.rightRailWidthToday)
  const [rightRailWidthAgent, setRightRailWidthAgent] = useState<number>(defaultWorkspaceAppearance.rightRailWidthAgent)
  const [todayCenterSplitPercent, setTodayCenterSplitPercentState] = useState<number>(
    defaultWorkspaceAppearance.todayCenterSplitPercent,
  )
  const [todayCardHeights, setTodayCardHeightsState] = useState<WorkspaceTodayCardHeights>(
    defaultWorkspaceAppearance.todayCardHeights,
  )
  const [todayColumnCards, setTodayColumnCardsState] = useState<TodayColumnCards>(
    defaultWorkspaceAppearance.todayColumnCards,
  )
  const [collapsedTodayCards, setCollapsedTodayCardsState] = useState<TodayCardId[]>(
    defaultWorkspaceAppearance.collapsedTodayCards,
  )
  const [viewportWidth, setViewportWidth] = useState<number | null>(null)
  const [isResizing, setIsResizing] = useState(false)
  const [aiSettings, setAiSettings] = useState(defaultAiSettings)

  const searchRef = useRef<HTMLInputElement>(null)
  const assistantTriggerRef = useRef<HTMLButtonElement>(null)
  const desktopAssistantTriggerRef = useRef<HTMLButtonElement>(null)
  const assistantPanelRef = useRef<HTMLDivElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragStartLeftRef = useRef<number>(SIDEBAR_WIDTH_DEFAULT)
  const liveLeftWidthRef = useRef<number>(SIDEBAR_WIDTH_DEFAULT)
  const dragStartRightRef = useRef<number>(RIGHT_RAIL_WIDTH_AGENT_DEFAULT)
  const liveRightWidthRef = useRef<number>(RIGHT_RAIL_WIDTH_AGENT_DEFAULT)

  const toggleTodayRail = useCallback(() => {
    setTodayRailOpen((current) => !current)
  }, [])

  const setHomeLayout = useCallback((next: WorkspaceHomeLayout) => {
    const saved = updateWorkspaceHomeLayout(next)
    setHomeLayoutState(saved.homeLayout)
  }, [])

  const toggleHomeLayout = useCallback(() => {
    const current = readWorkspaceAppearance().homeLayout
    const saved = updateWorkspaceHomeLayout(toggleWorkspaceHomeLayoutValue(current))
    setHomeLayoutState(saved.homeLayout)
  }, [])

  const setSidebarCollapsed = useCallback((next: boolean) => {
    const saved = updateWorkspaceSidebarCollapsed(next)
    setSidebarCollapsedState(saved.sidebarCollapsed)
  }, [])

  const toggleSidebarCollapsed = useCallback(() => {
    const current = readWorkspaceAppearance().sidebarCollapsed
    const saved = updateWorkspaceSidebarCollapsed(!current)
    setSidebarCollapsedState(saved.sidebarCollapsed)
  }, [])

  const setSidebarProjectsCollapsed = useCallback((next: boolean) => {
    const saved = updateWorkspaceSidebarProjectsCollapsed(next)
    setSidebarProjectsCollapsedState(saved.sidebarProjectsCollapsed)
  }, [])

  const toggleSidebarProjectsCollapsed = useCallback(() => {
    const current = readWorkspaceAppearance().sidebarProjectsCollapsed
    const saved = updateWorkspaceSidebarProjectsCollapsed(!current)
    setSidebarProjectsCollapsedState(saved.sidebarProjectsCollapsed)
  }, [])

  const toggleSidebarSessionsCollapsed = useCallback(() => {
    const current = readWorkspaceAppearance().sidebarSessionsCollapsed
    const saved = updateWorkspaceSidebarSessionsCollapsed(!current)
    setSidebarSessionsCollapsedState(saved.sidebarSessionsCollapsed)
  }, [])

  const setSidebarSectionOrder = useCallback((next: SidebarSectionId[]) => {
    const saved = updateWorkspaceSidebarSectionOrder(next)
    setSidebarSectionOrderState(saved.sidebarSectionOrder)
  }, [])

  const swapSidebarSections = useCallback(() => {
    const current = readWorkspaceAppearance().sidebarSectionOrder
    const saved = updateWorkspaceSidebarSectionOrder(swapSidebarSectionOrder(current))
    setSidebarSectionOrderState(saved.sidebarSectionOrder)
  }, [])

  const togglePinnedSession = useCallback((sessionId: string) => {
    const saved = toggleWorkspaceSidebarPin("sessions", sessionId)
    setPinnedSessionIds(saved.pinnedSessionIds)
  }, [])

  const commitSessionOrder = useCallback((orderedIds: string[]) => {
    const saved = updateWorkspaceSidebarItemOrder("sessions", orderedIds)
    setSessionOrder(saved.sessionOrder)
  }, [])

  const togglePinnedProject = useCallback((projectId: string) => {
    const saved = toggleWorkspaceSidebarPin("projects", projectId)
    setPinnedProjectIds(saved.pinnedProjectIds)
  }, [])

  const commitProjectOrder = useCallback((orderedIds: string[]) => {
    const saved = updateWorkspaceSidebarItemOrder("projects", orderedIds)
    setProjectOrder(saved.projectOrder)
  }, [])

  const commitTodayColumnCards = useCallback((next: TodayColumnCards) => {
    const saved = updateWorkspaceTodayColumnCards(next)
    setTodayColumnCardsState(saved.todayColumnCards)
  }, [])

  const toggleTodayCardCollapsed = useCallback((cardId: TodayCardId) => {
    const saved = toggleWorkspaceTodayCardCollapsed(cardId)
    setCollapsedTodayCardsState(saved.collapsedTodayCards)
  }, [])

  useEffect(() => {
    const detected = isTauriDesktop()
    setTauriDesktop(detected)
    if (isLegacyRemoteDesktopShell()) {
      let dismissed = false
      try {
        dismissed = window.sessionStorage.getItem(LEGACY_DESKTOP_BANNER_DISMISSED_KEY) === "1"
      } catch {
        dismissed = false
      }
      setLegacyRemoteDesktopBannerOpen(!dismissed)
    } else {
      setLegacyRemoteDesktopBannerOpen(false)
    }
    if (!detected) {
      document.documentElement.removeAttribute("data-desktop-shell")
      return
    }
    document.documentElement.dataset.desktopShell = "tauri"
    let active = true
    const unsubscribe = subscribeWindowMaximized((maximized) => {
      if (active) setWindowMaximized(maximized)
    })
    return () => {
      active = false
      unsubscribe()
      document.documentElement.removeAttribute("data-desktop-shell")
    }
  }, [])

  const dismissLegacyRemoteDesktopBanner = useCallback(() => {
    setLegacyRemoteDesktopBannerOpen(false)
    try {
      window.sessionStorage.setItem(LEGACY_DESKTOP_BANNER_DISMISSED_KEY, "1")
    } catch {
      /* Ignore sessionStorage write failures in restricted environments. */
    }
  }, [])

  useEffect(() => {
    // Collapse right Companion dock when switching into routes that own full chat canvas.
    if (!allowRightCompanionDock) {
      setAssistantOpen(false)
      setDesktopAssistantOpen(false)
    }
  }, [allowRightCompanionDock])

  useEffect(() => {
    const sync = () => {
      const appearance = parseWorkspaceAppearance(localStorage.getItem(WORKSPACE_APPEARANCE_KEY))
      const resolved =
        appearance.theme === "system"
          ? matchMedia("(prefers-color-scheme: dark)").matches
          : appearance.theme === "dark"
      document.documentElement.dataset.theme = resolved ? "dark" : "light"
      document.documentElement.dataset.motion = appearance.motion ? "on" : "off"
      document.documentElement.dataset.homeLayout = appearance.homeLayout
      document.documentElement.dataset.sidebarCollapsed = appearance.sidebarCollapsed ? "1" : "0"
      document.documentElement.style.setProperty("--accent-hue", String(appearance.accentHue))
      document
        .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
        .forEach((meta) => {
          meta.content = resolved ? "#111214" : "#F2EDE4"
        })
      setDark(resolved)
      setHomeLayoutState((current) => (current === appearance.homeLayout ? current : appearance.homeLayout))
      setSidebarCollapsedState((current) =>
        current === appearance.sidebarCollapsed ? current : appearance.sidebarCollapsed,
      )
      setSidebarSessionsCollapsedState((current) =>
        current === appearance.sidebarSessionsCollapsed ? current : appearance.sidebarSessionsCollapsed,
      )
      setSidebarProjectsCollapsedState((current) =>
        current === appearance.sidebarProjectsCollapsed ? current : appearance.sidebarProjectsCollapsed,
      )
      setSidebarSectionOrderState((current) =>
        sameStringArray(current, appearance.sidebarSectionOrder) ? current : appearance.sidebarSectionOrder,
      )
      setPinnedSessionIds((current) =>
        sameStringArray(current, appearance.pinnedSessionIds) ? current : appearance.pinnedSessionIds,
      )
      setSessionOrder((current) =>
        sameStringArray(current, appearance.sessionOrder) ? current : appearance.sessionOrder,
      )
      setPinnedProjectIds((current) =>
        sameStringArray(current, appearance.pinnedProjectIds) ? current : appearance.pinnedProjectIds,
      )
      setProjectOrder((current) =>
        sameStringArray(current, appearance.projectOrder) ? current : appearance.projectOrder,
      )
      setSidebarWidth((current) => (current === appearance.sidebarWidth ? current : appearance.sidebarWidth))
      setRightRailWidthToday((current) =>
        current === appearance.rightRailWidthToday ? current : appearance.rightRailWidthToday,
      )
      setRightRailWidthAgent((current) =>
        current === appearance.rightRailWidthAgent ? current : appearance.rightRailWidthAgent,
      )
      setTodayCenterSplitPercentState((current) =>
        current === appearance.todayCenterSplitPercent ? current : appearance.todayCenterSplitPercent,
      )
      setTodayCardHeightsState((current) =>
        sameCardHeights(current, appearance.todayCardHeights) ? current : appearance.todayCardHeights,
      )
      setTodayColumnCardsState((current) =>
        sameTodayColumnCards(current, appearance.todayColumnCards) ? current : appearance.todayColumnCards,
      )
      setCollapsedTodayCardsState((current) =>
        sameStringArray(current, appearance.collapsedTodayCards) ? current : appearance.collapsedTodayCards,
      )
      setAiSettings({
        ...parseAiSettings(localStorage.getItem(AI_SETTINGS_KEY)),
        apiKey: sessionStorage.getItem(AI_API_KEY_SESSION_KEY) ?? "",
      })
    }
    sync()

    const measureViewport = () => {
      const shellWidth = shellRef.current?.clientWidth ?? 0
      const next = shellWidth > 0 ? Math.floor(shellWidth) : Math.floor(window.innerWidth)
      if (next > 0) {
        setViewportWidth((current) => (current === next ? current : next))
      }
    }
    measureViewport()

    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== "undefined" && shellRef.current) {
      observer = new ResizeObserver(() => measureViewport())
      observer.observe(shellRef.current)
    }

    const media = matchMedia("(prefers-color-scheme: dark)")
    const events = [WORKSPACE_APPEARANCE_CHANGE_EVENT, "persona-ai-settings-change", "storage", "focus"]
    media.addEventListener("change", sync)
    events.forEach((name) => window.addEventListener(name, sync))
    window.addEventListener("resize", measureViewport, { passive: true })
    return () => {
      observer?.disconnect()
      media.removeEventListener("change", sync)
      events.forEach((name) => window.removeEventListener(name, sync))
      window.removeEventListener("resize", measureViewport)
    }
  }, [])

  useEffect(() => {
    setHotkeyPlatform(detectHotkeyPlatform())
    const syncHotkeys = () => {
      setHotkeyOverrides(readHotkeyOverrides())
    }
    syncHotkeys()
    window.addEventListener(WORKSPACE_HOTKEYS_CHANGE_EVENT, syncHotkeys)
    window.addEventListener("storage", syncHotkeys)
    return () => {
      window.removeEventListener(WORKSPACE_HOTKEYS_CHANGE_EVENT, syncHotkeys)
      window.removeEventListener("storage", syncHotkeys)
    }
  }, [])

  useEffect(() => {
    if (!assistantOpen) return
    let focusFrame = requestAnimationFrame(() => {
      focusFrame = requestAnimationFrame(() => assistantPanelRef.current?.querySelector("textarea")?.focus())
    })
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAssistantOpen(false)
        requestAnimationFrame(() => assistantTriggerRef.current?.focus())
      }
      if (event.key === "Tab") {
        const controls = Array.from(
          assistantPanelRef.current?.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), textarea") ?? [],
        ).filter((element) => element.getClientRects().length > 0)
        const first = controls[0]
        const last = controls[controls.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }
    }
    const desktop = matchMedia("(min-width: 901px)")
    const closeOnDesktop = () => {
      if (desktop.matches) setAssistantOpen(false)
    }
    window.addEventListener("keydown", closeOnEscape)
    desktop.addEventListener("change", closeOnDesktop)
    return () => {
      cancelAnimationFrame(focusFrame)
      window.removeEventListener("keydown", closeOnEscape)
      desktop.removeEventListener("change", closeOnDesktop)
    }
  }, [assistantOpen])

  const showDesktopDock = allowRightCompanionDock && desktopAssistantOpen
  const hasRightPane = (isHome && todayRailOpen) || showDesktopDock
  const useTodayRightWidthKey = isHome && homeLayout === "today-center"
  const requestedRightWidth = useTodayRightWidthKey ? rightRailWidthToday : rightRailWidthAgent

  const effectiveShell = useMemo(
    () =>
      computeEffectiveShellWidths({
        viewportWidth: viewportWidth ?? 1440,
        requestedLeftWidth: sidebarWidth,
        requestedRightWidth,
        sidebarCollapsed,
        hasRightPane,
      }),
    [viewportWidth, sidebarWidth, requestedRightWidth, sidebarCollapsed, hasRightPane],
  )

  const applyShellCssVars = useCallback((leftPx: number, rightPx: number) => {
    const el = shellRef.current
    if (!el) return
    el.style.setProperty("--left-width", `${leftPx}px`)
    el.style.setProperty("--right-width", `${rightPx}px`)
    el.style.setProperty("--today-right-width", `${rightPx}px`)
  }, [])

  const restoreShellCssVars = useCallback(() => {
    const effectiveLeft = sidebarCollapsed ? COLLAPSED_LEFT_WIDTH : effectiveShell.leftWidth
    const effectiveRight = hasRightPane ? effectiveShell.rightWidth : requestedRightWidth
    applyShellCssVars(effectiveLeft, effectiveRight)
  }, [applyShellCssVars, effectiveShell.leftWidth, effectiveShell.rightWidth, hasRightPane, requestedRightWidth, sidebarCollapsed])

  const previewRightWidth = useCallback(
    (nextRawWidth: number) => {
      const clamped = Math.min(RIGHT_RAIL_WIDTH_MAX, Math.max(RIGHT_RAIL_WIDTH_MIN, Math.round(nextRawWidth)))
      const liveViewport = shellRef.current?.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 1440)
      const next = computeEffectiveShellWidths({
        viewportWidth: liveViewport,
        requestedLeftWidth: sidebarWidth,
        requestedRightWidth: clamped,
        sidebarCollapsed,
        hasRightPane: true,
      })
      applyShellCssVars(sidebarCollapsed ? COLLAPSED_LEFT_WIDTH : next.leftWidth, next.rightWidth)
      return next.rightWidth
    },
    [applyShellCssVars, sidebarCollapsed, sidebarWidth],
  )

  const commitRightWidth = useCallback(
    (nextRawWidth: number) => {
      const clamped = Math.min(RIGHT_RAIL_WIDTH_MAX, Math.max(RIGHT_RAIL_WIDTH_MIN, Math.round(nextRawWidth)))
      if (useTodayRightWidthKey) {
        const saved = updateWorkspacePaneLayout({ rightRailWidthToday: clamped })
        setRightRailWidthToday(saved.rightRailWidthToday)
      } else {
        const saved = updateWorkspacePaneLayout({ rightRailWidthAgent: clamped })
        setRightRailWidthAgent(saved.rightRailWidthAgent)
      }
    },
    [useTodayRightWidthKey],
  )

  const resetRightWidth = useCallback(() => {
    if (useTodayRightWidthKey) {
      const saved = updateWorkspacePaneLayout({ rightRailWidthToday: RIGHT_RAIL_WIDTH_TODAY_DEFAULT })
      setRightRailWidthToday(saved.rightRailWidthToday)
    } else {
      const saved = updateWorkspacePaneLayout({ rightRailWidthAgent: RIGHT_RAIL_WIDTH_AGENT_DEFAULT })
      setRightRailWidthAgent(saved.rightRailWidthAgent)
    }
  }, [useTodayRightWidthKey])

  const commitTodayCenterSplitPercent = useCallback((nextPercent: number) => {
    const saved = updateWorkspacePaneLayout({ todayCenterSplitPercent: Math.round(nextPercent) })
    setTodayCenterSplitPercentState(saved.todayCenterSplitPercent)
  }, [])

  const resetTodayCenterSplitPercent = useCallback(() => {
    const saved = updateWorkspacePaneLayout({ todayCenterSplitPercent: TODAY_SPLIT_PERCENT_DEFAULT })
    setTodayCenterSplitPercentState(saved.todayCenterSplitPercent)
  }, [])

  const commitTodayCardHeight = useCallback((cardKey: WorkspaceTodayCardKey, heightPx: number | null) => {
    const saved = updateWorkspaceTodayCardHeight(cardKey, heightPx)
    setTodayCardHeightsState(saved.todayCardHeights)
  }, [])

  const toggleTheme = useCallback(() => {
    const appearance = parseWorkspaceAppearance(localStorage.getItem(WORKSPACE_APPEARANCE_KEY))
    localStorage.setItem(
      WORKSPACE_APPEARANCE_KEY,
      JSON.stringify({ ...appearance, theme: dark ? "light" : "dark" }),
    )
    window.dispatchEvent(new Event(WORKSPACE_APPEARANCE_CHANGE_EVENT))
  }, [dark])

  const executeHotkeyCommand = useCallback(
    (commandId: HotkeyCommandId) => {
      switch (commandId) {
        case "command-palette":
          setHotkeysHelpOpen(false)
          setCommandPaletteOpen((open) => !open)
          break
        case "global-search":
          setCommandPaletteOpen(false)
          setHotkeysHelpOpen(false)
          searchRef.current?.focus()
          searchRef.current?.select()
          break
        case "open-settings":
          router.push("/system")
          break
        case "toggle-left-sidebar":
          toggleSidebarCollapsed()
          break
        case "toggle-right-rail":
          if (isHome) {
            toggleTodayRail()
          } else if (allowRightCompanionDock) {
            setDesktopAssistantOpen((cur) => !cur)
          }
          break
        case "swap-home-layout":
          toggleHomeLayout()
          break
        case "toggle-theme":
          toggleTheme()
          break
        case "nav-today":
          router.push("/")
          break
        case "nav-plan":
          router.push("/plan")
          break
        case "nav-calendar":
          router.push("/calendar")
          break
        case "nav-study":
          router.push("/study")
          break
        case "nav-review":
          router.push("/ai/review")
          break
        case "quick-capture":
          window.dispatchEvent(new Event(HOTKEY_QUICK_CAPTURE_EVENT))
          break
        case "focus-quick-todo":
          if (!isHome) {
            router.push("/")
            window.setTimeout(() => window.dispatchEvent(new Event(HOTKEY_FOCUS_TODO_EVENT)), 180)
          } else {
            if (homeLayout === "agent-center" && !todayRailOpen) {
              setTodayRailOpen(true)
            }
            window.requestAnimationFrame(() => window.dispatchEvent(new Event(HOTKEY_FOCUS_TODO_EVENT)))
          }
          break
        case "focus-agent-input":
          if (isHome) {
            if (homeLayout === "today-center" && !todayRailOpen) {
              setTodayRailOpen(true)
            }
            window.requestAnimationFrame(() => window.dispatchEvent(new Event(HOTKEY_FOCUS_AGENT_EVENT)))
          } else if (allowRightCompanionDock) {
            setDesktopAssistantOpen(true)
            window.requestAnimationFrame(() => window.dispatchEvent(new Event(HOTKEY_FOCUS_AGENT_EVENT)))
          } else {
            window.dispatchEvent(new Event(HOTKEY_FOCUS_AGENT_EVENT))
          }
          break
        case "open-hotkeys-help":
          setCommandPaletteOpen(false)
          setHotkeysHelpOpen((open) => !open)
          break
      }
    },
    [
      allowRightCompanionDock,
      homeLayout,
      isHome,
      router,
      todayRailOpen,
      toggleHomeLayout,
      toggleSidebarCollapsed,
      toggleTheme,
      toggleTodayRail,
    ],
  )

  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      const matched = matchHotkeyCommand(event, hotkeyOverrides, hotkeyPlatform)
      if (!matched) return
      event.preventDefault()
      executeHotkeyCommand(matched)
    }
    window.addEventListener("keydown", onGlobalKeyDown)
    return () => window.removeEventListener("keydown", onGlobalKeyDown)
  }, [executeHotkeyCommand, hotkeyOverrides, hotkeyPlatform])

  useEffect(() => {
    if (!isDesktop && !tauriDesktop) return
    let active = true
    let unlisten: (() => void) | null = null
    void listenDesktopQuickCapture(() => {
      if (!active) return
      window.dispatchEvent(new Event(HOTKEY_QUICK_CAPTURE_EVENT))
    }).then((fn) => {
      if (!active) {
        fn()
      } else {
        unlisten = fn
      }
    })
    return () => {
      active = false
      if (unlisten) unlisten()
    }
  }, [isDesktop, tauriDesktop])

  const effectiveHotkeys = useMemo(() => getEffectiveHotkeys(hotkeyOverrides), [hotkeyOverrides])
  const searchShortcutBadge = formatHotkeyDisplay(effectiveHotkeys["global-search"], hotkeyPlatform, " ")
  const paletteShortcutTitle = formatHotkeyDisplay(effectiveHotkeys["command-palette"], hotkeyPlatform, "+")
  const sidebarShortcutTitle = formatHotkeyDisplay(effectiveHotkeys["toggle-left-sidebar"], hotkeyPlatform, "+")
  const rightRailShortcutTitle = formatHotkeyDisplay(effectiveHotkeys["toggle-right-rail"], hotkeyPlatform, "+")
  const themeShortcutTitle = formatHotkeyDisplay(effectiveHotkeys["toggle-theme"], hotkeyPlatform, "+")
  const helpShortcutTitle = formatHotkeyDisplay(effectiveHotkeys["open-hotkeys-help"], hotkeyPlatform, "+")

  const effectiveLeftWidth = sidebarCollapsed ? COLLAPSED_LEFT_WIDTH : effectiveShell.leftWidth
  const effectiveRightWidth = hasRightPane ? effectiveShell.rightWidth : requestedRightWidth

  const shellControls = useMemo<WorkspaceShellControls>(
    () => ({
      aiSettings,
      todayRailOpen,
      setTodayRailOpen,
      toggleTodayRail,
      homeLayout,
      setHomeLayout,
      toggleHomeLayout,
      sidebarCollapsed,
      setSidebarCollapsed,
      toggleSidebarCollapsed,
      sidebarSessionsCollapsed,
      toggleSidebarSessionsCollapsed,
      sidebarProjectsCollapsed,
      setSidebarProjectsCollapsed,
      toggleSidebarProjectsCollapsed,
      sidebarSectionOrder,
      setSidebarSectionOrder,
      swapSidebarSections,
      pinnedSessionIds,
      sessionOrder,
      pinnedProjectIds,
      projectOrder,
      togglePinnedSession,
      commitSessionOrder,
      togglePinnedProject,
      commitProjectOrder,
      effectiveRightWidth,
      requestedRightWidth,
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
    }),
    [
      aiSettings,
      todayRailOpen,
      toggleTodayRail,
      homeLayout,
      setHomeLayout,
      toggleHomeLayout,
      sidebarCollapsed,
      setSidebarCollapsed,
      toggleSidebarCollapsed,
      sidebarSessionsCollapsed,
      toggleSidebarSessionsCollapsed,
      sidebarProjectsCollapsed,
      setSidebarProjectsCollapsed,
      toggleSidebarProjectsCollapsed,
      sidebarSectionOrder,
      setSidebarSectionOrder,
      swapSidebarSections,
      pinnedSessionIds,
      sessionOrder,
      pinnedProjectIds,
      projectOrder,
      togglePinnedSession,
      commitSessionOrder,
      togglePinnedProject,
      commitProjectOrder,
      effectiveRightWidth,
      requestedRightWidth,
      previewRightWidth,
      commitRightWidth,
      resetRightWidth,
      restoreShellCssVars,
      todayCenterSplitPercent,
      commitTodayCenterSplitPercent,
      resetTodayCenterSplitPercent,
      todayCardHeights,
      commitTodayCardHeight,
      todayColumnCards,
      commitTodayColumnCards,
      collapsedTodayCards,
      toggleTodayCardCollapsed,
    ],
  )

  const handleToggleMaximize = useCallback(async () => {
    await toggleMaximizeWindow()
    const next = await getWindowMaximized()
    setWindowMaximized(next)
  }, [])

  const showLegacyDesktopBanner = !isDesktop && legacyRemoteDesktopBannerOpen

  return (
    <WorkspaceShellControlsContext.Provider value={shellControls}>
      <WorkspaceChatProvider aiSettings={aiSettings}>
        <WorkspaceContextMenuProvider>
          <div
          ref={shellRef}
          className={`demo-shell plan-b-shell theme-${dark ? "dark" : "light"}${sidebarCollapsed ? " sidebar-collapsed" : ""}${isResizing ? " is-resizing" : ""} ${className}`}
          data-desktop-shell={tauriDesktop ? "tauri" : undefined}
          data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
          style={{
            "--left-width": `${effectiveLeftWidth}px`,
            "--right-width": `${effectiveRightWidth}px`,
            "--today-right-width": `${effectiveRightWidth}px`,
          } as CSSProperties}
        >
        <WorkspaceSidebar />
        {sidebarCollapsed ? (
          <div className="pane-resize-spacer left-handle-spacer" aria-hidden="true" />
        ) : (
          <PaneResizeHandle
            orientation="vertical"
            label="调整左侧导航栏宽度"
            value={effectiveLeftWidth}
            min={SIDEBAR_WIDTH_MIN}
            max={SIDEBAR_WIDTH_MAX}
            step={8}
            unit="px"
            className="left-handle shell-left-handle"
            dataHandleId="shell-left"
            onDragStart={() => {
              dragStartLeftRef.current = effectiveLeftWidth
              liveLeftWidthRef.current = effectiveLeftWidth
              setIsResizing(true)
            }}
            onDragMove={(clientX, startX) => {
              const rawNext = Math.round(dragStartLeftRef.current + (clientX - startX))
              const clamped = Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, rawNext))
              const liveViewport = shellRef.current?.clientWidth || window.innerWidth
              const next = computeEffectiveShellWidths({
                viewportWidth: liveViewport,
                requestedLeftWidth: clamped,
                requestedRightWidth,
                sidebarCollapsed: false,
                hasRightPane,
              })
              liveLeftWidthRef.current = next.leftWidth
              applyShellCssVars(next.leftWidth, hasRightPane ? next.rightWidth : requestedRightWidth)
            }}
            onDragEnd={(_clientX, _startX, committed) => {
              setIsResizing(false)
              if (committed) {
                const saved = updateWorkspacePaneLayout({ sidebarWidth: liveLeftWidthRef.current })
                setSidebarWidth(saved.sidebarWidth)
              } else {
                restoreShellCssVars()
              }
            }}
            onStep={(delta) => {
              const next = Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, effectiveLeftWidth + delta))
              const saved = updateWorkspacePaneLayout({ sidebarWidth: next })
              setSidebarWidth(saved.sidebarWidth)
            }}
            onReset={() => {
              const saved = updateWorkspacePaneLayout({ sidebarWidth: SIDEBAR_WIDTH_DEFAULT })
              setSidebarWidth(saved.sidebarWidth)
            }}
          />
        )}
        <section
          className={`workspace-content${showLegacyDesktopBanner ? " has-legacy-desktop-banner" : ""}`}
          aria-label="工作区内容"
        >
          <header
            className="topbar"
            onMouseDown={(event) => {
              if (!tauriDesktop) return
              const action = resolveTopbarMouseDownAction(event)
              if (action === "drag") {
                void startWindowDragging()
              } else if (action === "toggleMaximize") {
                event.preventDefault()
                void handleToggleMaximize()
              }
            }}
          >
            <MobileWorkspaceNav compact />
            {sidebarCollapsed ? (
              <button
                type="button"
                className="icon-button sidebar-expand-topbar-btn"
                data-sidebar-toggle="expand"
                title={sidebarShortcutTitle ? `展开侧栏（${sidebarShortcutTitle}）` : "展开侧栏"}
                aria-label="展开侧栏"
                aria-expanded={false}
                onClick={toggleSidebarCollapsed}
              >
                <PanelLeftOpen size={14} aria-hidden="true" />
              </button>
            ) : null}
            <form className="command-bar" action="/plan" method="get" data-no-drag="true">
              <Search size={13} aria-hidden="true" />
              <input ref={searchRef} name="q" aria-label="搜索计划" placeholder="搜索计划与待办…" />
              <KnowledgeEntry search={searchRef} />
              {searchShortcutBadge ? (
                <kbd data-hotkey-badge="global-search">{searchShortcutBadge}</kbd>
              ) : null}
            </form>
            <GlobalQuickCapture />
            <div className="topbar-drag-spacer" aria-hidden="true" />
            <div className="topbar-actions">
              <button
                type="button"
                className="icon-button hotkeys-help-topbar-button"
                title={helpShortcutTitle ? `快捷键速查（${helpShortcutTitle}）· 命令面板（${paletteShortcutTitle || "未绑定"}）` : "快捷键速查"}
                aria-label="快捷键速查"
                onClick={() => setHotkeysHelpOpen(true)}
              >
                <Keyboard size={14} aria-hidden="true" />
              </button>
              {!isDesktop ? (
                <Link
                  className="icon-button client-downloads-topbar-button"
                  href={CLIENT_DOWNLOADS_HREF}
                  title="下载客户端"
                  aria-label="下载客户端"
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      window.dispatchEvent(new Event(CLIENT_DOWNLOADS_FOCUS_EVENT))
                    }
                  }}
                >
                  <Download size={14} />
                </Link>
              ) : null}
              <ReminderBellPopover />
              <button
                className="icon-button"
                type="button"
                title={`${dark ? "切换浅色主题" : "切换深色主题"}${themeShortcutTitle ? `（${themeShortcutTitle}）` : ""}`}
                onClick={toggleTheme}
                aria-label={dark ? "切换白天模式" : "切换夜晚模式"}
              >
                {dark ? <Sun size={14} /> : <Moon size={14} />}
              </button>
              {isHome ? (
                <button
                  type="button"
                  className={`topbar-pill-toggle today-rail-toggle ${todayRailOpen ? "active" : ""}`}
                  aria-expanded={todayRailOpen}
                  aria-controls={homeLayout === "today-center" ? "today-agent-rail" : "today-context-rail"}
                  aria-label={
                    homeLayout === "today-center"
                      ? (todayRailOpen ? "收起 Agent 栏" : "展开 Agent 栏")
                      : (todayRailOpen ? "收起今日上下文栏" : "展开今日上下文栏")
                  }
                  title={`${
                    homeLayout === "today-center"
                      ? (todayRailOpen ? "收起 Agent 栏" : "展开 Agent 栏")
                      : (todayRailOpen ? "收起今日栏" : "展开今日栏")
                  }${rightRailShortcutTitle ? `（${rightRailShortcutTitle}）` : ""}`}
                  onClick={toggleTodayRail}
                >
                  <PanelRight size={13} aria-hidden="true" />
                  <span>{homeLayout === "today-center" ? "Agent 栏" : "今日栏"}</span>
                </button>
              ) : null}
              {allowRightCompanionDock ? (
                <>
                  <button
                    ref={desktopAssistantTriggerRef}
                    type="button"
                    className={`topbar-pill-toggle desktop-assistant-toggle ${desktopAssistantOpen ? "active" : ""}`}
                    aria-expanded={desktopAssistantOpen}
                    aria-controls="workspace-companion"
                    aria-label={desktopAssistantOpen ? "收起 Companion 助手" : "展开 Companion 助手"}
                    title={desktopAssistantOpen ? "收起 Companion" : "展开 Companion"}
                    onClick={() => setDesktopAssistantOpen((current) => !current)}
                  >
                    <Sparkles size={12} aria-hidden="true" />
                    <span>Companion</span>
                  </button>
                  <button
                    ref={assistantTriggerRef}
                    className="icon-button mobile-assistant-button"
                    type="button"
                    aria-label="打开 Companion"
                    aria-expanded={assistantOpen}
                    aria-controls="workspace-companion"
                    onClick={() => setAssistantOpen(true)}
                  >
                    <MessageCircle size={14} />
                  </button>
                </>
              ) : null}
              {tauriDesktop ? (
                <>
                  <span className="desktop-window-divider" aria-hidden="true" />
                  <div className="desktop-window-controls" data-no-drag="true" role="group" aria-label="窗口控制">
                    <button
                      type="button"
                      className="desktop-window-btn desktop-window-minimize"
                      aria-label="最小化窗口"
                      title="最小化"
                      onClick={() => void minimizeWindow()}
                    >
                      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                        <line x1="1" y1="5" x2="9" y2="5" stroke="currentColor" strokeWidth="1" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="desktop-window-btn desktop-window-maximize"
                      aria-label={windowMaximized ? "还原窗口" : "最大化窗口"}
                      title={windowMaximized ? "还原" : "最大化"}
                      onClick={() => void handleToggleMaximize()}
                    >
                      {windowMaximized ? (
                        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                          <path
                            d="M3 3V1.5H8.5V7H7M1.5 3H7V8.5H1.5Z"
                            stroke="currentColor"
                            strokeWidth="1"
                            fill="none"
                          />
                        </svg>
                      ) : (
                        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                          <rect x="1.5" y="1.5" width="7" height="7" stroke="currentColor" strokeWidth="1" fill="none" />
                        </svg>
                      )}
                    </button>
                    <button
                      type="button"
                      className="desktop-window-btn desktop-window-close"
                      aria-label="关闭窗口"
                      title="关闭"
                      onClick={() => void closeWindow()}
                    >
                      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                        <path
                          d="M1.75 1.75L8.25 8.25M8.25 1.75L1.75 8.25"
                          stroke="currentColor"
                          strokeWidth="1.05"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </header>

          {showLegacyDesktopBanner ? (
            <div
              className="legacy-desktop-upgrade-banner"
              role="status"
              aria-label="旧版桌面客户端升级提示"
            >
              <span className="legacy-desktop-upgrade-text">
                <Download size={12.5} strokeWidth={1.85} aria-hidden="true" />
                <span>当前为旧版桌面客户端，请下载安装新版以启用本地无边框模式与自动更新</span>
              </span>
              <div className="legacy-desktop-upgrade-actions">
                <Link
                  href={CLIENT_DOWNLOADS_HREF}
                  className="legacy-desktop-upgrade-link"
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      window.dispatchEvent(new Event(CLIENT_DOWNLOADS_FOCUS_EVENT))
                    }
                  }}
                >
                  前往下载
                </Link>
                <button
                  type="button"
                  className="legacy-desktop-upgrade-close"
                  aria-label="关闭旧版客户端提示"
                  title="关闭"
                  onClick={dismissLegacyRemoteDesktopBanner}
                >
                  <X size={13} strokeWidth={1.9} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}

          <div ref={stageRef} className={`workspace-stage ${showDesktopDock ? "has-desktop-assistant" : ""}`}>
            <div className="workspace-scroll" inert={assistantOpen ? true : undefined}>
              {children}
            </div>
            {showDesktopDock ? (
              <PaneResizeHandle
                orientation="vertical"
                label="调整 Companion 侧栏宽度"
                value={effectiveRightWidth}
                min={RIGHT_RAIL_WIDTH_MIN}
                max={RIGHT_RAIL_WIDTH_MAX}
                step={8}
                unit="px"
                className="right-handle shell-right-handle"
                dataHandleId="shell-right-dock"
                onDragStart={() => {
                  dragStartRightRef.current = effectiveRightWidth
                  liveRightWidthRef.current = effectiveRightWidth
                  setIsResizing(true)
                }}
                onDragMove={(clientX, startX) => {
                  liveRightWidthRef.current = previewRightWidth(dragStartRightRef.current + (startX - clientX))
                }}
                onDragEnd={(_clientX, _startX, committed) => {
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
            ) : null}
            {allowRightCompanionDock ? (
              <>
                <button
                  className={`assistant-scrim ${assistantOpen ? "visible" : ""}`}
                  type="button"
                  aria-label="关闭 Companion"
                  tabIndex={assistantOpen ? 0 : -1}
                  onClick={() => setAssistantOpen(false)}
                />
                <div
                  ref={assistantPanelRef}
                  id="workspace-companion"
                  role={assistantOpen ? "dialog" : undefined}
                  aria-modal={assistantOpen ? true : undefined}
                  aria-label="Companion 助手"
                  className={`assistant-shell ${assistantOpen ? "mobile-open" : ""} ${showDesktopDock ? "desktop-open" : ""}`}
                >
                  <ChatDock
                    inline
                    aiSettings={aiSettings}
                    onClose={() => {
                      setDesktopAssistantOpen(false)
                      setAssistantOpen(false)
                      requestAnimationFrame(() => {
                        if (window.matchMedia("(min-width: 901px)").matches) {
                          desktopAssistantTriggerRef.current?.focus()
                        } else {
                          assistantTriggerRef.current?.focus()
                        }
                      })
                    }}
                  />
                </div>
              </>
            ) : null}
          </div>
        </section>
        </div>
        <ConversationHistoryModal />
        <CommandPaletteModal
          open={commandPaletteOpen}
          overrides={hotkeyOverrides}
          platform={hotkeyPlatform}
          onClose={() => setCommandPaletteOpen(false)}
          onExecute={executeHotkeyCommand}
        />
        <HotkeysHelpModal
          open={hotkeysHelpOpen}
          overrides={hotkeyOverrides}
          platform={hotkeyPlatform}
          onClose={() => setHotkeysHelpOpen(false)}
        />
        </WorkspaceContextMenuProvider>
      </WorkspaceChatProvider>
    </WorkspaceShellControlsContext.Provider>
  )
}
