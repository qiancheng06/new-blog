"use client"

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  Copy,
  Cpu,
  Download,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Sun,
  Trash2,
  X,
} from "lucide-react"
import { MobileDevicesPanel } from "@/features/ai-console/MobileDevicesPanel"
import { MOBILE_PAIRING_ANCHOR } from "@/features/ai-console/mobilePairingQr"
import { fetchOrcaSnapshot, type OrcaSnapshotResponse } from "@/features/orca/orcaSnapshotApi"
import {
  CLIENT_DOWNLOADS_ANCHOR,
  createEmptyLatestReleasesSnapshot,
  fetchLatestReleases,
  formatReleaseAppName,
  formatReleasePublishedAt,
  formatReleaseSize,
  formatReleaseVersion,
  formatShortSha256,
  getReleaseDownloadUrl,
  type ClientReleaseInfo,
  type LatestReleasesSnapshot,
  type ReleasePlatform,
} from "@/features/releases/releasesApi"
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
} from "@/features/system/systemManagementApi"
import {
  formatAnalysisJobErrorCode,
  formatQueueFailureError,
  formatQueueKindLabel,
  formatQueueLabel,
  formatUptime,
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
} from "@/features/system/systemStatus"
import {
  SchedulersControlPanel,
  TopologyControlPanel,
  type InteractiveTopologyNodeId,
} from "@/features/system/TopologyControlPanel"
import { getPersonaJson, PERSONA_API_BASE, PersonaApiError, postPersonaJson } from "@/shared/api/personaApi"
import { isLegacyRemoteDesktopShell } from "@/shared/desktop/desktopBridge"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
import {
  parseWorkspaceAppearance,
  WORKSPACE_APPEARANCE_CHANGE_EVENT,
  WORKSPACE_APPEARANCE_KEY,
} from "./appearance"

const LEGACY_DESKTOP_BANNER_DISMISSED_KEY = "persona.workspace.legacyDesktopBannerDismissed"
const LONG_CHANGELOG_THRESHOLD = 76
const COPY_FEEDBACK_MS = 2000

const RESCUE_AUTO_EXPAND_PATHS = new Set(["/system", "/tools", "/ai/settings", "/ai/models"])

const RESCUE_CONFIG_TABS: Array<{ id: InteractiveTopologyNodeId; label: string }> = [
  { id: "llm", label: "LLM / Agent" },
  { id: "maimemo", label: "墨墨背单词" },
  { id: "orca", label: "Orca 协同" },
  { id: "telegram", label: "Telegram" },
  { id: "schedulers", label: "定时任务" },
]

const QUEUE_FILTER_OPTIONS: Array<{ id: SystemQueueFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "background", label: "后台通用" },
  { id: "analysis", label: "记忆分析" },
  { id: "conversation", label: "会话执行" },
]

const PLATFORM_META: Record<
  ReleasePlatform,
  {
    labelPrefix: string
    subtitle: string
    icon: typeof Monitor
  }
> = {
  windows: {
    labelPrefix: "Windows 桌面端",
    subtitle: "完整本地工作台",
    icon: Monitor,
  },
  android: {
    labelPrefix: "Android 端",
    subtitle: "手机 + 平板自适应",
    icon: Smartphone,
  },
}

interface PendingQueueClearConfirm {
  queue: SystemQueueName
  jobId?: string
  label: string
}

function isInteractiveDrawerNode(id: string): id is InteractiveTopologyNodeId {
  return id === "maimemo" || id === "schedulers" || id === "orca" || id === "telegram" || id === "llm"
}

function PortalBrandEmblem() {
  const gradientId = useId()
  return (
    <svg
      className="web-portal-brand-icon"
      width="22"
      height="22"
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

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback to execCommand when clipboard API permission is unavailable.
    }
  }
  if (typeof document === "undefined") return false
  try {
    const textarea = document.createElement("textarea")
    textarea.value = text
    textarea.setAttribute("readonly", "")
    textarea.style.position = "fixed"
    textarea.style.top = "-9999px"
    textarea.style.left = "-9999px"
    textarea.style.opacity = "0"
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const copied = document.execCommand("copy")
    document.body.removeChild(textarea)
    return copied
  } catch {
    return false
  }
}

function formatEventTime(value: string): string {
  if (!value) return ""
  const parsed = new Date(value.includes("T") || value.endsWith("Z") ? value : `${value.replace(" ", "T")}Z`)
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}

