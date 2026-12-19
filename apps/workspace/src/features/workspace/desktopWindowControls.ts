export interface TauriWindowLike {
  isMaximized?: () => Promise<boolean> | boolean
  minimize?: () => Promise<void> | void
  toggleMaximize?: () => Promise<void> | void
  close?: () => Promise<void> | void
  startDragging?: () => Promise<void> | void
}

export interface TauriWindowHostLike {
  __TAURI__?: {
    window?: {
      getCurrentWindow?: () => TauriWindowLike | null | undefined
    }
  }
  addEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void
  removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void
}

export type TopbarDragAction = "drag" | "toggleMaximize" | "none"

const INTERACTIVE_TOPBAR_SELECTOR = [
  "button",
  "a",
  "input",
  "textarea",
  "select",
  "option",
  "label",
  "summary",
  "form",
  '[role="button"]',
  '[role="menuitem"]',
  '[role="link"]',
  '[role="textbox"]',
  '[role="combobox"]',
  '[contenteditable="true"]',
  '[data-no-drag="true"]',
].join(", ")

const INTERACTIVE_TAGS = new Set([
  "BUTTON",
  "A",
  "INPUT",
  "TEXTAREA",
  "SELECT",
  "OPTION",
  "LABEL",
  "SUMMARY",
  "FORM",
])

const INTERACTIVE_ROLES = new Set([
  "button",
  "menuitem",
  "link",
  "textbox",
  "combobox",
])

function resolveHost(win?: TauriWindowHostLike | null): TauriWindowHostLike | null {
  if (win !== undefined) {
    return win ?? null
  }
  if (typeof window === "undefined") {
    return null
  }
  return window as unknown as TauriWindowHostLike
}

function getCurrentTauriWindow(win?: TauriWindowHostLike | null): TauriWindowLike | null {
  const host = resolveHost(win)
  if (!host) return null
  try {
    const getCurrentWindow = host.__TAURI__?.window?.getCurrentWindow
    if (typeof getCurrentWindow !== "function") {
      return null
    }
    const current = getCurrentWindow()
    return current && typeof current === "object" ? current : null
  } catch {
    return null
  }
}

export function isTauriDesktop(win?: TauriWindowHostLike | null): boolean {
  return getCurrentTauriWindow(win) !== null
}

export async function minimizeWindow(win?: TauriWindowHostLike | null): Promise<boolean> {
  const current = getCurrentTauriWindow(win)
  if (!current || typeof current.minimize !== "function") {
    return false
  }
  try {
    await current.minimize()
    return true
  } catch {
    return false
  }
}

export async function toggleMaximizeWindow(win?: TauriWindowHostLike | null): Promise<boolean> {
  const current = getCurrentTauriWindow(win)
  if (!current || typeof current.toggleMaximize !== "function") {
    return false
  }
  try {
    await current.toggleMaximize()
    return true
  } catch {
    return false
  }
}

export async function closeWindow(win?: TauriWindowHostLike | null): Promise<boolean> {
  const current = getCurrentTauriWindow(win)
  if (!current || typeof current.close !== "function") {
    return false
  }
  try {
    await current.close()
    return true
  } catch {
    return false
  }
}

export async function startWindowDragging(win?: TauriWindowHostLike | null): Promise<boolean> {
  const current = getCurrentTauriWindow(win)
  if (!current || typeof current.startDragging !== "function") {
    return false
  }
  try {
    await current.startDragging()
    return true
  } catch {
    return false
  }
}

export async function getWindowMaximized(win?: TauriWindowHostLike | null): Promise<boolean> {
  const current = getCurrentTauriWindow(win)
  if (!current || typeof current.isMaximized !== "function") {
    return false
  }
  try {
    return Boolean(await current.isMaximized())
  } catch {
    return false
  }
}

/**
 * Syncs maximized state using only the authorized `isMaximized()` method + native browser `resize` events
 * (never calling unauthorized Tauri internal listener commands).
 */
