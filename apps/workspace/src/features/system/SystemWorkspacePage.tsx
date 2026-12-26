"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock3,
  Cpu,
  Database,
  Keyboard,
  Layers3,
  PlugZap,
  Radio,
  RefreshCw,
  RotateCcw,
  Server,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Video,
} from "lucide-react"
import { AiConsoleProvider, useOptionalAiConsole } from "@/features/ai-console/AiConsoleShell"
import { AiModelsPage } from "@/features/ai-console/AiModelsPage"
import { AiSettingsPage } from "@/features/ai-console/AiSettingsPage"
import { MOBILE_PAIRING_ANCHOR, MOBILE_PAIRING_FOCUS_EVENT } from "@/features/ai-console/mobilePairingQr"
import { HotkeysSettingsPanel } from "@/features/hotkeys/HotkeysSettingsPanel"
import { fetchOrcaSnapshot, type OrcaSnapshotResponse } from "@/features/orca/orcaSnapshotApi"
import { ClientDownloadsSection } from "@/features/releases/ClientDownloadsSection"
import { DesktopUpdateSection } from "@/features/releases/DesktopUpdateSection"
import {
  CLIENT_DOWNLOADS_ANCHOR,
  CLIENT_DOWNLOADS_FOCUS_EVENT,
  createEmptyLatestReleasesSnapshot,
  fetchLatestReleases,
  type LatestReleasesSnapshot,
} from "@/features/releases/releasesApi"
import { useDesktopSession } from "@/features/workspace/DesktopPairingGate"
import { getPersonaJson, PERSONA_API_BASE, PersonaApiError, postPersonaJson } from "@/shared/api/personaApi"
import { contentUrl } from "@/shared/data/workspaceSources"
import { DESKTOP_UPDATE_ANCHOR, DESKTOP_UPDATE_FOCUS_EVENT, isDesktopBundle } from "@/shared/desktop/desktopBridge"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
import {
  clearSystemQueueFailures,
  describeQueueActionResult,
  fetchLlmConfig,
  fetchMaimemoConfig,
  fetchOrcaConfig,
  fetchSystemQueueFailures,
  fetchSystemSchedulers,
  fetchTelegramConfig,
  retrySystemQueueFailure,
} from "./systemManagementApi"
import {
  formatAnalysisJobErrorCode,
  formatQueueFailureError,
  formatQueueKindLabel,
  formatQueueLabel,
  normalizeFailedAnalysisJobs,
  normalizeSystemStatus,
  type FailedAnalysisJob,
  type FailedBackgroundJob,
  type LlmConfigPayload,
  type MaimemoConfigPayload,
  type OrcaConfigPayload,
  type PersonaHealthPayload,
  type PersonaReadyPayload,
  type PersonaStatusPayload,
  type SchedulerItemPayload,
  type SystemQueueFailureItem,
  type SystemQueueFilter,
  type SystemQueueName,
  type TelegramConfigPayload,
} from "./systemStatus"
import {
  SchedulersControlPanel,
  TopologyControlPanel,
  type InteractiveTopologyNodeId,
} from "./TopologyControlPanel"

export type SystemTab = "overview" | "models" | "hotkeys" | "settings"

const SYSTEM_TABS: Array<{ id: SystemTab; label: string; icon: typeof Activity }> = [
  { id: "overview", label: "运行总览", icon: Activity },
  { id: "models", label: "模型连接", icon: PlugZap },
  { id: "hotkeys", label: "快捷键", icon: Keyboard },
  { id: "settings", label: "外观与服务", icon: SlidersHorizontal },
]

const QUEUE_FILTER_OPTIONS: Array<{ id: SystemQueueFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "background", label: "后台通用" },
  { id: "analysis", label: "记忆分析" },
  { id: "conversation", label: "会话执行" },
]

const INTERACTIVE_TOPOLOGY_NODES = new Set<string>([
  "maimemo",
  "schedulers",
  "orca",
  "telegram",
  "llm",
  "queues",
])

const publicBlogUrl = process.env.NEXT_PUBLIC_BLOG_BASE_URL?.replace(/\/+$/, "") || "http://127.0.0.1:5175"
const videoNotesUrl = process.env.NEXT_PUBLIC_VIDEO_NOTES_URL?.replace(/\/+$/, "") || "http://127.0.0.1:43827"

interface PendingQueueClearConfirm {
  queue: SystemQueueName
  jobId?: string
  label: string
}

function parseSystemTab(value: string | null | undefined, fallback: SystemTab): SystemTab {
  if (value === "overview" || value === "models" || value === "hotkeys" || value === "settings") return value
  return fallback
}

function isInteractiveDrawerNode(id: string): id is InteractiveTopologyNodeId {
  return id === "maimemo" || id === "schedulers" || id === "orca" || id === "telegram" || id === "llm"
}

