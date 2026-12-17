"use client"

import { Copy, KeyRound, LoaderCircle, Pencil, RefreshCw, Smartphone, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { deletePersonaJson, getPersonaJson, patchPersonaJson, postPersonaJson } from "@/shared/api/personaApi"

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

export function MobileDevicesPanel() {
  const [devices, setDevices] = useState<MobileDevice[]>([])
  const [pairing, setPairing] = useState<PairingCode | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [action, setAction] = useState<{ id: string; type: "rename" | "revoke" } | null>(null)
  const [name, setName] = useState("")
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")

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

  useEffect(() => { void loadDevices() }, [])

  useEffect(() => {
    if (!pairing) return
    const timer = window.setTimeout(() => setPairing(null), Math.max(0, Date.parse(pairing.expiresAt) - Date.now()))
    return () => window.clearTimeout(timer)
  }, [pairing])

  async function createCode() {
    setBusy("pair")
    setError("")
    setMessage("")
    try {
      setPairing(await postPersonaJson<PairingCode>("/api/mobile/pairing-code", {}))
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
    if (!pairing) return
    try {
      await navigator.clipboard.writeText(pairing.code)
      setMessage("配对码已复制")
    } catch {
      setError("无法复制，请手动输入配对码。")
    }
  }

  return (
    <section className="ai-settings-panel mobile-devices-panel">
      <header><Smartphone size={17} /><div><strong>移动设备</strong><span>为 Persona Android 客户端生成独立配对凭据</span></div><button className="ai-icon-button" type="button" title="刷新设备列表" onClick={() => void loadDevices()} disabled={loading || busy !== null}><RefreshCw size={15} className={loading ? "spinning" : ""} /></button></header>
      <div className="mobile-pairing-actions">
        <button className="ai-primary-button" type="button" onClick={() => void createCode()} disabled={busy !== null}>{busy === "pair" ? <LoaderCircle size={16} className="spinning" /> : <KeyRound size={16} />}生成五分钟配对码</button>
        <span>在 Android 设置中输入，配对成功后即失效。</span>
      </div>
      {pairing ? <div className="mobile-pairing-code" role="status"><div><small>请在 Android App 中输入</small><strong>{pairing.code}</strong><span>有效期至 {new Date(pairing.expiresAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</span></div><button className="ai-secondary-button" type="button" onClick={() => void copyCode()}><Copy size={15} />复制</button></div> : null}
      {error ? <p className="ai-runtime-message error" role="alert">{error}</p> : null}
      {message ? <p className="ai-runtime-message success" role="status">{message}</p> : null}
      <div className="mobile-devices-list">
        <div className="mobile-devices-list-title">已配对设备</div>
        {loading ? <p className="ai-analysis-note">正在加载设备列表…</p> : devices.length === 0 ? (
          <p className="ai-analysis-note">暂无设备。点击上方按钮开始配对。</p>
        ) : devices.map(device => (
          <div className="mobile-device-row" key={device.id}>
            <div className="mobile-device-icon"><Smartphone size={16} /></div>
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
                  <span>撤销“{device.name}”的访问权限？此设备需要重新配对才能连接。</span>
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
                  <strong>{device.name || "未命名设备"}</strong>
                  <span>{device.platform || "Android"}{device.appVersion ? ` · ${device.appVersion}` : ""} · 最近活动 {device.lastSeenAt ? new Date(device.lastSeenAt.includes("T") ? device.lastSeenAt : device.lastSeenAt.replace(" ", "T") + "Z").toLocaleString("zh-CN") : "尚未使用"}</span>
                </div>
                <button className="ai-icon-button" type="button" title="重命名" onClick={() => beginAction(device, "rename")}
                  disabled={busy !== null}><Pencil size={15} /></button>
                <button className="ai-icon-button danger" type="button" title="撤销设备" onClick={() => beginAction(device, "revoke")}
                  disabled={busy !== null}><Trash2 size={15} /></button>
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
