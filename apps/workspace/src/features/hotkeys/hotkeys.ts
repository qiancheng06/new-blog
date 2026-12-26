import { isEditableEventTarget, type ShortcutTargetLike } from "../captures/capturesApi"

export type HotkeyPlatform = "windows" | "mac"

export type HotkeyCategory = "导航" | "面板与视图" | "快捷操作" | "系统"

export type HotkeyCommandId =
  | "command-palette"
  | "global-search"
  | "open-settings"
  | "toggle-left-sidebar"
  | "toggle-right-rail"
  | "swap-home-layout"
  | "toggle-theme"
  | "nav-today"
  | "nav-plan"
  | "nav-calendar"
  | "nav-study"
  | "nav-review"
  | "quick-capture"
  | "focus-quick-todo"
  | "focus-agent-input"
  | "open-hotkeys-help"

export interface HotkeyCommandDefinition {
  id: HotkeyCommandId
  label: string
  category: HotkeyCategory
  keywords: readonly string[]
  defaultCombo: string
  /** Whether the combo may fire while focus is inside an input/textarea/contenteditable (still requires Mod/Ctrl/Alt). */
  allowInInput: boolean
}

export type HotkeyOverrides = Partial<Record<HotkeyCommandId, string | null>>

export interface HotkeyKeyboardEventLike {
  key: string
  code?: string
  keyCode?: number
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
  isComposing?: boolean
  target?: ShortcutTargetLike | EventTarget | null
}

export const WORKSPACE_HOTKEYS_KEY = "persona-workspace-hotkeys-v1"
export const WORKSPACE_HOTKEYS_CHANGE_EVENT = "persona-hotkeys-change"
export const HOTKEY_QUICK_CAPTURE_EVENT = "persona-hotkey-quick-capture"
export const HOTKEY_FOCUS_TODO_EVENT = "persona-hotkey-focus-todo"
export const HOTKEY_FOCUS_AGENT_EVENT = "persona-hotkey-focus-agent"

export const HOTKEY_COMMANDS: readonly HotkeyCommandDefinition[] = [
  {
    id: "command-palette",
    label: "打开命令面板",
    category: "系统",
    keywords: ["command", "palette", "cmd", "命令", "面板", "快捷指令"],
    defaultCombo: "Mod+P",
    allowInInput: true,
  },
  {
    id: "global-search",
    label: "全局搜索计划/待办/项目/记忆",
    category: "快捷操作",
    keywords: ["search", "find", "搜索", "查找", "计划", "待办", "项目", "记忆"],
    defaultCombo: "Mod+K",
    allowInInput: true,
  },
  {
    id: "open-settings",
    label: "打开系统设置",
    category: "系统",
    keywords: ["settings", "system", "preferences", "系统", "设置", "配置"],
    defaultCombo: "Mod+,",
    allowInInput: true,
  },
  {
    id: "toggle-left-sidebar",
    label: "收起/展开左侧导航栏",
    category: "面板与视图",
    keywords: ["sidebar", "left", "collapse", "侧栏", "左侧", "导航", "收起", "展开"],
    defaultCombo: "Mod+\\",
    allowInInput: false,
  },
  {
    id: "toggle-right-rail",
    label: "收起/展开右侧栏",
    category: "面板与视图",
    keywords: ["right", "rail", "agent", "companion", "右侧", "栏", "伴随"],
    defaultCombo: "Mod+Shift+\\",
    allowInInput: false,
  },
  {
    id: "swap-home-layout",
    label: "互换首页双模式（今日居中 ↔ Agent 居中）",
    category: "面板与视图",
    keywords: ["swap", "layout", "home", "agent", "today", "互换", "布局", "双模式", "居中"],
    defaultCombo: "Mod+Shift+L",
    allowInInput: false,
  },
  {
    id: "toggle-theme",
    label: "切换浅色/深色主题",
    category: "面板与视图",
    keywords: ["theme", "dark", "light", "mode", "主题", "深色", "浅色", "暗色", "白天", "夜晚"],
    defaultCombo: "Mod+Shift+D",
    allowInInput: false,
  },
  {
    id: "nav-today",
    label: "前往 今日",
    category: "导航",
    keywords: ["today", "home", "今日", "首页", "总览"],
    defaultCombo: "Alt+1",
    allowInInput: false,
  },
  {
    id: "nav-plan",
    label: "前往 计划",
    category: "导航",
    keywords: ["plan", "todo", "projects", "计划", "待办", "项目", "行动"],
    defaultCombo: "Alt+2",
    allowInInput: false,
  },
  {
    id: "nav-calendar",
    label: "前往 日历",
    category: "导航",
    keywords: ["calendar", "schedule", "日历", "日程"],
    defaultCombo: "Alt+3",
    allowInInput: false,
  },
  {
    id: "nav-study",
    label: "前往 考研",
    category: "导航",
    keywords: ["study", "kaoyan", "maimemo", "考研", "学习", "墨墨"],
    defaultCombo: "Alt+4",
    allowInInput: false,
  },
  {
    id: "nav-review",
    label: "前往 复盘与记忆",
    category: "导航",
    keywords: ["review", "memory", "ai", "复盘", "记忆", "提案"],
    defaultCombo: "Alt+5",
    allowInInput: false,
  },
  {
    id: "quick-capture",
    label: "快速随记（Capture）",
    category: "快捷操作",
    keywords: ["capture", "note", "idea", "quick", "随手记", "随记", "灵感"],
    defaultCombo: "Alt+N",
    allowInInput: false,
  },
  {
    id: "focus-quick-todo",
    label: "聚焦快速新建待办",
    category: "快捷操作",
    keywords: ["todo", "new", "task", "待办", "新建", "任务"],
    defaultCombo: "Mod+Shift+N",
    allowInInput: false,
  },
  {
    id: "focus-agent-input",
    label: "聚焦 Agent 对话输入框",
    category: "快捷操作",
    keywords: ["agent", "chat", "companion", "ask", "对话", "聊天", "输入"],
    defaultCombo: "Mod+Shift+O",
    allowInInput: false,
  },
  {
    id: "open-hotkeys-help",
    label: "打开快捷键速查浮层",
    category: "系统",
    keywords: ["hotkeys", "shortcuts", "help", "keys", "快捷键", "速查", "帮助"],
    defaultCombo: "Mod+/",
    allowInInput: true,
  },
] as const