function SystemWorkspaceInner({ initialTab = "overview" }: { initialTab?: SystemTab }) {
  const { isDesktop, session } = useDesktopSession()
  const router = useRouter()
  const pathname = normalizeWorkspacePathname(usePathname())
  const searchParams = useSearchParams()
  const queryTab = searchParams.get("tab")
  const [tab, setTab] = useState<SystemTab>(() => parseSystemTab(queryTab, initialTab))
  const [workspaceUrl, setWorkspaceUrl] = useState("http://127.0.0.1:5173")
  const [loading, setLoading] = useState(true)
  const [statusPayload, setStatusPayload] = useState<PersonaStatusPayload | null>(null)
  const [readyPayload, setReadyPayload] = useState<PersonaReadyPayload | null>(null)
  const [healthPayload, setHealthPayload] = useState<PersonaHealthPayload | null>(null)
  const [failedJobs, setFailedJobs] = useState<FailedBackgroundJob[]>([])
  const [failedAnalysisJobs, setFailedAnalysisJobs] = useState<FailedAnalysisJob[]>([])
  const [queueFailures, setQueueFailures] = useState<SystemQueueFailureItem[]>([])
  const [queueFailuresAvailable, setQueueFailuresAvailable] = useState(false)
  const [orcaSnapshot, setOrcaSnapshot] = useState<OrcaSnapshotResponse | null>(null)
  const [releases, setReleases] = useState<LatestReleasesSnapshot>(() => createEmptyLatestReleasesSnapshot(false))
  const [releasesLoading, setReleasesLoading] = useState(true)
  const [releasesInitialized, setReleasesInitialized] = useState(false)
  const [pendingDownloadsScroll, setPendingDownloadsScroll] = useState(false)
  const [pendingDesktopUpdateScroll, setPendingDesktopUpdateScroll] = useState(false)
  const [pendingPairingScroll, setPendingPairingScroll] = useState(false)
  const [retryingJobId, setRetryingJobId] = useState("")
  const [retryError, setRetryError] = useState("")
  const [retryingAnalysisJobId, setRetryingAnalysisJobId] = useState("")
  const [analysisRetryError, setAnalysisRetryError] = useState("")

  // Interactive topology config overrides (shared across Web & paired Windows Desktop)
  const [activeTopologyNode, setActiveTopologyNode] = useState<InteractiveTopologyNodeId | null>(null)
  const [maimemoOverride, setMaimemoOverride] = useState<MaimemoConfigPayload | null>(null)
  const [orcaConfigOverride, setOrcaConfigOverride] = useState<OrcaConfigPayload | null>(null)
  const [telegramConfigOverride, setTelegramConfigOverride] = useState<TelegramConfigPayload | null>(null)
  const [llmConfigOverride, setLlmConfigOverride] = useState<LlmConfigPayload | null>(null)
  const [schedulersOverride, setSchedulersOverride] = useState<SchedulerItemPayload[] | null>(null)

  // Queue troubleshooting state (enabled on both Web & Windows Desktop)
  const [queueExpandedManual, setQueueExpandedManual] = useState<boolean | null>(null)
  const [queueFilter, setQueueFilter] = useState<SystemQueueFilter>("all")
  const [queueBusyKey, setQueueBusyKey] = useState("")
  const [queueNotice, setQueueNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null)
  const [pendingQueueClear, setPendingQueueClear] = useState<PendingQueueClearConfirm | null>(null)

  const queuesSectionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (typeof window !== "undefined") {
      if (window.location.hash === `#${DESKTOP_UPDATE_ANCHOR}`) {
        setTab("overview")
        setPendingDesktopUpdateScroll(true)
        return
      }
      if (window.location.hash === `#${CLIENT_DOWNLOADS_ANCHOR}`) {
        setTab("overview")
        setPendingDownloadsScroll(true)
        return
      }
      if (window.location.hash === `#${MOBILE_PAIRING_ANCHOR}`) {
        setTab("settings")
        setPendingPairingScroll(true)
        return
      }
    }
    setTab(parseSystemTab(queryTab, initialTab))
  }, [queryTab, initialTab])

  useEffect(() => {
    if (typeof window === "undefined") return
    const focusClientDownloads = () => {
      setTab("overview")
      setPendingDownloadsScroll(true)
      if (pathname === "/system" && queryTab && queryTab !== "overview") {
        router.replace(`/system#${CLIENT_DOWNLOADS_ANCHOR}`, { scroll: false })
      }
    }
    const focusDesktopUpdate = () => {
      setTab("overview")
      setPendingDesktopUpdateScroll(true)
      if (pathname === "/system" && queryTab && queryTab !== "overview") {
        router.replace(`/system#${DESKTOP_UPDATE_ANCHOR}`, { scroll: false })
      }
    }
    const focusMobilePairing = () => {
      setTab("settings")
      setPendingPairingScroll(true)
      if (pathname === "/system" && queryTab !== "settings") {
        router.replace(`/system?tab=settings#${MOBILE_PAIRING_ANCHOR}`, { scroll: false })
      }
    }
    const handleHashChange = () => {
      if (window.location.hash === `#${DESKTOP_UPDATE_ANCHOR}`) {
        focusDesktopUpdate()
      } else if (window.location.hash === `#${CLIENT_DOWNLOADS_ANCHOR}`) {
        focusClientDownloads()
      } else if (window.location.hash === `#${MOBILE_PAIRING_ANCHOR}`) {
        focusMobilePairing()
      }
    }
    if (window.location.hash === `#${DESKTOP_UPDATE_ANCHOR}`) {
      focusDesktopUpdate()
    } else if (window.location.hash === `#${CLIENT_DOWNLOADS_ANCHOR}`) {
      focusClientDownloads()
    } else if (window.location.hash === `#${MOBILE_PAIRING_ANCHOR}`) {
      focusMobilePairing()
    }
    window.addEventListener("hashchange", handleHashChange)
    window.addEventListener(DESKTOP_UPDATE_FOCUS_EVENT, focusDesktopUpdate)
    window.addEventListener(CLIENT_DOWNLOADS_FOCUS_EVENT, focusClientDownloads)
    window.addEventListener(MOBILE_PAIRING_FOCUS_EVENT, focusMobilePairing)
    return () => {
      window.removeEventListener("hashchange", handleHashChange)
      window.removeEventListener(DESKTOP_UPDATE_FOCUS_EVENT, focusDesktopUpdate)
      window.removeEventListener(CLIENT_DOWNLOADS_FOCUS_EVENT, focusClientDownloads)
      window.removeEventListener(MOBILE_PAIRING_FOCUS_EVENT, focusMobilePairing)
    }
  }, [pathname, queryTab, router])

  useEffect(() => {
    if (!pendingDesktopUpdateScroll || tab !== "overview") return
    if (typeof window === "undefined") return
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(DESKTOP_UPDATE_ANCHOR)
      if (target) {
        const reduced =
          document.documentElement.dataset.motion === "off"
          || window.matchMedia("(prefers-reduced-motion: reduce)").matches
        target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" })
      }
      setPendingDesktopUpdateScroll(false)
    })
    return () => cancelAnimationFrame(frame)
  }, [pendingDesktopUpdateScroll, tab])

  useEffect(() => {
    if (!pendingDownloadsScroll || tab !== "overview") return
    if (typeof window === "undefined") return
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(CLIENT_DOWNLOADS_ANCHOR)
      if (target) {
        const reduced =
          document.documentElement.dataset.motion === "off"
          || window.matchMedia("(prefers-reduced-motion: reduce)").matches
        target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" })
      }
      setPendingDownloadsScroll(false)
    })
    return () => cancelAnimationFrame(frame)
  }, [pendingDownloadsScroll, tab])

  useEffect(() => {
    if (!pendingPairingScroll || tab !== "settings") return
    if (typeof window === "undefined") return
    let attempts = 0
    let timerId = 0
    const tryScroll = () => {
      const target = document.getElementById(MOBILE_PAIRING_ANCHOR)
      if (target) {
        const reduced =
          document.documentElement.dataset.motion === "off"
          || window.matchMedia("(prefers-reduced-motion: reduce)").matches
        target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" })
        setPendingPairingScroll(false)
        return
      }
      attempts += 1
      if (attempts < 12) {
        timerId = window.setTimeout(tryScroll, 80)
      } else {
        setPendingPairingScroll(false)
      }
    }
    const frame = requestAnimationFrame(tryScroll)
    return () => {
      cancelAnimationFrame(frame)
      if (timerId) window.clearTimeout(timerId)
    }
  }, [pendingPairingScroll, tab])

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setWorkspaceUrl(window.location.origin)
    }
  }, [])

  const loadSystemStatus = useCallback(async () => {
    setLoading(true)
    setRetryError("")
    setAnalysisRetryError("")
    const desktop = isDesktop || isDesktopBundle()
    const [
      statusResult,
      readyResult,
      healthResult,
      jobsResult,
      analysisJobsResult,
      queueFailuresResult,
      orcaResult,
      schedulersResult,
      maimemoConfigResult,
      orcaConfigResult,
      telegramConfigResult,
      llmConfigResult,
    ] = await Promise.allSettled([
      getPersonaJson<PersonaStatusPayload>("/api/status"),
      desktop
        ? Promise.resolve<PersonaReadyPayload | null>(null)
        : getPersonaJson<PersonaReadyPayload>("/ready"),
      getPersonaJson<PersonaHealthPayload>("/health"),
      desktop
        ? Promise.resolve<{ items?: FailedBackgroundJob[] }>({ items: [] })
        : getPersonaJson<{ items?: FailedBackgroundJob[] }>("/api/background-jobs?status=failed&limit=10"),
      desktop
        ? Promise.resolve<{ items?: FailedAnalysisJob[] }>({ items: [] })
        : getPersonaJson<{ items?: FailedAnalysisJob[] }>("/api/analysis-jobs?status=failed&limit=20&offset=0"),
      fetchSystemQueueFailures({ queue: "all", limit: 30 }),
      fetchOrcaSnapshot(),
      fetchSystemSchedulers(),
      fetchMaimemoConfig(),
      fetchOrcaConfig(),
      fetchTelegramConfig(),
      fetchLlmConfig(),
    ])

    setStatusPayload(statusResult.status === "fulfilled" ? statusResult.value : null)
    setReadyPayload(readyResult.status === "fulfilled" ? readyResult.value : null)
    setHealthPayload(healthResult.status === "fulfilled" ? healthResult.value : null)
    setFailedJobs(
      !desktop && jobsResult.status === "fulfilled" && Array.isArray(jobsResult.value.items)
        ? jobsResult.value.items
        : [],
    )
    setFailedAnalysisJobs(
      !desktop && analysisJobsResult.status === "fulfilled"
        ? normalizeFailedAnalysisJobs(analysisJobsResult.value)
        : [],
    )
    if (queueFailuresResult.status === "fulfilled") {
      setQueueFailures(queueFailuresResult.value.items)
      setQueueFailuresAvailable(true)
    } else {
      setQueueFailures([])
      setQueueFailuresAvailable(false)
    }
    setOrcaSnapshot(orcaResult.status === "fulfilled" ? orcaResult.value : null)
    setSchedulersOverride(schedulersResult.status === "fulfilled" ? schedulersResult.value : null)
    setMaimemoOverride(maimemoConfigResult.status === "fulfilled" ? maimemoConfigResult.value : null)
    setOrcaConfigOverride(orcaConfigResult.status === "fulfilled" ? orcaConfigResult.value : null)
    setTelegramConfigOverride(telegramConfigResult.status === "fulfilled" ? telegramConfigResult.value : null)
    setLlmConfigOverride(llmConfigResult.status === "fulfilled" ? llmConfigResult.value : null)
    setLoading(false)
  }, [isDesktop])

  const loadReleases = useCallback(async () => {
    if (isDesktop) {
      setReleasesLoading(false)
      setReleasesInitialized(true)
      return
    }
    setReleasesLoading(true)
    const next = await fetchLatestReleases()
    setReleases(next)
    setReleasesInitialized(true)
    setReleasesLoading(false)
  }, [isDesktop])

  useEffect(() => {
    void loadSystemStatus()
    if (!isDesktop) {
      void loadReleases()
    } else {
      setReleasesLoading(false)
      setReleasesInitialized(true)
    }
  }, [isDesktop, loadSystemStatus, loadReleases])

  const snapshot = useMemo(
    () => normalizeSystemStatus({
      apiBaseUrl: session?.apiBaseUrl || PERSONA_API_BASE,
      workspaceUrl,
      statusPayload,
      readyPayload,
      healthPayload,
      failedJobs,
      failedAnalysisJobs,
      queueFailures,
      maimemoConfigOverride: maimemoOverride,
      orcaConfigOverride,
      telegramConfigOverride,
      llmConfigOverride,
      schedulersOverride,
      orcaSnapshot,
    }),
    [
      session?.apiBaseUrl,
      workspaceUrl,
      statusPayload,
      readyPayload,
      healthPayload,
      failedJobs,
      failedAnalysisJobs,
      queueFailures,
      maimemoOverride,
      orcaConfigOverride,
      telegramConfigOverride,
      llmConfigOverride,
      schedulersOverride,
      orcaSnapshot,
    ],
  )

  const hasQueueFailures = snapshot.totalFailedQueues > 0 || snapshot.queueFailures.length > 0
  const queueExpanded = queueExpandedManual !== null ? queueExpandedManual : hasQueueFailures

  const filteredQueueFailures = useMemo(
    () => (queueFilter === "all"
      ? snapshot.queueFailures
      : snapshot.queueFailures.filter((item) => item.queue === queueFilter)),
    [snapshot.queueFailures, queueFilter],
  )

  function handleTopologyNodeClick(nodeId: string) {
    if (nodeId === "queues") {
      setQueueExpandedManual(true)
      setActiveTopologyNode(null)
      requestAnimationFrame(() => {
        const reduced =
          typeof document !== "undefined"
          && (document.documentElement.dataset.motion === "off"
            || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        queuesSectionRef.current?.scrollIntoView({
          behavior: reduced ? "auto" : "smooth",
          block: "nearest",
        })
      })
      return
    }
    if (isInteractiveDrawerNode(nodeId)) {
      setActiveTopologyNode((current) => (current === nodeId ? null : nodeId))
    }
  }

  function handleSchedulerItemUpdated(updated: SchedulerItemPayload) {
    setSchedulersOverride((prev) => {
      const list = prev ?? snapshot.schedulerItems
      const idx = list.findIndex((item) => item.id === updated.id)
      if (idx < 0) return [...list, updated]
      const copy = [...list]
      copy[idx] = updated
      return copy
    })
  }

  async function handleRetryQueue(queue: SystemQueueName, target: { jobId: string } | { all: true }) {
    if (queueBusyKey) return
    const key = "all" in target ? `retry-all-${queue}` : `retry-${target.jobId}`
    setQueueBusyKey(key)
    setQueueNotice(null)
    setPendingQueueClear(null)
    try {
      const result = await retrySystemQueueFailure(queue, target)
      setQueueNotice({
        tone: result.failed > 0 && result.succeeded === 0 ? "error" : "ok",
        text: `${formatQueueLabel(queue)}：${describeQueueActionResult("retry", result)}`,
      })
      await loadSystemStatus()
    } catch {
      setQueueNotice({ tone: "error", text: `${formatQueueLabel(queue)}重试失败，请稍后重试。` })
    } finally {
      setQueueBusyKey("")
    }
  }

  async function handleConfirmClearQueue() {
    if (!pendingQueueClear || queueBusyKey) return
    const { queue, jobId } = pendingQueueClear
    const key = jobId ? `clear-${jobId}` : `clear-all-${queue}`
    setQueueBusyKey(key)
    setQueueNotice(null)
    try {
      const result = await clearSystemQueueFailures(queue, jobId ? { jobId } : { all: true })
      setPendingQueueClear(null)
      setQueueNotice({
        tone: result.failed > 0 && result.succeeded === 0 ? "error" : "ok",
        text: `${formatQueueLabel(queue)}：${describeQueueActionResult("clear", result)}`,
      })
      await loadSystemStatus()
    } catch {
      setQueueNotice({ tone: "error", text: `${formatQueueLabel(queue)}清理失败，请稍后重试。` })
    } finally {
      setQueueBusyKey("")
    }
  }

  async function retryJob(id: string) {
    if (isDesktop || isDesktopBundle()) return
    setRetryingJobId(id)
    setRetryError("")
    try {
      await postPersonaJson(`/api/background-jobs/${encodeURIComponent(id)}/retry`, {})
      await loadSystemStatus()
    } catch (error) {
      if (error instanceof PersonaApiError && error.status === 404) {
        setFailedJobs([])
      } else {
        setRetryError("后台任务重试失败，请稍后重试。")
      }
    } finally {
      setRetryingJobId("")
    }
  }

  async function retryAnalysisJob(id: string) {
    if (isDesktop || isDesktopBundle()) return
    setRetryingAnalysisJobId(id)
    setAnalysisRetryError("")
    try {
      await postPersonaJson(`/api/analysis-jobs/${encodeURIComponent(id)}/retry`, {})
      await loadSystemStatus()
    } catch (error) {
      if (error instanceof PersonaApiError && (error.status === 404 || error.status === 409)) {
        await loadSystemStatus()
      } else {
        setAnalysisRetryError("分析任务重试失败，请稍后重试。")
      }
    } finally {
      setRetryingAnalysisJobId("")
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
        <div className="compact-heading-inline">
          <h1>系统</h1>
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
                  <Icon size={13} />
                  <span>{label}</span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="heading-actions">
          <span className={`system-pill tone-${snapshot.overallTone}`} role="status">
            <i />
            {loading && !snapshot.apiOnline ? "检查中" : snapshot.overallLabel}
          </span>
          <button
            type="button"
            className="quiet-button"
            disabled={loading && releasesLoading}
            onClick={() => {
              void loadSystemStatus()
              void loadReleases()
            }}
          >
            <RefreshCw size={13} />刷新
          </button>
        </div>
      </div>

      <section
        id={`system-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`system-tab-${tab}`}
        className="system-tab-panel"
      >
        {tab === "overview" ? (
          <div className="system-overview-stack">
            {isDesktop ? (
              <DesktopUpdateSection />
            ) : (
              <ClientDownloadsSection
                releases={releases}
                loading={releasesLoading}
                initialized={releasesInitialized}
                onRefresh={() => void loadReleases()}
              />
            )}

            <section className="system-section" aria-label="多端口与服务拓扑状态">
              <header className="system-section-head">
                <div>
                  <Server size={14} />
                  <strong>服务拓扑</strong>
                  <span className="system-section-hint">点击节点展开配置与操作</span>
                </div>
                {snapshot.timeZone ? <span>{snapshot.timeZone}</span> : null}
              </header>
              <div className="system-topology-grid system-topology-grid-interactive">
                {snapshot.nodes.map((node) => {
                  const interactive = INTERACTIVE_TOPOLOGY_NODES.has(node.id)
                  const selected = activeTopologyNode === node.id
                    || (node.id === "queues" && queueExpanded && activeTopologyNode === null)
                  if (!interactive) {
                    return (
                      <article
                        key={node.id}
                        data-topology-node={node.id}
                        className={`system-node-card tone-${node.tone}`}
                      >
                        <div className="system-node-top">
                          <strong>{node.title}</strong>
                          <span className={`system-badge tone-${node.tone}`}>{node.badge}</span>
                        </div>
                        {node.detail ? <p className="system-node-detail">{node.detail}</p> : null}
                        {node.meta ? <p className="system-node-meta">{node.meta}</p> : null}
                      </article>
                    )
                  }
                  return (
                    <button
                      key={node.id}
                      type="button"
                      data-topology-node={node.id}
                      data-topology-interactive="true"
                      aria-expanded={activeTopologyNode === node.id || (node.id === "queues" && queueExpanded)}
                      className={`system-node-card is-interactive tone-${node.tone}${selected ? " is-selected" : ""}`}
                      onClick={() => handleTopologyNodeClick(node.id)}
                    >
                      <div className="system-node-top">
                        <strong>{node.title}</strong>
                        <span className={`system-badge tone-${node.tone}`}>{node.badge}</span>
                      </div>
                      {node.detail ? <p className="system-node-detail">{node.detail}</p> : null}
                      {node.meta ? <p className="system-node-meta">{node.meta}</p> : null}
                      <span className="system-node-affordance">
                        {activeTopologyNode === node.id
                          ? "收起控制面"
                          : node.id === "queues"
                            ? (queueExpanded ? "定位失败明细" : "展开队列明细")
                            : "点击配置"}
                      </span>
                    </button>
                  )
                })}
              </div>

              {activeTopologyNode ? (
                <TopologyControlPanel
                  activeNode={activeTopologyNode}
                  maimemo={snapshot.maimemoTopology}
                  orca={snapshot.orcaConfig}
                  telegram={snapshot.telegramConfig}
                  llm={snapshot.llmConfig}
                  schedulers={snapshot.schedulerItems}
                  onClose={() => setActiveTopologyNode(null)}
                  onMaimemoUpdated={setMaimemoOverride}
                  onOrcaUpdated={setOrcaConfigOverride}
                  onTelegramUpdated={setTelegramConfigOverride}
                  onLlmUpdated={setLlmConfigOverride}
                  onSchedulerUpdated={handleSchedulerItemUpdated}
                  onReloadAll={loadSystemStatus}
                />
              ) : null}
            </section>

            <div className="system-detail-grid">
              <section className="system-section" aria-label="定时任务调度">
                <header className="system-section-head">
                  <div>
                    <Clock3 size={14} />
                    <strong>定时任务</strong>
                  </div>
                </header>
                {snapshot.schedulerItems.length > 0 ? (
                  <div className="system-schedulers-embedded">
                    <SchedulersControlPanel
                      schedulers={snapshot.schedulerItems}
                      onUpdated={handleSchedulerItemUpdated}
                      onReloadAll={loadSystemStatus}
                      embedded
                    />
                  </div>
                ) : (
                  <div className="system-list">
                    {snapshot.schedulers.map((scheduler) => (
                      <div key={scheduler.id} className="system-list-row">
                        <div>
                          <strong>{scheduler.label}</strong>
                          {scheduler.detail ? <small>{scheduler.detail}</small> : null}
                        </div>
                        <span className={`system-badge tone-${scheduler.tone}`}>{scheduler.statusLabel}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section
                ref={queuesSectionRef}
                className={`system-section system-queues-section${hasQueueFailures ? " has-failures" : ""}`}
                aria-label="后台队列健康度"
                data-queue-expanded={queueExpanded ? "true" : "false"}
              >
                <header className="system-section-head">
                  <div>
                    <Cpu size={14} />
                    <strong>后台队列</strong>
                    <span className={`system-badge tone-${hasQueueFailures ? "error" : "ok"}`}>
                      {hasQueueFailures ? `${Math.max(snapshot.totalFailedQueues, snapshot.queueFailures.length)} 项失败` : "健康"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="system-mini-btn"
                    data-queue-toggle="true"
                    aria-expanded={queueExpanded}
                    onClick={() => setQueueExpandedManual(!queueExpanded)}
                  >
                    {queueExpanded ? <ChevronDown size={11} aria-hidden="true" /> : <ChevronRight size={11} aria-hidden="true" />}
                    <span>{queueExpanded ? "收起" : "展开查看"}</span>
                  </button>
                </header>

                {!queueExpanded ? (
                  <div className="system-queues-compact-strip">
                    {snapshot.queues.map((queue) => (
                      <span key={queue.id} className={`system-queue-chip tone-${queue.tone}`}>
                        <strong>{formatQueueLabel(queue.id)}</strong>
                        <span>
                          {queue.pending === null && queue.failed === null
                            ? "未上报"
                            : `待 ${queue.pending ?? 0} / 败 ${queue.failed ?? 0}`}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="system-queues-expanded">
                    <div className="system-list">
                      {snapshot.queues.map((queue) => (
                        <div key={queue.id} className="system-list-row">
                          <div>
                            <strong>{queue.label}</strong>
                            {queue.detail ? <small>{queue.detail}</small> : null}
                          </div>
                          <div className="system-queue-row-right">
                            <span className={`system-badge tone-${queue.tone}`}>
                              {queue.pending === null && queue.failed === null
                                ? "未上报"
                                : `待 ${queue.pending ?? 0} / 败 ${queue.failed ?? 0}`}
                            </span>
                            {(queue.failed ?? 0) > 0 ? (
                              <>
                                <button
                                  type="button"
                                  className="system-mini-btn"
                                  disabled={queueBusyKey !== ""}
                                  onClick={() => void handleRetryQueue(queue.id, { all: true })}
                                >
                                  <RotateCcw size={11} aria-hidden="true" />
                                  <span>批量重试</span>
                                </button>
                                <button
                                  type="button"
                                  className="system-mini-btn danger"
                                  disabled={queueBusyKey !== ""}
                                  onClick={() => setPendingQueueClear({
                                    queue: queue.id,
                                    label: `${queue.label}全部失败记录`,
                                  })}
                                >
                                  <Trash2 size={11} aria-hidden="true" />
                                  <span>清理失败</span>
                                </button>
                              </>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="system-queue-failures-box">
                      <div className="system-queue-filter-bar" role="group" aria-label="按队列筛选失败明细">
                        {QUEUE_FILTER_OPTIONS.map((opt) => {
                          const count = opt.id === "all"
                            ? snapshot.queueFailures.length
                            : snapshot.queueFailures.filter((item) => item.queue === opt.id).length
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              className={`system-queue-filter-pill${queueFilter === opt.id ? " active" : ""}`}
                              aria-pressed={queueFilter === opt.id}
                              onClick={() => setQueueFilter(opt.id)}
                            >
                              <span>{opt.label}</span>
                              {count > 0 ? <small>{count}</small> : null}
                            </button>
                          )
                        })}
                      </div>

                      {pendingQueueClear ? (
                        <div className="system-confirm-bar" role="region" aria-label="确认清理失败任务">
                          <span>确认清理「{pendingQueueClear.label}」？原审计与历史记录将保留。</span>
                          <div className="system-confirm-actions">
                            <button
                              type="button"
                              className="system-mini-btn"
                              disabled={queueBusyKey !== ""}
                              onClick={() => setPendingQueueClear(null)}
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              className="system-mini-btn danger active"
                              disabled={queueBusyKey !== ""}
                              onClick={() => void handleConfirmClearQueue()}
                            >
                              {queueBusyKey.startsWith("clear-") ? "清理中…" : "确认清理"}
                            </button>
                          </div>
                        </div>
                      ) : null}

                      {queueNotice ? (
                        <p
                          className={`system-inline-feedback${queueNotice.tone === "error" ? " is-error" : ""}`}
                          role={queueNotice.tone === "error" ? "alert" : "status"}
                        >
                          {queueNotice.text}
                        </p>
                      ) : null}

                      {filteredQueueFailures.length === 0 ? (
                        <p className="system-queue-empty">暂无待排查的失败明细</p>
                      ) : (
                        <div className="system-queue-failure-list">
                          {filteredQueueFailures.map((item) => (
                            <div
                              key={`${item.queue}-${item.id}`}
                              className="system-queue-failure-row"
                              data-queue-failure-id={item.id}
                            >
                              <div className="system-queue-failure-main">
                                <div className="system-queue-failure-head">
                                  <span className="system-queue-tag">{formatQueueLabel(item.queue)}</span>
                                  <strong>{formatQueueKindLabel(item.kind)}</strong>
                                  <span className="system-queue-error-code">{formatQueueFailureError(item.errorMessage)}</span>
                                </div>
                                <small className="system-queue-failure-meta">
                                  尝试 {item.attempts} 次
                                  {item.updatedAt ? ` · ${formatEventTime(item.updatedAt)}` : ""}
                                  {!item.retryable ? " · 不可重试" : ""}
                                </small>
                              </div>
                              <div className="system-queue-failure-actions">
                                <button
                                  type="button"
                                  className="system-mini-btn"
                                  disabled={!item.retryable || queueBusyKey !== ""}
                                  title={item.retryable ? "重试此失败任务" : "受限来源或已归档会话不支持重试"}
                                  onClick={() => void handleRetryQueue(item.queue, { jobId: item.id })}
                                >
                                  <RotateCcw size={11} aria-hidden="true" />
                                  <span>{queueBusyKey === `retry-${item.id}` ? "重试中…" : "重试"}</span>
                                </button>
                                <button
                                  type="button"
                                  className="system-mini-btn danger"
                                  disabled={queueBusyKey !== ""}
                                  onClick={() => setPendingQueueClear({
                                    queue: item.queue,
                                    jobId: item.id,
                                    label: `${formatQueueLabel(item.queue)} · ${formatQueueKindLabel(item.kind)}`,
                                  })}
                                >
                                  <Trash2 size={11} aria-hidden="true" />
                                  <span>清除</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            </div>

            <section className="system-section" aria-label="Orca 同步状态">
              <div className="system-list">
                <div className="system-list-row">
                  <div>
                    <strong className="system-orca-title">
                      <Radio size={13} aria-hidden="true" />
                      <span>Orca 同步</span>
                    </strong>
                    {snapshot.orcaSync.detail ? <small>{snapshot.orcaSync.detail}</small> : null}
                  </div>
                  <div className="system-queue-row-right">
                    <span className={`system-badge tone-${snapshot.orcaSync.tone}`}>
                      {snapshot.orcaSync.badge}
                    </span>
                    <button
                      type="button"
                      className="system-mini-btn"
                      onClick={() => setActiveTopologyNode((cur) => cur === "orca" ? null : "orca")}
                    >
                      <span>配置</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {!isDesktop && (snapshot.failedJobs.length > 0 || retryError) && !queueFailuresAvailable ? (
              <section className="system-section" aria-label="失败的后台任务">
                <header className="system-section-head">
                  <div>
                    <Activity size={14} />
                    <strong>失败任务</strong>
                  </div>
                  <span>{snapshot.failedJobs.length} 项</span>
                </header>
                {retryError ? <p className="tool-runtime-error" role="alert">{retryError}</p> : null}
                <div className="tool-job-list">
                  {snapshot.failedJobs.map((job) => (
                    <div key={job.id}>
                      <span>
                        <strong>{job.type === "memory_analysis" ? "记忆分析失败" : `任务失败（${job.type}）`}</strong>
                        <small>{job.lastError || "未知错误"} · {job.attempts}/{job.maxAttempts}</small>
                      </span>
                      <button
                        className="module-icon-button"
                        type="button"
                        title="重试任务"
                        aria-label="重试失败后台任务"
                        disabled={retryingJobId === job.id}
                        onClick={() => void retryJob(job.id)}
                      >
                        <RefreshCw size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {!isDesktop && (snapshot.failedAnalysisJobs.length > 0 || analysisRetryError) && !queueFailuresAvailable ? (
              <section className="system-section" aria-label="失败的分析任务">
                <header className="system-section-head">
                  <div>
                    <Cpu size={14} />
                    <strong>随手记分析失败</strong>
                  </div>
                  <span>{snapshot.failedAnalysisJobs.length} 项</span>
                </header>
                {analysisRetryError ? <p className="tool-runtime-error" role="alert">{analysisRetryError}</p> : null}
                <div className="tool-job-list">
                  {snapshot.failedAnalysisJobs.map((job) => (
                    <div key={job.id} data-analysis-job-id={job.id}>
                      <span>
                        <strong>{formatAnalysisJobErrorCode(job.errorCode)}</strong>
                        <small>
                          {job.sourceEventId ? `事件 ${job.sourceEventId.slice(0, 8)} · ` : ""}
                          尝试 {job.attemptCount} 次
                          {job.updatedAt ? ` · ${formatEventTime(job.updatedAt)}` : ""}
                        </small>
                      </span>
                      <button
                        className="compact-button"
                        type="button"
                        aria-label={`重试分析任务 ${job.id}`}
                        disabled={retryingAnalysisJobId === job.id}
                        onClick={() => void retryAnalysisJob(job.id)}
                      >
                        <RefreshCw size={11} aria-hidden="true" />
                        <span>{retryingAnalysisJobId === job.id ? "重试中…" : "重试"}</span>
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
                    <Database size={14} />
                    <strong>近期事件</strong>
                  </div>
                </header>
                <div className="system-list">
                  {snapshot.recentEvents.map((evt) => (
                    <div key={evt.id} className="system-list-row">
                      <div>
                        <strong>{evt.source} / {evt.type}</strong>
                        <small>{evt.preview || "已记录"}</small>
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
                  <Settings2 size={14} />
                  <strong>扩展入口</strong>
                </div>
              </header>
              <div className="system-links-grid">
                <Link href="/focus" className="system-link-card">
                  <Layers3 size={14} />
                  <div><strong>专注上下文</strong><small>/focus</small></div>
                </Link>
                <a href={videoNotesUrl} target="_blank" rel="noopener noreferrer" className="system-link-card">
                  <Video size={14} />
                  <div><strong>视频知识提炼</strong><small>:43827</small></div>
                  <ArrowUpRight size={13} />
                </a>
                <a href={publicBlogUrl} target="_blank" rel="noopener noreferrer" className="system-link-card">
                  <BookOpen size={14} />
                  <div><strong>公开博客</strong><small>:5175 · 冻结</small></div>
                  <ArrowUpRight size={13} />
                </a>
                <a href={contentUrl("/")} target="_blank" rel="noopener noreferrer" className="system-link-card">
                  <BookOpen size={14} />
                  <div><strong>私人内容站</strong><small>:5174 · 冻结</small></div>
                  <ArrowUpRight size={13} />
                </a>
              </div>
            </section>
          </div>
        ) : null}

        {tab === "models" ? <AiModelsPage embedded /> : null}
        {tab === "hotkeys" ? <HotkeysSettingsPanel /> : null}
        {tab === "settings" ? <AiSettingsPage embedded /> : null}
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
  const parsed = new Date(value.includes("T") || value.endsWith("Z") ? value : `${value.replace(" ", "T")}Z`)
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}
