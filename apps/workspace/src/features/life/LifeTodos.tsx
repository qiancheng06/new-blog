"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { useDesktopSession } from "../workspace/DesktopPairingGate"
import { useWorkspaceSnapshot } from "../workspace/WorkspaceDataProvider"
import { shiftLocalDateKey } from "../workspace/dateUtils"
import type { DailyReviewData } from "../review/dailyReviewApi"
import { confirmLifeTodo, lifeDay, lifeDueDate, lifeTitles } from "./lifeTodoApi"
import styles from "./life.module.css"
import { VideoInbox } from "./videos"
import { videoApi } from "./videoApi"
import { KnowledgeEntry } from "../knowledge-library/KnowledgeLibrary"

export function useLifeDay() {
  const { isDesktop } = useDesktopSession()
  const [date, setDate] = useState(() => lifeDay())
  useEffect(() => {
    if (!isDesktop) return
    let timer: number
    function sync() {
      window.clearTimeout(timer)
      const today = lifeDay()
      setDate(today)
      const next = Date.parse(shiftLocalDateKey(today, 1) + "T03:00:00+08:00")
      timer = window.setTimeout(sync, Math.max(100, next - Date.now()))
    }
    sync()
    window.addEventListener("focus", sync)
    document.addEventListener("visibilitychange", sync)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("focus", sync)
      document.removeEventListener("visibilitychange", sync)
    }
  }, [isDesktop])
  return isDesktop ? date : undefined
}

export function useLifeShortcut(kind: "shortcut" | "video" = "shortcut") {
  const { isDesktop, session } = useDesktopSession()
  const key = isDesktop && session?.paired && session.apiBaseUrl && session.deviceId
    ? `today.life.${kind}.${JSON.stringify([session.apiBaseUrl, session.deviceId])}` : null
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    try { setEnabled(Boolean(key && localStorage.getItem(key) === "1")) }
    catch { setError(true) }
  }, [key])
  function update(next: boolean) {
    if (!key) return
    try {
      if (next) localStorage.setItem(key, "1")
      else localStorage.removeItem(key)
      setEnabled(next)
      setError(false)
    } catch { setError(true) }
  }
  return { enabled, update, error }
}

export function LifeVideos({ reviewDate }: { reviewDate?: string }) {
  const { session } = useDesktopSession()
  const shortcut = useLifeShortcut("video")
  if (!session?.paired) return null
  return <VideoInbox key={JSON.stringify([session.apiBaseUrl, session.deviceId])} api={videoApi} date={reviewDate}
    reviewOnly={Boolean(reviewDate)} shortcut={shortcut.enabled} knowledge={KnowledgeEntry} />
}

export function LifeQuickAdd({ today, onSaved }: { today: string; onSaved: (message: string) => void }) {
  const shortcut = useLifeShortcut()
  const dialog = useRef<HTMLDialogElement>(null)
  const [kind, setKind] = useState<keyof typeof lifeTitles>("parcel")
  const [due, setDue] = useState(today)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  if (!shortcut.enabled) return null

  async function save() {
    if (saving || !due) return
    setSaving(true)
    setError(false)
    try {
      const { todo, created } = await confirmLifeTodo({ lifeKind: kind, dueDate: due, requestId: "daily" })
      dialog.current?.close()
      const status = { open: "已在待办", waiting: "等待中", done: "已完成", cancelled: "已取消" }[todo.status]
      onSaved(`${todo.title} · ${created ? "已添加" : status} · ${todo.due_date}`)
    } catch { setError(true) }
    finally { setSaving(false) }
  }
  return <>
    <button type="button" className={styles.action} onClick={() => {
      setDue(today)
      setError(false)
      dialog.current?.showModal()
    }}>＋生活</button>
    <dialog className={styles.dialog} ref={dialog} aria-label="添加生活待办"
      onCancel={e => { if (saving) e.preventDefault() }}>
      <form onSubmit={e => { e.preventDefault(); void save() }}>
        <strong>添加生活待办</strong>
        <div className={styles.grid}>
          {Object.entries(lifeTitles).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={kind === key} disabled={saving}
              onClick={() => setKind(key as keyof typeof lifeTitles)}>{label}</button>
          ))}
        </div>
        <label>截止日期<input type="date" min={today} max="9999-12-31" value={due} required
          disabled={saving} onChange={e => setDue(e.target.value)} /></label>
        <p>只同步所选事项和日期，每类每天一项。提醒沿用待办设置。</p>
        {error && <p role="alert">保存未确认，请检查连接后重试。同一项不会重复添加。</p>}
        <footer>
          <button type="button" disabled={saving} onClick={() => dialog.current?.close()}>取消</button>
          <button className={styles.primary} disabled={saving || !due}>{saving ? "保存中…" : error ? "重试" : "确认添加"}</button>
        </footer>
      </form>
    </dialog>
  </>
}

export function LifeReview({ review, date, today }: {
  review: DailyReviewData["life"]; date: string; today: string
}) {
  const { runtimeTodos, runtimeErrors } = useWorkspaceSnapshot()
  if (!review || review.date !== date) return null
  const pending = date === today && !runtimeErrors.todos
    ? runtimeTodos.filter(t => t.life_kind && t.status === "open" && t.due_date && t.due_date <= lifeDueDate(t, date)).length : 0
  if (!pending && !review.completed && !review.deferred) return null
  return <section className={styles.review} aria-label="生活回顾">
    <strong>生活回顾 · {date.slice(5)}</strong>
    <span>完成 {review.completed}　顺延 {review.deferred}</span>
    {pending > 0 && <Link href="/">回到今日处理 {pending} 项 →</Link>}
  </section>
}
