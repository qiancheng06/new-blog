"use client"

import { useEffect, useRef, useState } from "react"
import { Check, Clock3, ExternalLink, ListVideo, RefreshCw, RotateCcw } from "lucide-react"
import { notifyRuntimeWorkChanged } from "../../workspace/runtimeWorkApi"
import { parseVideoShare, type VideoLink } from "./videoLink"
import { reminderIso, reviewDate, savedLink, shanghaiTime, videosOn, type VideoApi, type VideoDraft, type VideoItem, type VideoPatch } from "./video"
import styles from "./videos.module.css"
import lifeStyles from "../life.module.css"

export interface VideoInboxProps {
  api: VideoApi
  knowledge?: React.ComponentType<{ videoId?: string }>
  /** Selected Shanghai calendar date, or study date in review. */
  date?: string
  reviewOnly?: boolean
  /** In Today, keep saved items accessible even if the empty shortcut is hidden. */
  shortcut?: boolean
}

type View = "day" | "all" | "review"

export function VideoInbox({ api, date, reviewOnly = false, shortcut, knowledge }: VideoInboxProps) {
  const [today, setToday] = useState("")
  useEffect(() => {
    if (date) return
    const tick = () => setToday(reviewOnly ? reviewDate(new Date().toISOString()) : shanghaiTime(Date.now()).slice(0, 10))
    tick()
    const timer = setInterval(tick, 60_000)
    return () => clearInterval(timer)
  }, [date, reviewOnly])

  const day = date || today
  return day ? <Inbox key={day + reviewOnly} api={api} day={day} reviewOnly={reviewOnly} shortcut={shortcut} knowledge={knowledge} /> : null
}

