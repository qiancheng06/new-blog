"use client"

import { Archive, Bell, BookOpen, BrainCircuit, CalendarDays, Check, ChevronDown, FolderKanban, Home, Inbox, Layers3, PenLine, Plus, Settings, Tags, Wrench } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"
import { suggestedSidebarFavorites, useSidebarFavorites } from "./sidebarFavorites"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

const navItems = [
  { href: "/", label: "总览", icon: Home },
  { href: "/focus", label: "专注", icon: Layers3 },
  { href: "/projects", label: "项目", icon: FolderKanban },
  { href: "/calendar", label: "日历", icon: CalendarDays },
  { href: "/knowledge", label: "知识库", icon: BookOpen },
]

/** Navigation structure recovered from the approved demo, with actual destinations. */
export function WorkspaceSidebar() {
  const pathname = usePathname()
  const { todos, categories, loading } = useWorkspaceSnapshot()
  const [pickerOpen, setPickerOpen] = useState(false)
  const { favorites, toggleFavorite, isFavorite, isFull } = useSidebarFavorites()
  const utilityItems = [
    { href: "/inbox", label: "收件箱", icon: Inbox, count: categories.filter(category => category.category === "inbox").reduce((sum, category) => sum + category.pages.reduce((n, page) => n + (page.count ?? 1), 0), 0) },
    { href: "/actions", label: "行动", icon: Check, count: todos.filter(todo => !todo.done).length },
    { href: "/waiting", label: "等待中", icon: Bell },
    { href: "/archive", label: "归档", icon: Archive, count: todos.filter(todo => todo.done).length },
  ]
  return <aside className="sidebar left-sidebar workspace-sidebar" aria-label="主导航">
    <Link href="/" className="brand-mark" aria-label="返回工作台首页"><span className="brand-dot" /><span>PERSONA<br />WORKSPACE</span></Link>
    <div className="sidebar-scroll">
      <nav className="nav-group" aria-label="工作区模块">{navItems.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} className={`nav-item ${pathname === href ? "active" : ""}`}><Icon size={18} strokeWidth={1.7} /><span>{label}</span></Link>
      ))}</nav>
      <div className="nav-divider" />
      <nav className="nav-group" aria-label="行动工作流">{utilityItems.map(item => {
        const Icon = item.icon
        const countDescription = item.href === "/inbox" ? "待整理索引条目" : item.href === "/actions" ? "未完成的同步待办" : "已完成的同步待办"
        const accessibleLabel = !loading && typeof item.count === "number" ? `${item.label}，${item.count} ${countDescription}` : item.label
        return <Link key={item.href} href={item.href} aria-label={accessibleLabel} title={accessibleLabel} className={`nav-item ${pathname === item.href ? "active" : ""}`}><Icon size={18} strokeWidth={1.7} /><span>{item.label}</span>{!loading && typeof item.count === "number" && <span className="nav-count" aria-hidden="true">{item.count}</span>}</Link>
      })}</nav>
      <div className="nav-divider" />
      <nav className="nav-group" aria-label="工作区管理">
        <Link href="/tags" className={`nav-item ${pathname === "/tags" ? "active" : ""}`}><Tags size={18} strokeWidth={1.7} /><span>标签</span></Link>
        <Link href="/blog" className={`nav-item ${pathname === "/blog" ? "active" : ""}`}><PenLine size={18} strokeWidth={1.7} /><span>博客发布</span></Link>
        <Link href="/ai/settings" className={`nav-item sidebar-footer ${pathname === "/ai/settings" ? "active" : ""}`}><Settings size={18} strokeWidth={1.7} /><span>设置</span></Link>
        <Link href="/ai" className={`nav-item ${pathname === "/ai" ? "active" : ""}`}><BrainCircuit size={18} strokeWidth={1.7} /><span>AI 中心</span></Link>
        <Link href="/tools" className={`nav-item ${pathname === "/tools" ? "active" : ""}`}><Wrench size={18} strokeWidth={1.7} /><span>工具</span></Link>
      </nav>
      <div className="nav-divider" />
      <div className="nav-group-heading"><span>固定入口</span><button type="button" className="context-toggle" aria-label="管理固定入口" aria-expanded={pickerOpen} onClick={() => setPickerOpen(current => !current)}><Plus size={14} /></button></div>
      {pickerOpen && <div className="favorite-manager">{suggestedSidebarFavorites.map(item => <button key={item.id} type="button" disabled={!isFavorite(item.id) && isFull} aria-pressed={isFavorite(item.id)} onClick={() => toggleFavorite(item)}>{item.label}{isFavorite(item.id) ? " · 已固定" : ""}</button>)}</div>}
      <nav className="nav-group" aria-label="固定入口">{favorites.map(item => item.href.startsWith("http")
        ? <a key={item.id} className="nav-item" href={item.href} target="_blank" rel="noreferrer"><BookOpen size={16} /><span>{item.label}</span></a>
        : <Link key={item.id} className={`nav-item ${pathname === item.href ? "active" : ""}`} href={item.href}><BookOpen size={16} /><span>{item.label}</span></Link>)}</nav>
    </div>
    <Link href="/ai/settings" className="profile-card"><div className="avatar">我</div><div><strong>个人工作区</strong><span>Persona Workspace</span></div><ChevronDown size={16} /></Link>
  </aside>
}
