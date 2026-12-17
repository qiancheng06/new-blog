"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, FolderKanban, Sparkles } from "lucide-react"
import { contentUrl } from "@/shared/data/workspaceSources"
import { getCalendarRange, type CalendarApiEvent } from "@/features/calendar/calendarApi"
import { DailySummaryPanel } from "@/features/daily-summary/DailySummaryPanel"
import { HomeQuickActions } from "./HomeQuickActions"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

function dateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}` }

/** HomeContent from workspace-demo, with real data in the original card structure. */
export function WorkspaceOverview() {
  const { projects, todos, categories, loading, errors, refresh } = useWorkspaceSnapshot()
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => { setNow(new Date()) }, [])
  const open = todos.filter(todo => !todo.done).sort((a,b) => (a.date || "9999").localeCompare(b.date || "9999"))
  const priority = open[0]
  const done = todos.filter(todo => todo.done).length
  const progress = todos.length ? Math.round(done / todos.length * 100) : 0
  const activeProjects = projects.filter(project => project.status === "in-progress" || project.status === "active")
  const pages = categories.flatMap(category => category.pages)
  return <main id="overview">
    <div className="page-heading"><div className="title-line"><h1>今日</h1><span className="heading-date">{now?.toLocaleDateString("zh-CN", { year:"numeric", month:"long", day:"numeric", weekday:"long" }) ?? "个人工作区"}</span></div><div className="heading-actions"><Link href="/calendar" className="quiet-button"><CalendarDays size={15} />今天</Link><button type="button" className="quiet-button" onClick={() => void refresh()} disabled={loading}>刷新</button></div></div>
    <section className="context-banner"><div className="context-kicker"><Sparkles size={15} />当前上下文</div><div className="context-main"><div><h2>个人工作区</h2><p>{loading ? "正在读取同步资料…" : `${open.length} 条同步待办 · ${activeProjects.length} 个同步活跃项目 · ${pages.length} 篇知识内容`}</p></div><Link href="/knowledge" className="outline-button">浏览上下文<BookOpen size={15} /></Link></div></section>
    {Object.values(errors).length > 0 && <p className="demo-state" role="status">{Object.values(errors).join(" ")}</p>}
    <div className="section-heading"><div><p className="eyebrow">此刻</p><h2>需要你关注的事情</h2></div><Link href="/actions" className="text-button">查看全部<ChevronRight size={15} /></Link></div>
    <div className="attention-grid">
      <article className="feature-card priority-card"><div className="card-topline"><span className="status-label"><span className="status-dot blue" />首要事项</span><span className="source-count">{priority?.date || "未排期"}</span></div><h3>{loading ? "正在读取待办" : priority?.text || "没有待处理事项"}</h3><p>{priority ? (now && priority.date && priority.date < dateKey(now) ? "这件事已经逾期，可以从这里继续推进。" : "先把注意力留给这件事。") : "可以查看行动计划，或从知识库开始。"}</p><div className="card-meta"><span><FolderKanban size={14} />同步待办</span></div><Link href="/actions" className="primary-button">打开任务<ChevronRight size={16} /></Link></article>
      <article className="feature-card session-card"><div className="card-topline"><span className="status-label"><span className="status-dot green" />行动进度</span><span className="session-state">{open.length ? "持续推进" : "已完成"}</span></div><h3>一步一步，完成计划</h3><p>已完成 {done} 项，还有 {open.length} 项待处理。</p><div className="session-time">{progress}%</div><div className="progress-track" role="progressbar" aria-label="待办完成比例" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span style={{width:`${progress}%`}} /></div><div className="card-bottom"><span>同步待办的整体完成度</span><Link href="/actions" className="quiet-button">继续<ChevronRight size={15} /></Link></div></article>
    </div>
    <div className="module-grid">
      <article className="module-card"><div className="module-title"><div><p className="eyebrow">行动</p><h3>行动计划</h3></div><a href={contentUrl("/todo/")} target="_blank" rel="noreferrer" className="text-button">打开来源<ChevronRight size={14} /></a></div><ul className="task-list">{open.slice(0,4).map((todo,index) => <li key={`${todo.source}-${index}`}><span className="check" aria-hidden="true" /><Link href="/actions">{todo.text}</Link><time>{todo.date || "未排期"}</time></li>)}</ul>{!loading && open.length === 0 && <p className="heading-subtitle">暂无待处理事项。</p>}<Link href="/actions" className="module-link">查看全部行动<ChevronRight size={15} /></Link></article>
      <article className="module-card"><div className="module-title"><div><p className="eyebrow">项目</p><h3>正在推进</h3></div><Link href="/projects" className="text-button">查看全部<ChevronRight size={14} /></Link></div><div className="project-list">{activeProjects.slice(0,4).map(project => { const tasks=project.sections.flatMap(section=>section.tasks); const percent=tasks.length ? Math.round(tasks.filter(task=>task.done).length/tasks.length*100) : 0; return <Link key={project.id} href="/projects" className="project-row"><span className="project-icon"><FolderKanban size={14} /></span><span>{project.name}</span><span className="mini-progress"><i style={{width:`${percent}%`}} /></span><b>{percent}%</b></Link> })}</div>{!loading && activeProjects.length === 0 && <p className="heading-subtitle">暂无活跃项目。</p>}<a href={contentUrl("/projects/")} target="_blank" rel="noreferrer" className="module-link">打开项目来源<ChevronRight size={15} /></a></article>
      <OverviewCalendar />
    </div>
    <article className="activity-module"><div className="module-title"><div><p className="eyebrow">知识</p><h3>常用笔记与资料</h3></div><Link href="/knowledge" className="text-button">查看知识库<ChevronRight size={14} /></Link></div><div className="activity-list">{pages.slice(0,3).map(page => <a key={page.link} href={contentUrl(page.link)} target="_blank" rel="noreferrer" className="activity-row"><span>笔记</span><span className="activity-icon"><BookOpen size={15} /></span><strong>{page.name}</strong><span>打开内容</span></a>)}</div></article>
    <section id="daily-note" className="demo-extras"><DailySummaryPanel /><HomeQuickActions /></section>
  </main>
}

function OverviewCalendar() {
  const [cursor, setCursor] = useState<Date | null>(null)
  const [events, setEvents] = useState<CalendarApiEvent[]>([])
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => { setCursor(new Date()) }, [])
  const year = cursor?.getFullYear() ?? 2000
  const month = cursor?.getMonth() ?? 0
  useEffect(() => {
    if (!cursor) return
    let active=true
    void getCalendarRange(dateKey(new Date(year,month,1)),dateKey(new Date(year,month+1,1))).then(data => { if(active) { setEvents(data.events); setUnavailable(false) } }).catch(() => { if(active) { setEvents([]); setUnavailable(true) } })
    return () => { active=false }
  },[year,month,Boolean(cursor)])
  const offset=(new Date(year,month,1).getDay()+6)%7
  const cells=Array.from({length:42},(_,index)=>new Date(year,month,1-offset+index))
  const upcoming=events.filter(event=>!event.completed && (event.schedule.kind === "timed" ? event.schedule.endsAt : `${event.schedule.endDate}T23:59:59`) >= new Date().toISOString()).sort((a,b)=> (a.schedule.kind === "timed" ? a.schedule.startsAt : a.schedule.startDate).localeCompare(b.schedule.kind === "timed" ? b.schedule.startsAt : b.schedule.startDate))[0]
  return <article className="module-card calendar-card"><div className="module-title"><div><p className="eyebrow">日历</p><h3>即将开始</h3></div><Link href="/calendar" className="text-button">全部<ChevronRight size={14} /></Link></div><div className="calendar-header"><button type="button" aria-label="上个月" onClick={()=>setCursor(new Date(year,month-1,1))}><ChevronLeft size={16} /></button><strong>{cursor ? `${year} 年 ${month+1} 月` : "日历"}</strong><button type="button" aria-label="下个月" onClick={()=>setCursor(new Date(year,month+1,1))}><ChevronRight size={16} /></button></div><div className="calendar-week">{["一","二","三","四","五","六","日"].map(day=><span key={day}>{day}</span>)}</div><div className="calendar-days">{cursor && cells.map(date=><span key={dateKey(date)} className={dateKey(date)===dateKey(new Date()) ? "today" : date.getMonth()!==month ? "muted-day" : ""}>{date.getDate()}</span>)}</div><div className="event-row"><span className="event-dot" /><span>{upcoming?.schedule.kind === "timed" ? new Date(upcoming.schedule.startsAt).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit"}) : "日程"}</span><strong>{upcoming?.title || (unavailable ? "连接服务后查看日程" : "暂无即将开始的安排")}</strong></div><Link href="/calendar" className="module-link">打开日历<ChevronRight size={15} /></Link></article>
}
