"use client"

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"

/** Minimum pointer displacement (in CSS pixels) required to enter reorder drag mode. */
export const POINTER_REORDER_THRESHOLD_PX = 4

/** Body class applied while an active pointer reorder drag is in progress. */
export const POINTER_REORDER_BODY_CLASS = "workspace-pointer-reordering"

export interface RectLike {
  top: number
  bottom: number
  left: number
  right: number
  width: number
  height: number
}

export type PointerDropEdge = "before" | "after"

export interface PointerReorderTargetRect<TContainer extends string = string> {
  id: string
  containerId: TContainer
  rect: RectLike
  disabled?: boolean
}

export interface PointerContainerRect<TContainer extends string = string> {
  containerId: TContainer
  rect: RectLike
}

export interface PointerDropTarget<TContainer extends string = string> {
  containerId: TContainer
  targetId: string | null
  edge: PointerDropEdge | "empty"
  /** Target insertion index in the destination container list (with source removed). */
  insertIndex: number
}

export interface VerticalHitTestInput<TContainer extends string = string> {
  clientX: number
  clientY: number
  sourceId: string
  items: readonly PointerReorderTargetRect<TContainer>[]
  containers?: readonly PointerContainerRect<TContainer>[]
  /** Optional predicate to disallow dropping on specific target items (e.g. cross-pin-zone). */
  canDropOnItem?: (targetId: string, containerId: TContainer) => boolean
  /** When true, resolve destination container by X axis first (for multi-column boards). */
  matchContainerAxis?: boolean
}

export interface SectionSwapHitTestInput<TId extends string = string> {
  clientY: number
  sourceId: TId
  sections: ReadonlyArray<{ id: TId; rect: RectLike }>
}

export interface SectionSwapDropTarget<TId extends string = string> {
  targetId: TId
  edge: PointerDropEdge
}

/**
 * Pure threshold check: movements strictly below `thresholdPx` (default 4px) are treated
 * as normal clicks and never enter drag mode.
 */
export function hasExceededPointerThreshold(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx: number = POINTER_REORDER_THRESHOLD_PX,
): boolean {
  if (!Number.isFinite(startX) || !Number.isFinite(startY) || !Number.isFinite(currentX) || !Number.isFinite(currentY)) {
    return false
  }
  const dx = currentX - startX
  const dy = currentY - startY
  return Math.hypot(dx, dy) >= Math.max(0, thresholdPx)
}

/**
 * Resolves the active container for a pointer coordinate.
 * Picks the container containing `clientX` first, then falls back to horizontally nearest container.
 */
export function resolvePointerContainer<TContainer extends string>(
  clientX: number,
  clientY: number,
  containers: readonly PointerContainerRect<TContainer>[],
): TContainer | null {
  if (containers.length === 0) return null
  if (containers.length === 1) return containers[0]!.containerId

  // 1. Prefer container whose horizontal span directly contains clientX
  const xMatches = containers.filter((c) => clientX >= c.rect.left && clientX <= c.rect.right)
  if (xMatches.length === 1) return xMatches[0]!.containerId
  if (xMatches.length > 1) {
    let best = xMatches[0]!
    let bestDist = verticalDistanceToRect(clientY, best.rect)
    for (let i = 1; i < xMatches.length; i += 1) {
      const candidate = xMatches[i]!
      const dist = verticalDistanceToRect(clientY, candidate.rect)
      if (dist < bestDist) {
        best = candidate
        bestDist = dist
      }
    }
    return best.containerId
  }

  // 2. Otherwise pick horizontally nearest container (handles gutters / dragging past edge)
  let best = containers[0]!
  let bestDist = horizontalDistanceToRect(clientX, best.rect)
  for (let i = 1; i < containers.length; i += 1) {
    const candidate = containers[i]!
    const dist = horizontalDistanceToRect(clientX, candidate.rect)
    if (dist < bestDist) {
      best = candidate
      bestDist = dist
    }
  }
  return best.containerId
}

/**
 * Computes the exact drop target (`containerId`, `targetId`, `edge`, `insertIndex`) for
 * vertical single-list or multi-column pointer reordering using live bounding rects.
 * Returns `null` when dropping would result in a no-op (source's own current slot) or
 * when no valid container/target exists.
 */
