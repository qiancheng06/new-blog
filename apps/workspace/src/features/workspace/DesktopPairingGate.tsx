"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type ReactNode,
} from "react"
import { ChevronDown, ChevronUp, LoaderCircle } from "lucide-react"
import {
  DEFAULT_DESKTOP_API_BASE_URL,
  desktopCheckUpdate,
  desktopDownloadAndInstallUpdate,
  desktopGetAppInfo,
  desktopPair,
  desktopSessionStatus,
  desktopUnpair,
  isDesktopBundle,
  isDesktopBundleBuild,
  listenDesktopUpdateProgress,
  normalizeDesktopApiBaseInput,
  subscribeDesktopAuthInvalidated,
  type DesktopAppInfo,
  type DesktopSessionStatus,
  type DesktopUpdateCheckResult,
  type DesktopUpdateProgress,
} from "@/shared/desktop/desktopBridge"
import { parseWorkspaceAppearance, WORKSPACE_APPEARANCE_KEY } from "./appearance"
import { applyPairingInputValue, formatDesktopPairError } from "./desktopPairingHelpers"
import {
  closeWindow,
  getWindowMaximized,
  isTauriDesktop,
  minimizeWindow,
  resolveTopbarMouseDownAction,
  startWindowDragging,
  subscribeWindowMaximized,
  toggleMaximizeWindow,
} from "./desktopWindowControls"

export interface DesktopSessionContextValue {
  isDesktop: boolean
  session: DesktopSessionStatus | null
  appInfo: DesktopAppInfo | null
  updateCheck: DesktopUpdateCheckResult | null
  checkingUpdate: boolean
  updateChecked: boolean
  updateCheckError: string
  updateProgress: DesktopUpdateProgress | null
  installingUpdate: boolean
  checkForUpdate: () => Promise<DesktopUpdateCheckResult | null>
  startUpdateInstall: () => Promise<void>
  unpairDesktop: () => Promise<void>
}

const DEFAULT_DESKTOP_SESSION_CONTEXT: DesktopSessionContextValue = {
  isDesktop: false,
  session: null,
  appInfo: null,
  updateCheck: null,
  checkingUpdate: false,
  updateChecked: false,
  updateCheckError: "",
  updateProgress: null,
  installingUpdate: false,
  checkForUpdate: async () => null,
  startUpdateInstall: async () => {},
  unpairDesktop: async () => {},
}

const DesktopSessionContext = createContext<DesktopSessionContextValue>(DEFAULT_DESKTOP_SESSION_CONTEXT)

export function useDesktopSession(): DesktopSessionContextValue {
  return useContext(DesktopSessionContext)
}

