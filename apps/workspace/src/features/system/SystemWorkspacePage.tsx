"use client"

import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Clock3,
  Cpu,
  Database,
  Layers3,
  PlugZap,
  RefreshCw,
  Server,
  Settings2,
  SlidersHorizontal,
  Video,
} from "lucide-react"
import { AiConsoleProvider, useOptionalAiConsole } from "@/features/ai-console/AiConsoleShell"
import { AiModelsPage } from "@/features/ai-console/AiModelsPage"
import { AiSettingsPage } from "@/features/ai-console/AiSettingsPage"
import { getPersonaJson, PERSONA_API_BASE, postPersonaJson } from "@/shared/api/personaApi"
import { contentUrl } from "@/shared/data/workspaceSources"
import {
  normalizeSystemStatus,
  type FailedBackgroundJob,
  type PersonaHealthPayload,
  type PersonaReadyPayload,
  type PersonaStatusPayload,
} from "./systemStatus"

export type SystemTab = "overview" | "models" | "settings"

const SYSTEM_TABS: Array<{ id: SystemTab; label: string; icon: typeof Activity }> = [
  { id: "overview", label: "运行总览", icon: Activity },
  { id: "models", label: "模型连接", icon: PlugZap },
  { id: "settings", label: "外观与服务", icon: SlidersHorizontal },
]

const publicBlogUrl = process.env.NEXT_PUBLIC_BLOG_BASE_URL?.replace(/\/+$/, "") || "http://127.0.0.1:5175"
const videoNotesUrl = process.env.NEXT_PUBLIC_VIDEO_NOTES_URL?.replace(/\/+$/, "") || "http://127.0.0.1:43827"

function parseSystemTab(value: string | null | undefined, fallback: SystemTab): SystemTab {
  if (value === "overview" || value === "models" || value === "settings") return value
  return fallback
}

