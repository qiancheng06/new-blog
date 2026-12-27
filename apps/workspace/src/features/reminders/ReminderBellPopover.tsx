"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowUpRight,
  Bell,
  BellOff,
  Check,
  Clock3,
  ListTodo,
  MoonStar,
  RefreshCw,
  Settings2,
  Volume2,
  X,
} from "lucide-react"
import { STUDY_DATA_CHANGED_EVENT } from "@/features/study/studyApi"
import { useDesktopSession } from "@/features/workspace/DesktopPairingGate"
import { RUNTIME_WORK_CHANGED_EVENT } from "@/features/workspace/runtimeWorkApi"
import {
  listenDesktopReminderNotify,
  listenDesktopRemindersUpdated,
} from "@/shared/desktop/desktopBridge"
import {
  computeMuteUntilIso,
  createDegradedRemindersFeed,
  DEFAULT_REMINDERS_WINDOW_HOURS,
  fetchReminders,
  formatReminderClockTime,
  formatReminderRelativeTime,
  formatReminderSourceBadge,
  performReminderAction,
  REMINDERS_CHANGED_EVENT,
  sanitizeReminderTargetRoute,
  updateReminderPreferences,
  type ReminderItem,
  type RemindersFeed,
} from "./remindersApi"

const WEB_POLL_INTERVAL_MS = 60_000