export function computeVerticalDropTarget<TContainer extends string = string>(
  input: VerticalHitTestInput<TContainer>,
): PointerDropTarget<TContainer> | null {
  const { clientX, clientY, sourceId, items, containers, canDropOnItem, matchContainerAxis = false } = input
  if (!sourceId) return null

  let activeContainerId: TContainer | null = null
  if (containers && containers.length > 0) {
    activeContainerId = matchContainerAxis
      ? resolvePointerContainer(clientX, clientY, containers)
      : containers[0]!.containerId
  } else if (items.length > 0) {
    activeContainerId = items[0]!.containerId
  }
  if (activeContainerId === null) return null

  const allContainerItems = items
    .filter((item) => item.containerId === activeContainerId && !item.disabled)
    .sort((a, b) => a.rect.top - b.rect.top)

  const eligibleItems = canDropOnItem
    ? allContainerItems.filter((item) => item.id === sourceId || canDropOnItem(item.id, activeContainerId!))
    : allContainerItems

  const sourceOriginalIndex = eligibleItems.findIndex((item) => item.id === sourceId)
  const otherItems = eligibleItems.filter((item) => item.id !== sourceId)

  if (otherItems.length === 0) {
    // Empty destination column (different from source's column) -> allow empty drop
    if (sourceOriginalIndex < 0) {
      return {
        containerId: activeContainerId,
        targetId: null,
        edge: "empty",
        insertIndex: 0,
      }
    }
    return null
  }

  let insertIndex = otherItems.length
  let targetId: string = otherItems[otherItems.length - 1]!.id
  let edge: PointerDropEdge = "after"

  for (let i = 0; i < otherItems.length; i += 1) {
    const item = otherItems[i]!
    const midY = (item.rect.top + item.rect.bottom) / 2
    if (clientY < midY) {
      insertIndex = i
      if (i > 0) {
        const prev = otherItems[i - 1]!
        // Show line on the bottom edge of previous item if pointer is still inside previous item's bottom half
        if (clientY <= prev.rect.bottom) {
          targetId = prev.id
          edge = "after"
        } else {
          targetId = item.id
          edge = "before"
        }
      } else {
        targetId = item.id
        edge = "before"
      }
      break
    }
  }

  // Suppress no-op drop right back into the source's own original index in the same container
  if (sourceOriginalIndex >= 0 && insertIndex === sourceOriginalIndex) {
    return null
  }

  return {
    containerId: activeContainerId,
    targetId,
    edge,
    insertIndex,
  }
}

/**
 * Specialized hit-tester for swapping two vertical sidebar sections (e.g. Sessions ↔ Projects).
 * Crossing into the other section's vertical span immediately selects it as swap target so
 * dragging onto the other section's header feels responsive even for tall sections.
 */
export function computeSectionSwapTarget<TId extends string>(
  input: SectionSwapHitTestInput<TId>,
): SectionSwapDropTarget<TId> | null {
  const ordered = [...input.sections].sort((a, b) => a.rect.top - b.rect.top)
  if (ordered.length < 2) return null
  const sourceIdx = ordered.findIndex((sec) => sec.id === input.sourceId)
  if (sourceIdx < 0) return null
  const otherIdx = sourceIdx === 0 ? 1 : 0
  const other = ordered[otherIdx]!
  if (sourceIdx === 0) {
    // Dragging top section downward onto or below bottom section
    if (input.clientY >= other.rect.top) {
      return { targetId: other.id, edge: "after" }
    }
    return null
  }
  // Dragging bottom section upward onto or above top section
  if (input.clientY <= other.rect.bottom) {
    return { targetId: other.id, edge: "before" }
  }
  return null
}

/**
 * Pure reorder helper for zone-isolated lists (pinned zone vs normal zone in sidebar).
 * Inserts `sourceId` strictly before or after `targetId` within the same pin zone.
 * Returns `null` when crossing zones, invalid, or resulting order is unchanged.
 */
export function reorderIdsByDropEdge(
  visibleIds: readonly string[],
  pinnedIds: readonly string[],
  sourceId: string,
  targetId: string,
  edge: PointerDropEdge,
): string[] | null {
  if (!sourceId || !targetId || sourceId === targetId) return null
  const pinnedSet = new Set(pinnedIds)
  if (pinnedSet.has(sourceId) !== pinnedSet.has(targetId)) return null
  if (!visibleIds.includes(sourceId) || !visibleIds.includes(targetId)) return null

  const withoutSource = visibleIds.filter((id) => id !== sourceId)
  const targetIndex = withoutSource.indexOf(targetId)
  if (targetIndex < 0) return null

  const insertAt = edge === "before" ? targetIndex : targetIndex + 1
  const next = [...withoutSource]
  next.splice(insertAt, 0, sourceId)

  if (next.length === visibleIds.length && next.every((id, idx) => id === visibleIds[idx])) {
    return null
  }
  return next
}