function SystemWorkspaceInner({ initialTab = "overview" }: { initialTab?: SystemTab }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const queryTab = searchParams.get("tab")
  const [tab, setTab] = useState<SystemTab>(() => parseSystemTab(queryTab, initialTab))
  const [workspaceUrl, setWorkspaceUrl] = useState("http://127.0.0.1:5173")
  const [loading, setLoading] = useState(true)
  const [statusPayload, setStatusPayload] = useState<PersonaStatusPayload | null>(null)
  const [readyPayload, setReadyPayload] = useState<PersonaReadyPayload | null>(null)
  const [healthPayload, setHealthPayload] = useState<PersonaHealthPayload | null>(null)
  const [failedJobs, setFailedJobs] = useState<FailedBackgroundJob[]>([])
  const [retryingJobId, setRetryingJobId] = useState("")
  const [retryError, setRetryError] = useState("")

  useEffect(() => {
    setTab(parseSystemTab(queryTab, initialTab))
  }, [queryTab, initialTab])

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setWorkspaceUrl(window.location.origin)
    }
  }, [])

  const loadSystemStatus = useCallback(async () => {
    setLoading(true)
    setRetryError("")
    const [statusResult, readyResult, healthResult, jobsResult] = await Promise.allSettled([
      getPersonaJson<PersonaStatusPayload>("/api/status"),
      getPersonaJson<PersonaReadyPayload>("/ready"),
      getPersonaJson<PersonaHealthPayload>("/health"),
      getPersonaJson<{ items?: FailedBackgroundJob[] }>("/api/background-jobs?status=failed&limit=10"),
    ])

    setStatusPayload(statusResult.status === "fulfilled" ? statusResult.value : null)
    setReadyPayload(readyResult.status === "fulfilled" ? readyResult.value : null)
    setHealthPayload(healthResult.status === "fulfilled" ? healthResult.value : null)
    setFailedJobs(
      jobsResult.status === "fulfilled" && Array.isArray(jobsResult.value.items)
        ? jobsResult.value.items
        : [],
    )
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadSystemStatus()
  }, [loadSystemStatus])

  const snapshot = useMemo(
    () => normalizeSystemStatus({
      apiBaseUrl: PERSONA_API_BASE,
      workspaceUrl,
      statusPayload,
      readyPayload,
      healthPayload,
      failedJobs,
    }),
    [workspaceUrl, statusPayload, readyPayload, healthPayload, failedJobs],
  )

  async function retryJob(id: string) {
    setRetryingJobId(id)
    setRetryError("")
    try {
      await postPersonaJson(`/api/background-jobs/${encodeURIComponent(id)}/retry`, {})
      await loadSystemStatus()
    } catch {
      setRetryError("后台任务重试失败，请稍后重试。")
    } finally {
      setRetryingJobId("")
    }
  }

  function selectTab(next: SystemTab) {
    setTab(next)
    if (pathname === "/system") {
      router.replace(`/system?tab=${next}`, { scroll: false })
    }
  }

  return (
    <main className="utility-page workspace-data-page system-workspace-page">
      <div className="page-heading compact-page-heading">
        <div>
          <p className="eyebrow">工作区 / 系统</p>
          <h1>系统总览与设置</h1>
          <p className="heading-subtitle">集中查看多端口服务拓扑、SQLite 与 LLM/Hermes 运行态、模型连接和工作台设置。</p>
        </div>
        <div className="heading-actions">
          <span className={`system-pill tone-${snapshot.overallTone}`} role="status">
            <i />
            {loading && !snapshot.apiOnline ? "检查中" : snapshot.overallLabel}
          </span>
          <button
            type="button"
            className="quiet-button"
            disabled={loading}
            onClick={() => void loadSystemStatus()}
          >
            <RefreshCw size={14} />刷新状态
          </button>
        </div>
      </div>

      <div className="plan-tab-bar" role="tablist" aria-label="系统模块切换">
        {SYSTEM_TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`system-tab-${id}`}
              aria-selected={active}
              aria-controls={`system-panel-${id}`}
              className={`plan-tab-button ${active ? "active" : ""}`}
              onClick={() => selectTab(id)}
            >
              <Icon size={15} />
              <span>{label}</span>
            </button>
          )
        })}
      </div>

      <section
        id={`system-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`system-tab-${tab}`}
        className="system-tab-panel"
      >
        {tab === "overview" ? (
          <div className="system-overview-stack">
            <section className="system-section" aria-label="多端口与服务拓扑状态">
              <header className="system-section-head">
                <div>
                  <Server size={16} />
                  <strong>多端口与服务拓扑</strong>
                </div>
                <span>来源：/api/status · /ready · /health</span>
              </header>
              <div className="system-topology-grid">
                {snapshot.nodes.map((node) => (
                  <article key={node.id} className={`system-node-card tone-${node.tone}`}>
                    <div className="system-node-top">
                      <strong>{node.title}</strong>
                      <span className={`system-badge tone-${node.tone}`}>{node.badge}</span>
                    </div>
                    <code className="system-node-endpoint">{node.endpoint}</code>
                    <p className="system-node-detail">{node.detail}</p>
                    <small className="system-node-meta">{node.meta}</small>
                  </article>
                ))}
              </div>
            </section>

            <div className="system-detail-grid">
              <section className="system-section" aria-label="定时任务调度">
                <header className="system-section-head">
                  <div>
                    <Clock3 size={16} />
                    <strong>定时任务调度</strong>
                  </div>
                  <span>{snapshot.timeZone ? `时区 ${snapshot.timeZone}` : "本地/服务时区"}</span>
                </header>
                <div className="system-list">
                  {snapshot.schedulers.map((scheduler) => (
                    <div key={scheduler.id} className="system-list-row">
                      <div>
                        <strong>{scheduler.label}</strong>
                        <small>{scheduler.detail}</small>
                      </div>
                      <span className={`system-badge tone-${scheduler.tone}`}>{scheduler.statusLabel}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="system-section" aria-label="后台队列健康度">
                <header className="system-section-head">
                  <div>
                    <Cpu size={16} />
                    <strong>后台队列健康度</strong>
                  </div>
                  <span>持久化队列</span>
                </header>
                <div className="system-list">
                  {snapshot.queues.map((queue) => (
                    <div key={queue.id} className="system-list-row">
                      <div>
                        <strong>{queue.label}</strong>
                        <small>{queue.detail}</small>
                      </div>
                      <span className={`system-badge tone-${queue.tone}`}>
                        {queue.pending === null && queue.failed === null
                          ? "未上报"
                          : `待执行 ${queue.pending ?? 0} / 失败 ${queue.failed ?? 0}`}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {snapshot.failedJobs.length > 0 || retryError ? (
              <section className="system-section" aria-label="失败的后台任务">
                <header className="system-section-head">
                  <div>
                    <Activity size={16} />
                    <strong>失败的后台任务</strong>
                  </div>
                  <span>{snapshot.failedJobs.length} 项可重试</span>
                </header>
                {retryError ? <p className="tool-runtime-error" role="alert">{retryError}</p> : null}
                <div className="tool-job-list">
                  {snapshot.failedJobs.map((job) => (
                    <div key={job.id}>
                      <span>
                        <strong>{job.type === "memory_analysis" ? "记忆分析失败" : `后台任务失败（${job.type}）`}</strong>
                        <small>{job.lastError || "未知错误"} · 已尝试 {job.attempts}/{job.maxAttempts}</small>
                      </span>
                      <button
                        className="module-icon-button"
                        type="button"
                        title="重试任务"
                        aria-label="重试失败后台任务"
                        disabled={retryingJobId === job.id}
                        onClick={() => void retryJob(job.id)}
                      >
                        <RefreshCw size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {snapshot.recentEvents.length > 0 ? (
              <section className="system-section" aria-label="近期运行事件">
                <header className="system-section-head">
                  <div>
                    <Database size={16} />
                    <strong>近期运行事件</strong>
                  </div>
                  <span>隐私保护模式下摘要默认隐藏</span>
                </header>
                <div className="system-list">
                  {snapshot.recentEvents.map((evt) => (
                    <div key={evt.id} className="system-list-row">
                      <div>
                        <strong>{evt.source} / {evt.type}</strong>
                        <small>{evt.preview || "已记录事件（隐私摘要未展开）"}</small>
                      </div>
                      <span className="system-event-time">{formatEventTime(evt.timestamp)}</span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="system-section" aria-label="独立端口与扩展入口">
              <header className="system-section-head">
                <div>
                  <Settings2 size={16} />
                  <strong>独立服务与冻结入口</strong>
                </div>
                <span>不占用主侧栏，保留底层路由与独立端口</span>
              </header>
              <div className="system-links-grid">
                <Link href="/focus" className="system-link-card">
                  <Layers3 size={16} />
                  <div><strong>专注上下文（S1）</strong><small>维护当前工作项目、主题与问题</small></div>
                </Link>
                <a href={videoNotesUrl} target="_blank" rel="noopener noreferrer" className="system-link-card">
                  <Video size={16} />
                  <div><strong>视频知识提炼器（:43827）</strong><small>独立 Docker 服务，提取字幕与笔记</small></div>
                  <ArrowUpRight size={14} />
                </a>
                <a href={publicBlogUrl} target="_blank" rel="noopener noreferrer" className="system-link-card">
                  <BookOpen size={16} />
                  <div><strong>公开博客（:5175 · 冻结）</strong><small>独立 Next.js 站点，Sprint 1 保留现状</small></div>
                  <ArrowUpRight size={14} />
                </a>
                <a href={contentUrl("/")} target="_blank" rel="noopener noreferrer" className="system-link-card">
                  <BookOpen size={16} />
                  <div><strong>私人内容站（:5174 · 冻结）</strong><small>VitePress 浏览 Obsidian Vault，主侧栏已精简</small></div>
                  <ArrowUpRight size={14} />
                </a>
              </div>
            </section>
          </div>
        ) : null}

        {tab === "models" ? <AiModelsPage /> : null}
        {tab === "settings" ? <AiSettingsPage /> : null}
      </section>
    </main>
  )
}

export function SystemWorkspacePage({ initialTab = "overview" }: { initialTab?: SystemTab }) {
  const existingConsole = useOptionalAiConsole()
  const content = (
    <Suspense fallback={<main className="utility-page"><p className="demo-state">正在加载系统视图…</p></main>}>
      <SystemWorkspaceInner initialTab={initialTab} />
    </Suspense>
  )
  return existingConsole ? content : <AiConsoleProvider>{content}</AiConsoleProvider>
}

function formatEventTime(value: string): string {
  if (!value) return ""
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}
