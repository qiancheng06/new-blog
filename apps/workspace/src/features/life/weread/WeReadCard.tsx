"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { BookOpen, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react"
import {
  isLocalDesktopOrigin,
  subscribeDesktopAuthInvalidated,
  type TauriDesktopHostLike,
} from "../../../shared/desktop/desktopBridge"
import { formatStudyCutoffBadge } from "../../study/studyApi"
import { useDesktopSession } from "../../workspace/DesktopPairingGate"
import { duration, mondayOf, naturalDate, type Progress, type Query, type Week } from "./reading"
import styles from "./WeReadCard.module.css"

const errors: Record<string, string> = {
  denied: "授权被拒，可能已过期或撤销。本次凭证已清除，请核对官方授权并重新配置。",
  rejected: "微信读书未接受请求。本次凭证已清除，请核对授权和 Skill 版本。",
  missing: "本次启动未提供有效凭证。请先在本机安全配置，再重新启动。",
  disabled: "本次查看已结束。",
  limited: "请求过于频繁，请稍后重试。",
  busy: "前一次读取尚未结束，请稍后重试。",
  invalid: "未能识别微信读书返回的数据，请检查 Skill 版本。",
  unavailable: "暂时无法读取，请检查网络后重试。",
}

type Reply = (Week | Progress | { titles: string[] } | { notes: string[] }) & { upgrade: boolean }

function invoke(action: Query) {
  const host = window as unknown as TauriDesktopHostLike
  if (!isLocalDesktopOrigin(host.location) || !host.__TAURI__?.core?.invoke) {
    return Promise.reject("disabled")
  }
  return host.__TAURI__.core.invoke<Reply | null>("desktop_weread", { action })
}

export function WeReadCard({ studyDate }: { studyDate?: string }) {
  const { isDesktop, session } = useDesktopSession()
  if (!isDesktop || !session?.paired || typeof window === "undefined"
    || !isLocalDesktopOrigin(window.location)) return null
  return <Reader key={session.deviceId} studyDate={studyDate} />
}