const COMMAND_MAP = new Map<HotkeyCommandId, HotkeyCommandDefinition>(
  HOTKEY_COMMANDS.map((cmd) => [cmd.id, cmd]),
)

const VALID_COMMAND_IDS = new Set<string>(HOTKEY_COMMANDS.map((cmd) => cmd.id))

const MODIFIER_ORDER = ["Mod", "Ctrl", "Alt", "Shift"] as const
const BARE_MODIFIER_KEYS = new Set([
  "Control",
  "Shift",
  "Alt",
  "Meta",
  "OS",
  "AltGraph",
  "CapsLock",
  "NumLock",
  "ScrollLock",
])

const CODE_TO_CANONICAL_KEY: Record<string, string> = {
  Backslash: "\\",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Space: "Space",
  Enter: "Enter",
  Escape: "Escape",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  ArrowUp: "ArrowUp",
  ArrowDown: "ArrowDown",
  ArrowLeft: "ArrowLeft",
  ArrowRight: "ArrowRight",
}

let activeRecordingCount = 0

export function setHotkeyRecordingActive(active: boolean): void {
  if (active) {
    activeRecordingCount += 1
  } else {
    activeRecordingCount = Math.max(0, activeRecordingCount - 1)
  }
}

export function isHotkeyRecordingActive(): boolean {
  return activeRecordingCount > 0
}

export function getHotkeyCommand(id: HotkeyCommandId): HotkeyCommandDefinition {
  return COMMAND_MAP.get(id)!
}

export function detectHotkeyPlatform(
  nav: { platform?: string; userAgent?: string } | null = typeof navigator !== "undefined" ? navigator : null,
): HotkeyPlatform {
  if (!nav) return "windows"
  const platform = typeof nav.platform === "string" ? nav.platform : ""
  const ua = typeof nav.userAgent === "string" ? nav.userAgent : ""
  if (/mac|iphone|ipad|ipod/i.test(platform) || /mac os x|macintosh/i.test(ua)) {
    return "mac"
  }
  return "windows"
}

export function isHotkeyComposingEvent(event: Pick<HotkeyKeyboardEventLike, "isComposing" | "keyCode" | "key">): boolean {
  return event.isComposing === true || event.keyCode === 229 || event.key === "Process"
}

