"use client"

import { Activity, ArrowRight, BookOpen, BrainCircuit, CalendarClock, Database, Pin, PlugZap, RefreshCw, Video, Wrench } from "lucide-react"
import Link from "next/link"
import { useEffect, useState } from "react"
import { DailySummaryPanel } from "@/features/daily-summary/DailySummaryPanel"
import { useDesktopSession } from "@/features/workspace/DesktopPairingGate"
import { useSidebarFavorites, type SidebarFavorite } from "@/features/workspace/sidebarFavorites"
import { getPersonaJson, PersonaApiError, postPersonaJson } from "@/shared/api/personaApi"
import { contentUrl } from "@/shared/data/workspaceSources"
import { isDesktopBundle } from "@/shared/desktop/desktopBridge"

interface StatusResponse {
  status: string
  uptime: number
  events_today: number
  background_tasks?: { pending?: number; queued?: number; running?: number; failed?: number }
  memory?: { topics?: number; profile?: number; timelineEvents?: number }
}

interface BackgroundJobSummary {
  id: string
  type: "memory_analysis"
  status: "failed"
  attempts: number
  maxAttempts: number
  lastError: string | null
  updatedAt: string
}

const runtimeFavorite: SidebarFavorite = { id: "tool-runtime", label: "运行诊断", href: "/tools#runtime", kind: "tool" }
const dailyFavorite: SidebarFavorite = { id: "tool-daily-summary", label: "每日总结", href: "/tools#daily-summary", kind: "tool" }
const videoNotesUrl = process.env.NEXT_PUBLIC_VIDEO_NOTES_URL?.replace(/\/+$/, "") || "http://127.0.0.1:43827"
const publicBlogUrl = process.env.NEXT_PUBLIC_BLOG_BASE_URL?.replace(/\/+$/, "") || "http://127.0.0.1:5175"

const toolLinks = [
  { href: "/ai/models", label: "模型连接", description: "配置供应商、模型和 API Key，并执行无记忆写入的连接测试。", icon: PlugZap, tone: "blue", external: false },
  { href: "/ai/memory", label: "记忆检查", description: "查看主题、画像和时间线，确认长期记忆是否按预期工作。", icon: Database, tone: "green", external: false },
  { href: "/ai", label: "对话工作区", description: "使用当前模型与行为设置，直接进入完整 AI 对话。", icon: BrainCircuit, tone: "amber", external: false },
  { href: contentUrl("/"), label: "私人内容站", description: "在本机 VitePress 内容站浏览项目、待办和知识库。", icon: BookOpen, tone: "green", external: true },
  { href: publicBlogUrl, label: "公开博客", description: "打开由已发布 Markdown 文章生成的独立博客。", icon: BookOpen, tone: "blue", external: true },
  { href: videoNotesUrl, label: "视频知识提炼器", description: "处理 YouTube、Bilibili 与抖音视频，提取字幕并整理成笔记。", icon: Video, tone: "blue", external: true },
]

