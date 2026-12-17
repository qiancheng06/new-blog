"use client"

import { BrainCircuit, CalendarDays, ChevronDown, Home, ListTodo, Settings } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

export interface PrimaryNavItem {
  id: "today" | "plan" | "calendar" | "review" | "system"
  href: string
  label: string
  icon: typeof Home
  matches: (pathname: string) => boolean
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
    matches: (pathname) =>
      pathname === "/plan" ||
      pathname === "/projects" ||
      pathname === "/actions" ||
      pathname === "/waiting" ||
      pathname === "/archive",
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
    href: "/ai",
    label: "复盘与记忆",
    icon: BrainCircuit,
    matches: (pathname) =>
      pathname === "/ai" ||
      pathname.startsWith("/ai/memory") ||
      pathname.startsWith("/ai/review") ||
      pathname === "/review",
  },
  {
    id: "system",
    href: "/system",
    label: "系统",
    icon: Settings,
    matches: (pathname) =>
      pathname === "/system" ||
      pathname === "/tools" ||
      pathname.startsWith("/ai/settings") ||
      pathname.startsWith("/ai/models"),
  },
]

/** Simplified 5-entry workspace navigation shared by desktop sidebar and mobile drawer. */
export function WorkspaceSidebar() {
  const pathname = usePathname()
  const { runtimeTodos, runtimeLoading } = useWorkspaceSnapshot()
  const openRuntimeTodoCount = runtimeTodos.filter((todo) => todo.status === "open").length

  return (
    <aside className="sidebar left-sidebar workspace-sidebar" aria-label="主导航">
      <Link href="/" className="brand-mark" aria-label="返回工作台首页">
        <span className="brand-dot" />
        <span>PERSONA<br />WORKSPACE</span>
      </Link>
      <div className="sidebar-scroll">
        <nav className="nav-group" aria-label="核心工作区入口">
          {PRIMARY_NAV_ITEMS.map(({ id, href, label, icon: Icon, matches }) => {
            const active = matches(pathname)
            const showCount = id === "plan" && !runtimeLoading
            const accessibleLabel = showCount ? `${label}，${openRuntimeTodoCount} 项待处理运行待办` : label
            return (
              <Link
                key={id}
                href={href}
                aria-label={accessibleLabel}
                title={accessibleLabel}
                aria-current={active ? "page" : undefined}
                className={`nav-item ${id === "system" ? "sidebar-footer" : ""} ${active ? "active" : ""}`}
              >
                <Icon size={18} strokeWidth={1.7} />
                <span>{label}</span>
                {showCount ? (
                  <span className="nav-count" aria-hidden="true">{openRuntimeTodoCount}</span>
                ) : null}
              </Link>
            )
          })}
        </nav>
      </div>
      <Link href="/system" className="profile-card" aria-label="查看系统状态与设置">
        <div className="avatar">我</div>
        <div>
          <strong>个人工作区</strong>
          <span>Persona OS</span>
        </div>
        <ChevronDown size={16} />
      </Link>
    </aside>
  )
}