export function ReminderBellPopover() {
  const router = useRouter()
  const { isDesktop } = useDesktopSession()

  const [open, setOpen] = useState(false)
  const [feed, setFeed] = useState<RemindersFeed>(() =>
    createDegradedRemindersFeed(DEFAULT_REMINDERS_WINDOW_HOURS, ""),
  )
  const [initialized, setInitialized] = useState(false)
  const [loading, setLoading] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [muting, setMuting] = useState(false)
  const [errorMessage, setErrorMessage] = useState("")
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties | null>(null)

  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const updatePopoverPosition = useCallback(() => {
    if (typeof window === "undefined" || !triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const margin = 12
    const width = Math.min(392, Math.max(280, viewportW - margin * 2))
    const left = Math.max(margin, Math.min(rect.right - width, viewportW - width - margin))
    const top = Math.max(margin, Math.min(rect.bottom + 6, viewportH - 180))
    const maxHeight = Math.max(220, Math.min(560, viewportH - top - margin))
    setPopoverStyle({
      position: "fixed",
      top: `${Math.round(top)}px`,
      left: `${Math.round(left)}px`,
      width: `${Math.round(width)}px`,
      maxHeight: `${Math.round(maxHeight)}px`,
    })
  }, [])

  const closePopover = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }, [])

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const next = await fetchReminders(DEFAULT_REMINDERS_WINDOW_HOURS)
      setFeed(next)
      setErrorMessage("")
    } catch {
      setErrorMessage("提醒刷新失败，请稍后重试")
    } finally {
      setInitialized(true)
      if (!silent) setLoading(false)
    }
  }, [])

  // Initial load + cross-component sync events + Web 60s visibility-aware polling
  useEffect(() => {
    void refresh(true)

    const onLocalSync = () => {
      void refresh(true)
    }
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh(true)
      }
    }

    window.addEventListener(REMINDERS_CHANGED_EVENT, onLocalSync)
    window.addEventListener(RUNTIME_WORK_CHANGED_EVENT, onLocalSync)
    window.addEventListener(STUDY_DATA_CHANGED_EVENT, onLocalSync)
    document.addEventListener("visibilitychange", onVisibility)

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh(true)
      }
    }, WEB_POLL_INTERVAL_MS)

    return () => {
      window.removeEventListener(REMINDERS_CHANGED_EVENT, onLocalSync)
      window.removeEventListener(RUNTIME_WORK_CHANGED_EVENT, onLocalSync)
      window.removeEventListener(STUDY_DATA_CHANGED_EVENT, onLocalSync)
      document.removeEventListener("visibilitychange", onVisibility)
      window.clearInterval(timer)
    }
  }, [refresh])

  // Desktop Rust IPC real-time event sync (never spawns duplicate browser Notification!)
  useEffect(() => {
    let active = true
    let unlistenUpdated: (() => void) | null = null
    let unlistenNotify: (() => void) | null = null

    void listenDesktopRemindersUpdated((payload) => {
      if (!active) return
      if (typeof payload.unreadCount === "number" || typeof payload.muted === "boolean") {
        setFeed((current) => ({
          ...current,
          unreadCount: typeof payload.unreadCount === "number" ? payload.unreadCount : current.unreadCount,
          muted: typeof payload.muted === "boolean" ? payload.muted : current.muted,
          mutedUntil: payload.mutedUntil !== undefined ? payload.mutedUntil : current.mutedUntil,
        }))
      }
      void refresh(true)
    }).then((fn) => {
      if (!active) fn()
      else unlistenUpdated = fn
    })

    void listenDesktopReminderNotify((payload) => {
      if (!active) return
      void refresh(true)
      if ((payload.clicked || payload.navigate) && payload.targetRoute) {
        const safeRoute = sanitizeReminderTargetRoute(payload.targetRoute, payload.source)
        closePopover(false)
        router.push(safeRoute)
      }
    }).then((fn) => {
      if (!active) fn()
      else unlistenNotify = fn
    })

    return () => {
      active = false
      if (unlistenUpdated) unlistenUpdated()
      if (unlistenNotify) unlistenNotify()
    }
  }, [isDesktop, refresh, router, closePopover])

  // Position popover & refresh when opening + handle Escape / outside click
  useLayoutEffect(() => {
    if (!open) return
    updatePopoverPosition()
  }, [open, updatePopoverPosition])

  useEffect(() => {
    if (!open) return
    void refresh(false)

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        closePopover(true)
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      const insideTrigger = Boolean(containerRef.current?.contains(target))
      const insidePopover = Boolean(popoverRef.current?.contains(target))
      if (!insideTrigger && !insidePopover) {
        closePopover(false)
      }
    }
    const onResize = () => updatePopoverPosition()

    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("pointerdown", onPointerDown)
    window.addEventListener("resize", onResize, { passive: true })
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("resize", onResize)
    }
  }, [open, closePopover, refresh, updatePopoverPosition])

  async function handleReminderAction(
    item: ReminderItem,
    action: "dismiss" | "snooze",
  ) {
    if (busyKey) return
    setBusyKey(item.key)
    setErrorMessage("")

    // Optimistic removal from current list & unread count
    const previous = feed
    setFeed((current) => {
      const nextDue = current.due.filter((row) => row.key !== item.key)
      const nextUpcoming = current.upcoming.filter((row) => row.key !== item.key)
      const removedFromDue = nextDue.length < current.due.length
      return {
        ...current,
        due: nextDue,
        upcoming: nextUpcoming,
        unreadCount: removedFromDue ? Math.max(0, current.unreadCount - 1) : current.unreadCount,
      }
    })

    try {
      const updated = await performReminderAction(
        item.key,
        action === "snooze"
          ? { action: "snooze", snoozeMinutes: 15 }
          : { action: "dismiss" },
      )
      if (updated) {
        setFeed(updated)
      } else {
        await refresh(true)
      }
    } catch {
      setFeed(previous)
      setErrorMessage(action === "snooze" ? "延后提醒失败，请稍后重试" : "标记已读失败，请稍后重试")
    } finally {
      setBusyKey(null)
    }
  }

  async function handleMuteToggle(mode: "1h" | "tonight" | "cancel") {
    if (muting || feed.degraded) return
    setMuting(true)
    setErrorMessage("")
    const nextMutedUntil = mode === "cancel" ? null : computeMuteUntilIso(mode)
    try {
      const updatedPrefs = await updateReminderPreferences({ mutedUntil: nextMutedUntil })
      if (!updatedPrefs) {
        setErrorMessage("当前服务端暂不支持免打扰设置")
        return
      }
      await refresh(true)
    } catch {
      setErrorMessage("更新免打扰状态失败，请稍后重试")
    } finally {
      setMuting(false)
    }
  }

  function handleNavigate(route: string, source?: string) {
    const safeRoute = sanitizeReminderTargetRoute(route, source)
    closePopover(false)
    router.push(safeRoute)
  }

  const unreadCount = feed.degraded ? 0 : feed.unreadCount
  const isMuted = !feed.degraded && feed.muted
  const isDisabled = !feed.degraded && !feed.preferences.enabled
  const mutedUntilClock = isMuted && feed.mutedUntil ? formatReminderClockTime(feed.mutedUntil) : ""
  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount)

  const statusText = feed.degraded
    ? "兼容模式"
    : isDisabled
      ? "提醒已关闭"
      : isMuted
        ? mutedUntilClock
          ? `免打扰至 ${mutedUntilClock}`
          : "免打扰中"
        : unreadCount > 0
          ? `${unreadCount} 条待处理`
          : "已开启"

  const bellTitle = isMuted
    ? `智能提醒（${statusText}）`
    : unreadCount > 0
      ? `智能提醒（${unreadCount} 条待处理）`
      : "智能提醒中心"

  return (
    <div ref={containerRef} className="reminder-bell-wrap" data-no-drag="true">
      <button
        ref={triggerRef}
        type="button"
        className={`icon-button notification-button reminder-bell-trigger${open ? " active" : ""}${
          isMuted ? " is-muted" : ""
        }${unreadCount > 0 ? " has-unread" : ""}`}
        data-reminder-bell="true"
        data-reminder-muted={isMuted ? "true" : "false"}
        data-reminder-unread={unreadCount}
        title={bellTitle}
        aria-label={bellTitle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="reminder-center-popover"
        onClick={() => setOpen((current) => !current)}
      >
        {isMuted ? <BellOff size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
        {initialized && unreadCount > 0 ? (
          <span className="reminder-bell-badge tabular-nums" aria-hidden="true">
            {badgeText}
          </span>
        ) : null}
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              id="reminder-center-popover"
              className="reminder-popover"
              role="dialog"
              aria-label="智能提醒中心"
              data-reminder-popover="true"
              style={popoverStyle ?? undefined}
            >
          <header className="reminder-popover-head">
            <div className="reminder-popover-title">
              <strong>智能提醒</strong>
              <span
                className={`reminder-status-pill${
                  isMuted ? " is-muted" : isDisabled || feed.degraded ? " is-off" : unreadCount > 0 ? " is-alert" : " is-ok"
                }`}
              >
                {statusText}
              </span>
            </div>
            <div className="reminder-popover-head-actions">
              <button
                type="button"
                className="reminder-icon-btn"
                title="刷新提醒"
                aria-label="刷新提醒"
                disabled={loading}
                onClick={() => void refresh(false)}
              >
                <RefreshCw size={12.5} className={loading ? "spinning" : undefined} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="reminder-icon-btn"
                title="关闭提醒中心"
                aria-label="关闭提醒中心"
                onClick={() => closePopover(true)}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="reminder-popover-toolbar">
            {!feed.degraded ? (
              <div className="reminder-dnd-controls" role="group" aria-label="免打扰快捷控制">
                {isMuted ? (
                  <button
                    type="button"
                    className="reminder-chip-btn is-active"
                    disabled={muting}
                    data-reminder-dnd="cancel"
                    onClick={() => void handleMuteToggle("cancel")}
                  >
                    <Volume2 size={11.5} aria-hidden="true" />
                    <span>取消免打扰</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="reminder-chip-btn"
                      disabled={muting}
                      data-reminder-dnd="1h"
                      onClick={() => void handleMuteToggle("1h")}
                    >
                      <BellOff size={11.5} aria-hidden="true" />
                      <span>免打扰 1 小时</span>
                    </button>
                    <button
                      type="button"
                      className="reminder-chip-btn"
                      disabled={muting}
                      data-reminder-dnd="tonight"
                      onClick={() => void handleMuteToggle("tonight")}
                    >
                      <MoonStar size={11.5} aria-hidden="true" />
                      <span>今晚免打扰</span>
                    </button>
                  </>
                )}
              </div>
            ) : (
              <span className="reminder-toolbar-hint">旧版服务兼容模式</span>
            )}

            <div className="reminder-quick-links">
              <Link
                href="/system?tab=settings"
                className="reminder-text-link"
                onClick={() => closePopover(false)}
              >
                <Settings2 size={11.5} aria-hidden="true" />
                <span>提醒偏好</span>
              </Link>
              <Link
                href="/plan?tab=actions"
                className="reminder-text-link"
                onClick={() => closePopover(false)}
              >
                <ListTodo size={11.5} aria-hidden="true" />
                <span>待办行动</span>
              </Link>
            </div>
          </div>

          {errorMessage ? (
            <p className="reminder-popover-error" role="alert">
              {errorMessage}
            </p>
          ) : null}

          <div className="reminder-popover-body">
            {feed.degraded ? (
              <div className="reminder-empty-state" data-reminder-empty="degraded">
                <Bell size={16} aria-hidden="true" />
                <p>当前服务端暂未启用智能提醒中心，仍可直接查看待办行动或调整系统设置。</p>
                <div className="reminder-empty-actions">
                  <Link href="/plan?tab=actions" className="reminder-chip-btn" onClick={() => closePopover(false)}>
                    前往待办行动
                  </Link>
                  <Link href="/system?tab=settings" className="reminder-chip-btn" onClick={() => closePopover(false)}>
                    前往提醒偏好
                  </Link>
                </div>
              </div>
            ) : feed.due.length === 0 && feed.upcoming.length === 0 ? (
              <div className="reminder-empty-state" data-reminder-empty="clean">
                <Bell size={16} aria-hidden="true" />
                <p>{isDisabled ? "智能提醒总开关已关闭，可在提醒偏好中重新开启。" : "未来 48 小时暂无待处理提醒"}</p>
              </div>
            ) : (
              <>
                <section className="reminder-group" data-reminder-group="due" aria-label="待处理提醒">
                  <div className="reminder-group-head">
                    <span>待处理提醒</span>
                    <small className="tabular-nums">{feed.due.length}</small>
                  </div>
                  {feed.due.length === 0 ? (
                    <p className="reminder-group-empty">暂无已到期提醒</p>
                  ) : (
                    <div className="reminder-list">
                      {feed.due.map((item) => (
                        <ReminderRow
                          key={item.key}
                          item={item}
                          nowIso={feed.now}
                          variant="due"
                          busy={busyKey === item.key}
                          onDismiss={() => void handleReminderAction(item, "dismiss")}
                          onSnooze={() => void handleReminderAction(item, "snooze")}
                          onNavigate={() => handleNavigate(item.targetRoute, item.source)}
                        />
                      ))}
                    </div>
                  )}
                </section>

                <section className="reminder-group" data-reminder-group="upcoming" aria-label="即将到来">
                  <div className="reminder-group-head">
                    <span>即将到来</span>
                    <small className="tabular-nums">{feed.upcoming.length}</small>
                  </div>
                  {feed.upcoming.length === 0 ? (
                    <p className="reminder-group-empty">未来 48 小时暂无预告提醒</p>
                  ) : (
                    <div className="reminder-list">
                      {feed.upcoming.map((item) => (
                        <ReminderRow
                          key={item.key}
                          item={item}
                          nowIso={feed.now}
                          variant="upcoming"
                          busy={busyKey === item.key}
                          onDismiss={() => void handleReminderAction(item, "dismiss")}
                          onSnooze={() => void handleReminderAction(item, "snooze")}
                          onNavigate={() => handleNavigate(item.targetRoute, item.source)}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        </div>,
            document.body,
          )
        : null}
    </div>
  )
}

function ReminderRow({
  item,
  nowIso,
  variant,
  busy,
  onDismiss,
  onSnooze,
  onNavigate,
}: {
  item: ReminderItem
  nowIso: string
  variant: "due" | "upcoming"
  busy: boolean
  onDismiss: () => void
  onSnooze: () => void
  onNavigate: () => void
}) {
  const badge = formatReminderSourceBadge(item.source)
  const relTime = formatReminderRelativeTime(item.triggerAt || item.dueAt, nowIso)
  const clockTime = formatReminderClockTime(item.triggerAt || item.dueAt)

  return (
    <article
      className={`reminder-item is-${variant}${item.priority === "high" ? " is-high" : ""}`}
      data-reminder-key={item.key}
      data-reminder-source={item.source}
    >
      <div className="reminder-item-top">
        <span className={`reminder-source-badge tone-${badge.tone}`}>{badge.label}</span>
        <strong className="reminder-item-title">{item.title}</strong>
        {relTime ? (
          <time className="reminder-item-time tabular-nums" title={clockTime || undefined}>
            {relTime}
          </time>
        ) : null}
      </div>

      {item.summary ? <p className="reminder-item-summary">{item.summary}</p> : null}

      <div className="reminder-item-actions">
        <button
          type="button"
          className="reminder-action-btn"
          disabled={busy}
          data-reminder-action="dismiss"
          onClick={onDismiss}
        >
          <Check size={11} aria-hidden="true" />
          <span>标已读</span>
        </button>
        <button
          type="button"
          className="reminder-action-btn"
          disabled={busy}
          data-reminder-action="snooze"
          onClick={onSnooze}
        >
          <Clock3 size={11} aria-hidden="true" />
          <span>稍后 15m</span>
        </button>
        <button
          type="button"
          className="reminder-action-btn is-link"
          disabled={busy}
          data-reminder-action="navigate"
          onClick={onNavigate}
        >
          <span>直达</span>
          <ArrowUpRight size={11} aria-hidden="true" />
        </button>
      </div>
    </article>
  )
}