function scrollToAnchor(id: string) {
  if (typeof document === "undefined") return
  const target = document.getElementById(id)
  if (!target) return
  const reduced =
    document.documentElement.dataset.motion === "off"
    || (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" })
}

export function WebMinimalPortal() {
  const pathname = normalizeWorkspacePathname(usePathname())

  // Theme & shell state (initialized identically on SSR and first client render -> zero hydration mismatch)
  const [dark, setDark] = useState(false)
  const [workspaceUrl, setWorkspaceUrl] = useState("http://127.0.0.1:5173")
  const [legacyRemoteDesktopBannerOpen, setLegacyRemoteDesktopBannerOpen] = useState(false)

  // Releases state
  const [releases, setReleases] = useState<LatestReleasesSnapshot>(() => createEmptyLatestReleasesSnapshot(false))
  const [releasesLoading, setReleasesLoading] = useState(true)
  const [releasesInitialized, setReleasesInitialized] = useState(false)
  const [expandedChangelog, setExpandedChangelog] = useState<Record<ReleasePlatform, boolean>>({
    windows: false,
    android: false,
  })
  const [copiedPlatform, setCopiedPlatform] = useState<ReleasePlatform | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Service health & rescue control plane state
  const [statusLoading, setStatusLoading] = useState(true)
  const [statusPayload, setStatusPayload] = useState<PersonaStatusPayload | null>(null)
  const [readyPayload, setReadyPayload] = useState<PersonaReadyPayload | null>(null)
  const [healthPayload, setHealthPayload] = useState<PersonaHealthPayload | null>(null)
  const [failedJobs, setFailedJobs] = useState<FailedBackgroundJob[]>([])
  const [failedAnalysisJobs, setFailedAnalysisJobs] = useState<FailedAnalysisJob[]>([])
  const [queueFailures, setQueueFailures] = useState<SystemQueueFailureItem[]>([])
  const [queueFailuresAvailable, setQueueFailuresAvailable] = useState(false)
  const [orcaSnapshot, setOrcaSnapshot] = useState<OrcaSnapshotResponse | null>(null)

  const [maimemoOverride, setMaimemoOverride] = useState<MaimemoConfigPayload | null>(null)
  const [orcaConfigOverride, setOrcaConfigOverride] = useState<OrcaConfigPayload | null>(null)
  const [telegramConfigOverride, setTelegramConfigOverride] = useState<TelegramConfigPayload | null>(null)
  const [llmConfigOverride, setLlmConfigOverride] = useState<LlmConfigPayload | null>(null)
  const [schedulersOverride, setSchedulersOverride] = useState<SchedulerItemPayload[] | null>(null)

  const [rescueExpanded, setRescueExpanded] = useState(false)
  const [focusStaticKey, setFocusStaticKey] = useState(false)
  const [activeTopologyNode, setActiveTopologyNode] = useState<InteractiveTopologyNodeId | null>(null)
  const [queueFilter, setQueueFilter] = useState<SystemQueueFilter>("all")
  const [queueBusyKey, setQueueBusyKey] = useState("")
  const [queueNotice, setQueueNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null)
  const [pendingQueueClear, setPendingQueueClear] = useState<PendingQueueClearConfirm | null>(null)
  const [retryingJobId, setRetryingJobId] = useState("")
  const [retryError, setRetryError] = useState("")
  const [retryingAnalysisJobId, setRetryingAnalysisJobId] = useState("")
  const [analysisRetryError, setAnalysisRetryError] = useState("")

  const rescueSectionRef = useRef<HTMLElement>(null)
  const queuesSectionRef = useRef<HTMLElement>(null)

  // Sync theme with Plan B appearance storage
  useEffect(() => {
    const syncTheme = () => {
      const appearance = parseWorkspaceAppearance(localStorage.getItem(WORKSPACE_APPEARANCE_KEY))
      const resolved =
        appearance.theme === "system"
          ? matchMedia("(prefers-color-scheme: dark)").matches
          : appearance.theme === "dark"
      document.documentElement.dataset.theme = resolved ? "dark" : "light"
      document.documentElement.dataset.motion = appearance.motion ? "on" : "off"
      document.documentElement.style.setProperty("--accent-hue", String(appearance.accentHue))
      document
        .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
        .forEach((meta) => {
          meta.content = resolved ? "#111214" : "#F2EDE4"
        })
      setDark(resolved)
    }
    syncTheme()

    const media = matchMedia("(prefers-color-scheme: dark)")
    const events = [WORKSPACE_APPEARANCE_CHANGE_EVENT, "storage", "focus"]
    media.addEventListener("change", syncTheme)
    events.forEach((name) => window.addEventListener(name, syncTheme))
    return () => {
      media.removeEventListener("change", syncTheme)
      events.forEach((name) => window.removeEventListener(name, syncTheme))
    }
  }, [])

  // Legacy remote Tauri shell detection (item 77 compatibility) + origin + deep-link anchor handling
  useEffect(() => {
    if (typeof window === "undefined") return
    if (window.location?.origin) {
      setWorkspaceUrl(window.location.origin)
    }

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

    const syncLocationAnchors = () => {
      const hash = window.location.hash
      if (hash === "#rescue" || RESCUE_AUTO_EXPAND_PATHS.has(pathname)) {
        setRescueExpanded(true)
        if (hash === "#rescue") {
          requestAnimationFrame(() => scrollToAnchor("rescue"))
        }
      } else if (hash === `#${CLIENT_DOWNLOADS_ANCHOR}`) {
        requestAnimationFrame(() => scrollToAnchor(CLIENT_DOWNLOADS_ANCHOR))
      } else if (hash === `#${MOBILE_PAIRING_ANCHOR}`) {
        requestAnimationFrame(() => scrollToAnchor(MOBILE_PAIRING_ANCHOR))
      }
    }

    syncLocationAnchors()
    window.addEventListener("hashchange", syncLocationAnchors)
    return () => {
      window.removeEventListener("hashchange", syncLocationAnchors)
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
      }
    }
  }, [pathname])

  const loadReleases = useCallback(async () => {
    setReleasesLoading(true)
    const next = await fetchLatestReleases()
    setReleases(next)
    setReleasesInitialized(true)
    setReleasesLoading(false)
  }, [])

  const loadSystemStatus = useCallback(async () => {
    setStatusLoading(true)
    setRetryError("")
    setAnalysisRetryError("")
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
      getPersonaJson<PersonaReadyPayload>("/ready"),
      getPersonaJson<PersonaHealthPayload>("/health"),
      getPersonaJson<{ items?: FailedBackgroundJob[] }>("/api/background-jobs?status=failed&limit=10"),
      getPersonaJson<{ items?: FailedAnalysisJob[] }>("/api/analysis-jobs?status=failed&limit=20&offset=0"),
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
      jobsResult.status === "fulfilled" && Array.isArray(jobsResult.value.items)
        ? jobsResult.value.items
        : [],
    )
    setFailedAnalysisJobs(
      analysisJobsResult.status === "fulfilled"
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
    setStatusLoading(false)
  }, [])

  useEffect(() => {
    void loadReleases()
    void loadSystemStatus()
  }, [loadReleases, loadSystemStatus])

  const snapshot = useMemo(
    () =>
      normalizeSystemStatus({
        apiBaseUrl: PERSONA_API_BASE,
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

  const coreHealthNodes = useMemo(
    () => snapshot.nodes.filter((node) => node.id !== "workspace"),
    [snapshot.nodes],
  )

  const totalFailedCount = Math.max(snapshot.totalFailedQueues, snapshot.queueFailures.length)
  const hasQueueFailures = totalFailedCount > 0

  const filteredQueueFailures = useMemo(
    () =>
      queueFilter === "all"
        ? snapshot.queueFailures
        : snapshot.queueFailures.filter((item) => item.queue === queueFilter),
    [snapshot.queueFailures, queueFilter],
  )

  const toggleTheme = useCallback(() => {
    const appearance = parseWorkspaceAppearance(localStorage.getItem(WORKSPACE_APPEARANCE_KEY))
    localStorage.setItem(
      WORKSPACE_APPEARANCE_KEY,
      JSON.stringify({ ...appearance, theme: dark ? "light" : "dark" }),
    )
    window.dispatchEvent(new Event(WORKSPACE_APPEARANCE_CHANGE_EVENT))
  }, [dark])

  const dismissLegacyRemoteDesktopBanner = useCallback(() => {
    setLegacyRemoteDesktopBannerOpen(false)
    try {
      window.sessionStorage.setItem(LEGACY_DESKTOP_BANNER_DISMISSED_KEY, "1")
    } catch {
      // Ignore sessionStorage restrictions.
    }
  }, [])

  const handleRefreshAll = useCallback(() => {
    void loadReleases()
    void loadSystemStatus()
  }, [loadReleases, loadSystemStatus])

  async function handleCopySha256(platform: ReleasePlatform, sha256: string) {
    if (!sha256) return
    const copied = await copyTextToClipboard(sha256)
    if (!copied) return
    setCopiedPlatform(platform)
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedPlatform((current) => (current === platform ? null : current))
      copyTimerRef.current = null
    }, COPY_FEEDBACK_MS)
  }

  function handleServiceCardClick(nodeId: string) {
    setRescueExpanded(true)
    if (nodeId === "queues") {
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
      setActiveTopologyNode(nodeId)
      return
    }
    setActiveTopologyNode((current) => current ?? "llm")
  }

  function handleToggleRescue() {
    setRescueExpanded((current) => {
      const next = !current
      if (next && !activeTopologyNode) {
        setActiveTopologyNode("llm")
      }
      return next
    })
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

  async function retryLegacyJob(id: string) {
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

  async function retryLegacyAnalysisJob(id: string) {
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

  const releaseCards: ClientReleaseInfo[] = [releases.windows, releases.android]
  const apiStatusLabel = statusLoading && !snapshot.apiOnline
    ? "检查中"
    : snapshot.apiOnline
      ? snapshot.overallTone === "warn"
        ? "Persona API 降级"
        : "Persona API 在线"
      : "Persona API 离线"

  const apiStatusTitle = [
    `Persona API (${PERSONA_API_BASE})`,
    snapshot.apiOnline
      ? snapshot.uptimeSeconds != null
        ? `已运行 ${formatUptime(snapshot.uptimeSeconds)}`
        : "运行正常"
      : "当前离线或不可达",
    "点击刷新状态",
  ].join(" · ")

  return (
    <div
      className={`demo-shell plan-b-shell web-portal-shell theme-${dark ? "dark" : "light"}`}
      data-workspace-runtime="web-portal"
    >
      <header className="web-portal-topbar">
        <div className="web-portal-topbar-inner">
          <div className="web-portal-brand">
            <PortalBrandEmblem />
            <strong className="web-portal-brand-name">Today</strong>
            <span className="web-portal-role-badge">设备与急救门户</span>
          </div>

          <div className="web-portal-topbar-actions">
            <button
              type="button"
              className={`web-portal-status-pill tone-${snapshot.overallTone}`}
              title={apiStatusTitle}
              aria-label={`${apiStatusLabel}，点击刷新`}
              disabled={statusLoading && releasesLoading}
              onClick={handleRefreshAll}
            >
              <span className="web-portal-status-dot" aria-hidden="true" />
              <span>{apiStatusLabel}</span>
              <RefreshCw
                size={11.5}
                className={statusLoading || releasesLoading ? "spin" : undefined}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              className="icon-button web-portal-theme-btn"
              title={dark ? "切换浅色主题" : "切换深色主题"}
              aria-label={dark ? "切换白天模式" : "切换夜晚模式"}
              onClick={toggleTheme}
            >
              {dark ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      <div className="web-portal-scroll">
        <main className="web-portal-container" aria-label="Today 设备与急救门户">
          {legacyRemoteDesktopBannerOpen ? (
            <div
              className="legacy-desktop-upgrade-banner web-portal-legacy-banner"
              role="status"
              aria-label="旧版桌面客户端升级提示"
            >
              <span className="legacy-desktop-upgrade-text">
                <Download size={12.5} strokeWidth={1.85} aria-hidden="true" />
                <span>当前为旧版桌面客户端，请下载安装新版以启用本地无边框模式与自动更新</span>
              </span>
              <div className="legacy-desktop-upgrade-actions">
                <a
                  href={`#${CLIENT_DOWNLOADS_ANCHOR}`}
                  className="legacy-desktop-upgrade-link"
                  onClick={(event) => {
                    event.preventDefault()
                    scrollToAnchor(CLIENT_DOWNLOADS_ANCHOR)
                  }}
                >
                  前往下载
                </a>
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

          {/* Section 1: Client Distribution (Windows & Android Unified Package) */}
          <section
            id={CLIENT_DOWNLOADS_ANCHOR}
            className="system-section client-downloads-section web-portal-section"
            aria-label="客户端下载"
          >
            <header className="system-section-head">
              <div>
                <Download size={14} aria-hidden="true" />
                <strong>客户端下载</strong>
                <span className="system-section-hint">Windows 桌面工作台 · Android 手机与平板统一包</span>
              </div>
              <button
                type="button"
                className="client-downloads-refresh-btn"
                disabled={releasesLoading}
                onClick={() => void loadReleases()}
              >
                <RefreshCw size={12} className={releasesLoading ? "spin" : undefined} aria-hidden="true" />
                <span>{releasesLoading ? "刷新中…" : "刷新版本"}</span>
              </button>
            </header>

            {releasesInitialized && releases.degraded ? (
              <p className="web-portal-inline-notice" role="status">
                版本元数据接口暂不可用，请确认 Persona API 在线后点击「刷新版本」。
              </p>
            ) : null}

            <div className="client-downloads-grid web-portal-downloads-grid">
              {releaseCards.map((release) => {
                const meta = PLATFORM_META[release.platform]
                const Icon = meta.icon
                const appName = formatReleaseAppName(release.available ? release.appName : null)
                const cardTitle = `${meta.labelPrefix}（${appName}）`

                if (!release.available) {
                  return (
                    <article
                      key={release.platform}
                      className="client-download-card unavailable"
                      data-platform={release.platform}
                    >
                      <div className="client-download-top">
                        <div className="client-download-title">
                          <Icon size={14} aria-hidden="true" />
                          <strong>{cardTitle}</strong>
                          <span className="web-portal-platform-sub">{meta.subtitle}</span>
                        </div>
                        <span className="system-badge tone-unknown">
                          {!releasesInitialized && releasesLoading ? "检查中" : "未上架"}
                        </span>
                      </div>

                      <p className="client-download-placeholder">
                        {!releasesInitialized && releasesLoading
                          ? "正在检查最新版本…"
                          : releases.degraded
                            ? "版本服务暂时不可达，请稍后刷新。"
                            : "当前暂无可下载安装包。"}
                      </p>

                      <div className="client-download-footer">
                        <button type="button" className="client-download-btn disabled" disabled>
                          <Download size={13} aria-hidden="true" />
                          <span>下载安装包</span>
                        </button>
                      </div>
                    </article>
                  )
                }

                const versionLabel = formatReleaseVersion(release.version)
                const sizeLabel = formatReleaseSize(release.sizeBytes)
                const publishedLabel = formatReleasePublishedAt(release.publishedAt)
                const shortSha = formatShortSha256(release.sha256)
                const downloadUrl = getReleaseDownloadUrl(release)
                const isLongChangelog =
                  release.changelog.length > LONG_CHANGELOG_THRESHOLD
                  || release.changelog.includes("\n")
                const isExpanded = expandedChangelog[release.platform]
                const isCopied = copiedPlatform === release.platform

                return (
                  <article
                    key={release.platform}
                    className="client-download-card available"
                    data-platform={release.platform}
                  >
                    <div className="client-download-top">
                      <div className="client-download-title">
                        <Icon size={14} aria-hidden="true" />
                        <strong>{cardTitle}</strong>
                        <span className="web-portal-platform-sub">{meta.subtitle}</span>
                      </div>
                      <div className="web-portal-version-badges">
                        <span className="system-badge tone-ok tabular-nums">{versionLabel}</span>
                        {release.versionCode !== null ? (
                          <span className="web-portal-build-chip tabular-nums">
                            Build #{release.versionCode}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {(sizeLabel || publishedLabel || release.fileName) ? (
                      <div className="client-download-meta tabular-nums">
                        {sizeLabel ? <span>{sizeLabel}</span> : null}
                        {publishedLabel ? <time dateTime={release.publishedAt}>{publishedLabel}</time> : null}
                        {release.fileName ? <span className="web-portal-filename">{release.fileName}</span> : null}
                      </div>
                    ) : null}

                    {release.changelog ? (
                      <div className="client-download-changelog-wrap">
                        <p
                          className={`client-download-changelog ${isLongChangelog && !isExpanded ? "clamped" : ""}`}
                        >
                          {release.changelog}
                        </p>
                        {isLongChangelog ? (
                          <button
                            type="button"
                            className="client-download-toggle"
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedChangelog((current) => ({
                                ...current,
                                [release.platform]: !current[release.platform],
                              }))
                            }
                          >
                            {isExpanded ? (
                              <>
                                <span>收起</span>
                                <ChevronUp size={12} aria-hidden="true" />
                              </>
                            ) : (
                              <>
                                <span>展开</span>
                                <ChevronDown size={12} aria-hidden="true" />
                              </>
                            )}
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    {shortSha ? (
                      <div className="client-download-sha-row">
                        <code className="client-download-sha" title={release.sha256}>
                          SHA256 {shortSha}
                        </code>
                        <button
                          type="button"
                          className={`client-download-copy-btn ${isCopied ? "copied" : ""}`}
                          aria-label={`复制 ${meta.labelPrefix} 完整 SHA256`}
                          onClick={() => void handleCopySha256(release.platform, release.sha256)}
                        >
                          {isCopied ? (
                            <>
                              <Check size={11} aria-hidden="true" />
                              <span>已复制</span>
                            </>
                          ) : (
                            <>
                              <Copy size={11} aria-hidden="true" />
                              <span>复制 SHA256</span>
                            </>
                          )}
                        </button>
                      </div>
                    ) : null}

                    <div className="client-download-footer">
                      <a
                        className="client-download-btn primary"
                        href={downloadUrl}
                        download={release.fileName}
                      >
                        <Download size={13} aria-hidden="true" />
                        <span>下载安装包</span>
                      </a>
                    </div>
                  </article>
                )
              })}
            </div>
          </section>

          {/* Section 2: QR Pairing & Device Security Center */}
          <div className="web-portal-pairing-wrap" aria-label="扫码配对与设备安全中心">
            <MobileDevicesPanel title="扫码配对与设备安全" />
          </div>

          {/* Section 3: Service Health Baseline & Collapsible Rescue Control Plane */}
          <section
            ref={rescueSectionRef}
            id="rescue"
            className={`system-section web-portal-rescue-section${hasQueueFailures ? " has-failures" : ""}`}
            aria-label="服务健康与系统急救"
            data-rescue-expanded={rescueExpanded ? "true" : "false"}
          >
            <header className="system-section-head">
              <div>
                <ShieldAlert size={14} aria-hidden="true" />
                <strong>服务健康与系统急救</strong>
                <span className={`system-badge tone-${snapshot.overallTone}`}>
                  {statusLoading && !snapshot.apiOnline ? "检查中" : snapshot.overallLabel}
                </span>
                {hasQueueFailures ? (
                  <span className="system-badge tone-error tabular-nums">
                    {totalFailedCount} 项队列失败
                  </span>
                ) : null}
              </div>
              <div className="web-portal-rescue-head-actions">
                <button
                  type="button"
                  className="system-mini-btn primary"
                  onClick={() => {
                    handleServiceCardClick("maimemo")
                    setFocusStaticKey(true)
                  }}
                >
                  更新墨墨 Key
                </button>
                <a
                  className="system-mini-btn"
                  href="https://open.maimemo.com/open/api/v1/tokens/openapi"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(event) => event.stopPropagation()}
                >
                  获取/更新 Key ↗
                </a>
                <button
                  type="button"
                  className="system-mini-btn"
                  disabled={statusLoading}
                  onClick={() => void loadSystemStatus()}
                >
                  <RefreshCw size={11} className={statusLoading ? "spin" : undefined} aria-hidden="true" />
                  <span>刷新状态</span>
                </button>
                <button
                  type="button"
                  className={`system-mini-btn${rescueExpanded ? " active" : ""}`}
                  data-rescue-toggle="true"
                  aria-expanded={rescueExpanded}
                  onClick={handleToggleRescue}
                >
                  {rescueExpanded ? (
                    <ChevronUp size={12} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={12} aria-hidden="true" />
                  )}
                  <span>{rescueExpanded ? "收起急救控制面" : "展开急救控制面"}</span>
                </button>
              </div>
            </header>

            <div className="web-portal-health-grid" role="list" aria-label="核心服务健康摘要">
              {coreHealthNodes.map((node) => {
                const isSelected = rescueExpanded && activeTopologyNode === node.id
                return (
                  <button
                    key={node.id}
                    type="button"
                    role="listitem"
                    data-portal-health-node={node.id}
                    className={`system-node-card is-interactive web-portal-health-card tone-${node.tone}${isSelected ? " is-selected" : ""}`}
                    onClick={() => handleServiceCardClick(node.id)}
                  >
                    <div className="system-node-top">
                      <strong>{node.title}</strong>
                      <span className={`system-badge tone-${node.tone}`}>{node.badge}</span>
                    </div>
                    {node.detail ? <p className="system-node-detail">{node.detail}</p> : null}
                    {node.meta ? <p className="system-node-meta">{node.meta}</p> : null}
                  </button>
                )
              })}
            </div>

            {rescueExpanded ? (
              <div className="web-portal-rescue-body" data-rescue-panel="true">
                <div className="web-portal-rescue-tabs" role="tablist" aria-label="急救服务配置切换">
                  {RESCUE_CONFIG_TABS.map((item) => {
                    const active = activeTopologyNode === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-rescue-config-tab={item.id}
                        className={`system-queue-filter-pill${active ? " active" : ""}`}
                        onClick={() => setActiveTopologyNode(active ? null : item.id)}
                      >
                        {item.label}
                      </button>
                    )
                  })}
                </div>

                {activeTopologyNode ? (
                  <div className="web-portal-topology-host">
                    <TopologyControlPanel
                      focusStaticKey={focusStaticKey}
                      onStaticKeyFocused={() => setFocusStaticKey(false)}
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
                  </div>
                ) : null}

                <div className="system-detail-grid web-portal-rescue-grid">
                  <section className="system-section" aria-label="定时任务调度">
                    <header className="system-section-head">
                      <div>
                        <Clock3 size={14} aria-hidden="true" />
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
                            <span className={`system-badge tone-${scheduler.tone}`}>
                              {scheduler.statusLabel}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section
                    ref={queuesSectionRef}
                    className={`system-section system-queues-section${hasQueueFailures ? " has-failures" : ""}`}
                    aria-label="后台队列排障"
                  >
                    <header className="system-section-head">
                      <div>
                        <Cpu size={14} aria-hidden="true" />
                        <strong>后台队列</strong>
                        <span className={`system-badge tone-${hasQueueFailures ? "error" : "ok"}`}>
                          {hasQueueFailures ? `${totalFailedCount} 项失败` : "健康"}
                        </span>
                      </div>
                    </header>

                    <div className="system-queues-expanded">
                      <div className="system-list">
                        {snapshot.queues.map((queue) => (
                          <div key={queue.id} className="system-list-row">
                            <div>
                              <strong>{queue.label}</strong>
                              {queue.detail ? <small>{queue.detail}</small> : null}
                            </div>
                            <div className="system-queue-row-right">
                              <span className={`system-badge tone-${queue.tone} tabular-nums`}>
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
                                    onClick={() =>
                                      setPendingQueueClear({
                                        queue: queue.id,
                                        label: `${queue.label}全部失败记录`,
                                      })
                                    }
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
                            const count =
                              opt.id === "all"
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
                                    <span className="system-queue-error-code">
                                      {formatQueueFailureError(item.errorMessage)}
                                    </span>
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
                                    onClick={() =>
                                      setPendingQueueClear({
                                        queue: item.queue,
                                        jobId: item.id,
                                        label: `${formatQueueLabel(item.queue)} · ${formatQueueKindLabel(item.kind)}`,
                                      })
                                    }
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
                  </section>
                </div>

                {!queueFailuresAvailable && (snapshot.failedJobs.length > 0 || retryError) ? (
                  <section className="system-section" aria-label="失败的后台任务">
                    <header className="system-section-head">
                      <div>
                        <Activity size={14} aria-hidden="true" />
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
                            onClick={() => void retryLegacyJob(job.id)}
                          >
                            <RefreshCw size={13} aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}

                {!queueFailuresAvailable && (snapshot.failedAnalysisJobs.length > 0 || analysisRetryError) ? (
                  <section className="system-section" aria-label="失败的分析任务">
                    <header className="system-section-head">
                      <div>
                        <Cpu size={14} aria-hidden="true" />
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
                            onClick={() => void retryLegacyAnalysisJob(job.id)}
                          >
                            <RefreshCw size={11} aria-hidden="true" />
                            <span>{retryingAnalysisJobId === job.id ? "重试中…" : "重试"}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}
              </div>
            ) : null}
          </section>
        </main>
      </div>
    </div>
  )
}
