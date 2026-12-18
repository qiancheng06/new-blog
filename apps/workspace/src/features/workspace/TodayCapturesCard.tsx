"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { Plus, RefreshCw } from "lucide-react"
import {
  CAPTURES_CHANGED_EVENT,
  captureApiErrorMessage,
  captureSourceLabel,
  captureTypeLabel,
  createCaptureRequest,
  createQuickCapture,
  formatCaptureTimestamp,
  isCaptureOnLocalDate,
  listRecentCaptures,
  type CaptureRecord,
  type CaptureType,
  type QuickCaptureRequest,
} from "@/features/captures/capturesApi"

interface TodayCapturesCardProps {
  todayKey: string
  refreshTick: number
}

export function TodayCapturesCard({ todayKey, refreshTick }: TodayCapturesCardProps) {
  const [items, setItems] = useState<CaptureRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const [text, setText] = useState("")
  const [type, setType] = useState<CaptureType>("note")
  const [saving, setSaving] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const retryRef = useRef<QuickCaptureRequest | null>(null)

  const loadCaptures = useCallback(async () => {
    setLoading(true)
    try {
      const next = await listRecentCaptures(20)
      setItems(next)
      setUnavailable(false)
    } catch {
      setUnavailable(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCaptures()
  }, [loadCaptures, refreshTick, todayKey])

  useEffect(() => {
    const onCapturesChanged = () => {
      void loadCaptures()
    }
    window.addEventListener(CAPTURES_CHANGED_EVENT, onCapturesChanged)
    return () => window.removeEventListener(CAPTURES_CHANGED_EVENT, onCapturesChanged)
  }, [loadCaptures])

  const todayCount = useMemo(
    () => (todayKey ? items.filter((item) => isCaptureOnLocalDate(item, todayKey)).length : 0),
    [items, todayKey],
  )

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = text.trim()
    if (!trimmed || saving) return
    const request = createCaptureRequest(trimmed, type, retryRef.current)
    setSaving(true)
    setSubmitError("")
    try {
      await createQuickCapture(request)
      retryRef.current = null
      setText("")
    } catch (cause) {
      retryRef.current = request
      setSubmitError(captureApiErrorMessage(cause, "保存失败，请确认 Persona API 在线。"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <article className="today-card today-captures-card" aria-label="今日随手记">
      <header className="today-card-head">
        <div className="today-card-title">
          <h2>今日随手记</h2>
          <span className="today-count-pill">{items.length}</span>
          {todayCount > 0 ? <span className="today-card-sub">今日 {todayCount}</span> : null}
        </div>
        <button
          type="button"
          className="today-card-icon-btn"
          aria-label="刷新随手记"
          disabled={loading}
          onClick={() => void loadCaptures()}
        >
          <RefreshCw size={12} />
        </button>
      </header>

      <form className="today-capture-form" onSubmit={(event) => void handleSubmit(event)}>
        <select
          value={type}
          aria-label="随手记类型"
          disabled={saving}
          onChange={(event) => setType(event.target.value as CaptureType)}
        >
          <option value="note">随记</option>
          <option value="idea">灵感</option>
          <option value="journal">日记</option>
        </select>
        <input
          type="text"
          maxLength={2000}
          value={text}
          placeholder="快速记一笔…"
          aria-label="快速记一笔"
          disabled={saving}
          onChange={(event) => setText(event.target.value)}
        />
        <button
          type="submit"
          className="compact-button active"
          disabled={saving || !text.trim()}
          aria-label="保存随手记"
        >
          <Plus size={13} />
        </button>
      </form>

      {submitError ? <p className="today-card-inline-error" role="alert">{submitError}</p> : null}

      <div className="today-card-scroll today-capture-scroll">
        {items.length > 0 ? (
          <ul className="today-capture-list">
            {items.map((item) => (
              <li key={item.id} className="today-capture-item">
                <p title={item.text}>{item.text}</p>
                <div className="today-capture-meta">
                  <span className={`today-capture-source ${item.source}`}>
                    {captureSourceLabel(item.source)}
                  </span>
                  <span className="today-capture-type">{captureTypeLabel(item.type)}</span>
                  <time>{formatCaptureTimestamp(item.timestamp || item.createdAt, todayKey)}</time>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="today-empty">
            {loading
              ? "加载中…"
              : unavailable
                ? "API 未连接，暂无法读取随手记"
                : "暂无随手记"}
          </p>
        )}
      </div>
    </article>
  )
}