/** Detects whether a pointer coordinate currently hovers an item belonging to a different pin zone. */
export function isHoveringDisallowedItem<TContainer extends string>(
  clientY: number,
  sourceId: string,
  items: readonly PointerReorderTargetRect<TContainer>[],
  canDropOnItem: (targetId: string, containerId: TContainer) => boolean,
): boolean {
  for (const item of items) {
    if (item.id === sourceId || item.disabled) continue
    if (clientY >= item.rect.top && clientY <= item.rect.bottom) {
      return !canDropOnItem(item.id, item.containerId)
    }
  }
  return false
}

function horizontalDistanceToRect(x: number, rect: RectLike): number {
  if (x < rect.left) return rect.left - x
  if (x > rect.right) return x - rect.right
  return 0
}

function verticalDistanceToRect(y: number, rect: RectLike): number {
  if (y < rect.top) return rect.top - y
  if (y > rect.bottom) return y - rect.bottom
  return 0
}

export interface ActivePointerDrag<TPayload, TDropTarget> {
  payload: TPayload
  clientX: number
  clientY: number
  target: TDropTarget | null
  blockedHint: string | null
}

export interface UsePointerReorderOptions<TPayload, TDropTarget> {
  /** Minimum movement in CSS pixels before entering drag state (defaults to 4px). */
  thresholdPx?: number
  /** Computes live drop target (and optional blocked hint) from current pointer coordinates. */
  resolveTarget: (
    clientX: number,
    clientY: number,
    payload: TPayload,
  ) => { target: TDropTarget | null; blockedHint?: string | null }
  /** Invoked on pointerup when drag was active and a valid target was resolved. */
  onCommit: (payload: TPayload, target: TDropTarget) => void
  /** Optional callback when drag is cancelled via Esc, pointercancel, or blur. */
  onCancel?: (payload: TPayload) => void
}

export interface UsePointerReorderReturn<TPayload, TDropTarget> {
  activeDrag: ActivePointerDrag<TPayload, TDropTarget> | null
  beginDrag: (event: ReactPointerEvent<HTMLElement>, payload: TPayload) => void
  cancelDrag: () => void
}

/**
 * Reusable pure Pointer Events reorder hook (zero HTML5 Drag-and-Drop):
 * - Primary button only (`e.button === 0`)
 * - 4px displacement threshold so clicks/toggles never misfire
 * - Global window `pointermove` / `pointerup` / `pointercancel` / `keydown(Escape)` / `blur`
 * - Suppresses stray click after a real drag ends
 * - Locks body selection & grabbing cursor via `workspace-pointer-reordering`
 */
