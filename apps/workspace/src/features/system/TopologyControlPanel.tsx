"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Copy,
  Cpu,
  Dices,
  KeyRound,
  Lock,
  Play,
  Radio,
  RefreshCw,
  RotateCw,
  Send,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
  Zap,
} from "lucide-react"
import { writeClipboardText } from "@/features/workspace/clipboardUtils"
import { PERSONA_API_BASE } from "@/shared/api/personaApi"
import {
  desktopMaimemoQuickRefresh,
  isDesktopBundle,
  isDesktopBundleBuild,
} from "@/shared/desktop/desktopBridge"
import {
  MAIMEMO_DIRECT_TOKEN_URL,
  resolveDesktopMaimemoQuickRefreshErrorOutcome,
  resolveDesktopMaimemoQuickRefreshOutcome,
  type DesktopMaimemoQuickRefreshOutcome,
} from "./maimemoQuickRefreshNotice"
import {
  buildOrcaBridgePowerShellCommand,
  describeLlmConfigError,
  describeMaimemoConfigError,
  describeMaimemoRefreshError,
  describeOrcaConfigError,
  describeSchedulerError,
  describeTelegramConfigError,
  fetchMaimemoConfig,
  generateOrcaSyncToken,
  isMaskedSecretPlaceholder,
  isValidScheduleTimeHm,
  parseTelegramAllowedChatIds,
  refreshMaimemoOidcToken,
  runSystemScheduler,
  syncMaimemoNow,
  testLlmConnection,
  testMaimemoConnection,
  testTelegramConnection,
  updateLlmConfig,
  updateMaimemoConfig,
  updateOrcaConfig,
  updateSystemScheduler,
  updateTelegramConfig,
} from "./systemManagementApi"
import {
  formatConfigSourceLabel,
  formatMaimemoAuthModeLabel,
  formatMaimemoErrorMessage,
  formatMaimemoSourceLabel,
  formatOrcaSyncTokenSourceLabel,
  formatSchedulerLabel,
  formatSchedulerLastStatus,
  type LlmConfigPayload,
  type MaimemoConfigPayload,
  type OrcaConfigPayload,
  type SchedulerItemPayload,
  type TelegramConfigPayload,
} from "./systemStatus"

export type InteractiveTopologyNodeId =
  | "maimemo"
  | "schedulers"
  | "orca"
  | "telegram"
  | "llm"

interface Notice {
  tone: "ok" | "info" | "warn" | "error"
  text: string
}

interface TopologyControlPanelProps {
  focusStaticKey?: boolean
  onStaticKeyFocused?: () => void
  activeNode: InteractiveTopologyNodeId
  maimemo: MaimemoConfigPayload | null
  orca: OrcaConfigPayload | null
  telegram: TelegramConfigPayload | null
  llm: LlmConfigPayload | null
  schedulers: SchedulerItemPayload[]
  onClose: () => void
  onMaimemoUpdated: (next: MaimemoConfigPayload | null) => void
  onOrcaUpdated: (next: OrcaConfigPayload | null) => void
  onTelegramUpdated: (next: TelegramConfigPayload | null) => void
  onLlmUpdated: (next: LlmConfigPayload | null) => void
  onSchedulerUpdated: (next: SchedulerItemPayload) => void
  onReloadAll: () => Promise<void>
}

export function TopologyControlPanel(props: TopologyControlPanelProps) {
  const { activeNode, onClose } = props
  if (activeNode === "maimemo") {
    return (
      <MaimemoControlPanel
        focusStaticKey={props.focusStaticKey}
        onStaticKeyFocused={props.onStaticKeyFocused}
        current={props.maimemo}
        onClose={onClose}
        onUpdated={props.onMaimemoUpdated}
        onReloadAll={props.onReloadAll}
      />
    )
  }
  if (activeNode === "schedulers") {
    return (
      <SchedulersControlPanel
        schedulers={props.schedulers}
        onClose={onClose}
        onUpdated={props.onSchedulerUpdated}
        onReloadAll={props.onReloadAll}
      />
    )
  }
  if (activeNode === "orca") {
    return (
      <OrcaControlPanel
        current={props.orca}
        onClose={onClose}
        onUpdated={props.onOrcaUpdated}
        onReloadAll={props.onReloadAll}
      />
    )
  }
  if (activeNode === "telegram") {
    return (
      <TelegramControlPanel
        current={props.telegram}
        onClose={onClose}
        onUpdated={props.onTelegramUpdated}
        onReloadAll={props.onReloadAll}
      />
    )
  }
  return (
    <LlmControlPanel
      current={props.llm}
      onClose={onClose}
      onUpdated={props.onLlmUpdated}
      onReloadAll={props.onReloadAll}
    />
  )
}