export function subscribeWindowMaximized(
  listener: (maximized: boolean) => void,
  win?: TauriWindowHostLike | null,
): () => void {
  const host = resolveHost(win)
  const current = getCurrentTauriWindow(host)
  if (!host || !current) {
    return () => {}
  }

  let disposed = false

  const sync = async () => {
    const maximized = await getWindowMaximized(host)
    if (disposed) return
    try {
      listener(maximized)
    } catch {
      /* Ignore listener errors to keep window subscription resilient. */
    }
  }

  void sync()

  const handleResize = () => {
    void sync()
  }

  try {
    host.addEventListener?.("resize", handleResize)
  } catch {
    /* Ignore hosts without standard DOM resize listeners. */
  }

  return () => {
    if (disposed) return
    disposed = true
    try {
      host.removeEventListener?.("resize", handleResize)
    } catch {
      /* Ignore cleanup errors. */
    }
  }
}

interface TopbarNodeLike {
  nodeType?: number
  tagName?: string
  closest?: (selector: string) => unknown
  getAttribute?: (name: string) => string | null
  isContentEditable?: boolean
  parentElement?: TopbarNodeLike | null
  parentNode?: TopbarNodeLike | null
}

function isInteractiveNode(node: TopbarNodeLike): boolean {
  if (typeof node.tagName === "string" && INTERACTIVE_TAGS.has(node.tagName.toUpperCase())) {
    return true
  }
  if (node.isContentEditable === true) {
    return true
  }
  if (typeof node.getAttribute === "function") {
    const role = node.getAttribute("role")?.trim().toLowerCase()
    if (role && INTERACTIVE_ROLES.has(role)) {
      return true
    }
    const noDrag = node.getAttribute("data-no-drag")?.trim().toLowerCase()
    if (noDrag === "true") {
      return true
    }
    const contentEditable = node.getAttribute("contenteditable")?.trim().toLowerCase()
    if (contentEditable === "true" || contentEditable === "") {
      return true
    }
  }
  return false
}

export function isInteractiveTopbarTarget(target: EventTarget | TopbarNodeLike | null | undefined): boolean {
  if (!target || typeof target !== "object") {
    return false
  }

  const start = target as TopbarNodeLike
  const initialElement =
    start.nodeType === 3 ? (start.parentElement ?? start.parentNode ?? null) : start
  if (!initialElement || typeof initialElement !== "object") {
    return false
  }

  if (typeof initialElement.closest === "function") {
    try {
      if (initialElement.closest(INTERACTIVE_TOPBAR_SELECTOR)) {
        return true
      }
    } catch {
      /* Fall back to manual parent walk if closest is mocked or restricted. */
    }
  }

  let cursor: TopbarNodeLike | null | undefined = initialElement
  let depth = 0
  while (cursor && typeof cursor === "object" && depth < 32) {
    if (isInteractiveNode(cursor)) {
      return true
    }
    cursor = cursor.parentElement ?? cursor.parentNode ?? null
    depth += 1
  }
  return false
}

/**
 * Classifies left-button `mousedown` on the topbar drag zone:
 * - `detail === 1` -> `"drag"` (`startDragging()`)
 * - `detail === 2` -> `"toggleMaximize"` (`toggleMaximize()` once, without `startDragging()`)
 * - interactive targets / non-left buttons / other details -> `"none"`
 */
export function resolveTopbarMouseDownAction(event: {
  button?: number
  detail?: number
  target?: EventTarget | TopbarNodeLike | null
}): TopbarDragAction {
  if (event.button !== 0) {
    return "none"
  }
  if (isInteractiveTopbarTarget(event.target)) {
    return "none"
  }
  if (event.detail === 1) {
    return "drag"
  }
  if (event.detail === 2) {
    return "toggleMaximize"
  }
  return "none"
}
