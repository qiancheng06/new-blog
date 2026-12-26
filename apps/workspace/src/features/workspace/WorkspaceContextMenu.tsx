"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"
import { usePathname } from "next/navigation"
import { CheckSquare, ClipboardPaste, Copy, Scissors } from "lucide-react"
import {
  cutFromTextControl,
  findEditableTarget,
  getSelectedTextInEditable,
  isTextControlElement,
  pasteIntoContentEditable,
  pasteIntoTextControl,
  selectAllInTextControl,
  snapshotTextControlSelection,
  writeClipboardText,
} from "./clipboardUtils"

export interface ContextMenuActionItem {
  type?: "item"
  id: string
  label: string
  shortcut?: string
  icon?: ReactNode
  disabled?: boolean
  danger?: boolean
  onSelect: () => unknown
}

export interface ContextMenuSeparatorItem {
  type: "separator"
  id: string
}

export type ContextMenuItem = ContextMenuActionItem | ContextMenuSeparatorItem

export interface ContextMenuPositionInput {
  x: number
  y: number
  menuWidth: number
  menuHeight: number
  viewportWidth: number
  viewportHeight: number
  padding?: number
}

export interface ContextMenuPosition {
  left: number
  top: number
}

/**
 * Clamps context menu coordinates so the menu never overflows any of the 4 viewport edges.
 * Flips left/up when space on the right/bottom is insufficient, then clamps cleanly inside padding.
 */
export function clampContextMenuPosition(input: ContextMenuPositionInput): ContextMenuPosition {
  const padding = Math.max(0, Math.round(input.padding ?? 8))
  const vpW = Math.max(padding * 2 + 1, Math.floor(input.viewportWidth || 1024))
  const vpH = Math.max(padding * 2 + 1, Math.floor(input.viewportHeight || 768))
  const w = Math.max(0, Math.ceil(input.menuWidth || 0))
  const h = Math.max(0, Math.ceil(input.menuHeight || 0))

  let left = Math.round(input.x)
  let top = Math.round(input.y)

  if (left + w + padding > vpW) {
    const flippedLeft = left - w
    left = flippedLeft >= padding ? flippedLeft : vpW - w - padding
  }
  if (top + h + padding > vpH) {
    const flippedTop = top - h
    top = flippedTop >= padding ? flippedTop : vpH - h - padding
  }

  left = Math.max(padding, Math.min(Math.max(padding, vpW - w - padding), left))
  top = Math.max(padding, Math.min(Math.max(padding, vpH - h - padding), top))

  return { left, top }
}

export function isContextMenuActionItem(item: ContextMenuItem): item is ContextMenuActionItem {
  return item.type !== "separator"
}

/**
 * Finds the next navigable (non-separator, non-disabled) item index in circular order.
 * Returns -1 when no enabled action items exist.
 */
export function findNextEnabledMenuIndex(
  items: readonly ContextMenuItem[],
  currentIndex: number,
  direction: 1 | -1,
): number {
  const count = items.length
  if (count === 0) return -1
  let start = currentIndex
  if (start < 0 || start >= count) {
    start = direction === 1 ? -1 : count
  }
  for (let step = 1; step <= count; step += 1) {
    const idx = (start + direction * step + count * 2) % count
    const candidate = items[idx]
    if (candidate && isContextMenuActionItem(candidate) && !candidate.disabled) {
      return idx
    }
  }
  return -1
}

/**
 * Removes leading, trailing, or consecutive duplicate separators so dynamic menus stay crisp.
 */
export function normalizeContextMenuItems(items: readonly ContextMenuItem[]): ContextMenuItem[] {
  const out: ContextMenuItem[] = []
  for (const item of items) {
    if (item.type === "separator") {
      if (out.length === 0 || out[out.length - 1]?.type === "separator") continue
      out.push(item)
    } else {
      out.push(item)
    }
  }
  while (out.length > 0 && out[out.length - 1]?.type === "separator") {
    out.pop()
  }
  return out
}

/**
 * Developer escape hatch: Shift+Right-Click always lets the native browser / DevTools context menu open.
 */
export function shouldBypassWorkspaceContextMenu(event: { shiftKey?: boolean }): boolean {
  return Boolean(event.shiftKey)
}

export interface WorkspaceContextMenuApi {
  openContextMenu: (
    event: ReactMouseEvent<HTMLElement> | MouseEvent,
    items: readonly ContextMenuItem[],
    options?: { label?: string },
  ) => void
  closeContextMenu: () => void
  isOpen: boolean
}