export function ToolsPage() {
  const { isDesktop } = useDesktopSession()
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [failedJobs, setFailedJobs] = useState<BackgroundJobSummary[]>([])
  const [retryingJobId, setRetryingJobId] = useState("")
  const { toggleFavorite, isFavorite, isFull } = useSidebarFavorites()

  async function loadStatus() {
    setLoading(true)
    setError("")
    const desktop = isDesktop || isDesktopBundle()
    try {
      const nextStatus = await getPersonaJson<StatusResponse>("/api/status")
      setStatus(nextStatus)
      if (desktop) {
        setFailedJobs([])
      } else {
        try {
          const jobs = await getPersonaJson<{ items?: BackgroundJobSummary[] }>("/api/background-jobs?status=failed&limit=10")
          setFailedJobs(Array.isArray(jobs.items) ? jobs.items : [])
        } catch (jobsError) {
          if (jobsError instanceof PersonaApiError && jobsError.status === 404) {
            setFailedJobs([])
          } else {
            setFailedJobs([])
          }
        }
      }
    } catch {
      setStatus(null)
      setFailedJobs([])
      setError("无法连接 Persona API。")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void loadStatus() }, [isDesktop])

  async function retryJob(id: string) {
    if (isDesktop || isDesktopBundle()) return
    setRetryingJobId(id)
    setError("")
    try {
      await postPersonaJson(`/api/background-jobs/${encodeURIComponent(id)}/retry`, {})
      await loadStatus()
    } catch (retryErr) {
      if (retryErr instanceof PersonaApiError && retryErr.status === 404) {
        setFailedJobs([])
      } else {
        setError("后台任务重试失败。")
      }
    } finally {
      setRetryingJobId("")
    }
  }

  return (
    <main className="module-page tools-page">
      <header className="module-page-header">
        <div>
          <span className="module-kicker"><Wrench size={14} />工具</span>
          <h1>工具与诊断</h1>
          <p>集中访问运行诊断、每日总结、内容站和独立工具。</p>
        </div>
      </header>

      <section className="tool-runtime" id="runtime">
        <header className="module-section-header">
          <div><span className="module-section-icon green"><Activity size={17} /></span><div><strong>运行诊断</strong><small>来自 Persona Application API</small></div></div>
          <div className="module-section-actions">
            <PinButton favorite={runtimeFavorite} pinned={isFavorite(runtimeFavorite.id)} disabled={isFull && !isFavorite(runtimeFavorite.id)} onToggle={toggleFavorite} />
            <button className="module-icon-button" type="button" title="刷新状态" aria-label="刷新状态" disabled={loading} onClick={() => void loadStatus()}><RefreshCw size={15} /></button>
          </div>
        </header>
        <div className="tool-runtime-metrics">
          <Metric label="服务" value={loading ? "检查中" : status?.status === "ok" ? "在线" : "离线"} tone={status?.status === "ok" ? "online" : "offline"} />
          <Metric label="今日事件" value={String(status?.events_today ?? 0)} />
          <Metric label="记忆条目" value={String((status?.memory?.topics ?? 0) + (status?.memory?.profile ?? 0) + (status?.memory?.timelineEvents ?? 0))} />
          <Metric label="后台任务" value={String(status?.background_tasks?.pending ?? 0)} />
        </div>
        {!isDesktop && failedJobs.length > 0 ? (
          <div className="tool-job-list" aria-label="失败的后台任务">
            {failedJobs.map((job) => (
              <div key={job.id}>
                <span><strong>记忆分析失败</strong><small>{job.lastError || "未知错误"} · 已尝试 {job.attempts}/{job.maxAttempts}</small></span>
                <button className="module-icon-button" type="button" title="重试任务" aria-label="重试记忆分析任务" disabled={retryingJobId === job.id} onClick={() => void retryJob(job.id)}><RefreshCw size={14} /></button>
              </div>
            ))}
          </div>
        ) : null}
        {error ? <p className="tool-runtime-error" role="alert">{error}</p> : null}
      </section>

      <section className="tool-launcher" aria-labelledby="tool-launcher-title">
        <header className="module-section-header"><div><span className="module-section-icon blue"><PlugZap size={17} /></span><div><strong id="tool-launcher-title">常用工具</strong><small>工作台功能与独立工具服务</small></div></div></header>
        <div className="tool-link-list">
          {toolLinks.map((tool) => (
            <Link href={tool.href} key={tool.href} target={tool.external ? "_blank" : undefined} rel={tool.external ? "noopener noreferrer" : undefined}>
              <span className={`tool-link-icon ${tool.tone}`}><tool.icon size={17} /></span>
              <span><strong>{tool.label}</strong><small>{tool.description}</small></span>
              <ArrowRight size={16} />
            </Link>
          ))}
        </div>
      </section>

      <section className="tool-daily" id="daily-summary">
        <header className="module-section-header">
          <div><span className="module-section-icon amber"><CalendarClock size={17} /></span><div><strong>每日总结</strong><small>按日期生成并查看最近的工作记录</small></div></div>
          <PinButton favorite={dailyFavorite} pinned={isFavorite(dailyFavorite.id)} disabled={isFull && !isFavorite(dailyFavorite.id)} onToggle={toggleFavorite} />
        </header>
        <DailySummaryPanel />
      </section>
    </main>
  )
}

function Metric({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return <div><span>{label}</span><strong className={tone}>{value}</strong></div>
}

function PinButton({ favorite, pinned, disabled, onToggle }: { favorite: SidebarFavorite; pinned: boolean; disabled: boolean; onToggle: (favorite: SidebarFavorite) => void }) {
  return (
    <button className={`module-icon-button ${pinned ? "active" : ""}`} type="button" title={pinned ? "取消固定" : disabled ? "固定入口已满" : "固定到侧栏"} aria-label={pinned ? `取消固定${favorite.label}` : `固定${favorite.label}`} aria-pressed={pinned} disabled={disabled} onClick={() => onToggle(favorite)}>
      <Pin size={15} />
    </button>
  )
}