export function normalizeCanonicalKey(rawKey: string, code?: string): string | null {
  if (code) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3)
    if (/^Digit[0-9]$/.test(code)) return code.slice(5)
    if (/^F([1-9]|1[0-2])$/.test(code)) return code
    if (code in CODE_TO_CANONICAL_KEY) return CODE_TO_CANONICAL_KEY[code]
  }
  const trimmed = rawKey.trim()
  if (!trimmed || BARE_MODIFIER_KEYS.has(trimmed)) return null
  if (trimmed === " " || trimmed.toLowerCase() === "space" || trimmed.toLowerCase() === "spacebar") return "Space"
  if (trimmed.length === 1) {
    // Normalize shifted punctuation fallback when code is unavailable.
    if (trimmed === "|") return "\\"
    if (trimmed === "<") return ","
    if (trimmed === ">") return "."
    if (trimmed === "?") return "/"
    return trimmed.toUpperCase()
  }
  if (/^f([1-9]|1[0-2])$/i.test(trimmed)) return trimmed.toUpperCase()
  const lower = trimmed.toLowerCase()
  if (lower === "esc" || lower === "escape") return "Escape"
  if (lower === "enter" || lower === "return") return "Enter"
  if (lower === "tab") return "Tab"
  if (lower === "backspace") return "Backspace"
  if (lower === "delete" || lower === "del") return "Delete"
  if (lower === "arrowup" || lower === "up") return "ArrowUp"
  if (lower === "arrowdown" || lower === "down") return "ArrowDown"
  if (lower === "arrowleft" || lower === "left") return "ArrowLeft"
  if (lower === "arrowright" || lower === "right") return "ArrowRight"
  return null
}

export function normalizeHotkeyCombo(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  const parts = trimmed.split("+").map((p) => p.trim()).filter(Boolean)
  if (parts.length === 0) return null

  const modifiers = new Set<string>()
  let mainKey: string | null = null

  for (const part of parts) {
    const lower = part.toLowerCase()
    if (lower === "mod" || lower === "cmd" || lower === "command" || lower === "meta" || lower === "⌘") {
      modifiers.add("Mod")
    } else if (lower === "ctrl" || lower === "control" || lower === "⌃") {
      modifiers.add("Ctrl")
    } else if (lower === "alt" || lower === "option" || lower === "opt" || lower === "⌥") {
      modifiers.add("Alt")
    } else if (lower === "shift" || lower === "⇧") {
      modifiers.add("Shift")
    } else {
      const normalizedKey = normalizeCanonicalKey(part)
      if (!normalizedKey) return null
      mainKey = normalizedKey
    }
  }

  if (!mainKey) return null
  const orderedMods = MODIFIER_ORDER.filter((m) => modifiers.has(m))
  return orderedMods.length > 0 ? `${orderedMods.join("+")}+${mainKey}` : mainKey
}

export function extractHotkeyComboFromEvent(
  event: HotkeyKeyboardEventLike,
  platform: HotkeyPlatform = "windows",
): string | null {
  if (isHotkeyComposingEvent(event)) return null
  if (BARE_MODIFIER_KEYS.has(event.key)) return null

  const mainKey = normalizeCanonicalKey(event.key, event.code)
  if (!mainKey) return null

  const mods: string[] = []
  if (platform === "mac") {
    if (event.metaKey) mods.push("Mod")
    if (event.ctrlKey) mods.push("Ctrl")
  } else {
    if (event.ctrlKey || event.metaKey) mods.push("Mod")
  }
  if (event.altKey) mods.push("Alt")
  if (event.shiftKey) mods.push("Shift")

  return mods.length > 0 ? `${mods.join("+")}+${mainKey}` : mainKey
}

export function hasNonShiftModifier(combo: string | null | undefined): boolean {
  if (!combo) return false
  const parts = combo.split("+")
  return parts.includes("Mod") || parts.includes("Ctrl") || parts.includes("Alt")
}

export function isRecordableHotkeyCombo(combo: string | null | undefined): boolean {
  if (!combo) return false
  if (combo === "Escape") return false
  const normalized = normalizeHotkeyCombo(combo)
  if (!normalized) return false
  if (/^F([1-9]|1[0-2])$/.test(normalized)) return true
  return hasNonShiftModifier(normalized)
}