function Reader({ studyDate }: { studyDate?: string }) {
  const [consent, setConsent] = useState(false)
  const [week, setWeek] = useState<Week>()
  const [date, setDate] = useState(() => naturalDate())
  const [titles, setTitles] = useState<string[]>()
  const [index, setIndex] = useState(0)
  const [progress, setProgress] = useState<Progress>()
  const [notes, setNotes] = useState<string[]>()
  const [message, setMessage] = useState("")
  const [retry, setRetry] = useState<Query>()
  const [busy, setBusy] = useState(false)
  const [upgrade, setUpgrade] = useState(false)
  const revision = useRef(0)

  const reset = useCallback(() => {
    revision.current++
    setConsent(false)
    setBusy(false)
    setWeek(undefined)
    setTitles(undefined)
    setProgress(undefined)
    setNotes(undefined)
    setRetry(undefined)
    setUpgrade(false)
    setMessage("")
  }, [])

  useEffect(() => {
    const stop = subscribeDesktopAuthInvalidated(() => {
      reset()
      void invoke({ kind: "clear" }).catch(() => {})
    })
    const hide = () => {
      if (document.hidden) {
        reset()
        void invoke({ kind: "close" }).catch(() => {})
      }
    }
    document.addEventListener("visibilitychange", hide)
    return () => {
      revision.current++
      stop()
      document.removeEventListener("visibilitychange", hide)
      void invoke({ kind: "close" }).catch(() => {})
    }
  }, [reset])

  async function load(action: Query) {
    if (action.kind === "clear") reset()
    const id = ++revision.current
    setMessage("")
    setRetry(undefined)
    setNotes(undefined)
    setBusy(true)
    try {
      const result = await invoke(action)
      if (id !== revision.current) return
      if (action.kind === "clear") {
        setMessage("已停用并清除本次凭证和页面数据。官方授权请在微信读书重置 Key。")
        return
      }
      if (!result) throw new Error()
      if (result.upgrade) setUpgrade(true)
      if (action.kind === "week" && "days" in result) {
        setWeek(result)
        if (!week || action.monday !== monday) {
          setDate(naturalDate(Math.min(Date.now(), (action.monday + 6 * 86400) * 1000)))
        }
      } else if (action.kind === "shelf" && "titles" in result) {
        setTitles(result.titles)
        setIndex(0)
      } else if (action.kind === "progress" && "percent" in result) {
        setProgress(result)
      } else if (action.kind === "notes" && "notes" in result) {
        setNotes(result.notes)
      } else {
        throw new Error()
      }
    } catch (error) {
      if (id !== revision.current) return
      const code = typeof error === "string" && Object.hasOwn(errors, error) ? error : "bridge"
      if (["limited", "busy", "invalid", "unavailable"].includes(code)) {
        setRetry(action)
      } else {
        reset()
      }
      setMessage(errors[code] ?? "本机组件未响应，无法确认清除状态。请彻底退出桌面端并检查安装。")
    } finally {
      if (id === revision.current) setBusy(false)
    }
  }

  const monday = mondayOf(date)
  const today = naturalDate()
  const read = (start: number) => load({ kind: "week", monday: start, consent: true })
  const days = Array.from({ length: 7 }, (_, i) => naturalDate((monday + i * 86400) * 1000))
  const peak = Math.max(1, ...week?.days.map(value => value ?? 0) ?? [])

  return (
    <section className={styles.card} aria-label="微信读书" aria-busy={busy} translate="no">
      <header>
        <BookOpen size={17} aria-hidden />
        <strong>微信读书</strong>
        <small>仅本机</small>
        <button type="button" className={styles.clear} onClick={() => load({ kind: "clear" })}>停用并清除</button>
      </header>
      {!week ? (
        <>
          <p>按需查看阅读与听书时长、书籍进度。本人想法需单独点选，仅在本页展示。此处只查询，官方密钥可能还有写入权限。</p>
          <label>
            <input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />
            我已阅读并同意微信读书用户协议、API 协议和官方 Skill 开源许可，授权本机查看我的数据。
          </label>
          <button type="button" className={styles.primary} disabled={!consent || busy}
            onClick={() => read(mondayOf(today))}>{retry ? "重试" : "查看本周"}</button>
        </>
      ) : (
        <>
          <div className={styles.row}>
            <small>{date} · 读听合计</small>
            <button type="button" aria-label="上一周" disabled={busy} onClick={() => read(monday - 604800)}><ChevronLeft size={16} /></button>
            <button type="button" disabled={busy} onClick={() => monday === mondayOf(today) ? setDate(today) : read(mondayOf(today))}>本周</button>
            <button type="button" aria-label="下一周" disabled={busy || monday >= mondayOf(today)} onClick={() => read(monday + 604800)}><ChevronRight size={16} /></button>
            <button type="button" aria-label="刷新所选周" disabled={busy} onClick={() => read(monday)}><RefreshCw size={14} /></button>
          </div>
          <strong className={styles.amount}>{duration(week.days[days.indexOf(date)])}</strong>
          <div className={styles.days}>
            {days.map((day, i) => {
              const value = week.days[i]
              const future = day > today
              return (
                <button type="button" key={day} disabled={future} onClick={() => setDate(day)}
                  aria-pressed={day === date} aria-label={day + " " + (future ? "尚未到来" : duration(value))}>
                  <span>{"一二三四五六日"[i]}</span>
                  <span className={styles.plot}>
                    {future ? "" : value == null ? "—" : value === 0 ? "0" :
                      <span style={{ height: Math.max(3, value / peak * 32) }} />}
                  </span>
                  {day.slice(-2)}
                </button>
              )
            })}
          </div>
          <div className={styles.totals}>
            <span>全周合计 {duration(week.total)}</span>
            <span>阅读 {duration(week.reading)}</span>
            <span>听书 {duration(week.listening)}</span>
          </div>
          <p>官方自然日按上海 00:00 切日，— 表示无数据。无法换算到学习日（{studyDate ? studyDate + "，" : ""}{formatStudyCutoffBadge(3)}）。</p>
          <div className={styles.books}>
            {!titles ? <button type="button" disabled={busy} onClick={() => load({ kind: "shelf" })}>从书架选书</button>
              : !titles.length ? <small>暂无可选书籍</small> :
              <>
                <select aria-label="最近阅读的书架条目，最多 30 本" value={index} disabled={busy}
                  onChange={e => {
                    setIndex(Number(e.target.value))
                    setProgress(undefined)
                    setNotes(undefined)
                    setRetry(undefined)
                    setMessage("")
                  }}>
                  {titles.map((title, i) => <option value={i} key={i}>{i + 1}. {title}</option>)}
                </select>
                <div className={styles.row}>
                  {progress ? <span>进度 {progress.percent == null ? "无数据" : progress.percent + "%"} · 累计 {duration(progress.seconds)}</span>
                    : <button type="button" disabled={busy} onClick={() => load({ kind: "progress", index })}>查看进度</button>}
                  <button type="button" disabled={busy} onClick={() => notes ? setNotes(undefined) : load({ kind: "notes", index })}>
                    {notes ? "收起并清除想法" : "回顾我的想法"}
                  </button>
                </div>
                {notes && <div className={styles.notes}>
                  <small>{notes.length ? "本人想法与点评节选 · 最多 3 条" : "暂无可展示的本人想法"}</small>
                  {notes.map((note, i) => <p key={i}>{note}</p>)}
                </div>}
              </>}
          </div>
        </>
      )}
      {(busy || message) && <div role="status">{busy ? "处理中…" : message}</div>}
      {week && retry && <button type="button" onClick={() => load(retry)}>重试</button>}
      {upgrade && <small>官方 Skill 有更新，请稍后核对版本。</small>}
    </section>
  )
}