function MaimemoControlPanel({
  focusStaticKey,
  onStaticKeyFocused,
  current,
  onClose,
  onUpdated,
  onReloadAll,
}: {
  focusStaticKey?: boolean
  onStaticKeyFocused?: () => void
  current: MaimemoConfigPayload | null
  onClose: () => void
  onUpdated: (next: MaimemoConfigPayload | null) => void
  onReloadAll: () => Promise<void>
}) {
  const [desktopRuntime, setDesktopRuntime] = useState(() => isDesktopBundleBuild())
  const authMode = current?.authModeConfirmed ? current.authMode : null
  const hasOidcAuth = authMode === "oidc_refresh"
  const allowStaticKey = authMode === "static_key" || authMode === "none"
  const hasStaticDbKey = authMode === "static_key" && current?.source === "db"
  const encryptionConfigured = current?.encryptionConfigured === true
  const encryptionMissing = hasOidcAuth && !encryptionConfigured
  const [refreshTokenInput, setRefreshTokenInput] = useState("")
  const [apiKeyInput, setApiKeyInput] = useState("")
  const [bookInput, setBookInput] = useState(current?.book ?? "")
  const [dailyGoalInput, setDailyGoalInput] = useState(current?.dailyGoal != null ? String(current.dailyGoal) : "")
  const [cacheSecondsInput, setCacheSecondsInput] = useState(current?.cacheSeconds != null ? String(current.cacheSeconds) : "")
  const [busy, setBusy] = useState<"" | "save" | "clear-oidc" | "clear-key" | "refresh" | "test" | "sync" | "desktop-quick-refresh">("")
  const [notice, setNotice] = useState<Notice | null>(null)
  const [clearOidcConfirm, setClearOidcConfirm] = useState(false)
  const [clearKeyConfirm, setClearKeyConfirm] = useState(false)
  const [copiedTokenUrl, setCopiedTokenUrl] = useState(false)
  const apiKeyRef = useRef<HTMLInputElement>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setDesktopRuntime(isDesktopBundle())
  }, [])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!focusStaticKey || busy || !allowStaticKey) return
    apiKeyRef.current?.focus({ preventScroll: true })
    apiKeyRef.current?.scrollIntoView({ block: "center" })
    onStaticKeyFocused?.()
  }, [focusStaticKey, busy, allowStaticKey, onStaticKeyFocused])

  useEffect(() => {
    setRefreshTokenInput("")
    setApiKeyInput("")
    setClearOidcConfirm(false)
    setClearKeyConfirm(false)
  }, [authMode])

  useEffect(() => {
    setBookInput(current?.book ?? "")
    setDailyGoalInput(current?.dailyGoal != null ? String(current.dailyGoal) : "")
    setCacheSecondsInput(current?.cacheSeconds != null ? String(current.cacheSeconds) : "")
  }, [current?.book, current?.dailyGoal, current?.cacheSeconds])

  // A static Key PUT (including the native command) clears any stored OIDC session.
  async function confirmCurrentAuth() {
    try {
      const latest = await fetchMaimemoConfig()
      if (latest?.authModeConfirmed && latest.authMode === authMode && latest.source === current?.source) return true
      if (latest) onUpdated(latest)
      setNotice({ tone: "warn", text: "墨墨授权状态已变化或无法确认，未提交。请刷新后重试。" })
    } catch (error) {
      setNotice({ tone: "error", text: describeMaimemoConfigError(error, "无法核实墨墨授权，未提交。请刷新后重试。") })
    }
    return false
  }

  async function finishConfigUpdate(updated: MaimemoConfigPayload | null, success: string | false) {
    if (updated) onUpdated(updated)
    setNotice(updated?.authModeConfirmed && success
      ? { tone: "ok", text: success }
      : { tone: "warn", text: "无法确认墨墨配置的保存结果，请刷新后核对。" })
    await onReloadAll()
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (busy || !authMode) return
    setNotice(null)
    setClearOidcConfirm(false)
    setClearKeyConfirm(false)

    const trimmedRefreshToken = hasOidcAuth ? refreshTokenInput.trim() : ""
    const trimmedKey = allowStaticKey ? apiKeyInput.trim() : ""

    if (trimmedRefreshToken && isMaskedSecretPlaceholder(trimmedRefreshToken)) {
      setNotice({ tone: "error", text: "不可提交掩码占位符，请留空以保留当前令牌或输入新的 OIDC refresh_token。" })
      return
    }
    if (trimmedKey && isMaskedSecretPlaceholder(trimmedKey)) {
      setNotice({ tone: "error", text: "不可提交掩码占位符，请留空以保留当前密钥或输入新 API Key。" })
      return
    }
    if (trimmedRefreshToken && encryptionMissing) {
      setNotice({
        tone: "error",
        text: "需先在 VM 配置 MAIMEMO_TOKEN_ENCRYPTION_KEY（至少 32 字节随机值）后方可写入 OIDC 令牌。",
      })
      return
    }

    const trimmedBook = bookInput.trim()
    const trimmedGoal = dailyGoalInput.trim()
    const trimmedCache = cacheSecondsInput.trim()

    let dailyGoal: number | null | undefined
    if (trimmedGoal) {
      const parsed = Number(trimmedGoal)
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100_000) {
        setNotice({ tone: "error", text: "每日目标需为 1–100000 的整数。" })
        return
      }
      dailyGoal = parsed
    } else if (current?.dailyGoal != null) {
      dailyGoal = null
    }

    let cacheSeconds: number | null | undefined
    if (trimmedCache) {
      const parsed = Number(trimmedCache)
      if (!Number.isInteger(parsed) || parsed < 15 || parsed > 86_400) {
        setNotice({ tone: "error", text: "缓存秒数需为 15–86400 的整数。" })
        return
      }
      cacheSeconds = parsed
    } else if (current?.cacheSeconds != null) {
      cacheSeconds = null
    }

    let book: string | null | undefined
    if (trimmedBook) {
      if (trimmedBook.length > 100) {
        setNotice({ tone: "error", text: "词书名称不能超过 100 字符。" })
        return
      }
      if (trimmedBook !== (current?.book ?? "")) {
        book = trimmedBook
      }
    } else if (current?.book) {
      book = null
    }

    const payload: {
      refreshToken?: string
      apiKey?: string
      book?: string | null
      dailyGoal?: number | null
      cacheSeconds?: number | null
    } = {}
    if (trimmedRefreshToken) payload.refreshToken = trimmedRefreshToken
    if (trimmedKey) payload.apiKey = trimmedKey
    if (book !== undefined) payload.book = book
    if (dailyGoal !== undefined && dailyGoal !== current?.dailyGoal) payload.dailyGoal = dailyGoal
    if (cacheSeconds !== undefined && cacheSeconds !== current?.cacheSeconds) payload.cacheSeconds = cacheSeconds

    if (Object.keys(payload).length === 0) {
      setNotice({
        tone: "error",
        text: hasOidcAuth
          ? "请先输入 OIDC refresh_token 或修改至少一项配置。"
          : "请先输入新 API Key 或修改至少一项配置。",
      })
      return
    }

    setBusy("save")
    try {
      if ((trimmedKey || trimmedRefreshToken) && !await confirmCurrentAuth()) return
      const updated = await updateMaimemoConfig(payload)
      setRefreshTokenInput("")
      setApiKeyInput("")
      await finishConfigUpdate(updated, trimmedRefreshToken
        ? updated?.authMode === "oidc_refresh" && "OIDC refresh_token 已加密保存，后续将自动续期（旧缓存已失效）。"
        : trimmedKey
          ? updated?.authMode === "static_key" && updated.source === "db" && "墨墨静态 API Key 已保存，旧缓存已失效。"
          : "墨墨配置已更新。")
    } catch (error) {
      setNotice({ tone: "error", text: describeMaimemoConfigError(error, "保存墨墨配置失败，请稍后重试。") })
    } finally {
      setBusy("")
    }
  }

  async function handleClearOidc() {
    if (busy || !hasOidcAuth || !clearOidcConfirm) return
    setBusy("clear-oidc")
    setNotice(null)
    try {
      if (!await confirmCurrentAuth()) return
      const updated = await updateMaimemoConfig({ clearRefreshToken: true })
      setRefreshTokenInput("")
      setClearOidcConfirm(false)
      await finishConfigUpdate(updated, updated?.authMode === "static_key"
        ? "已清除 OIDC 授权，已回退静态 API Key。"
        : updated?.authMode === "none" && "已清除 OIDC 授权。")
    } catch (error) {
      setNotice({ tone: "error", text: describeMaimemoConfigError(error, "清除 OIDC 授权失败，请稍后重试。") })
    } finally {
      setBusy("")
    }
  }

  async function handleClearKey() {
    if (busy || !hasStaticDbKey || !clearKeyConfirm) return
    setBusy("clear-key")
    setNotice(null)
    try {
      if (!await confirmCurrentAuth()) return
      const updated = await updateMaimemoConfig({ clearApiKey: true })
      setApiKeyInput("")
      setClearKeyConfirm(false)
      await finishConfigUpdate(updated, updated?.source === "env"
        ? "已清空 DB Key，已回退环境变量。"
        : updated?.source === "none" && "已清空 DB Key。")
    } catch (error) {
      setNotice({ tone: "error", text: describeMaimemoConfigError(error, "清空 DB Key 失败，请稍后重试。") })
    } finally {
      setBusy("")
    }
  }

  async function handleRefreshToken() {
    if (busy || !hasOidcAuth) return
    setBusy("refresh")
    setNotice(null)
    setClearOidcConfirm(false)
    setClearKeyConfirm(false)
    try {
      const res = await refreshMaimemoOidcToken()
      if (res.ok) {
        const expText = res.accessTokenExpiresAt
          ? `新 Access Token 有效至 ${formatShortDateTime(res.accessTokenExpiresAt)}。`
          : "Access Token 已更新。"
        setNotice({ tone: "ok", text: `OIDC Token 刷新成功，${expText}` })
      } else {
        setNotice({
          tone: "error",
          text: `Token 刷新失败：${formatMaimemoErrorMessage(res.errorMessage || res.status)}`,
        })
      }
      await onReloadAll()
    } catch (error) {
      setNotice({
        tone: "error",
        text: describeMaimemoRefreshError(error, "刷新 OIDC Token 失败，请稍后重试。"),
      })
    } finally {
      setBusy("")
    }
  }

  async function handleTest() {
    if (busy || !authMode) return
    const oneShotKey = allowStaticKey ? apiKeyInput.trim() : ""
    if (oneShotKey && isMaskedSecretPlaceholder(oneShotKey)) {
      setNotice({ tone: "error", text: "不可使用掩码占位符测试，请留空以测试当前已保存配置或输入新密钥。" })
      return
    }
    setBusy("test")
    setNotice(null)
    try {
      const res = await testMaimemoConnection(oneShotKey ? { apiKey: oneShotKey } : {})
      setNotice({
        tone: res.ok ? "ok" : "error",
        text: res.ok
          ? (oneShotKey ? "测试通过（一次性静态密钥有效，尚未保存）。" : "连通测试通过。")
          : `连通失败：${formatMaimemoErrorMessage(res.errorMessage || res.status)}`,
      })
    } catch (error) {
      setNotice({ tone: "error", text: describeMaimemoConfigError(error, "墨墨连通测试失败，请稍后重试。") })
    } finally {
      setBusy("")
    }
  }

  async function handleDesktopQuickRefresh() {
    if (busy || !allowStaticKey || !desktopRuntime) return
    setBusy("desktop-quick-refresh")
    setNotice(null)
    setClearOidcConfirm(false)
    setClearKeyConfirm(false)
    try {
      if (!await confirmCurrentAuth()) return
      let outcome: DesktopMaimemoQuickRefreshOutcome
      try {
        const res = await desktopMaimemoQuickRefresh()
        outcome = resolveDesktopMaimemoQuickRefreshOutcome(res)
      } catch (error) {
        outcome = resolveDesktopMaimemoQuickRefreshErrorOutcome(error)
      }
      if (outcome.shouldClearInput) {
        setApiKeyInput("")
      }
      setNotice({ tone: outcome.tone, text: outcome.text })
      if (outcome.shouldReloadAll) {
        try {
          await onReloadAll()
        } catch {
          // Preserve the saved/test/plan-refresh notice even if background status reload fails.
        }
      }
    } finally {
      setBusy("")
    }
  }

  async function handleCopyTokenUrl() {
    if (busy) return
    const copied = await writeClipboardText(MAIMEMO_DIRECT_TOKEN_URL)
    if (copied) {
      setCopiedTokenUrl(true)
      setNotice({
        tone: "info",
        text: "已复制墨墨官网领 Token 地址，请粘贴到系统浏览器领取后回到下方输入框粘贴保存。",
      })
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedTokenUrl(false)
        copyTimerRef.current = null
      }, 1800)
    } else {
      setNotice({
        tone: "error",
        text: `复制失败，请手动选中下方地址 ${MAIMEMO_DIRECT_TOKEN_URL} 到系统浏览器领取后粘贴保存。`,
      })
    }
  }

  async function handleSync() {
    if (busy || !authMode) return
    setBusy("sync")
    setNotice(null)
    try {
      const result = await syncMaimemoNow()
      setNotice(result?.status === "ok"
        ? { tone: "ok", text: "墨墨同步成功。" }
        : { tone: "error", text: `墨墨同步失败：${formatMaimemoErrorMessage(result?.errorMessage || result?.status || "error")}` })
      await onReloadAll()
    } catch (error) {
      setNotice({ tone: "error", text: describeMaimemoConfigError(error, "墨墨同步失败，请检查配置或稍后重试。") })
    } finally {
      setBusy("")
    }
  }

  if (!authMode) {
    return (
      <div className="system-maimemo-panel system-topology-drawer" data-topology-drawer="maimemo">
        <div className="system-maimemo-panel-head">
          <strong>墨墨背单词接入控制</strong>
          <button type="button" className="system-mini-btn" aria-label="收起墨墨面板" onClick={onClose}>
            <X size={11} aria-hidden="true" />
          </button>
        </div>
        <span role="status">暂时无法确认墨墨授权状态，请刷新后重试。</span>
        {notice && <span role="status">{notice.text}</span>}
        {(current?.lastRefreshError || current?.errorMessage) && (
          <span role="alert">{formatMaimemoErrorMessage(current.lastRefreshError || current.errorMessage)}</span>
        )}
      </div>
    )
  }

  return (
    <form
      className="system-maimemo-panel system-topology-drawer"
      data-maimemo-config-panel="true"
      data-maimemo-auth-mode={authMode}
      data-maimemo-encryption={hasOidcAuth ? (encryptionConfigured ? "ok" : "missing") : undefined}
      data-topology-drawer="maimemo"
      onSubmit={(event) => void handleSave(event)}
    >
      <div className="system-maimemo-panel-head">
        <div className="system-maimemo-title-cluster">
          <KeyRound size={13} aria-hidden="true" />
          <strong>墨墨背单词接入控制</strong>
          <span
            className={`system-badge tone-${authMode === "oidc_refresh" ? "ok" : authMode === "static_key" ? "warn" : "unknown"}`}
            data-maimemo-mode-badge="true"
          >
            {formatMaimemoAuthModeLabel(authMode)}
          </span>
          {hasOidcAuth && encryptionConfigured ? (
            <span className="system-maimemo-enc-badge is-ok" data-maimemo-encryption-badge="ok">
              <ShieldCheck size={10.5} aria-hidden="true" />
              <span>已加密保护</span>
            </span>
          ) : encryptionMissing ? (
            <span className="system-maimemo-enc-badge is-warn" data-maimemo-encryption-badge="missing">
              <Lock size={10.5} aria-hidden="true" />
              <span>未配置加密密钥</span>
            </span>
          ) : null}
          <span className="system-maimemo-meta">
            来源：{formatMaimemoSourceLabel(current?.source)}
            {current?.maskedRefreshToken
              ? ` · Refresh ${current.maskedRefreshToken}`
              : current?.maskedKey
                ? ` · Key ${current.maskedKey}`
                : ""}
          </span>
        </div>
        <div className="system-drawer-head-actions">
          {hasOidcAuth ? (
            <button
              type="button"
              className="system-mini-btn danger"
              data-maimemo-clear-oidc-trigger="true"
              disabled={busy !== ""}
              onClick={() => {
                setClearKeyConfirm(false)
                setClearOidcConfirm((v) => !v)
              }}
            >
              <Trash2 size={11} aria-hidden="true" />
              <span>清除 OIDC 授权</span>
            </button>
          ) : null}
          {hasStaticDbKey ? (
            <button
              type="button"
              className="system-mini-btn danger"
              data-maimemo-clear-key-trigger="true"
              disabled={busy !== ""}
              onClick={() => {
                setClearOidcConfirm(false)
                setClearKeyConfirm((v) => !v)
              }}
            >
              <Trash2 size={11} aria-hidden="true" />
              <span>清空密钥</span>
            </button>
          ) : null}
          <button type="button" className="system-mini-btn" aria-label="收起墨墨面板" onClick={onClose}>
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      </div>

      {encryptionMissing ? (
        <div className="system-maimemo-enc-hint" role="status" data-maimemo-encryption-hint="true">
          <AlertTriangle size={12} aria-hidden="true" />
          <span>
            需先在 VM 配置 <code>MAIMEMO_TOKEN_ENCRYPTION_KEY</code>（至少 32 字节随机密钥）才可加密写入 OIDC 令牌；静态 API Key 不受影响。
          </span>
        </div>
      ) : null}

      {/* OIDC token lifecycle & refresh diagnostics */}
      {hasOidcAuth ? (
        <div className="system-maimemo-oidc-meta tabular-nums" data-maimemo-oidc-meta="true">
          <span>
            Refresh Token：<strong>{current?.maskedRefreshToken || "已设置"}</strong>
          </span>
          <span>
            Access 到期：<strong>{current?.accessTokenExpiresAt ? formatShortDateTime(current.accessTokenExpiresAt) : "未缓存"}</strong>
          </span>
          <span>
            Refresh 到期：<strong>{current?.refreshTokenExpiresAt ? formatShortDateTime(current.refreshTokenExpiresAt) : "未上报"}</strong>
          </span>
          <span>
            上次续期：<strong>{current?.lastRefreshAt ? formatShortDateTime(current.lastRefreshAt) : "尚未刷新"}</strong>
          </span>
        </div>
      ) : null}

      {current?.lastRefreshError ? (
        <div className="system-maimemo-refresh-error" role="alert" data-maimemo-last-refresh-error="true">
          <AlertTriangle size={11.5} aria-hidden="true" />
          <span>上次自动续期异常：{formatMaimemoErrorMessage(current.lastRefreshError)}</span>
        </div>
      ) : null}

      {current?.errorMessage && current.errorMessage !== current.lastRefreshError ? (
        <div className="system-maimemo-refresh-error" role="alert">
          <AlertTriangle size={11.5} aria-hidden="true" />
          <span>{formatMaimemoErrorMessage(current.errorMessage)}</span>
        </div>
      ) : null}

      {allowStaticKey ? (
        <div className="system-maimemo-key-guide">
          {desktopRuntime ? (
            <>
              <button
                type="button"
                className="system-mini-btn primary"
                data-maimemo-desktop-quick-refresh="true"
                disabled={busy !== ""}
                onClick={() => void handleDesktopQuickRefresh()}
              >
                {busy === "desktop-quick-refresh" ? (
                  <RefreshCw size={11} className="spin" aria-hidden="true" />
                ) : (
                  <Zap size={11} aria-hidden="true" />
                )}
                <span>{busy === "desktop-quick-refresh" ? "等待本机提交…" : "更新墨墨授权"}</span>
              </button>
              <button
                type="button"
                className="system-mini-btn"
                data-maimemo-copy-token-url="true"
                disabled={busy !== ""}
                onClick={() => void handleCopyTokenUrl()}
              >
                {copiedTokenUrl ? (
                  <Check size={11} aria-hidden="true" />
                ) : (
                  <Copy size={11} aria-hidden="true" />
                )}
                <span>{copiedTokenUrl ? "已复制官网地址" : "复制官网领 Token 地址"}</span>
              </button>
              <span>
                在墨墨官网领取 Token，在本机粘贴并确认后，自动保存、测试连接并刷新（有效期以官网显示为准）。手动路径：复制{" "}
                <code className="system-maimemo-manual-url">{MAIMEMO_DIRECT_TOKEN_URL}</code>{" "}
                到系统浏览器领取，再回到下方输入框粘贴保存；App 端路径：墨墨背单词 → 我的 → 更多设置 → 实验功能 → 开放 API。
              </span>
            </>
          ) : (
            <>
              <a
                className="system-mini-btn primary"
                href="https://open.maimemo.com/open/api/v1/tokens/openapi"
                target="_blank"
                rel="noopener noreferrer"
              >
                直达领取新 Token ↗
              </a>
              <a className="system-mini-btn" href="https://open.maimemo.com/" target="_blank" rel="noopener noreferrer">
                开放 API 文档 ↗
              </a>
              <span>
                在墨墨官网领取 Token 后复制并粘贴保存即可生效（有效期以官网显示为准）；App 端路径：墨墨背单词 → 我的 → 更多设置 → 实验功能 → 开放 API。
              </span>
            </>
          )}
        </div>
      ) : null}
      <div className="system-maimemo-fields">
        {hasOidcAuth ? (
          <label className="system-maimemo-field system-maimemo-field-key">
            <span>OIDC Refresh Token（留空保持当前，提交后立即清空）</span>
            <input
              type="password"
              autoComplete="new-password"
              value={refreshTokenInput}
              placeholder={
                encryptionMissing
                  ? "需先配置 MAIMEMO_TOKEN_ENCRYPTION_KEY"
                  : "粘贴本机 memo-api 登录获得的 refresh_token"
              }
              aria-label="墨墨 OIDC Refresh Token"
              disabled={busy !== "" || encryptionMissing}
              onChange={(event) => setRefreshTokenInput(event.target.value)}
            />
          </label>
        ) : (
          <label className="system-maimemo-field system-maimemo-field-key">
            <span>静态 API Key（留空保留，保存新 Key 将替换原授权）</span>
            <input
              ref={apiKeyRef}
              type="password"
              autoComplete="new-password"
              value={apiKeyInput}
              placeholder="输入墨墨 OpenAPI 静态 Token"
              aria-label="墨墨 API Key"
              disabled={busy !== ""}
              onChange={(event) => setApiKeyInput(event.target.value)}
            />
          </label>
        )}
        <label className="system-maimemo-field">
          <span>词书备注（可选）</span>
          <input
            type="text"
            maxLength={100}
            value={bookInput}
            placeholder="如：英语一核心"
            aria-label="墨墨词书备注"
            disabled={busy !== ""}
            onChange={(event) => setBookInput(event.target.value)}
          />
        </label>
        <label className="system-maimemo-field">
          <span>每日目标（可选）</span>
          <input
            type="number"
            min={1}
            max={100000}
            value={dailyGoalInput}
            placeholder="如：50"
            aria-label="墨墨每日目标"
            disabled={busy !== ""}
            onChange={(event) => setDailyGoalInput(event.target.value)}
          />
        </label>
        <label className="system-maimemo-field">
          <span>缓存秒数（15–86400）</span>
          <input
            type="number"
            min={15}
            max={86400}
            value={cacheSecondsInput}
            placeholder="默认 90"
            aria-label="墨墨缓存秒数"
            disabled={busy !== ""}
            onChange={(event) => setCacheSecondsInput(event.target.value)}
          />
        </label>
      </div>

      {hasOidcAuth && clearOidcConfirm ? (
        <div className="system-confirm-bar" role="region" aria-label="确认清除墨墨 OIDC 授权" data-maimemo-clear-oidc-confirm="true">
          <span>确认清除已保存的 OIDC refresh_token 与缓存 Access Token？清除后将停止自动续期并回退静态 Key 或未配置态。</span>
          <div className="system-confirm-actions">
            <button type="button" className="system-mini-btn" disabled={busy !== ""} onClick={() => setClearOidcConfirm(false)}>
              取消
            </button>
            <button type="button" className="system-mini-btn danger active" disabled={busy !== ""} onClick={() => void handleClearOidc()}>
              {busy === "clear-oidc" ? "清除中…" : "确认清除 OIDC"}
            </button>
          </div>
        </div>
      ) : null}

      {hasStaticDbKey && clearKeyConfirm ? (
        <div className="system-confirm-bar" role="region" aria-label="确认清空墨墨 DB Key" data-maimemo-clear-key-confirm="true">
          <span>确认清空 DB 静态 API Key 并立即回退环境变量？</span>
          <div className="system-confirm-actions">
            <button type="button" className="system-mini-btn" disabled={busy !== ""} onClick={() => setClearKeyConfirm(false)}>
              取消
            </button>
            <button type="button" className="system-mini-btn danger active" disabled={busy !== ""} onClick={() => void handleClearKey()}>
              {busy === "clear-key" ? "清空中…" : "确认清空"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="system-maimemo-panel-foot">
        <div className="system-maimemo-feedback-slot">
          {notice ? (
            <span
              className={`system-inline-feedback${
                notice.tone === "error"
                  ? " is-error"
                  : notice.tone === "warn"
                    ? " is-warn"
                    : notice.tone === "info"
                      ? " is-info"
                      : ""
              }`}
              role={notice.tone === "error" || notice.tone === "warn" ? "alert" : "status"}
            >
              {notice.text}
            </span>
          ) : null}
        </div>
        <div className="system-maimemo-buttons">
          {hasOidcAuth ? (
            <button
              type="button"
              className="system-mini-btn"
              data-maimemo-refresh-token="true"
              disabled={busy !== ""}
              onClick={() => void handleRefreshToken()}
            >
              <RotateCw size={11} className={busy === "refresh" ? "spin" : undefined} aria-hidden="true" />
              <span>{busy === "refresh" ? "刷新中…" : "立即刷新 Token"}</span>
            </button>
          ) : null}
          <button type="button" className="system-mini-btn" disabled={busy !== ""} onClick={() => void handleTest()}>
            <Zap size={11} aria-hidden="true" />
            <span>{busy === "test" ? "测试中…" : "测试连通"}</span>
          </button>
          <button type="button" className="system-mini-btn" disabled={busy !== ""} onClick={() => void handleSync()}>
            <RefreshCw size={11} aria-hidden="true" />
            <span>{busy === "sync" ? "同步中…" : "立即同步"}</span>
          </button>
          <button type="submit" className="system-mini-btn primary" disabled={busy !== ""}>
            <span>{busy === "save" ? "保存中…" : "保存配置"}</span>
          </button>
        </div>
      </div>
    </form>
  )
}

export function SchedulersControlPanel({
  schedulers,
  onClose,
  onUpdated,
  onReloadAll,
  embedded = false,
}: {
  schedulers: SchedulerItemPayload[]
  onClose?: () => void
  onUpdated: (next: SchedulerItemPayload) => void
  onReloadAll: () => Promise<void>
  embedded?: boolean
}) {
  const [timeDrafts, setTimeDrafts] = useState<Record<string, string>>({})
  const [busyKey, setBusyKey] = useState("")
  const [notice, setNotice] = useState<Notice | null>(null)

  useEffect(() => {
    setTimeDrafts((prev) => {
      const next = { ...prev }
      for (const item of schedulers) {
        if (!(item.id in next)) {
          next[item.id] = item.scheduleTime
        }
      }
      return next
    })
  }, [schedulers])

  async function handleToggle(item: SchedulerItemPayload) {
    if (busyKey) return
    setBusyKey(`toggle-${item.id}`)
    setNotice(null)
    try {
      const updated = await updateSystemScheduler(item.id, { enabled: !item.enabled })
      if (updated) onUpdated(updated)
      setNotice({
        tone: "ok",
        text: `${formatSchedulerLabel(item.id)}已${!item.enabled ? "启用" : "停用"}。`,
      })
      await onReloadAll()
    } catch (error) {
      setNotice({ tone: "error", text: describeSchedulerError(error, "切换定时任务开关失败。") })
    } finally {
      setBusyKey("")
    }
  }

  async function handleSaveTime(item: SchedulerItemPayload) {
    if (busyKey) return
    const nextTime = (timeDrafts[item.id] ?? item.scheduleTime).trim()
    if (!isValidScheduleTimeHm(nextTime)) {
      setNotice({ tone: "error", text: "请输入有效的 HH:mm 时间（例如 00:05 或 23:30）。" })
      return
    }
    setBusyKey(`time-${item.id}`)
    setNotice(null)
    try {
      const updated = await updateSystemScheduler(item.id, { scheduleTime: nextTime })
      if (updated) {
        onUpdated(updated)
        setTimeDrafts((prev) => ({ ...prev, [item.id]: updated.scheduleTime }))
      }
      setNotice({ tone: "ok", text: `${formatSchedulerLabel(item.id)}触发时间已更新为 ${nextTime}。` })
      await onReloadAll()
    } catch (error) {
      setNotice({ tone: "error", text: describeSchedulerError(error, "保存触发时间失败。") })
    } finally {
      setBusyKey("")
    }
  }

  async function handleRunNow(item: SchedulerItemPayload) {
    if (busyKey) return
    setBusyKey(`run-${item.id}`)
    setNotice(null)
    try {
      const result = await runSystemScheduler(item.id)
      onUpdated(result.scheduler)
      setNotice({
        tone: result.ok ? "ok" : "error",
        text: result.ok
          ? `${formatSchedulerLabel(item.id)}已立即执行完成。`
          : `${formatSchedulerLabel(item.id)}执行失败：${result.scheduler.lastError || "未知错误"}`,
      })
      await onReloadAll()
    } catch (error) {
      setNotice({ tone: "error", text: describeSchedulerError(error, "立即运行定时任务失败。") })
    } finally {
      setBusyKey("")
    }
  }

  const content = (
    <div className="system-scheduler-rows">
      {schedulers.length === 0 ? (
        <p className="system-queue-empty">暂无可管理的定时任务</p>
      ) : (
        schedulers.map((item) => {
          const draftTime = timeDrafts[item.id] ?? item.scheduleTime
          const timeDirty = draftTime.trim() !== item.scheduleTime
          const isRunning = item.lastStatus === "running"
          return (
            <div key={item.id} className="system-scheduler-control-row" data-scheduler-id={item.id}>
              <div className="system-scheduler-main">
                <div className="system-scheduler-title-line">
                  <strong>{formatSchedulerLabel(item.id)}</strong>
                  <span className={`system-badge tone-${item.lastStatus === "failed" ? "error" : isRunning ? "warn" : item.enabled ? "ok" : "unknown"}`}>
                    {isRunning ? "执行中" : item.enabled ? "已启用" : "已停用"}
                  </span>
                  {item.source.enabled || item.source.scheduleTime ? (
                    <span className="system-source-chip">
                      {formatConfigSourceLabel(item.source.enabled ?? item.source.scheduleTime)}
                    </span>
                  ) : null}
                </div>
                <small className="system-scheduler-meta tabular-nums">
                  {item.lastRunAt
                    ? `上次 ${formatShortDateTime(item.lastRunAt)}（${formatSchedulerLastStatus(item.lastStatus)}）`
                    : "尚未运行"}
                  {item.nextRunAt ? ` · 下次 ${formatShortDateTime(item.nextRunAt)}` : " · 无后续计划"}
                  {item.lastError ? ` · 错误：${item.lastError}` : ""}
                </small>
              </div>
              <div className="system-scheduler-actions">
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.enabled}
                  aria-label={`启用或停用${formatSchedulerLabel(item.id)}`}
                  data-scheduler-switch={item.id}
                  className={`system-inline-switch${item.enabled ? " on" : ""}`}
                  disabled={busyKey !== ""}
                  onClick={() => void handleToggle(item)}
                >
                  <span />
                </button>
                <div className="system-scheduler-time-group">
                  <input
                    type="time"
                    value={draftTime}
                    aria-label={`${formatSchedulerLabel(item.id)}触发时间`}
                    className="system-time-input tabular-nums"
                    disabled={busyKey !== ""}
                    onChange={(event) => setTimeDrafts((prev) => ({ ...prev, [item.id]: event.target.value }))}
                  />
                  {timeDirty ? (
                    <button
                      type="button"
                      className="system-mini-btn primary"
                      disabled={busyKey !== ""}
                      onClick={() => void handleSaveTime(item)}
                    >
                      {busyKey === `time-${item.id}` ? "保存中…" : "保存"}
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="system-mini-btn"
                  data-scheduler-run={item.id}
                  disabled={busyKey !== ""}
                  onClick={() => void handleRunNow(item)}
                >
                  <Play size={10.5} aria-hidden="true" />
                  <span>{busyKey === `run-${item.id}` ? "运行中…" : "立即运行"}</span>
                </button>
              </div>
            </div>
          )
        })
      )}
      {notice ? (
        <p className={`system-inline-feedback${notice.tone === "error" ? " is-error" : ""}`} role={notice.tone === "error" ? "alert" : "status"}>
          {notice.text}
        </p>
      ) : null}
    </div>
  )

  if (embedded) return content

  return (
    <div className="system-maimemo-panel system-topology-drawer" data-topology-drawer="schedulers">
      <div className="system-maimemo-panel-head">
        <div>
          <Clock3 size={13} aria-hidden="true" />
          <strong>定时任务控制面</strong>
          <span className="system-maimemo-meta">支持启停开关、触发时间调整与立即运行</span>
        </div>
        {onClose ? (
          <button type="button" className="system-mini-btn" aria-label="收起定时任务面板" onClick={onClose}>
            <X size={11} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {content}
    </div>
  )
}

function OrcaControlPanel({
  current,
  onClose,
  onUpdated,
  onReloadAll,
}: {
  current: OrcaConfigPayload | null
  onClose: () => void
  onUpdated: (next: OrcaConfigPayload | null) => void
  onReloadAll: () => Promise<void>
}) {
  const [enabled, setEnabled] = useState(current?.enabled ?? false)
  const [staleSecondsInput, setStaleSecondsInput] = useState(String(current?.staleAfterSeconds ?? 900))
  const [syncTokenInput, setSyncTokenInput] = useState("")
  const [tokenRevealed, setTokenRevealed] = useState(false)
  const [bridgeGuideOpen, setBridgeGuideOpen] = useState(false)
  const [copiedTarget, setCopiedTarget] = useState<"" | "token" | "command">("")
  const [busy, setBusy] = useState<"" | "save" | "clear">("")
  const [clearConfirm, setClearConfirm] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  const configured = current?.configured === true
  const syncTokenSourceLabel = formatOrcaSyncTokenSourceLabel(current?.source.syncToken, configured)
  const trimmedToken = syncTokenInput.trim()
  const hasCopyableDraftToken = trimmedToken.length > 0 && !isMaskedSecretPlaceholder(trimmedToken)
  const bridgePowerShellCommand = buildOrcaBridgePowerShellCommand({
    syncToken: hasCopyableDraftToken ? trimmedToken : undefined,
    apiBaseUrl: PERSONA_API_BASE,
  })

  useEffect(() => {
    if (!current) return
    setEnabled(current.enabled)
    setStaleSecondsInput(String(current.staleAfterSeconds))
  }, [current?.enabled, current?.staleAfterSeconds])

  function handleGenerateToken() {
    if (busy) return
    try {
      const nextToken = generateOrcaSyncToken()
      setSyncTokenInput(nextToken)
      setTokenRevealed(true)
      setNotice({ tone: "ok", text: "已生成 64 位随机 syncToken，建议先复制再点击「保存配置」。" })
    } catch {
      setNotice({ tone: "error", text: "当前运行环境不支持安全随机数生成，请手动输入至少 16 字节随机串。" })
    }
  }

  async function handleCopyDraftToken() {
    if (!hasCopyableDraftToken) return
    const ok = await writeClipboardText(trimmedToken)
    if (ok) {
      setCopiedTarget("token")
      window.setTimeout(() => setCopiedTarget((cur) => (cur === "token" ? "" : cur)), 2000)
    }
  }

  async function handleCopyBridgeCommand() {
    const ok = await writeClipboardText(bridgePowerShellCommand)
    if (ok) {
      setCopiedTarget("command")
      window.setTimeout(() => setCopiedTarget((cur) => (cur === "command" ? "" : cur)), 2000)
    }
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setNotice(null)
    setClearConfirm(false)

    if (trimmedToken && isMaskedSecretPlaceholder(trimmedToken)) {
      setNotice({ tone: "error", text: "不可提交掩码占位符，请留空以保留当前 syncToken。" })
      return
    }
    if (!configured && !trimmedToken) {
      setNotice({ tone: "error", text: "请先点击「一键生成」或输入至少 16 字节的 syncToken" })
      return
    }
    if (trimmedToken && new TextEncoder().encode(trimmedToken).length < 16) {
      setNotice({ tone: "error", text: "syncToken 长度至少需 16 字节，建议直接点击「一键随机生成」。" })
      return
    }
    const parsedSeconds = Number(staleSecondsInput.trim())
    if (!Number.isInteger(parsedSeconds) || parsedSeconds <= 0) {
      setNotice({ tone: "error", text: "新鲜度阈值须为正整数秒（如 900）。" })
      return
    }

    const payload: { enabled?: boolean; staleAfterSeconds?: number; syncToken?: string } = {}
    if (!current || enabled !== current.enabled) payload.enabled = enabled
    if (!current || parsedSeconds !== current.staleAfterSeconds) payload.staleAfterSeconds = parsedSeconds
    if (trimmedToken) {
      payload.syncToken = trimmedToken
      if (!configured) {
        payload.enabled = true
      }
    }

    if (Object.keys(payload).length === 0) {
      setNotice({ tone: "error", text: "未检测到配置变更。" })
      return
    }

    setBusy("save")
    try {
      const updated = await updateOrcaConfig(payload)
      setSyncTokenInput("")
      setTokenRevealed(false)
      if (updated) onUpdated(updated)
      setNotice({ tone: "ok", text: "Orca 协同配置已更新。" })
      await onReloadAll()
    } catch (error) {
      setNotice({ tone: "error", text: describeOrcaConfigError(error, "保存 Orca 配置失败。") })
    } finally {
      setBusy("")
    }
  }

  async function handleClearToken() {
    if (busy) return
    setBusy("clear")
    setNotice(null)
    try {
      const updated = await updateOrcaConfig({ syncToken: null })
      setSyncTokenInput("")
      setTokenRevealed(false)
      setClearConfirm(false)
      if (updated) onUpdated(updated)
      setNotice({ tone: "ok", text: "已清空 Orca syncToken，重启后亦不再回退环境凭据。" })
      await onReloadAll()
    } catch (error) {
      setNotice({ tone: "error", text: describeOrcaConfigError(error, "清空 syncToken 失败。") })
    } finally {
      setBusy("")
    }
  }

  return (
    <form
      className="system-maimemo-panel system-topology-drawer"
      data-topology-drawer="orca"
      data-orca-configured={configured ? "true" : "false"}
      data-orca-token-source={current?.source.syncToken ?? (configured ? "db" : "none")}
      onSubmit={(event) => void handleSave(event)}
    >
      <div className="system-maimemo-panel-head">
        <div>
          <Radio size={13} aria-hidden="true" />
          <strong>Orca 协同配置</strong>
          <span className="system-maimemo-meta" data-orca-meta-summary="true">
            {configured
              ? `已配置 · ${current?.maskedToken || "********"} · ${syncTokenSourceLabel}`
              : syncTokenSourceLabel}
          </span>
        </div>
        <div className="system-drawer-head-actions">
          {configured ? (
            <button type="button" className="system-mini-btn danger" disabled={busy !== ""} onClick={() => setClearConfirm((v) => !v)}>
              <Trash2 size={11} aria-hidden="true" />
              <span>清空 Token</span>
            </button>
          ) : null}
          <button type="button" className="system-mini-btn" aria-label="收起 Orca 面板" onClick={onClose}>
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="system-topology-fields-3 system-orca-fields">
        <div className="system-maimemo-field">
          <span>启用状态</span>
          <div className="system-switch-field-row">
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="启用或禁用 Orca 协同"
              className={`system-inline-switch${enabled ? " on" : ""}`}
              disabled={busy !== ""}
              onClick={() => setEnabled((v) => !v)}
            >
              <span />
            </button>
            <small data-orca-enable-hint={configured ? (enabled ? "enabled" : "disabled") : "unconfigured"}>
              {!configured
                ? "配置 syncToken 后自动生效"
                : enabled
                  ? "已启用"
                  : "已停用（保留凭据）"}
            </small>
          </div>
        </div>
        <label className="system-maimemo-field">
          <span>新鲜度阈值（秒）</span>
          <input
            type="number"
            min={1}
            value={staleSecondsInput}
            placeholder="900"
            aria-label="Orca 新鲜度阈值"
            disabled={busy !== ""}
            onChange={(event) => setStaleSecondsInput(event.target.value)}
          />
        </label>
        <div className="system-maimemo-field system-orca-token-field">
          <span>新 syncToken（至少 16 字节{configured ? "，留空保留" : ""}）</span>
          <div className="system-orca-token-input-row">
            <input
              type={tokenRevealed ? "text" : "password"}
              autoComplete="new-password"
              value={syncTokenInput}
              placeholder="点击右侧「一键随机生成」或手动输入"
              aria-label="Orca syncToken"
              disabled={busy !== ""}
              onChange={(event) => {
                setSyncTokenInput(event.target.value)
                if (!event.target.value) setTokenRevealed(false)
              }}
            />
            <button
              type="button"
              className="system-mini-btn"
              data-orca-generate-token="true"
              title="使用安全随机数生成 64 位小写十六进制 syncToken"
              disabled={busy !== ""}
              onClick={handleGenerateToken}
            >
              <Dices size={11} aria-hidden="true" />
              <span>一键随机生成</span>
            </button>
            {hasCopyableDraftToken ? (
              <button
                type="button"
                className="system-mini-btn"
                data-orca-copy-token="true"
                title="复制刚生成/输入的 syncToken（保存后将不再回显）"
                disabled={busy !== ""}
                onClick={() => void handleCopyDraftToken()}
              >
                {copiedTarget === "token" ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                <span>{copiedTarget === "token" ? "已复制" : "复制"}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Collapsible local bridge launch guide */}
      <div className="system-orca-bridge-guide" data-orca-bridge-guide="true">
        <button
          type="button"
          className="system-orca-bridge-toggle"
          data-orca-bridge-guide-toggle="true"
          aria-expanded={bridgeGuideOpen}
          onClick={() => setBridgeGuideOpen((curr) => !curr)}
        >
          {bridgeGuideOpen ? <ChevronDown size={11.5} aria-hidden="true" /> : <ChevronRight size={11.5} aria-hidden="true" />}
          <Terminal size={11.5} aria-hidden="true" />
          <span>本机桥接启动指引（PowerShell）</span>
          <small>{hasCopyableDraftToken ? "已自动带入当前新 syncToken" : "展开查看并一键复制命令"}</small>
        </button>

        {bridgeGuideOpen ? (
          <div className="system-orca-bridge-body" data-orca-bridge-guide-body="true">
            <pre className="system-orca-bridge-code"><code>{bridgePowerShellCommand}</code></pre>
            <div className="system-orca-bridge-foot">
              <span className="system-orca-bridge-tip">
                请将 <code>your-bot</code> 替换为本机实际 Orca Bot 名称，在已登录 Orca 的终端中执行。
              </span>
              <button
                type="button"
                className="system-mini-btn"
                data-orca-copy-bridge-cmd="true"
                onClick={() => void handleCopyBridgeCommand()}
              >
                {copiedTarget === "command" ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                <span>{copiedTarget === "command" ? "已复制启动命令" : "一键复制启动命令"}</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {clearConfirm ? (
        <div className="system-confirm-bar" role="region" aria-label="确认清空 Orca syncToken">
          <span>确认清空 syncToken？清空后将屏蔽环境凭据直至重新设置。</span>
          <div className="system-confirm-actions">
            <button type="button" className="system-mini-btn" disabled={busy !== ""} onClick={() => setClearConfirm(false)}>取消</button>
            <button type="button" className="system-mini-btn danger active" disabled={busy !== ""} onClick={() => void handleClearToken()}>
              {busy === "clear" ? "清空中…" : "确认清空"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="system-maimemo-panel-foot">
        <div className="system-maimemo-feedback-slot">
          {notice ? (
            <span
              className={`system-inline-feedback${
                notice.tone === "error"
                  ? " is-error"
                  : notice.tone === "warn"
                    ? " is-warn"
                    : notice.tone === "info"
                      ? " is-info"
                      : ""
              }`}
              role={notice.tone === "error" || notice.tone === "warn" ? "alert" : "status"}
            >
              {notice.text}
            </span>
          ) : null}
        </div>
        <div className="system-maimemo-buttons">
          <button type="submit" className="system-mini-btn primary" disabled={busy !== ""}>
            <span>{busy === "save" ? "保存中…" : "保存配置"}</span>
          </button>
        </div>
      </div>
    </form>
  )
}

function TelegramControlPanel({
  current,
  onClose,
  onUpdated,
  onReloadAll,
}: {
  current: TelegramConfigPayload | null
  onClose: () => void
  onUpdated: (next: TelegramConfigPayload | null) => void
  onReloadAll: () => Promise<void>
}) {
  const [enabled, setEnabled] = useState(current?.enabled ?? false)
  const [botTokenInput, setBotTokenInput] = useState("")
  const [chatIdsInput, setChatIdsInput] = useState("")
  const [busy, setBusy] = useState<"" | "save" | "clearToken" | "clearChats" | "test">("")
  const [confirmAction, setConfirmAction] = useState<"" | "clearToken" | "clearChats">("")
  const [notice, setNotice] = useState<Notice | null>(null)

  useEffect(() => {
    if (!current) return
    setEnabled(current.enabled)
  }, [current?.enabled])

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setNotice(null)
    setConfirmAction("")

    const trimmedToken = botTokenInput.trim()
    if (trimmedToken && isMaskedSecretPlaceholder(trimmedToken)) {
      setNotice({ tone: "error", text: "不可提交掩码占位符，请留空以保留当前 Bot Token。" })
      return
    }

    const payload: { enabled?: boolean; botToken?: string; allowedChatIds?: number[] } = {}
    if (!current || enabled !== current.enabled) {
      payload.enabled = enabled
    }
    if (trimmedToken) {
      payload.botToken = trimmedToken
    }
    if (chatIdsInput.trim()) {
      const parsed = parseTelegramAllowedChatIds(chatIdsInput)
      if (!parsed.valid) {
        setNotice({ tone: "error", text: parsed.error || "Chat ID 列表格式无效。" })
        return
      }
      payload.allowedChatIds = parsed.ids
    }

    if (Object.keys(payload).length === 0) {
      setNotice({ tone: "error", text: "请修改开关或输入新 Bot Token / 允许 Chat ID 列表。" })
      return
    }

    setBusy("save")
    try {
      const updated = await updateTelegramConfig(payload)
      setBotTokenInput("")
      setChatIdsInput("")
      if (updated) onUpdated(updated)
      setNotice({ tone: "ok", text: "Telegram Bot Gateway 配置已更新。" })
      await onReloadAll()
    } catch (error) {
      setNotice({ tone: "error", text: describeTelegramConfigError(error, "保存 Telegram 配置失败。") })
    } finally {
      setBusy("")
    }
  }

  async function handleConfirmClear() {
    if (!confirmAction || busy) return
    const action = confirmAction
    setBusy(action)
    setNotice(null)
    try {
      const updated = await updateTelegramConfig(
        action === "clearToken" ? { botToken: null } : { allowedChatIds: null },
      )
      setConfirmAction("")
      if (updated) onUpdated(updated)
      setNotice({
        tone: "ok",
        text: action === "clearToken" ? "已清空 Bot Token。" : "已清空允许 Chat ID 白名单。",
      })
      await onReloadAll()
    } catch (error) {
      setNotice({ tone: "error", text: describeTelegramConfigError(error, "清空配置失败。") })
    } finally {
      setBusy("")
    }
  }

  async function handleTest() {
    if (busy) return
    setBusy("test")
    setNotice(null)
    try {
      const res = await testTelegramConnection()
      setNotice({
        tone: res.ok ? "ok" : "error",
        text: res.ok
          ? `连通成功：@${res.username || "bot"}`
          : `连通失败：${res.errorMessage || "telegram_test_failed"}`,
      })
    } catch (error) {
      setNotice({ tone: "error", text: describeTelegramConfigError(error, "Telegram 连通测试失败。") })
    } finally {
      setBusy("")
    }
  }

  return (
    <form className="system-maimemo-panel system-topology-drawer" data-topology-drawer="telegram" onSubmit={(event) => void handleSave(event)}>
      <div className="system-maimemo-panel-head">
        <div>
          <Send size={13} aria-hidden="true" />
          <strong>Telegram Bot Gateway</strong>
          <span className="system-maimemo-meta">
            状态：{current?.status ?? "disabled"}
            {current?.maskedToken ? ` · Token ${current.maskedToken}` : " · 未配置 Token"}
            {current?.maskedChatIds.length ? ` · 白名单 ${current.maskedChatIds.length} 项` : ""}
          </span>
        </div>
        <div className="system-drawer-head-actions">
          {current?.maskedToken ? (
            <button type="button" className="system-mini-btn danger" disabled={busy !== ""} onClick={() => setConfirmAction((v) => v === "clearToken" ? "" : "clearToken")}>
              <Trash2 size={11} aria-hidden="true" />
              <span>清空 Token</span>
            </button>
          ) : null}
          {current?.maskedChatIds.length ? (
            <button type="button" className="system-mini-btn danger" disabled={busy !== ""} onClick={() => setConfirmAction((v) => v === "clearChats" ? "" : "clearChats")}>
              <span>清空名单</span>
            </button>
          ) : null}
          <button type="button" className="system-mini-btn" aria-label="收起 Telegram 面板" onClick={onClose}>
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      </div>

      {current?.requiresRestart ? (
        <p className="system-soft-restart-hint" role="status">
          当前仅挂载了独立 API 进程（未启动轮询管理器），配置已保存，请启动完整 Persona 运行时使轮询生效。
        </p>
      ) : null}

      <div className="system-topology-fields-3">
        <div className="system-maimemo-field">
          <span>轮询开关</span>
          <div className="system-switch-field-row">
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="启用或禁用 Telegram Bot"
              className={`system-inline-switch${enabled ? " on" : ""}`}
              disabled={busy !== ""}
              onClick={() => setEnabled((v) => !v)}
            >
              <span />
            </button>
            <small>{enabled ? "希望运行" : "已停用（保留凭据）"}</small>
          </div>
        </div>
        <label className="system-maimemo-field">
          <span>新 Bot Token（留空保持当前）</span>
          <input
            type="password"
            autoComplete="new-password"
            value={botTokenInput}
            placeholder="如：123456:ABC..."
            aria-label="Telegram Bot Token"
            disabled={busy !== ""}
            onChange={(event) => setBotTokenInput(event.target.value)}
          />
        </label>
        <label className="system-maimemo-field">
          <span>允许 Chat IDs（逗号分隔非零整数，留空保留）</span>
          <input
            type="text"
            value={chatIdsInput}
            placeholder="如：-100123456, 789012"
            aria-label="Telegram Allowed Chat IDs"
            disabled={busy !== ""}
            onChange={(event) => setChatIdsInput(event.target.value)}
          />
        </label>
      </div>

      {confirmAction ? (
        <div className="system-confirm-bar" role="region" aria-label="确认清空 Telegram 配置">
          <span>{confirmAction === "clearToken" ? "确认清空 Bot Token？" : "确认清空允许 Chat ID 白名单？"}</span>
          <div className="system-confirm-actions">
            <button type="button" className="system-mini-btn" disabled={busy !== ""} onClick={() => setConfirmAction("")}>取消</button>
            <button type="button" className="system-mini-btn danger active" disabled={busy !== ""} onClick={() => void handleConfirmClear()}>
              {busy ? "清空中…" : "确认清空"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="system-maimemo-panel-foot">
        <div className="system-maimemo-feedback-slot">
          {notice ? (
            <span
              className={`system-inline-feedback${
                notice.tone === "error"
                  ? " is-error"
                  : notice.tone === "warn"
                    ? " is-warn"
                    : notice.tone === "info"
                      ? " is-info"
                      : ""
              }`}
              role={notice.tone === "error" || notice.tone === "warn" ? "alert" : "status"}
            >
              {notice.text}
            </span>
          ) : null}
        </div>
        <div className="system-maimemo-buttons">
          <button type="button" className="system-mini-btn" disabled={busy !== ""} onClick={() => void handleTest()}>
            <Zap size={11} aria-hidden="true" />
            <span>{busy === "test" ? "测试中…" : "测试连通"}</span>
          </button>
          <button type="submit" className="system-mini-btn primary" disabled={busy !== ""}>
            <span>{busy === "save" ? "保存中…" : "保存配置"}</span>
          </button>
        </div>
      </div>
    </form>
  )
}

function LlmControlPanel({
  current,
  onClose,
  onUpdated,
  onReloadAll,
}: {
  current: LlmConfigPayload | null
  onClose: () => void
  onUpdated: (next: LlmConfigPayload | null) => void
  onReloadAll: () => Promise<void>
}) {
  const [modelInput, setModelInput] = useState(current?.model ?? "")
  const [baseUrlInput, setBaseUrlInput] = useState(current?.baseUrl ?? "")
  const [apiKeyInput, setApiKeyInput] = useState("")
  const [busy, setBusy] = useState<"" | "save" | "clear" | "test">("")
  const [clearConfirm, setClearConfirm] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  useEffect(() => {
    setModelInput(current?.model ?? "")
    setBaseUrlInput(current?.baseUrl ?? "")
  }, [current?.model, current?.baseUrl])

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setNotice(null)
    setClearConfirm(false)

    const trimmedKey = apiKeyInput.trim()
    if (trimmedKey && isMaskedSecretPlaceholder(trimmedKey)) {
      setNotice({ tone: "error", text: "不可提交掩码占位符，请留空以保留当前 API Key。" })
      return
    }
    const trimmedModel = modelInput.trim()
    const trimmedBaseUrl = baseUrlInput.trim()

    const payload: { model?: string; baseUrl?: string; apiKey?: string } = {}
    if (trimmedModel && trimmedModel !== (current?.model ?? "")) payload.model = trimmedModel
    if (trimmedBaseUrl && trimmedBaseUrl !== (current?.baseUrl ?? "")) payload.baseUrl = trimmedBaseUrl
    if (trimmedKey) payload.apiKey = trimmedKey

    if (Object.keys(payload).length === 0) {
      setNotice({ tone: "error", text: "请修改模型名、端点地址或输入新 API Key。" })
      return
    }

    setBusy("save")
    try {
      const updated = await updateLlmConfig(payload)
      setApiKeyInput("")
      if (updated) onUpdated(updated)
      setNotice({ tone: "ok", text: "LLM 服务端配置已热更新。" })
      await onReloadAll()
    } catch (error) {
      setNotice({ tone: "error", text: describeLlmConfigError(error, "保存 LLM 配置失败。") })
    } finally {
      setBusy("")
    }
  }

  async function handleClearKey() {
    if (busy) return
    setBusy("clear")
    setNotice(null)
    try {
      const updated = await updateLlmConfig({ apiKey: null })
      setApiKeyInput("")
      setClearConfirm(false)
      if (updated) onUpdated(updated)
      setNotice({ tone: "ok", text: "已清空服务端 LLM API Key。" })
      await onReloadAll()
    } catch (error) {
      setNotice({ tone: "error", text: describeLlmConfigError(error, "清空 API Key 失败。") })
    } finally {
      setBusy("")
    }
  }

  async function handleTest() {
    if (busy) return
    setBusy("test")
    setNotice(null)
    try {
      const res = await testLlmConnection()
      setNotice({
        tone: res.ok ? "ok" : "error",
        text: res.ok
          ? `连通正常${res.model ? `（${res.model}）` : ""}${res.latencyMs !== null ? ` · 延迟 ${res.latencyMs}ms` : ""}`
          : `连通失败：${res.errorMessage || res.status}`,
      })
    } catch (error) {
      setNotice({ tone: "error", text: describeLlmConfigError(error, "LLM 连通测试失败。") })
    } finally {
      setBusy("")
    }
  }

  return (
    <form className="system-maimemo-panel system-topology-drawer" data-topology-drawer="llm" onSubmit={(event) => void handleSave(event)}>
      <div className="system-maimemo-panel-head">
        <div>
          <Cpu size={13} aria-hidden="true" />
          <strong>LLM / Agent 运行时配置</strong>
          <span className="system-maimemo-meta">
            Provider（只读）：<code>{current?.provider ?? "未上报"}</code>
            {current?.maskedApiKey ? ` · Key ${current.maskedApiKey}` : " · 未配置 Key"}
          </span>
        </div>
        <div className="system-drawer-head-actions">
          {current?.configured ? (
            <button type="button" className="system-mini-btn danger" disabled={busy !== ""} onClick={() => setClearConfirm((v) => !v)}>
              <Trash2 size={11} aria-hidden="true" />
              <span>清空 Key</span>
            </button>
          ) : null}
          <button type="button" className="system-mini-btn" aria-label="收起 LLM 面板" onClick={onClose}>
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="system-topology-fields-3">
        <label className="system-maimemo-field">
          <span>模型标识（model）</span>
          <input
            type="text"
            maxLength={64}
            value={modelInput}
            placeholder="如：deepseek-chat"
            aria-label="LLM 模型标识"
            disabled={busy !== ""}
            onChange={(event) => setModelInput(event.target.value)}
          />
        </label>
        <label className="system-maimemo-field">
          <span>完整端点 URL（baseUrl）</span>
          <input
            type="url"
            value={baseUrlInput}
            placeholder="https://api.deepseek.com/v1/chat/completions"
            aria-label="LLM 端点地址"
            disabled={busy !== ""}
            onChange={(event) => setBaseUrlInput(event.target.value)}
          />
        </label>
        <label className="system-maimemo-field">
          <span>新 API Key（换地址须同时提供，留空保留）</span>
          <input
            type="password"
            autoComplete="new-password"
            value={apiKeyInput}
            placeholder="输入新 API Key"
            aria-label="LLM API Key"
            disabled={busy !== ""}
            onChange={(event) => setApiKeyInput(event.target.value)}
          />
        </label>
      </div>

      {clearConfirm ? (
        <div className="system-confirm-bar" role="region" aria-label="确认清空 LLM API Key">
          <span>确认清空服务端 LLM API Key？清空后默认推理将不可用直至补齐。</span>
          <div className="system-confirm-actions">
            <button type="button" className="system-mini-btn" disabled={busy !== ""} onClick={() => setClearConfirm(false)}>取消</button>
            <button type="button" className="system-mini-btn danger active" disabled={busy !== ""} onClick={() => void handleClearKey()}>
              {busy === "clear" ? "清空中…" : "确认清空"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="system-maimemo-panel-foot">
        <div className="system-maimemo-feedback-slot">
          {notice ? (
            <span
              className={`system-inline-feedback${
                notice.tone === "error"
                  ? " is-error"
                  : notice.tone === "warn"
                    ? " is-warn"
                    : notice.tone === "info"
                      ? " is-info"
                      : ""
              }`}
              role={notice.tone === "error" || notice.tone === "warn" ? "alert" : "status"}
            >
              {notice.text}
            </span>
          ) : null}
        </div>
        <div className="system-maimemo-buttons">
          <button type="button" className="system-mini-btn" disabled={busy !== ""} onClick={() => void handleTest()}>
            <Zap size={11} aria-hidden="true" />
            <span>{busy === "test" ? "测试中…" : "测试连通"}</span>
          </button>
          <button type="submit" className="system-mini-btn primary" disabled={busy !== ""}>
            <span>{busy === "save" ? "保存中…" : "保存配置"}</span>
          </button>
        </div>
      </div>
    </form>
  )
}

function formatShortDateTime(value: string): string {
  const normalized = value.includes("T") || value.endsWith("Z") ? value : `${value.replace(" ", "T")}Z`
  const parsed = new Date(normalized)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
}