export function formatHotkeyTokens(
  combo: string | null | undefined,
  platform: HotkeyPlatform = "windows",
): string[] {
  const normalized = normalizeHotkeyCombo(combo)
  if (!normalized) return []
  return normalized.split("+").map((part) => {
    if (part === "Mod") return platform === "mac" ? "⌘" : "Ctrl"
    if (part === "Ctrl") return platform === "mac" ? "⌃" : "Ctrl"
    if (part === "Alt") return platform === "mac" ? "⌥" : "Alt"
    if (part === "Shift") return platform === "mac" ? "⇧" : "Shift"
    if (part === "Escape") return "Esc"
    if (part === "Space") return "Space"
    if (part === "ArrowUp") return "↑"
    if (part === "ArrowDown") return "↓"
    if (part === "ArrowLeft") return "←"
    if (part === "ArrowRight") return "→"
    return part
  })
}

export function formatHotkeyDisplay(
  combo: string | null | undefined,
  platform: HotkeyPlatform = "windows",
  separator = " ",
): string {
  const tokens = formatHotkeyTokens(combo, platform)
  return tokens.join(separator)
}

export function normalizeHotkeyOverrides(raw: unknown): HotkeyOverrides {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const obj = raw as Record<string, unknown>
  const out: HotkeyOverrides = {}
  for (const [key, value] of Object.entries(obj)) {
    if (!VALID_COMMAND_IDS.has(key)) continue
    const id = key as HotkeyCommandId
    if (value === null) {
      out[id] = null
      continue
    }
    if (typeof value === "string") {
      const normalized = normalizeHotkeyCombo(value)
      if (!normalized) continue
      const def = getHotkeyCommand(id)
      if (normalized !== def.defaultCombo) {
        out[id] = normalized
      }
    }
  }
  return out
}

export function parseHotkeyOverrides(rawText: string | null): HotkeyOverrides {
  if (!rawText) return {}
  try {
    return normalizeHotkeyOverrides(JSON.parse(rawText) as unknown)
  } catch {
    return {}
  }
}

export function readHotkeyOverrides(
  storage: Pick<Storage, "getItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
): HotkeyOverrides {
  if (!storage) return {}
  try {
    return parseHotkeyOverrides(storage.getItem(WORKSPACE_HOTKEYS_KEY))
  } catch {
    return {}
  }
}

export function saveHotkeyOverrides(
  overrides: HotkeyOverrides,
  storage: Pick<Storage, "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): HotkeyOverrides {
  const normalized = normalizeHotkeyOverrides(overrides)
  if (storage) {
    try {
      storage.setItem(WORKSPACE_HOTKEYS_KEY, JSON.stringify(normalized))
    } catch {
      /* Ignore storage write errors in restricted environments. */
    }
  }
  if (eventTarget) {
    try {
      eventTarget.dispatchEvent(new Event(WORKSPACE_HOTKEYS_CHANGE_EVENT))
    } catch {
      /* Ignore event dispatch errors in non-browser runtimes. */
    }
  }
  return normalized
}

export function getEffectiveHotkeys(
  overrides: HotkeyOverrides = {},
): Record<HotkeyCommandId, string | null> {
  const result = {} as Record<HotkeyCommandId, string | null>
  for (const cmd of HOTKEY_COMMANDS) {
    if (Object.prototype.hasOwnProperty.call(overrides, cmd.id)) {
      const val = overrides[cmd.id]
      result[cmd.id] = val === null ? null : normalizeHotkeyCombo(val) ?? cmd.defaultCombo
    } else {
      result[cmd.id] = cmd.defaultCombo
    }
  }
  return result
}

export function isCommandCustomized(overrides: HotkeyOverrides, id: HotkeyCommandId): boolean {
  if (!Object.prototype.hasOwnProperty.call(overrides, id)) return false
  const def = getHotkeyCommand(id)
  return overrides[id] !== def.defaultCombo
}

export function setCommandHotkey(
  overrides: HotkeyOverrides,
  id: HotkeyCommandId,
  combo: string,
): HotkeyOverrides {
  const normalized = normalizeHotkeyCombo(combo)
  if (!normalized) return overrides
  const next: HotkeyOverrides = { ...overrides }
  const def = getHotkeyCommand(id)
  if (normalized === def.defaultCombo) {
    delete next[id]
  } else {
    next[id] = normalized
  }
  return next
}

