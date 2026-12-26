/**
 * Shared clipboard & controlled-input editing utilities for desktop/web workspace.
 * - Prefers navigator.clipboard API with safe textarea + execCommand('copy') fallback.
 * - Synchronizes React controlled <input> / <textarea> state via prototype value setter + setRangeText + bubbling input event.
 */

export type TextControlElement = HTMLInputElement | HTMLTextAreaElement

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
])

export function isTextControlElement(node: unknown): node is TextControlElement {
  if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) {
    return false
  }
  if (node instanceof HTMLTextAreaElement) return true
  if (node instanceof HTMLInputElement) {
    const type = (node.type || "text").toLowerCase()
    return !NON_TEXT_INPUT_TYPES.has(type)
  }
  return false
}

export function isContentEditableElement(node: unknown): node is HTMLElement {
  if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) {
    return false
  }
  if (node.isContentEditable) return true
  const attr = node.getAttribute("contenteditable")
  return attr === "" || attr === "true" || attr === "plaintext-only"
}

export function findEditableTarget(target: EventTarget | null): TextControlElement | HTMLElement | null {
  if (typeof Node === "undefined" || !(target instanceof Node)) return null
  const el = target instanceof HTMLElement ? target : target.parentElement
  if (!el) return null
  if (isTextControlElement(el)) return el
  const closestEditable = el.closest<HTMLElement>("[contenteditable]")
  if (closestEditable && isContentEditableElement(closestEditable)) {
    return closestEditable
  }
  return null
}

export async function writeClipboardText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback to execCommand below when clipboard permission is unavailable.
    }
  }
  if (typeof document === "undefined") return false
  try {
    const textarea = document.createElement("textarea")
    textarea.value = text
    textarea.setAttribute("readonly", "")
    textarea.style.position = "fixed"
    textarea.style.top = "-9999px"
    textarea.style.left = "-9999px"
    textarea.style.opacity = "0"
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const copied = document.execCommand("copy")
    document.body.removeChild(textarea)
    return copied
  } catch {
    return false
  }
}

export async function readClipboardText(): Promise<string | null> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
    try {
      return await navigator.clipboard.readText()
    } catch {
      return null
    }
  }
  return null
}

export interface TextControlSelectionSnapshot {
  start: number
  end: number
  selectedText: string
}

export function snapshotTextControlSelection(el: TextControlElement): TextControlSelectionSnapshot {
  const value = el.value ?? ""
  let start = value.length
  let end = value.length
  try {
    if (typeof el.selectionStart === "number" && typeof el.selectionEnd === "number") {
      start = el.selectionStart
      end = el.selectionEnd
    }
  } catch {
    // Some input types (e.g. number/date/time) may not expose selectionStart.
  }
  if (start > end) {
    const tmp = start
    start = end
    end = tmp
  }
  return {
    start,
    end,
    selectedText: value.slice(start, end),
  }
}

/**
 * Replaces a text range in a React-controlled <input> or <textarea> and triggers React's
 * synthetic onChange handler by combining prototype value setter, setRangeText, and a
 * bubbling `input` event while keeping the caret positioned at the end of the insertion.
 */
export function applyControlledTextReplacement(
  el: TextControlElement,
  replacement: string,
  rangeStart?: number,
  rangeEnd?: number,
): { nextValue: string; caret: number } {
  const prevValue = el.value ?? ""
  const fallback = snapshotTextControlSelection(el)
  const rawStart = typeof rangeStart === "number" ? rangeStart : fallback.start
  const rawEnd = typeof rangeEnd === "number" ? rangeEnd : fallback.end
  const start = Math.max(0, Math.min(prevValue.length, rawStart))
  const end = Math.max(start, Math.min(prevValue.length, rawEnd))
  const nextValue = `${prevValue.slice(0, start)}${replacement}${prevValue.slice(end)}`
  const caret = start + replacement.length

  const proto = el instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype
  const valueSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set

  try {
    if (typeof el.setRangeText === "function") {
      el.setRangeText(replacement, start, end, "end")
    }
  } catch {
    // Some input types (e.g. number/date) throw on setRangeText; fallback to native setter.
  }

  if (valueSetter) {
    valueSetter.call(el, nextValue)
  } else {
    el.value = nextValue
  }

  try {
    if (typeof el.setSelectionRange === "function") {
      el.setSelectionRange(caret, caret)
    }
  } catch {
    // Ignore selection errors on non-selectable input types.
  }

  el.dispatchEvent(new Event("input", { bubbles: true }))
  return { nextValue, caret }
}

export async function cutFromTextControl(
  el: TextControlElement,
  snapshot?: TextControlSelectionSnapshot,
): Promise<boolean> {
  if (el.readOnly || el.disabled) return false
  const sel = snapshot ?? snapshotTextControlSelection(el)
  if (!sel.selectedText) return false
  const copied = await writeClipboardText(sel.selectedText)
  if (!copied) return false
  el.focus()
  applyControlledTextReplacement(el, "", sel.start, sel.end)
  return true
}

export async function pasteIntoTextControl(
  el: TextControlElement,
  snapshot?: TextControlSelectionSnapshot,
): Promise<boolean> {
  if (el.readOnly || el.disabled) return false
  const text = await readClipboardText()
  if (text === null) return false
  const sel = snapshot ?? snapshotTextControlSelection(el)
  el.focus()
  applyControlledTextReplacement(el, text, sel.start, sel.end)
  return true
}

export function selectAllInTextControl(el: TextControlElement): void {
  el.focus()
  try {
    el.select()
  } catch {
    try {
      el.setSelectionRange(0, el.value.length)
    } catch {
      /* Ignore selection failures on unsupported input types. */
    }
  }
}

export function getSelectedTextInEditable(el: HTMLElement): string {
  if (typeof window === "undefined") return ""
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return ""
  const range = sel.getRangeAt(0)
  if (!el.contains(range.commonAncestorContainer)) return ""
  return sel.toString()
}

export async function pasteIntoContentEditable(el: HTMLElement, savedRange: Range | null): Promise<boolean> {
  const text = await readClipboardText()
  if (text === null) return false
  el.focus()
  const sel = window.getSelection()
  if (sel && savedRange) {
    try {
      sel.removeAllRanges()
      sel.addRange(savedRange)
    } catch {
      /* Ignore stale range restoration failures. */
    }
  }
  try {
    const inserted = document.execCommand("insertText", false, text)
    if (inserted) return true
  } catch {
    /* Fallback to direct Range insertion below. */
  }
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0)
    range.deleteContents()
    const textNode = document.createTextNode(text)
    range.insertNode(textNode)
    range.setStartAfter(textNode)
    range.collapse(true)
    sel.removeAllRanges()
    sel.addRange(range)
    el.dispatchEvent(new Event("input", { bubbles: true }))
    return true
  }
  return false
}
