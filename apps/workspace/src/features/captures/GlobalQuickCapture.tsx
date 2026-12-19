"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { Check, PenLine, Send, X } from "lucide-react"
import {
  captureApiErrorMessage,
  createCaptureRequest,
  createQuickCapture,
  MAX_CAPTURE_TEXT_LENGTH,
  shouldTriggerQuickCaptureShortcut,
  type CaptureType,
  type QuickCaptureRequest,
} from "./capturesApi"

const CAPTURE_TYPES: Array<{ value: CaptureType; label: string }> = [
  { value: "note", label: "随记" },
  { value: "idea", label: "灵感" },
  { value: "journal", label: "日记" },
]

export function GlobalQuickCapture() {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<CaptureType>("note")
  const [text, setText] = useState("")
  const [saving, setSaving] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const [savedNotice, setSavedNotice] = useState(false)

  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const retryRef = useRef<QuickCaptureRequest | null>(null)
  const savedTimerRef = useRef<number | null>(null)

  const closePopover = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }, [])

  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if (shouldTriggerQuickCaptureShortcut(event)) {
        event.preventDefault()
        setOpen(true)
        setSubmitError("")
      }
    }
    window.addEventListener("keydown", onGlobalKeyDown)
    return () => {
      window.removeEventListener("keydown", onGlobalKeyDown)
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const focusFrame = window.requestAnimationFrame(() => textareaRef.current?.focus())

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        closePopover(true)
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        closePopover(false)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("pointerdown", onPointerDown)
    return () => {
      window.cancelAnimationFrame(focusFrame)
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("pointerdown", onPointerDown)
    }
  }, [open, closePopover])

  async function submitCapture() {
    const trimmed = text.trim()
    if (!trimmed || saving) return

    const request = createCaptureRequest(trimmed, type, retryRef.current)
    setSaving(true)
    setSubmitError("")
    try {
      await createQuickCapture(request)
      retryRef.current = null
      setText("")
      setSavedNotice(true)
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current)
      savedTimerRef.current = window.setTimeout(() => setSavedNotice(false), 2200)
      closePopover(false)
    } catch (cause) {
      retryRef.current = request
      setSubmitError(captureApiErrorMessage(cause, "保存失败，重试将复用同一请求键。"))
    } finally {
      setSaving(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitCapture()
  }

  return (
    <div ref={containerRef} className="global-capture" data-no-drag="true">
      <button
        ref={triggerRef}
        type="button"
        className={`global-capture-trigger${open ? " active" : ""}${savedNotice ? " saved" : ""}`}
        aria-label="全局随手记（Alt+N）"
        aria-expanded={open}
        aria-controls="global-quick-capture-popover"
        aria-haspopup="dialog"
        title="随手记（Alt+N）"
        onClick={() => {
          setOpen((current) => !current)
          setSubmitError("")
        }}
      >
        {savedNotice ? <Check size={13} aria-hidden="true" /> : <PenLine size={13} aria-hidden="true" />}
        <span>{savedNotice ? "已保存" : "随手记"}</span>
        <kbd>Alt N</kbd>
      </button>

      {open ? (
        <div
          id="global-quick-capture-popover"
          className="global-capture-popover"
          role="dialog"
          aria-label="快速随手记"
        >
          <header className="global-capture-head">
            <div className="global-capture-types" role="radiogroup" aria-label="随手记类型">
              {CAPTURE_TYPES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={type === option.value}
                  className={type === option.value ? "active" : ""}
                  disabled={saving}
                  onClick={() => setType(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="global-capture-close"
              aria-label="关闭随手记"
              onClick={() => closePopover(true)}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </header>

          <form className="global-capture-form" onSubmit={handleSubmit}>
            <textarea
              ref={textareaRef}
              rows={3}
              maxLength={MAX_CAPTURE_TEXT_LENGTH}
              value={text}
              placeholder="记下一条随记、想法或日常…"
              aria-label="随手记内容"
              disabled={saving}
              onChange={(event) => {
                setText(event.target.value)
                if (submitError) setSubmitError("")
              }}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  void submitCapture()
                }
              }}
            />

            {submitError ? (
              <p className="global-capture-error" role="alert">{submitError}</p>
            ) : null}

            <footer className="global-capture-foot">
              <span className="global-capture-hint">Ctrl+Enter 保存 · 后台分析</span>
              <button
                type="submit"
                className="compact-button active"
                disabled={saving || !text.trim()}
              >
                <Send size={12} aria-hidden="true" />
                <span>{saving ? "保存中…" : "保存"}</span>
              </button>
            </footer>
          </form>
        </div>
      ) : null}
    </div>
  )
}