function PairingBrandEmblem() {
  const gradientId = useId()
  return (
    <svg
      className="desktop-pairing-brand-icon"
      width="32"
      height="32"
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

type GatePhase = "web" | "checking" | "unpaired" | "paired"

export function DesktopPairingGate({ children }: { children: ReactNode }) {
  const [desktopMode, setDesktopMode] = useState<boolean>(() => isDesktopBundleBuild())
  const [phase, setPhase] = useState<GatePhase>(() => (isDesktopBundleBuild() ? "checking" : "web"))
  const [dark, setDark] = useState(false)
  const [tauriWindowReady, setTauriWindowReady] = useState<boolean>(() => isDesktopBundleBuild())
  const [windowMaximized, setWindowMaximized] = useState(false)

  const [session, setSession] = useState<DesktopSessionStatus | null>(null)
  const [appInfo, setAppInfo] = useState<DesktopAppInfo | null>(null)
  const [updateCheck, setUpdateCheck] = useState<DesktopUpdateCheckResult | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [updateChecked, setUpdateChecked] = useState(false)
  const [updateCheckError, setUpdateCheckError] = useState("")
  const [updateProgress, setUpdateProgress] = useState<DesktopUpdateProgress | null>(null)
  const [installingUpdate, setInstallingUpdate] = useState(false)

  const [pairingCode, setPairingCode] = useState("")
  const [apiBaseUrl, setApiBaseUrl] = useState(DEFAULT_DESKTOP_API_BASE_URL)
  const [serverSectionOpen, setServerSectionOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [pairError, setPairError] = useState("")

  const silentUpdateCheckedRef = useRef(false)
  const submittingRef = useRef(false)

  // Keep appearance theme synced even before WorkspaceFrame mounts.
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
      setDark(resolved)
    }
    syncTheme()
    const media = matchMedia("(prefers-color-scheme: dark)")
    media.addEventListener("change", syncTheme)
    window.addEventListener("persona-appearance-change", syncTheme)
    return () => {
      media.removeEventListener("change", syncTheme)
      window.removeEventListener("persona-appearance-change", syncTheme)
    }
  }, [])

  // Detect desktop mode and initial pairing status on mount.
  useEffect(() => {
    const detected = isDesktopBundle()
    if (!detected) {
      setDesktopMode(false)
      setPhase("web")
      return
    }
    setDesktopMode(true)
    setPhase("checking")

    let active = true
    const hasTauriWindow = isTauriDesktop()
    setTauriWindowReady(hasTauriWindow)
    let unsubscribeMax = () => {}
    if (hasTauriWindow) {
      document.documentElement.dataset.desktopShell = "tauri"
      unsubscribeMax = subscribeWindowMaximized((maximized) => {
        if (active) setWindowMaximized(maximized)
      })
    }

    void Promise.all([desktopSessionStatus(), desktopGetAppInfo()]).then(([status, info]) => {
      if (!active) return
      if (info) setAppInfo(info)
      if (status?.apiBaseUrl) {
        setApiBaseUrl(status.apiBaseUrl)
      }
      if (status?.paired) {
        setSession(status)
        setPhase("paired")
      } else {
        setSession(status ?? { paired: false, apiBaseUrl: null, deviceId: null, deviceName: null })
        setPhase("unpaired")
      }
    })

    return () => {
      active = false
      unsubscribeMax()
    }
  }, [])

  // Listen for 401 session invalidation from Rust IPC proxy -> return smoothly to pairing screen.
  useEffect(() => {
    if (!desktopMode) return
    return subscribeDesktopAuthInvalidated(() => {
      setSession((prev) => ({
        paired: false,
        apiBaseUrl: prev?.apiBaseUrl ?? null,
        deviceId: null,
        deviceName: null,
      }))
      setPairError("设备授权已失效，请重新配对")
      setPhase("unpaired")
    })
  }, [desktopMode])

  // Subscribe to Rust streaming update progress events.
  useEffect(() => {
    if (!desktopMode) return
    let active = true
    let unlisten: (() => void) | null = null
    void listenDesktopUpdateProgress((progress) => {
      if (!active) return
      setUpdateProgress(progress)
      if (progress.phase === "error" || progress.phase === "cancelled") {
        setInstallingUpdate(false)
      }
    }).then((fn) => {
      if (!active) {
        fn()
      } else {
        unlisten = fn
      }
    })
    return () => {
      active = false
      if (unlisten) unlisten()
    }
  }, [desktopMode])

  const checkForUpdate = useCallback(async (): Promise<DesktopUpdateCheckResult | null> => {
    if (!isDesktopBundle()) return null
    setCheckingUpdate(true)
    setUpdateCheckError("")
    try {
      const result = await desktopCheckUpdate()
      if (result) {
        setUpdateCheck(result)
      } else {
        setUpdateCheck({ available: false })
      }
      setUpdateChecked(true)
      return result
    } catch (error) {
      setUpdateCheckError(error instanceof Error && error.message ? error.message : "检查更新失败，请稍后重试")
      setUpdateChecked(true)
      return null
    } finally {
      setCheckingUpdate(false)
    }
  }, [])

  // Silent single update check after desktop session enters paired state.
  useEffect(() => {
    if (!desktopMode || phase !== "paired" || silentUpdateCheckedRef.current) return
    silentUpdateCheckedRef.current = true
    void checkForUpdate()
  }, [desktopMode, phase, checkForUpdate])

  const startUpdateInstall = useCallback(async () => {
    if (!isDesktopBundle() || installingUpdate) return
    setInstallingUpdate(true)
    setUpdateCheckError("")
    setUpdateProgress({
      phase: "downloading",
      receivedBytes: 0,
      totalBytes: updateCheck?.sizeBytes ?? 0,
    })
    try {
      const started = await desktopDownloadAndInstallUpdate()
      if (!started) {
        setInstallingUpdate(false)
        setUpdateProgress({
          phase: "error",
          receivedBytes: 0,
          totalBytes: updateCheck?.sizeBytes ?? 0,
          message: "当前环境不支持桌面端安装更新",
        })
      }
    } catch (error) {
      setInstallingUpdate(false)
      setUpdateProgress({
        phase: "error",
        receivedBytes: 0,
        totalBytes: updateCheck?.sizeBytes ?? 0,
        message: error instanceof Error && error.message ? error.message : "更新安装失败，请稍后重试",
      })
    }
  }, [installingUpdate, updateCheck?.sizeBytes])

  const unpairDesktop = useCallback(async () => {
    if (!isDesktopBundle()) return
    await desktopUnpair()
    silentUpdateCheckedRef.current = false
    setSession((prev) => ({
      paired: false,
      apiBaseUrl: prev?.apiBaseUrl ?? apiBaseUrl,
      deviceId: null,
      deviceName: null,
    }))
    setPairingCode("")
    setPairError("")
    setUpdateProgress(null)
    setInstallingUpdate(false)
    setPhase("unpaired")
  }, [apiBaseUrl])

  const handleToggleMaximize = useCallback(async () => {
    await toggleMaximizeWindow()
    const next = await getWindowMaximized()
    setWindowMaximized(next)
  }, [])

  const handlePairingCodeChange = (nextRaw: string) => {
    const applied = applyPairingInputValue(nextRaw, apiBaseUrl)
    setPairingCode(applied.pairingCode)
    if (applied.parsedFromUri) {
      setApiBaseUrl(applied.apiBaseUrl)
    }
    if (pairError) setPairError("")
  }

  const handlePairingCodePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text")
    if (!pasted) return
    const applied = applyPairingInputValue(pasted, apiBaseUrl)
    if (applied.parsedFromUri) {
      event.preventDefault()
      setPairingCode(applied.pairingCode)
      setApiBaseUrl(applied.apiBaseUrl)
      if (pairError) setPairError("")
    }
  }

  const handlePairSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submittingRef.current) return

    const applied = applyPairingInputValue(pairingCode, apiBaseUrl)
    const cleanCode = applied.pairingCode.trim()
    const rawApi = applied.apiBaseUrl
    if (!cleanCode) {
      setPairError("请输入 12 位配对码")
      return
    }

    let normalizedApi: string
    try {
      normalizedApi = normalizeDesktopApiBaseInput(rawApi)
    } catch (error) {
      setPairError(formatDesktopPairError(error))
      setServerSectionOpen(true)
      return
    }

    submittingRef.current = true
    setSubmitting(true)
    setPairError("")
    try {
      const result = await desktopPair({
        apiBaseUrl: normalizedApi,
        pairingCode: cleanCode,
      })
      setSession({
        paired: true,
        apiBaseUrl: result.apiBaseUrl,
        deviceId: result.deviceId,
        deviceName: result.deviceName,
      })
      setApiBaseUrl(result.apiBaseUrl)
      setPairingCode("")
      setPhase("paired")
    } catch (error) {
      setPairError(formatDesktopPairError(error))
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const contextValue = useMemo<DesktopSessionContextValue>(
    () => ({
      isDesktop: desktopMode,
      session,
      appInfo,
      updateCheck,
      checkingUpdate,
      updateChecked,
      updateCheckError,
      updateProgress,
      installingUpdate,
      checkForUpdate,
      startUpdateInstall,
      unpairDesktop,
    }),
    [
      desktopMode,
      session,
      appInfo,
      updateCheck,
      checkingUpdate,
      updateChecked,
      updateCheckError,
      updateProgress,
      installingUpdate,
      checkForUpdate,
      startUpdateInstall,
      unpairDesktop,
    ],
  )

  if (!desktopMode || phase === "web" || phase === "paired") {
    return (
      <DesktopSessionContext.Provider value={contextValue}>
        {children}
      </DesktopSessionContext.Provider>
    )
  }

  const displayHost = (() => {
    try {
      return new URL(apiBaseUrl).host
    } catch {
      return apiBaseUrl
    }
  })()

  return (
    <DesktopSessionContext.Provider value={contextValue}>
      <div
        className={`demo-shell plan-b-shell desktop-pairing-shell theme-${dark ? "dark" : "light"}`}
        data-desktop-shell={tauriWindowReady ? "tauri" : undefined}
      >
        <header
          className="topbar desktop-pairing-topbar"
          onMouseDown={(event) => {
            if (!tauriWindowReady) return
            const action = resolveTopbarMouseDownAction(event)
            if (action === "drag") {
              void startWindowDragging()
            } else if (action === "toggleMaximize") {
              event.preventDefault()
              void handleToggleMaximize()
            }
          }}
        >
          <div className="topbar-drag-spacer" aria-hidden="true" />
          {tauriWindowReady ? (
            <div className="topbar-actions">
              <div className="desktop-window-controls" data-no-drag="true" role="group" aria-label="窗口控制">
                <button
                  type="button"
                  className="desktop-window-btn desktop-window-minimize"
                  aria-label="最小化窗口"
                  title="最小化"
                  onClick={() => void minimizeWindow()}
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                    <line x1="1" y1="5" x2="9" y2="5" stroke="currentColor" strokeWidth="1" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="desktop-window-btn desktop-window-maximize"
                  aria-label={windowMaximized ? "还原窗口" : "最大化窗口"}
                  title={windowMaximized ? "还原" : "最大化"}
                  onClick={() => void handleToggleMaximize()}
                >
                  {windowMaximized ? (
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                      <path
                        d="M3 3V1.5H8.5V7H7M1.5 3H7V8.5H1.5Z"
                        stroke="currentColor"
                        strokeWidth="1"
                        fill="none"
                      />
                    </svg>
                  ) : (
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                      <rect x="1.5" y="1.5" width="7" height="7" stroke="currentColor" strokeWidth="1" fill="none" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  className="desktop-window-btn desktop-window-close"
                  aria-label="关闭窗口"
                  title="关闭"
                  onClick={() => void closeWindow()}
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                    <path
                      d="M1.75 1.75L8.25 8.25M8.25 1.75L1.75 8.25"
                      stroke="currentColor"
                      strokeWidth="1.05"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            </div>
          ) : null}
        </header>

        <main className="desktop-pairing-stage" aria-label="桌面端配对">
          {phase === "checking" ? (
            <div className="desktop-pairing-card desktop-pairing-loading" role="status">
              <LoaderCircle size={18} className="spin" aria-hidden="true" />
              <span>正在检查连接…</span>
            </div>
          ) : (
            <section className="desktop-pairing-card" aria-labelledby="desktop-pairing-title">
              <div className="desktop-pairing-header">
                <PairingBrandEmblem />
                <h1 id="desktop-pairing-title">连接工作台</h1>
              </div>

              <form className="desktop-pairing-form" onSubmit={(event) => void handlePairSubmit(event)}>
                <label className="desktop-pairing-field">
                  <span>配对码</span>
                  <input
                    type="text"
                    name="pairingCode"
                    autoComplete="off"
                    spellCheck={false}
                    autoFocus
                    disabled={submitting}
                    value={pairingCode}
                    placeholder="输入 12 位配对码或粘贴 today://pair 链接"
                    onChange={(event) => handlePairingCodeChange(event.target.value)}
                    onPaste={handlePairingCodePaste}
                  />
                </label>

                <div className="desktop-pairing-server-block">
                  <button
                    type="button"
                    className="desktop-pairing-server-toggle"
                    aria-expanded={serverSectionOpen}
                    onClick={() => setServerSectionOpen((open) => !open)}
                  >
                    <span>服务端地址</span>
                    <span className="desktop-pairing-server-summary">
                      <code>{displayHost}</code>
                      {serverSectionOpen ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
                    </span>
                  </button>

                  {serverSectionOpen ? (
                    <label className="desktop-pairing-field desktop-pairing-server-field">
                      <span className="sr-only">服务端地址</span>
                      <input
                        type="url"
                        name="apiBaseUrl"
                        autoComplete="off"
                        spellCheck={false}
                        disabled={submitting}
                        value={apiBaseUrl}
                        placeholder={DEFAULT_DESKTOP_API_BASE_URL}
                        onChange={(event) => {
                          setApiBaseUrl(event.target.value)
                          if (pairError) setPairError("")
                        }}
                      />
                    </label>
                  ) : null}
                </div>

                {pairError ? (
                  <p className="desktop-pairing-error" role="alert">
                    {pairError}
                  </p>
                ) : null}

                <button
                  type="submit"
                  className="desktop-pairing-submit"
                  disabled={submitting}
                >
                  {submitting ? <LoaderCircle size={13} className="spin" aria-hidden="true" /> : null}
                  <span>{submitting ? "连接中…" : "连接工作台"}</span>
                </button>
              </form>
            </section>
          )}
        </main>
      </div>
    </DesktopSessionContext.Provider>
  )
}