function Inbox({ api, day, reviewOnly, shortcut, knowledge: Knowledge }: VideoInboxProps & { day: string; reviewOnly: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [items, setItems] = useState<VideoItem[] | null>(null)
  const [view, setView] = useState<View>(reviewOnly ? "review" : "day")
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [message, setMessage] = useState("")
  const [reload, setReload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const lock = useRef(false)
  const link = parseVideoShare(text)
  const duplicate = items?.find(item => item.videoKey === link?.key)
  const visible = videosOn(items ?? [], view === "all" ? "" : day, view === "review")

  useEffect(() => {
    let live = true
    setLoading(true)
    setLoadError(false)
    api.list().then(rows => {
      if (live) setItems(rows)
    }).catch(() => {
      if (live) setLoadError(true)
    }).finally(() => {
      if (live) setLoading(false)
    })
    return () => { live = false }
  }, [api, reload])

  function report(value: string, error = false) {
    setFailed(error)
    setMessage(value)
  }

  async function write(request: () => Promise<{ item: VideoItem; created?: boolean }>) {
    if (lock.current || loading || loadError) return
    lock.current = true
    setBusy(true)
    report("")
    try {
      const { item, created } = await request()
      setItems(current => [item, ...(current ?? []).filter(row => row.id !== item.id)])
      if (created === false) {
        report("已经保存，保留原来的安排。")
      } else {
        if (created) setText("")
        if (item.status === "done") report("已完成，可在回顾中复看。")
        else {
          const when = item.remindAt && shanghaiTime(item.remindAt)
          if (!reviewOnly && !when?.startsWith(day)) setView("all")
          report(when ? "已安排 · " + when.replace("T", " ") : "已加入待看，未设提醒。")
        }
        notifyRuntimeWorkChanged()
      }
      return true
    } catch (error) {
      if (error && typeof error === "object" && "status" in error && error.status === 409) {
        report("另一端已修改，已请求刷新。请核对最新安排。", true)
        setReload(n => n + 1)
      } else {
        report("未能确认保存结果，请重试或刷新核对。", true)
      }
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function row(item: VideoItem) {
    return <VideoRow key={item.id + ":" + item.revision} item={item} day={day} open={api.openExternal}
      archive={Knowledge && <Knowledge videoId={item.id} />}
      update={patch => write(async () => ({ item: await api.update(item.id, item.revision, patch) }))} />
  }

  const compact = shortcut !== undefined && !reviewOnly
  const pending = items?.filter(item => item.status === "pending").length ?? 0
  if (reviewOnly && !visible.length && !message && !loadError) return null
  if (!shortcut && !items?.length && shortcut !== undefined && !message) return null
  const content = (
    <section className={styles.inbox} aria-label={reviewOnly ? "视频回顾" : "视频待看"}>
      <div className={styles.bar}>
        <ListVideo size={17} aria-hidden />
        <strong>{reviewOnly ? "视频回顾" : "视频待看"}</strong>
        <span>{day}</span>
        {Knowledge && !reviewOnly && <Knowledge />}
        <button type="button" className={styles.end} aria-label="刷新视频" disabled={loading || busy}
          onClick={() => { report(""); setReload(n => n + 1) }}><RefreshCw size={14} /></button>
        {compact && <button type="button" onClick={() => dialog.current?.close()}>关闭</button>}
      </div>
      {!reviewOnly && (
        <fieldset disabled={busy}>
          <input aria-label="粘贴视频" autoComplete="off" spellCheck={false} maxLength={4096} value={text}
            placeholder="粘贴 B站、抖音链接或分享文案"
            onChange={event => { setText(event.target.value); report("") }} />
          {text.trim() && !link && <span role="alert">请粘贴一条官方 HTTPS 视频链接或 BV 号。</span>}
          {link && <div className={styles.preview}>
            <strong>{link.label}</strong>
            <span>{link.url}</span>
            {link.key.startsWith("short:") && <span>未展开短链，仅按此地址去重。</span>}
            {duplicate ? <>
              <strong>已保存 · {duplicate.status === "done" ? "已完成" : "待看"}</strong>
              <fieldset disabled={loading || loadError}>{row(duplicate)}</fieldset>
            </> : <VideoForm key={link.url} link={link} day={day} disabled={loading || loadError}
              submit={draft => write(() => api.save(draft))} />}
            <button type="button" onClick={() => { setText(""); report("") }}>取消粘贴</button>
          </div>}
        </fieldset>
      )}
      {message && <span role={failed ? "alert" : "status"}>{message}</span>}
      {loadError && <span role="alert">读取失败，请刷新重试。{items ? "下方为上次结果。" : ""}</span>}
      {!reviewOnly && <div className={styles.bar}>
        {([["day", "当日"], ["all", "全部待看"], ["review", "回顾"]] as const).map(([id, label]) =>
          <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
      </div>}
      {view === "review" && <span>按完成时间回顾 · 上海时间 03:00 切日</span>}
      {loading && <span role="status">正在读取视频…</span>}
      {items && !visible.length && <span>{view === "review" ? "这个学习日还没有看完的视频。" :
        view === "day" ? "当天没有安排。未定时的视频在「全部待看」。" : "还没有待看的视频。"}</span>}
      <fieldset disabled={busy || loading || loadError} className={styles.rows}>
        {visible.filter(item => item.id !== duplicate?.id).map(row)}
      </fieldset>
    </section>
  )
  if (!compact) return content
  return <>
    <button type="button" className={lifeStyles.action} aria-label="视频待看" onClick={() => {
      if (!busy) setReload(n => n + 1)
      dialog.current?.showModal()
    }}>待看{pending ? " " + pending : ""}</button>
    <dialog className={lifeStyles.videoDialog} aria-label="管理视频待看" ref={dialog}
      onClose={() => { setText(""); report(""); setView("day") }}>{content}</dialog>
  </>
}

function VideoForm({ link, day, item, disabled, submit, cancel }: {
  link: VideoLink
  day: string
  item?: VideoItem
  disabled?: boolean
  submit: (draft: VideoDraft) => Promise<boolean | undefined>
  cancel?: () => void
}) {
  const replay = item?.status === "done"
  const [title, setTitle] = useState(item?.title ?? link.label)
  const [purpose, setPurpose] = useState<VideoDraft["purpose"]>(item?.purpose ?? "study")
  const [when, setWhen] = useState(!replay && item?.remindAt ? shanghaiTime(item.remindAt) : "")
  const [error, setError] = useState("")
  async function confirm() {
    let remindAt: string | null
    try {
      remindAt = reminderIso(when)
      if (remindAt && Date.parse(remindAt) <= Date.now()) throw new Error()
    } catch {
      setError("请选择未来的上海时间，或取消提醒。")
      return
    }
    setError("")
    await submit({ platform: link.platform, url: link.url, title: title.trim(), purpose, remindAt })
  }
  return (
    <div className={styles.form}>
      <div className={styles.bar}>
        <input aria-label="视频名称" maxLength={80} placeholder="视频名称" value={title} onChange={e => setTitle(e.target.value)} />
        <select aria-label="用途" value={purpose} onChange={e => setPurpose(e.target.value === "study" ? "study" : "leisure")}>
          <option value="study">学习</option><option value="leisure">休闲</option>
        </select>
      </div>
      <div className={styles.bar}>
        {when ? <>
          <input aria-label="提醒时间（上海）" type="datetime-local" value={when}
            onChange={e => { setWhen(e.target.value); setError("") }} />
          <button type="button" onClick={() => { setWhen(""); setError("") }}>取消提醒</button>
        </> : <button type="button" onClick={() => setWhen(shanghaiTime(Math.max(Date.now() + 3600_000, Date.parse(day + "T20:00:00+08:00"))))}>
          <Clock3 size={13} />设置提醒</button>}
        <button type="button" disabled={disabled || !title.trim() || title.length > 80} className={styles.primary}
          onClick={confirm}>{replay ? "确认复看" : item ? "保存更改" : "保存待看"}</button>
        {cancel && <button type="button" onClick={cancel}>取消</button>}
      </div>
      {when && <span>上海时间 · 遵循待办提醒开关与免打扰</span>}
      {error && <span role="alert">{error}</span>}
    </div>
  )
}

function VideoRow({ item, day, update, open, archive }: {
  archive?: React.ReactNode
  item: VideoItem
  day: string
  update: (patch: VideoPatch) => Promise<boolean | undefined>
  open?: VideoApi["openExternal"]
}) {
  const [editing, setEditing] = useState(false)
  const [openFailed, setOpenFailed] = useState(false)
  const [opening, setOpening] = useState(false)
  const link = savedLink(item)
  const done = item.status === "done"
  const time = done ? item.completedAt : item.remindAt
  async function play() {
    if (!link || !open || opening) return
    setOpening(true)
    setOpenFailed(false)
    try { await open(link.url) }
    catch { setOpenFailed(true) }
    finally { setOpening(false) }
  }
  return (
    <article className={styles.row}>
      <div className={styles.bar}>
        <strong>{item.title}</strong>
        <span>{item.purpose === "study" ? "学习" : "休闲"}</span>
      </div>
      <span>{item.platform === "bilibili" ? "B站" : "抖音"} · {done ? "已完成 " : ""}
        {time ? shanghaiTime(time).replace("T", " ") : "未定时"}</span>
      {!link ? <span role="alert">地址校验失败，无法打开。</span> : <>
        <div className={styles.bar}>
          {open && <button type="button" disabled={opening} title={link.url} onClick={play}><ExternalLink size={13} />打开原视频</button>}
          {!editing && archive}
          {!editing && <button type="button" onClick={() => setEditing(true)}>
            {done ? <RotateCcw size={13} /> : <Clock3 size={13} />}{done ? "安排复看" : "修改 / 延后"}</button>}
          {!done && !editing && <button type="button" className={styles.end} onClick={() => update({ status: "done" })}>
            <Check size={14} />完成</button>}
        </div>
        {(openFailed || !open) && <>
          <span role="alert">无法直接打开，请复制到系统浏览器。</span>
          <input readOnly aria-label="原视频地址" value={link.url} onFocus={e => e.target.select()} />
        </>}
        {editing && <VideoForm link={link} day={day} item={item} cancel={() => setEditing(false)}
          submit={async ({ title, purpose, remindAt }) => {
            const ok = await update({ title, purpose, remindAt, ...(done ? { status: "pending" } : {}) })
            if (ok) setEditing(false)
            return ok
          }} />}
      </>}
    </article>
  )
}