export function usePointerReorder<TPayload, TDropTarget>(
  options: UsePointerReorderOptions<TPayload, TDropTarget>,
): UsePointerReorderReturn<TPayload, TDropTarget> {
  const { thresholdPx = POINTER_REORDER_THRESHOLD_PX, resolveTarget, onCommit, onCancel } = options
  const [activeDrag, setActiveDrag] = useState<ActivePointerDrag<TPayload, TDropTarget> | null>(null)

  const callbacksRef = useRef({ resolveTarget, onCommit, onCancel })
  callbacksRef.current = { resolveTarget, onCommit, onCancel }

  const cleanupRef = useRef<(() => void) | null>(null)

  const cancelDrag = useCallback(() => {
    cleanupRef.current?.()
  }, [])

  useEffect(() => {
    return () => {
      cleanupRef.current?.()
    }
  }, [])

  const beginDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, payload: TPayload) => {
      if (event.button !== 0) return
      // Prevent accidental native text selection or anchor dragging on dedicated grips
      event.preventDefault()
      event.stopPropagation()

      cleanupRef.current?.()

      const pointerId = event.pointerId
      const startX = event.clientX
      const startY = event.clientY
      let latestX = startX
      let latestY = startY
      let activated = false
      let finished = false
      let rafId: number | null = null

      const installClickSuppressor = () => {
        let timerId: number | null = null
        const suppress = (clickEvent: MouseEvent) => {
          clickEvent.preventDefault()
          clickEvent.stopPropagation()
          if (timerId !== null) window.clearTimeout(timerId)
        }
        window.addEventListener("click", suppress, { capture: true, once: true })
        timerId = window.setTimeout(() => {
          window.removeEventListener("click", suppress, { capture: true })
        }, 120)
      }

      const syncPreview = () => {
        rafId = null
        if (finished || !activated) return
        const resolved = callbacksRef.current.resolveTarget(latestX, latestY, payload)
        setActiveDrag({
          payload,
          clientX: latestX,
          clientY: latestY,
          target: resolved.target,
          blockedHint: resolved.blockedHint ?? null,
        })
      }

      const detach = (shouldSuppressClick: boolean) => {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId)
          rafId = null
        }
        window.removeEventListener("pointermove", handleMove)
        window.removeEventListener("pointerup", handleUp)
        window.removeEventListener("pointercancel", handleCancel)
        window.removeEventListener("keydown", handleKeyDown, { capture: true })
        window.removeEventListener("blur", handleBlur)
        document.body.classList.remove(POINTER_REORDER_BODY_CLASS)
        if (shouldSuppressClick) {
          installClickSuppressor()
        }
        setActiveDrag(null)
        cleanupRef.current = null
      }

      const handleMove = (moveEvent: PointerEvent) => {
        if (finished) return
        if (moveEvent.pointerId !== pointerId && pointerId !== 0 && moveEvent.pointerId !== 0) return

        latestX = moveEvent.clientX
        latestY = moveEvent.clientY

        if (!activated) {
          if (!hasExceededPointerThreshold(startX, startY, latestX, latestY, thresholdPx)) {
            return
          }
          activated = true
          document.body.classList.add(POINTER_REORDER_BODY_CLASS)
          try {
            window.getSelection()?.removeAllRanges()
          } catch {
            /* Ignore selection clearing errors in restricted environments. */
          }
          syncPreview()
          return
        }

        if (rafId === null) {
          rafId = window.requestAnimationFrame(syncPreview)
        }
      }

      const handleUp = (upEvent: PointerEvent) => {
        if (finished) return
        if (upEvent.pointerId !== pointerId && pointerId !== 0 && upEvent.pointerId !== 0) return
        finished = true

        const wasActivated = activated
        const endX = upEvent.clientX
        const endY = upEvent.clientY

        let finalTarget: TDropTarget | null = null
        if (wasActivated) {
          finalTarget = callbacksRef.current.resolveTarget(endX, endY, payload).target
        }

        detach(wasActivated)

        if (wasActivated && finalTarget !== null) {
          callbacksRef.current.onCommit(payload, finalTarget)
        }
      }

      const handleCancel = (cancelEvent?: PointerEvent) => {
        if (finished) return
        if (cancelEvent && cancelEvent.pointerId !== pointerId && pointerId !== 0 && cancelEvent.pointerId !== 0) {
          return
        }
        finished = true
        const wasActivated = activated
        detach(wasActivated)
        if (wasActivated) {
          callbacksRef.current.onCancel?.(payload)
        }
      }

      const handleKeyDown = (keyEvent: KeyboardEvent) => {
        if (finished) return
        if (keyEvent.key === "Escape") {
          keyEvent.preventDefault()
          keyEvent.stopPropagation()
          finished = true
          const wasActivated = activated
          detach(wasActivated)
          if (wasActivated) {
            callbacksRef.current.onCancel?.(payload)
          }
        }
      }

      const handleBlur = () => {
        if (finished) return
        finished = true
        const wasActivated = activated
        detach(false)
        if (wasActivated) {
          callbacksRef.current.onCancel?.(payload)
        }
      }

      cleanupRef.current = () => {
        if (finished) return
        finished = true
        detach(false)
      }

      window.addEventListener("pointermove", handleMove, { passive: true })
      window.addEventListener("pointerup", handleUp)
      window.addEventListener("pointercancel", handleCancel)
      window.addEventListener("keydown", handleKeyDown, { capture: true })
      window.addEventListener("blur", handleBlur)
    },
    [thresholdPx],
  )

  return { activeDrag, beginDrag, cancelDrag }
}
