"use client"

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"

export interface PaneResizeHandleProps {
  orientation: "vertical" | "horizontal"
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: "px" | "%"
  className?: string
  dataHandleId?: string
  onResizeStart?: (startClientPos: number) => void
  onResizeMove?: (clientPos: number, startClientPos: number) => void
  onResizeEnd?: (clientPos: number, startClientPos: number, committed: boolean) => void
  onDragStart?: (startClientPos: number) => void
  onDragMove?: (clientPos: number, startClientPos: number) => void
  onDragEnd?: (clientPos: number, startClientPos: number, committed: boolean) => void
  onStep: (delta: number) => void
  onReset: () => void
}

const BODY_RESIZING_CLASS = "workspace-pane-resizing"
const BODY_COL_CLASS = "workspace-pane-resizing-col"
const BODY_ROW_CLASS = "workspace-pane-resizing-row"

/**
 * Accessible, 60fps pointer-driven resize separator shared across workspace shell panes,
 * Today-center columns, and vertical card dividers.
 */
export function PaneResizeHandle({
  orientation,
  label,
  value,
  min,
  max,
  step = unitDefaultStep(orientation),
  unit = "px",
  className = "",
  dataHandleId,
  onResizeStart,
  onResizeMove,
  onResizeEnd,
  onDragStart,
  onDragMove,
  onDragEnd,
  onStep,
  onReset,
}: PaneResizeHandleProps) {
  const [dragging, setDragging] = useState(false)
  const cleanupRef = useRef<(() => void) | null>(null)
  const callbacksRef = useRef({
    onStart: onResizeStart ?? onDragStart,
    onMove: onResizeMove ?? onDragMove,
    onEnd: onResizeEnd ?? onDragEnd,
    onStep,
    onReset,
  })
  callbacksRef.current = {
    onStart: onResizeStart ?? onDragStart,
    onMove: onResizeMove ?? onDragMove,
    onEnd: onResizeEnd ?? onDragEnd,
    onStep,
    onReset,
  }

  useEffect(() => {
    return () => {
      cleanupRef.current?.()
    }
  }, [])

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()

    cleanupRef.current?.()

    const handleEl = event.currentTarget
    const pointerId = event.pointerId
    const isVertical = orientation === "vertical"
    const startPos = isVertical ? event.clientX : event.clientY
    let latestPos = startPos
    let hasMoved = false
    let rafId: number | null = null
    let finished = false

    try {
      handleEl.setPointerCapture?.(pointerId)
    } catch {
      /* Synthetic pointer events may not register an active pointer id; window fallback listeners cover them. */
    }

    document.body.classList.add(BODY_RESIZING_CLASS, isVertical ? BODY_COL_CLASS : BODY_ROW_CLASS)
    setDragging(true)
    callbacksRef.current.onStart?.(startPos)

    const flushMove = () => {
      rafId = null
      callbacksRef.current.onMove?.(latestPos, startPos)
    }

    const handleMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId && pointerId !== 0 && moveEvent.pointerId !== 0) return
      const nextPos = isVertical ? moveEvent.clientX : moveEvent.clientY
      if (!hasMoved && Math.abs(nextPos - startPos) < 1) return
      hasMoved = true
      latestPos = nextPos
      if (rafId === null) {
        rafId = window.requestAnimationFrame(flushMove)
      }
    }

    const finish = (endEvent?: PointerEvent) => {
      if (finished) return
      if (endEvent && endEvent.pointerId !== pointerId && pointerId !== 0 && endEvent.pointerId !== 0) return
      finished = true

      if (endEvent) {
        const endPos = isVertical ? endEvent.clientX : endEvent.clientY
        if (Math.abs(endPos - startPos) >= 1) {
          hasMoved = true
          latestPos = endPos
        }
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      const committed = Boolean(endEvent && hasMoved)
      if (committed) {
        callbacksRef.current.onMove?.(latestPos, startPos)
      }
      callbacksRef.current.onEnd?.(latestPos, startPos, committed)

      window.removeEventListener("pointermove", handleMove)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", finish)
      document.body.classList.remove(BODY_RESIZING_CLASS, BODY_COL_CLASS, BODY_ROW_CLASS)
      try {
        if (handleEl.hasPointerCapture?.(pointerId)) {
          handleEl.releasePointerCapture?.(pointerId)
        }
      } catch {
        /* Ignore release errors when pointer capture was not active. */
      }
      setDragging(false)
      cleanupRef.current = null
    }

    cleanupRef.current = () => finish()
    window.addEventListener("pointermove", handleMove, { passive: true })
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", finish)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Home") {
      event.preventDefault()
      callbacksRef.current.onReset()
      return
    }
    if (orientation === "vertical") {
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        callbacksRef.current.onStep(-step)
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        callbacksRef.current.onStep(step)
      }
      return
    }
    if (event.key === "ArrowUp") {
      event.preventDefault()
      callbacksRef.current.onStep(-step)
    } else if (event.key === "ArrowDown") {
      event.preventDefault()
      callbacksRef.current.onStep(step)
    }
  }

  const roundedValue = Math.round(value)

  return (
    <div
      className={`pane-resize-handle is-${orientation}${dragging ? " is-dragging" : ""}${className ? ` ${className}` : ""}`}
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={roundedValue}
      aria-valuetext={`${roundedValue}${unit}`}
      tabIndex={0}
      title={`${label}（拖拽调节，双击重置）`}
      data-resize-handle={dataHandleId}
      data-dragging={dragging ? "true" : "false"}
      onPointerDown={handlePointerDown}
      onDoubleClick={(event) => {
        event.preventDefault()
        callbacksRef.current.onReset()
      }}
      onKeyDown={handleKeyDown}
    >
      <span className="pane-resize-handle-line" aria-hidden="true" />
    </div>
  )
}

function unitDefaultStep(orientation: "vertical" | "horizontal"): number {
  return orientation === "vertical" ? 8 : 12
}