export function clearCommandHotkey(
  overrides: HotkeyOverrides,
  id: HotkeyCommandId,
): HotkeyOverrides {
  return {
    ...overrides,
    [id]: null,
  }
}

export function resetCommandHotkey(
  overrides: HotkeyOverrides,
  id: HotkeyCommandId,
): HotkeyOverrides {
  const next: HotkeyOverrides = { ...overrides }
  delete next[id]
  return next
}

export function resetAllHotkeys(): HotkeyOverrides {
  return {}
}

export function findHotkeyConflicts(
  overrides: HotkeyOverrides = {},
): Record<string, HotkeyCommandId[]> {
  const effective = getEffectiveHotkeys(overrides)
  const buckets = new Map<string, HotkeyCommandId[]>()
  for (const cmd of HOTKEY_COMMANDS) {
    const combo = effective[cmd.id]
    if (!combo) continue
    const list = buckets.get(combo) ?? []
    list.push(cmd.id)
    buckets.set(combo, list)
  }
  const conflicts: Record<string, HotkeyCommandId[]> = {}
  for (const [combo, ids] of buckets.entries()) {
    if (ids.length > 1) {
      conflicts[combo] = ids
    }
  }
  return conflicts
}

export function getConflictsForCommand(
  overrides: HotkeyOverrides,
  id: HotkeyCommandId,
): HotkeyCommandId[] {
  const effective = getEffectiveHotkeys(overrides)
  const combo = effective[id]
  if (!combo) return []
  const conflicts = findHotkeyConflicts(overrides)[combo]
  if (!conflicts) return []
  return conflicts.filter((other) => other !== id)
}

/**
 * Assigns `combo` to `id` and unbinds (`null`) every other command currently bound to `combo`.
 */
export function overrideCommandHotkeyResolvingConflicts(
  overrides: HotkeyOverrides,
  id: HotkeyCommandId,
  combo: string,
): HotkeyOverrides {
  const normalized = normalizeHotkeyCombo(combo)
  if (!normalized) return overrides
  const effective = getEffectiveHotkeys(overrides)
  let next = setCommandHotkey(overrides, id, normalized)
  for (const cmd of HOTKEY_COMMANDS) {
    if (cmd.id !== id && effective[cmd.id] === normalized) {
      next = clearCommandHotkey(next, cmd.id)
    }
  }
  return next
}

export function matchHotkeyCommand(
  event: HotkeyKeyboardEventLike,
  overrides: HotkeyOverrides,
  platform: HotkeyPlatform = "windows",
  options: { recording?: boolean } = {},
): HotkeyCommandId | null {
  if (options.recording || isHotkeyRecordingActive()) return null
  if (isHotkeyComposingEvent(event)) return null

  const pressedCombo = extractHotkeyComboFromEvent(event, platform)
  if (!pressedCombo) return null

  const editable = isEditableEventTarget(event.target ?? null)
  const effective = getEffectiveHotkeys(overrides)

  for (const cmd of HOTKEY_COMMANDS) {
    if (effective[cmd.id] !== pressedCombo) continue
    if (editable) {
      // Never intercept plain keys or Shift-only keys while typing in an input/textarea/contenteditable.
      if (!cmd.allowInInput || !hasNonShiftModifier(pressedCombo)) {
        continue
      }
    }
    return cmd.id
  }
  return null
}

export function filterHotkeyCommands(
  query: string,
  overrides: HotkeyOverrides,
  platform: HotkeyPlatform = "windows",
): HotkeyCommandDefinition[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return [...HOTKEY_COMMANDS]
  const effective = getEffectiveHotkeys(overrides)
  const tokens = trimmed.split(/\s+/).filter(Boolean)
  return HOTKEY_COMMANDS.filter((cmd) => {
    const comboDisplay = formatHotkeyDisplay(effective[cmd.id], platform, " ").toLowerCase()
    const comboPlus = formatHotkeyDisplay(effective[cmd.id], platform, "+").toLowerCase()
    const haystack = [
      cmd.label.toLowerCase(),
      cmd.category.toLowerCase(),
      cmd.id.toLowerCase(),
      ...cmd.keywords.map((k) => k.toLowerCase()),
      comboDisplay,
      comboPlus,
    ].join(" ")
    return tokens.every((token) => haystack.includes(token))
  })
}
