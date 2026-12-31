"use client"

import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { desktopSessionStatus, notifyDesktopAuthInvalidated } from "../../shared/desktop/desktopBridge"
import { useDesktopSession } from "../workspace/DesktopPairingGate"
import { LocalBillsPanel } from "./bills/LocalBillsPanel"
import { ledgerOwner } from "./bills/storage"
import { WeReadCard } from "./weread/WeReadCard"
import styles from "./life.module.css"

export function LocalReview({ studyDate }: { studyDate: string }) {
  const { isDesktop, appInfo, session } = useDesktopSession()
  const owner = session?.paired && ledgerOwner(session.apiBaseUrl, session.deviceId)
  if (!isDesktop || appInfo?.platform !== "windows" || !owner ||
      typeof window === "undefined" || window.location.origin !== "http://tauri.localhost") return null
  return <ReviewTools key={JSON.stringify(owner)} studyDate={studyDate} />
}

function ReviewTools({ studyDate }: { studyDate: string }) {
  const { session } = useDesktopSession()
  const [panel, setPanel] = useState<"本机账单" | "微信读书">()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!panel) return
    const modal = dialog.current!
    modal.showModal()
    const hide = () => { if (document.hidden) modal.close() }
    document.addEventListener("visibilitychange", hide)
    return () => document.removeEventListener("visibilitychange", hide)
  }, [panel])

  async function open(name: NonNullable<typeof panel>) {
    // A background refresh can revoke the native session while this page stays open.
    const current = await desktopSessionStatus()
    if (!current?.paired || current.deviceId !== session?.deviceId || current.apiBaseUrl !== session.apiBaseUrl) {
      notifyDesktopAuthInvalidated()
      return
    }
    if (!document.hidden) setPanel(name)
  }
  return (
    <div className={styles.tools} aria-live="off">
      {(["本机账单", "微信读书"] as const).map(name =>
        <button key={name} type="button" className="compact-button" onClick={() => void open(name)}>{name}</button>)}
      <small>仅本机查看，不写入总结</small>
      {panel && createPortal(
        <dialog ref={dialog} aria-label={panel} className={styles.localDialog} onClose={() => setPanel(undefined)}>
          <header>
            <span>{panel === "本机账单" ? "账本内独立选择学习日" : "按上海自然周查看"}</span>
            <button type="button" className="compact-button" onClick={() => dialog.current?.close()}>关闭</button>
          </header>
          {panel === "本机账单" ? <LocalBillsPanel /> : <WeReadCard studyDate={studyDate} />}
        </dialog>, document.body,
      )}
    </div>
  )
}
