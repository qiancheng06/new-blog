"use client"

import { Check, Clock3, Copy, KeyRound, LoaderCircle, Monitor, Pencil, RefreshCw, RotateCw, Smartphone, Trash2 } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { deletePersonaJson, getPersonaJson, patchPersonaJson, personaUrl, postPersonaJson } from "@/shared/api/personaApi"
import { buildMobilePairingQrPayload, getPairingCountdownState, MOBILE_PAIRING_ANCHOR } from "./mobilePairingQr"
import { renderQrCodeSvg } from "./qrCodeEncoder"

type MobileDevice = {
  id: string
  name: string
  platform?: string
  appVersion?: string
  createdAt?: string
  lastSeenAt?: string | null
  revokedAt?: string | null
}

type PairingCode = { code: string; expiresAt: string }

async function copyTextSafely(value: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value)
      return true
    } catch {
      // Fall back to execCommand when clipboard permission is unavailable.
    }
  }
  if (typeof document === "undefined") return false
  try {
    const textarea = document.createElement("textarea")
    textarea.value = value
    textarea.setAttribute("readonly", "")
    textarea.style.position = "fixed"
    textarea.style.opacity = "0"
    textarea.style.pointerEvents = "none"
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand("copy")
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

interface MobileDevicesPanelProps {
  title?: string
}

function resolveDevicePlatformMeta(platform?: string): { label: string; isDesktop: boolean } {
  const normalized = (platform ?? "").trim().toLowerCase()
  if (normalized.includes("win") || normalized === "desktop") {
    return { label: "Windows", isDesktop: true }
  }
  if (normalized.includes("android")) {
    return { label: "Android", isDesktop: false }
  }
  if (normalized) {
    return { label: platform!.trim(), isDesktop: false }
  }
  return { label: "Android", isDesktop: false }
}

export function MobileDevicesPanel({ title = "移动设备配对" }: MobileDevicesPanelProps = {}) {
  const [devices, setDevices] = useState<MobileDevice[]>([])
  const [pairing, setPairing] = useState<PairingCode | null>(null)
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [action, setAction] = useState<{ id: string; type: "rename" | "revoke" } | null>(null)
  const [name, setName] = useState("")
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const copiedTimerRef = useRef<number | null>(null)

  async function loadDevices() {
    setAction(null)
    setLoading(true)
    setError("")
    setMessage("")
    try {
      const result = await getPersonaJson<{ devices: MobileDevice[] }>("/api/mobile/devices")
      setDevices(result.devices.filter(device => !device.revokedAt))
    } catch {
      setError("设备列表加载失败，请检查服务连接。")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadDevices()
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!pairing) return
    const syncNow = () => setNowMs(Date.now())
    syncNow()
    const expiresAtMs = Date.parse(pairing.expiresAt)
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
      return
    }
    const interval = window.setInterval(syncNow, 1000)
    const exactTimeout = window.setTimeout(syncNow, Math.max(0, expiresAtMs - Date.now()) + 25)
    return () => {
      window.clearInterval(interval)
      window.clearTimeout(exactTimeout)
    }
  }, [pairing])

  const countdown = useMemo(
    () => (pairing ? getPairingCountdownState(pairing.expiresAt, nowMs) : null),
    [pairing, nowMs],
  )

  const qrRender = useMemo(() => {
    if (!pairing) return null
    try {
      const payload = buildMobilePairingQrPayload({
        pairingCode: pairing.code,
        apiBaseUrl: personaUrl("/"),
        origin: typeof window !== "undefined" ? window.location.origin : undefined,
      })
      const svg = renderQrCodeSvg(payload, {
        quietZone: 4,
        pixelSize: 180,
        label: "移动设备扫码配对二维码",
      })
      return { payload, svg }
    } catch {
      return null
    }
  }, [pairing])

  async function createCode() {
    setBusy("pair")
    setError("")
    setMessage("")
    setCopied(false)
    try {
      const next = await postPersonaJson<PairingCode>("/api/mobile/pairing-code", {})
      setNowMs(Date.now())
      setPairing(next)
    } catch {
      setError("配对码生成失败，请稍后重试。")
    } finally {
      setBusy(null)
    }
  }

  function beginAction(device: MobileDevice, type: "rename" | "revoke") {
    setName(device.name)
    setAction({ id: device.id, type })
    setMessage("")
    setError("")
  }

  async function rename(device: MobileDevice) {
    if (!name.trim() || name.trim() === device.name) return
    if (name.trim().length > 80) return setError("设备名称最多 80 个字符。")
    setMessage("")
    setBusy(device.id)
    setError("")
    try {
      const result = await patchPersonaJson<{ device: MobileDevice }>(
        `/api/mobile/devices/${encodeURIComponent(device.id)}`, { name: name.trim() },
      )
      setDevices(current => current.map(item => item.id === device.id ? result.device : item))
      setAction(null)
      setMessage("设备名称已更新。")
    } catch {
      setError("重命名失败，请刷新设备列表。")
    } finally {
      setBusy(null)
    }
  }

  async function revoke(device: MobileDevice) {
    setMessage("")
    setBusy(device.id)
    setError("")
    try {
      await deletePersonaJson(`/api/mobile/devices/${encodeURIComponent(device.id)}`, {})
      setDevices(current => current.filter(item => item.id !== device.id))
      setAction(null)
      setMessage("已撤销该设备的访问权限。")
    } catch {
      setError("撤销失败，请刷新设备列表。")
    } finally {
      setBusy(null)
    }
  }

  async function copyCode() {
    if (!pairing || countdown?.expired) return
    const ok = await copyTextSafely(pairing.code)
    if (ok) {
      setCopied(true)
      setError("")
      setMessage("配对码已复制")
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current)
      }
      copiedTimerRef.current = window.setTimeout(() => setCopied(false), 1800)
    } else {
      setError("无法复制，请手动输入配对码。")
    }
  }

  return (
    <section id={MOBILE_PAIRING_ANCHOR} className="ai-settings-panel mobile-devices-panel">
      <header>
        <Smartphone size={17} />
        <div>
          <strong>{title}</strong>
        </div>
        <button
          className="ai-icon-button"
          type="button"
          title="刷新设备列表"
          onClick={() => void loadDevices()}
          disabled={loading || busy !== null}
        >
          <RefreshCw size={15} className={loading ? "spinning" : ""} />
        </button>
      </header>
      <div className="mobile-pairing-actions">
        <button
          className="ai-primary-button"
          type="button"
          onClick={() => void createCode()}
          disabled={busy !== null}
        >
          {busy === "pair" ? <LoaderCircle size={16} className="spinning" /> : <KeyRound size={16} />}
          生成配对码
        </button>
      </div>
      {pairing && countdown ? (
        <div
          className={`mobile-pairing-code ${countdown.expired ? "is-expired" : ""}`}
          role="status"
          data-pairing-expired={countdown.expired ? "true" : "false"}
        >
          {qrRender ? (
            <div className="mobile-pairing-qr-stage">
              <div
                className="mobile-pairing-qr-frame"
                data-qr-version={qrRender.svg.version}
                data-qr-quiet-zone={qrRender.svg.quietZone}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox={`0 0 ${qrRender.svg.viewBoxSize} ${qrRender.svg.viewBoxSize}`}
                  width={180}
                  height={180}
                  role="img"
                  aria-label="移动设备扫码配对二维码"
                  shapeRendering="crispEdges"
                  className="mobile-pairing-qr-svg"
                >
                  <rect
                    width={qrRender.svg.viewBoxSize}
                    height={qrRender.svg.viewBoxSize}
                    fill="#ffffff"
                  />
                  <path d={qrRender.svg.pathData} fill="#000000" />
                </svg>
              </div>
              {countdown.expired ? (
                <div className="mobile-pairing-qr-expired" role="alert">
                  <span>二维码已过期</span>
                  <button
                    className="ai-primary-button mobile-pairing-regenerate-button"
                    type="button"
                    onClick={() => void createCode()}
                    disabled={busy !== null}
                  >
                    {busy === "pair" ? <LoaderCircle size={14} className="spinning" /> : <RotateCw size={14} />}
                    重新生成
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="mobile-pairing-info">
            <div className="mobile-pairing-code-row">
              <small>配对码</small>
              <strong className="mobile-pairing-code-value">{pairing.code}</strong>
            </div>
            <div className={`mobile-pairing-countdown ${countdown.expired ? "is-expired" : ""}`}>
              <Clock3 size={13} aria-hidden="true" />
              {countdown.expired ? (
                <span>二维码已过期 · 00:00</span>
              ) : (
                <span>剩余有效期 <time>{countdown.label}</time></span>
              )}
            </div>
            <div className="mobile-pairing-button-row">
              <button
                className="ai-secondary-button"
                type="button"
                onClick={() => void copyCode()}
                disabled={countdown.expired}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "已复制" : "复制配对码"}
              </button>
              <button
                className={countdown.expired ? "ai-primary-button" : "ai-secondary-button"}
                type="button"
                onClick={() => void createCode()}
                disabled={busy !== null}
              >
                {busy === "pair" ? <LoaderCircle size={14} className="spinning" /> : <RotateCw size={14} />}
                重新生成
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {error ? <p className="ai-runtime-message error" role="alert">{error}</p> : null}
      {message ? <p className="ai-runtime-message success" role="status">{message}</p> : null}
      <div className="mobile-devices-list">
        <div className="mobile-devices-list-title">已配对设备</div>
        {loading ? <p className="ai-analysis-note">加载中…</p> : devices.length === 0 ? (
          <p className="ai-analysis-note">暂无已配对设备</p>
        ) : devices.map(device => {
          const platformMeta = resolveDevicePlatformMeta(device.platform)
          const DeviceIcon = platformMeta.isDesktop ? Monitor : Smartphone
          return (
          <div className="mobile-device-row" key={device.id} data-device-id={device.id} data-device-platform={platformMeta.label.toLowerCase()}>
            <div className="mobile-device-icon"><DeviceIcon size={16} /></div>
            {action?.id === device.id ? (
              <form className="mobile-device-action" onSubmit={event => {
                event.preventDefault()
                if (!busy) void (action.type === "rename" ? rename(device) : revoke(device))
              }} onKeyDown={event => {
                if (!busy && event.key === "Escape") setAction(null)
              }}>
                {action.type === "rename" ? (
                  <input aria-label="设备名称" maxLength={80} required autoFocus value={name}
                    onChange={event => setName(event.target.value)} disabled={busy !== null} />
                ) : (
                  <span>确认撤销“{device.name}”？</span>
                )}
                <button className="ai-secondary-button" type="button" disabled={busy !== null}
                  onClick={() => setAction(null)}>取消</button>
                <button className={action.type === "rename" ? "ai-primary-button" : "ai-danger-button"}
                  type="submit" disabled={busy !== null || (action.type === "rename" && (!name.trim() || name.trim() === device.name))}>
                  {action.type === "rename" ? "保存名称" : "确认撤销"}
                </button>
              </form>
            ) : (
              <>
                <div className="mobile-device-copy">
                  <div className="mobile-device-title-row">
                    <strong>{device.name || "未命名设备"}</strong>
                    <span className={`mobile-device-platform-badge${platformMeta.isDesktop ? " is-desktop" : ""}`}>
                      {platformMeta.label}
                    </span>
                  </div>
                  <span>{device.appVersion ? `v${device.appVersion.replace(/^[vV]+/, "")} · ` : ""}最近活动 {device.lastSeenAt ? new Date(device.lastSeenAt.includes("T") ? device.lastSeenAt : device.lastSeenAt.replace(" ", "T") + "Z").toLocaleString("zh-CN") : "尚未使用"}</span>
                </div>
                <button className="ai-icon-button" type="button" title="重命名" onClick={() => beginAction(device, "rename")}
                  disabled={busy !== null}><Pencil size={15} /></button>
                <button className="ai-icon-button danger" type="button" title="撤销设备" onClick={() => beginAction(device, "revoke")}
                  disabled={busy !== null}><Trash2 size={15} /></button>
              </>
            )}
          </div>
          )
        })}
      </div>
    </section>
  )
}
