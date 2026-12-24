"use client"

import { createContext, Suspense, useContext, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react"
import {
  BrainCircuit,
  CalendarDays,
  ChevronRight,
  FolderKanban,
  GraduationCap,
  Home,
  ImagePlus,
  ListTodo,
  PanelLeftClose,
  Plus,
  RotateCcw,
  Settings,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { getPersonaJson } from "@/shared/api/personaApi"
import { DESKTOP_UPDATE_FOCUS_EVENT, DESKTOP_UPDATE_HREF } from "@/shared/desktop/desktopBridge"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
import { useWorkspaceShellControls } from "./ApplicationFrame"
import { useDesktopSession } from "./DesktopPairingGate"
import {
  fetchProfileAvatar,
  processAvatarFile,
  readLocalAvatarCache,
  resetProfileAvatar,
  subscribeProfileAvatarChanges,
  uploadProfileAvatar,
} from "./profileAvatarApi"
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

const MAX_SIDEBAR_PROJECTS = 5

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
  const pathname = normalizeWorkspacePathname(usePathname())
  const forceExpanded = useContext(SidebarForceExpandedContext)
  const {
    sidebarCollapsed,
    toggleSidebarCollapsed,
    sidebarProjectsCollapsed,
    toggleSidebarProjectsCollapsed,
  } = useWorkspaceShellControls()
  const collapsed = !forceExpanded && sidebarCollapsed
  const { isDesktop, updateCheck } = useDesktopSession()
  const {
    runtimeTodos,
    runtimeProjects,
    pendingProposalsCount,
    runtimeLoading,
    runtimeErrors,
  } = useWorkspaceSnapshot()
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null)
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarFeedback, setAvatarFeedback] = useState<{ tone: "info" | "error"; text: string } | null>(null)

  const avatarSectionRef = useRef<HTMLDivElement>(null)
  const avatarTriggerRef = useRef<HTMLButtonElement>(null)
  const avatarFileInputRef = useRef<HTMLInputElement>(null)
  const projectsListId = useId()

  const openRuntimeTodoCount = useMemo(
    () => runtimeTodos.filter((todo) => todo.status === "open").length,
    [runtimeTodos],
  )
  const activeProjects = useMemo(
    () => runtimeProjects.filter((project) => project.status === "active").slice(0, MAX_SIDEBAR_PROJECTS),
    [runtimeProjects],
  )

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

  const effectiveOnline = apiOnline !== null ? apiOnline : !(runtimeErrors.todos && runtimeErrors.projects)
  const systemActive = isSystemRoute(pathname)
  const hasDesktopUpdate = isDesktop && Boolean(updateCheck?.available)
  const systemHref = hasDesktopUpdate ? DESKTOP_UPDATE_HREF : "/system"
  const systemTitle = hasDesktopUpdate ? "系统 · 有新版本" : "系统"
  const systemAriaLabel = hasDesktopUpdate ? "系统 · 有新版本" : "系统设置"
  const projectRouteActive = pathname === "/plan" && Boolean(activeProjectId)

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

      <div className="sidebar-scroll">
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

        {/* Section 2: Collapsible Active Projects (live SQLite) */}
        {collapsed ? (
          <section className="sidebar-section sidebar-projects-collapsed-section" aria-label="项目">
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
        ) : (
          <section
            className={`sidebar-section sidebar-projects-section${sidebarProjectsCollapsed ? " is-collapsed" : ""}`}
            aria-label="活跃项目"
          >
            <div className="sidebar-section-head">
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
              <Link
                href="/plan?tab=projects&new=1"
                className="sidebar-section-action"
                title="新建项目"
                aria-label="新建项目"
              >
                <Plus size={12} strokeWidth={2} aria-hidden="true" />
              </Link>
            </div>
            {!sidebarProjectsCollapsed ? (
              <nav id={projectsListId} className="nav-group sidebar-projects-list" aria-label="项目列表">
                {activeProjects.length > 0 ? (
                  activeProjects.map((project) => {
                    const selected = pathname === "/plan" && activeProjectId === project.id
                    return (
                      <Link
                        key={project.id}
                        href={`/plan?project=${encodeURIComponent(project.id)}`}
                        title={project.name}
                        aria-current={selected ? "page" : undefined}
                        className={`nav-item sidebar-project-item ${selected ? "active" : ""}`}
                      >
                        <FolderKanban size={13} strokeWidth={1.7} aria-hidden="true" />
                        <span className="sidebar-item-ellipsis">{project.name}</span>
                      </Link>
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
    </aside>
  )
}

function SidebarWithParams() {
  const searchParams = useSearchParams()
  const activeProjectId = searchParams.get("project") ?? ""
  return <SidebarContent activeProjectId={activeProjectId} />
}

/** Plan A minimal collapsible workspace sidebar: Core 5 + Collapsible Projects + Avatar/System footer. */
export function WorkspaceSidebar() {
  return (
    <Suspense fallback={<SidebarContent activeProjectId="" />}>
      <SidebarWithParams />
    </Suspense>
  )
}