const WorkspaceContextMenuContext = createContext<WorkspaceContextMenuApi>({
  openContextMenu: () => {},
  closeContextMenu: () => {},
  isOpen: false,
})

export function useWorkspaceContextMenu(): WorkspaceContextMenuApi {
  return useContext(WorkspaceContextMenuContext)
}

interface MenuState {
  anchorX: number
  anchorY: number
  left: number
  top: number
  items: ContextMenuItem[]
  label: string
}

const handledNativeEvents = new WeakSet<Event>()

function getNativeEvent(event: ReactMouseEvent<HTMLElement> | MouseEvent): MouseEvent {
  return "nativeEvent" in event ? event.nativeEvent : event
}

export function WorkspaceContextMenuProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [mounted, setMounted] = useState(false)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [activeIndex, setActiveIndex] = useState<number>(-1)
  const menuRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  const closeContextMenu = useCallback(() => {
    setMenu(null)
    setActiveIndex(-1)
  }, [])

  // Close menu whenever route changes
  useEffect(() => {
    closeContextMenu()
  }, [pathname, closeContextMenu])

  const openMenuAt = useCallback((x: number, y: number, rawItems: readonly ContextMenuItem[], label = "快捷菜单") => {
    const items = normalizeContextMenuItems(rawItems)
    const hasAction = items.some((item) => isContextMenuActionItem(item))
    if (!hasAction) {
      setMenu(null)
      setActiveIndex(-1)
      return
    }
    const vw = typeof window !== "undefined" ? window.innerWidth : 1440
    const vh = typeof window !== "undefined" ? window.innerHeight : 900
    const initialPos = clampContextMenuPosition({
      x,
      y,
      menuWidth: 212,
      menuHeight: Math.min(360, items.length * 32 + 16),
      viewportWidth: vw,
      viewportHeight: vh,
    })
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setMenu({
      anchorX: x,
      anchorY: y,
      left: initialPos.left,
      top: initialPos.top,
      items,
      label,
    })
    setActiveIndex(findNextEnabledMenuIndex(items, -1, 1))
  }, [])

  const openContextMenu = useCallback(
    (
      event: ReactMouseEvent<HTMLElement> | MouseEvent,
      items: readonly ContextMenuItem[],
      options?: { label?: string },
    ) => {
      const nativeEvent = getNativeEvent(event)
      if (shouldBypassWorkspaceContextMenu(nativeEvent)) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      handledNativeEvents.add(nativeEvent)
      openMenuAt(nativeEvent.clientX, nativeEvent.clientY, items, options?.label ?? "快捷菜单")
    },
    [openMenuAt],
  )

  // Global document contextmenu fallback: inputs, selected text, and clean blank-canvas suppression
  useEffect(() => {
    const handleDocumentContextMenu = (event: MouseEvent) => {
      if (handledNativeEvents.has(event) || shouldBypassWorkspaceContextMenu(event)) {
        return
      }

      const editable = findEditableTarget(event.target)
      if (editable) {
        event.preventDefault()
        if (isTextControlElement(editable)) {
          const snapshot = snapshotTextControlSelection(editable)
          const disabledOrReadOnly = editable.disabled || editable.readOnly
          const hasSelection = snapshot.selectedText.length > 0
          const hasValue = (editable.value ?? "").length > 0
          openMenuAt(
            event.clientX,
            event.clientY,
            [
              {
                id: "edit-cut",
                label: "剪切",
                shortcut: "Ctrl+X",
                icon: <Scissors size={12.5} aria-hidden="true" />,
                disabled: disabledOrReadOnly || !hasSelection,
                onSelect: async () => {
                  await cutFromTextControl(editable, snapshot)
                },
              },
              {
                id: "edit-copy",
                label: "复制",
                shortcut: "Ctrl+C",
                icon: <Copy size={12.5} aria-hidden="true" />,
                disabled: !hasSelection,
                onSelect: async () => {
                  await writeClipboardText(snapshot.selectedText)
                  editable.focus()
                },
              },
              {
                id: "edit-paste",
                label: "粘贴",
                shortcut: "Ctrl+V",
                icon: <ClipboardPaste size={12.5} aria-hidden="true" />,
                disabled: disabledOrReadOnly,
                onSelect: async () => {
                  await pasteIntoTextControl(editable, snapshot)
                },
              },
              { type: "separator", id: "edit-sep-1" },
              {
                id: "edit-select-all",
                label: "全选",
                shortcut: "Ctrl+A",
                icon: <CheckSquare size={12.5} aria-hidden="true" />,
                disabled: !hasValue,
                onSelect: () => {
                  selectAllInTextControl(editable)
                },
              },
            ],
            "编辑菜单",
          )
          return
        }

        // [contenteditable] fallback
        const selectedText = getSelectedTextInEditable(editable)
        const sel = window.getSelection()
        const savedRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null
        const hasText = (editable.textContent ?? "").length > 0
        openMenuAt(
          event.clientX,
          event.clientY,
          [
            {
              id: "ce-cut",
              label: "剪切",
              shortcut: "Ctrl+X",
              icon: <Scissors size={12.5} aria-hidden="true" />,
              disabled: !selectedText,
              onSelect: async () => {
                const ok = await writeClipboardText(selectedText)
                if (ok) {
                  editable.focus()
                  if (savedRange && sel) {
                    sel.removeAllRanges()
                    sel.addRange(savedRange)
                  }
                  try {
                    document.execCommand("delete")
                  } catch {
                    savedRange?.deleteContents()
                    editable.dispatchEvent(new Event("input", { bubbles: true }))
                  }
                }
              },
            },
            {
              id: "ce-copy",
              label: "复制",
              shortcut: "Ctrl+C",
              icon: <Copy size={12.5} aria-hidden="true" />,
              disabled: !selectedText,
              onSelect: async () => {
                await writeClipboardText(selectedText)
                editable.focus()
              },
            },
            {
              id: "ce-paste",
              label: "粘贴",
              shortcut: "Ctrl+V",
              icon: <ClipboardPaste size={12.5} aria-hidden="true" />,
              onSelect: async () => {
                await pasteIntoContentEditable(editable, savedRange)
              },
            },
            { type: "separator", id: "ce-sep-1" },
            {
              id: "ce-select-all",
              label: "全选",
              shortcut: "Ctrl+A",
              icon: <CheckSquare size={12.5} aria-hidden="true" />,
              disabled: !hasText,
              onSelect: () => {
                editable.focus()
                const range = document.createRange()
                range.selectNodeContents(editable)
                const currentSel = window.getSelection()
                currentSel?.removeAllRanges()
                currentSel?.addRange(range)
              },
            },
          ],
          "编辑菜单",
        )
        return
      }

      const selectedText = window.getSelection()?.toString() ?? ""
      if (selectedText.trim().length > 0) {
        event.preventDefault()
        const captured = selectedText
        const targetEl = event.target instanceof HTMLElement ? event.target : null
        openMenuAt(
          event.clientX,
          event.clientY,
          [
            {
              id: "selection-copy",
              label: "复制",
              shortcut: "Ctrl+C",
              icon: <Copy size={12.5} aria-hidden="true" />,
              onSelect: async () => {
                await writeClipboardText(captured)
              },
            },
            {
              id: "selection-select-all",
              label: "全选",
              shortcut: "Ctrl+A",
              icon: <CheckSquare size={12.5} aria-hidden="true" />,
              onSelect: () => {
                const container =
                  targetEl?.closest<HTMLElement>("article, section, main, .agent-assistant-prose, .agent-user-bubble")
                  ?? document.body
                const range = document.createRange()
                range.selectNodeContents(container)
                const currentSel = window.getSelection()
                currentSel?.removeAllRanges()
                currentSel?.addRange(range)
              },
            },
          ],
          "文本菜单",
        )
        return
      }

      // Blank canvas or non-actionable area: suppress default ugly browser menu without popping an empty menu.
      event.preventDefault()
      closeContextMenu()
    }

    document.addEventListener("contextmenu", handleDocumentContextMenu)
    return () => {
      document.removeEventListener("contextmenu", handleDocumentContextMenu)
    }
  }, [openMenuAt, closeContextMenu])

  // Measure actual rendered menu dimensions and clamp within viewport
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return
    const rect = menuRef.current.getBoundingClientRect()
    const clamped = clampContextMenuPosition({
      x: menu.anchorX,
      y: menu.anchorY,
      menuWidth: rect.width,
      menuHeight: rect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    })
    if (clamped.left !== menu.left || clamped.top !== menu.top) {
      setMenu((current) =>
        current && current.anchorX === menu.anchorX && current.anchorY === menu.anchorY
          ? { ...current, left: clamped.left, top: clamped.top }
          : current,
      )
    }
  }, [menu?.anchorX, menu?.anchorY, menu?.items])

  const executeItem = useCallback(
    (item: ContextMenuActionItem) => {
      if (item.disabled) return
      closeContextMenu()
      void Promise.resolve(item.onSelect()).catch(() => {
        /* Keep context menu actions resilient against transient failures. */
      })
    },
    [closeContextMenu],
  )

  // Global close triggers & keyboard navigation while open
  useEffect(() => {
    if (!menu) return

    const handlePointerDown = (event: MouseEvent | PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(event.target as Node)) {
        return
      }
      closeContextMenu()
    }

    const handleWheelOrScroll = (event: Event) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) {
        return
      }
      closeContextMenu()
    }

    const handleBlurOrResize = () => {
      closeContextMenu()
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        closeContextMenu()
        restoreFocusRef.current?.focus()
        return
      }
      if (event.key === "ArrowDown") {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((curr) => findNextEnabledMenuIndex(menu.items, curr, 1))
        return
      }
      if (event.key === "ArrowUp") {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((curr) => findNextEnabledMenuIndex(menu.items, curr, -1))
        return
      }
      if (event.key === "Home") {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex(findNextEnabledMenuIndex(menu.items, -1, 1))
        return
      }
      if (event.key === "End") {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex(findNextEnabledMenuIndex(menu.items, menu.items.length, -1))
        return
      }
      if (event.key === "Enter" || event.key === " ") {
        if (activeIndex >= 0 && activeIndex < menu.items.length) {
          const item = menu.items[activeIndex]
          if (item && isContextMenuActionItem(item) && !item.disabled) {
            event.preventDefault()
            event.stopPropagation()
            executeItem(item)
          }
        }
      }
    }

    window.addEventListener("pointerdown", handlePointerDown, { capture: true })
    window.addEventListener("wheel", handleWheelOrScroll, { capture: true, passive: true })
    window.addEventListener("scroll", handleWheelOrScroll, { capture: true, passive: true })
    window.addEventListener("blur", handleBlurOrResize)
    window.addEventListener("resize", handleBlurOrResize)
    window.addEventListener("keydown", handleKeyDown, { capture: true })

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, { capture: true })
      window.removeEventListener("wheel", handleWheelOrScroll, { capture: true })
      window.removeEventListener("scroll", handleWheelOrScroll, { capture: true })
      window.removeEventListener("blur", handleBlurOrResize)
      window.removeEventListener("resize", handleBlurOrResize)
      window.removeEventListener("keydown", handleKeyDown, { capture: true })
    }
  }, [menu, activeIndex, closeContextMenu, executeItem])

  const api = useMemo<WorkspaceContextMenuApi>(
    () => ({
      openContextMenu,
      closeContextMenu,
      isOpen: menu !== null,
    }),
    [openContextMenu, closeContextMenu, menu],
  )

  return (
    <WorkspaceContextMenuContext.Provider value={api}>
      {children}
      {mounted && menu
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={menu.label}
              className="workspace-context-menu"
              data-workspace-context-menu="true"
              style={{ left: `${menu.left}px`, top: `${menu.top}px` }}
              onContextMenu={(event) => {
                event.preventDefault()
                event.stopPropagation()
              }}
            >
              {menu.items.map((item, idx) => {
                if (item.type === "separator") {
                  return <div key={item.id} role="separator" className="workspace-context-menu-sep" />
                }
                const isActive = idx === activeIndex && !item.disabled
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    data-context-menu-item={item.id}
                    className={`workspace-context-menu-item${item.danger ? " is-danger" : ""}${isActive ? " is-active" : ""}`}
                    onMouseEnter={() => {
                      if (!item.disabled) setActiveIndex(idx)
                    }}
                    onMouseDown={(event) => {
                      // Prevent stealing focus/selection from underlying inputs before action runs.
                      event.preventDefault()
                    }}
                    onClick={() => executeItem(item)}
                  >
                    <span className="workspace-context-menu-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="workspace-context-menu-label">{item.label}</span>
                    {item.shortcut ? (
                      <kbd className="workspace-context-menu-shortcut">{item.shortcut}</kbd>
                    ) : null}
                  </button>
                )
              })}
            </div>,
            document.body,
          )
        : null}
    </WorkspaceContextMenuContext.Provider>
  )
}
