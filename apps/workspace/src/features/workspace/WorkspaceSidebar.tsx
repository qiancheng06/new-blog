"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import {
  BrainCircuit,
  CalendarDays,
  Download,
  FolderKanban,
  Home,
  ListTodo,
  Plus,
  QrCode,
  Settings,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { MOBILE_PAIRING_FOCUS_EVENT, MOBILE_PAIRING_HREF } from "@/features/ai-console/mobilePairingQr"
import { CLIENT_DOWNLOADS_FOCUS_EVENT, CLIENT_DOWNLOADS_HREF } from "@/features/releases/releasesApi"
import { getPersonaJson } from "@/shared/api/personaApi"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

export interface PrimaryNavItem {
  id: "today" | "plan" | "calendar" | "review"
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
    matches: (pathname) => pathname === "/" || pathname === "/focus",
  },
  {
    id: "plan",
    href: "/plan",
    label: "计划",
    icon: ListTodo,
    matches: (pathname, activeProjectId) =>
      !activeProjectId && (
        pathname === "/plan" ||
        pathname === "/projects" ||
        pathname === "/actions" ||
        pathname === "/waiting" ||
        pathname === "/archive"
      ),
  },
  {
    id: "calendar",
    href: "/calendar",
    label: "日历",
    icon: CalendarDays,
    matches: (pathname) => pathname === "/calendar",
  },
  {
    id: "review",
    href: "/ai/review",
    label: "复盘与记忆",
    icon: BrainCircuit,
    matches: (pathname) =>
      pathname === "/ai" ||
      pathname.startsWith("/ai/memory") ||
      pathname.startsWith("/ai/review") ||
      pathname === "/review",
  },
]

const MAX_SIDEBAR_PROJECTS = 5

function isSystemRoute(pathname: string): boolean {
  return (
    pathname === "/system" ||
    pathname === "/tools" ||
    pathname.startsWith("/ai/settings") ||
    pathname.startsWith("/ai/models")
  )
}

function SidebarContent({ activeProjectId }: { activeProjectId: string }) {
  const pathname = usePathname()
  const {
    runtimeTodos,
    runtimeProjects,
    pendingProposalsCount,
    runtimeLoading,
    runtimeErrors,
  } = useWorkspaceSnapshot()
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)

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

  const effectiveOnline = apiOnline !== null ? apiOnline : !(runtimeErrors.todos && runtimeErrors.projects)
  const systemActive = isSystemRoute(pathname)

  return (
    <aside className="sidebar left-sidebar workspace-sidebar" aria-label="主导航">
      <Link href="/" className="brand-mark" aria-label="返回工作台首页">
        <span className="brand-dot" aria-hidden="true" />
        <span className="brand-wordmark">today</span>
      </Link>

      <div className="sidebar-scroll">
        {/* Section 1: Daily Core */}
        <nav className="nav-group sidebar-core-nav" aria-label="日常核心">
          {PRIMARY_NAV_ITEMS.map(({ id, href, label, icon: Icon, matches }) => {
            const active = matches(pathname, activeProjectId)
            const badge = id === "plan" && !runtimeLoading
              ? openRuntimeTodoCount
              : id === "review" && pendingProposalsCount > 0
                ? pendingProposalsCount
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
                <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>{label}</span>
                {badge !== null ? (
                  <span
                    className={`nav-count ${id === "review" ? "nav-count-accent" : ""}`}
                    aria-hidden="true"
                  >
                    {badge}
                  </span>
                ) : null}
              </Link>
            )
          })}
        </nav>

        {/* Section 2: Active Projects (live SQLite) */}
        <section className="sidebar-section sidebar-projects-section" aria-label="活跃项目">
          <div className="sidebar-section-head">
            <span>项目</span>
            <Link
              href="/plan?tab=projects&new=1"
              className="sidebar-section-action"
              title="新建项目"
              aria-label="新建项目"
            >
              <Plus size={12} strokeWidth={2} aria-hidden="true" />
            </Link>
          </div>
          <nav className="nav-group sidebar-projects-list" aria-label="项目列表">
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
        </section>

        {/* Section 3: Devices & Tools */}
        <section className="sidebar-section sidebar-devices-section" aria-label="设备">
          <div className="sidebar-section-head">
            <span>设备</span>
          </div>
          <nav className="nav-group" aria-label="设备入口">
            <Link
              href={CLIENT_DOWNLOADS_HREF}
              className="nav-item"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new Event(CLIENT_DOWNLOADS_FOCUS_EVENT))
                }
              }}
            >
              <Download size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>客户端下载</span>
            </Link>
            <Link
              href={MOBILE_PAIRING_HREF}
              className="nav-item"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new Event(MOBILE_PAIRING_FOCUS_EVENT))
                }
              }}
            >
              <QrCode size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>扫码配对</span>
            </Link>
          </nav>
        </section>
      </div>

      {/* Bottom single-row footer: online dot + System settings */}
      <Link
        href="/system"
        aria-current={systemActive ? "page" : undefined}
        aria-label={`系统设置（${effectiveOnline ? "在线" : "离线"}）`}
        className={`sidebar-footer sidebar-bottom-row ${systemActive ? "active" : ""}`}
      >
        <span className="sidebar-bottom-status">
          <span className={`sidebar-status-dot ${effectiveOnline ? "online" : "offline"}`} aria-hidden="true" />
          <span>{effectiveOnline ? "在线" : "离线"}</span>
        </span>
        <span className="sidebar-bottom-system">
          <Settings size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>系统</span>
        </span>
      </Link>
    </aside>
  )
}

function SidebarWithParams() {
  const searchParams = useSearchParams()
  const activeProjectId = searchParams.get("project") ?? ""
  return <SidebarContent activeProjectId={activeProjectId} />
}

/** Plan B R2 workspace sidebar: 3 sections (Core / Active Projects / Devices) + compact bottom status/system row. */
export function WorkspaceSidebar() {
  return (
    <Suspense fallback={<SidebarContent activeProjectId="" />}>
      <SidebarWithParams />
    </Suspense>
  )
}
