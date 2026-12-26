export type WorkspaceTheme = "light" | "dark" | "system"
export type WorkspaceHomeLayout = "today-center" | "agent-center"
export type WorkspaceTodayCardKey = "todos" | "study" | "calendar"

export interface WorkspaceTodayCardHeights {
  todos?: number
  study?: number
  calendar?: number
}

export interface WorkspaceAppearanceConfig {
  theme: WorkspaceTheme
  accentHue: number
  motion: boolean
  homeLayout: WorkspaceHomeLayout
  sidebarCollapsed: boolean
  sidebarProjectsCollapsed: boolean
  sidebarWidth: number
  rightRailWidthToday: number
  rightRailWidthAgent: number
  todayCenterSplitPercent: number
  todayCardHeights: WorkspaceTodayCardHeights
}

export const WORKSPACE_APPEARANCE_KEY = "persona-workspace-appearance"
export const WORKSPACE_APPEARANCE_CHANGE_EVENT = "persona-appearance-change"

export const SIDEBAR_WIDTH_MIN = 156
export const SIDEBAR_WIDTH_MAX = 280
export const SIDEBAR_WIDTH_DEFAULT = 180
export const SIDEBAR_WIDTH_COLLAPSED = 56

export const RIGHT_RAIL_WIDTH_MIN = 260
export const RIGHT_RAIL_WIDTH_MAX = 560
export const RIGHT_RAIL_WIDTH_TODAY_DEFAULT = 364
export const RIGHT_RAIL_WIDTH_AGENT_DEFAULT = 324

export const TODAY_SPLIT_PERCENT_MIN = 35
export const TODAY_SPLIT_PERCENT_MAX = 65
export const TODAY_SPLIT_PERCENT_DEFAULT = 50

export const TODAY_CARD_HEIGHT_LIMITS: Record<WorkspaceTodayCardKey, { min: number; max: number }> = {
  todos: { min: 56, max: 460 },
  study: { min: 96, max: 540 },
  calendar: { min: 176, max: 560 },
}

export const SHELL_MIN_CENTER_WIDTH = 420
export const SHELL_LEFT_HANDLE_WIDTH = 6
export const SHELL_RIGHT_HANDLE_WIDTH = 8
export const SHELL_OUTER_RIGHT_PADDING = 8

export const defaultWorkspaceAppearance: WorkspaceAppearanceConfig = {
  theme: "light",
  accentHue: 260,
  motion: true,
  homeLayout: "today-center",
  sidebarCollapsed: false,
  sidebarProjectsCollapsed: false,
  sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
  rightRailWidthToday: RIGHT_RAIL_WIDTH_TODAY_DEFAULT,
  rightRailWidthAgent: RIGHT_RAIL_WIDTH_AGENT_DEFAULT,
  todayCenterSplitPercent: TODAY_SPLIT_PERCENT_DEFAULT,
  todayCardHeights: {},
}

export function normalizeWorkspaceHomeLayout(value: unknown): WorkspaceHomeLayout {
  return value === "agent-center" ? "agent-center" : "today-center"
}

export function toggleWorkspaceHomeLayoutValue(current: WorkspaceHomeLayout): WorkspaceHomeLayout {
  return current === "today-center" ? "agent-center" : "today-center"
}

export function normalizeWorkspaceBoolean(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback
}

export function normalizeClampedInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  return Math.round(clamp(value, min, max))
}

export function normalizeWorkspaceTodayCardHeights(value: unknown): WorkspaceTodayCardHeights {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const record = value as Record<string, unknown>
  const normalized: WorkspaceTodayCardHeights = {}
  for (const key of ["todos", "study", "calendar"] as const) {
    const raw = record[key]
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      const { min, max } = TODAY_CARD_HEIGHT_LIMITS[key]
      normalized[key] = Math.round(clamp(raw, min, max))
    }
  }
  return normalized
}

export function normalizeWorkspaceAppearance(
  raw: Partial<WorkspaceAppearanceConfig> | null | undefined,
): WorkspaceAppearanceConfig {
  if (!raw || typeof raw !== "object") {
    return { ...defaultWorkspaceAppearance, todayCardHeights: {} }
  }
  return {
    theme: raw.theme === "dark" || raw.theme === "system" ? raw.theme : "light",
    accentHue: clamp(
      typeof raw.accentHue === "number" && Number.isFinite(raw.accentHue) && raw.accentHue >= 250
        ? raw.accentHue
        : defaultWorkspaceAppearance.accentHue,
      250,
      270,
    ),
    motion: raw.motion !== false,
    homeLayout: normalizeWorkspaceHomeLayout(raw.homeLayout),
    sidebarCollapsed: normalizeWorkspaceBoolean(raw.sidebarCollapsed, defaultWorkspaceAppearance.sidebarCollapsed),
    sidebarProjectsCollapsed: normalizeWorkspaceBoolean(
      raw.sidebarProjectsCollapsed,
      defaultWorkspaceAppearance.sidebarProjectsCollapsed,
    ),
    sidebarWidth: normalizeClampedInteger(
      raw.sidebarWidth,
      SIDEBAR_WIDTH_MIN,
      SIDEBAR_WIDTH_MAX,
      SIDEBAR_WIDTH_DEFAULT,
    ),
    rightRailWidthToday: normalizeClampedInteger(
      raw.rightRailWidthToday,
      RIGHT_RAIL_WIDTH_MIN,
      RIGHT_RAIL_WIDTH_MAX,
      RIGHT_RAIL_WIDTH_TODAY_DEFAULT,
    ),
    rightRailWidthAgent: normalizeClampedInteger(
      raw.rightRailWidthAgent,
      RIGHT_RAIL_WIDTH_MIN,
      RIGHT_RAIL_WIDTH_MAX,
      RIGHT_RAIL_WIDTH_AGENT_DEFAULT,
    ),
    todayCenterSplitPercent: normalizeClampedInteger(
      raw.todayCenterSplitPercent,
      TODAY_SPLIT_PERCENT_MIN,
      TODAY_SPLIT_PERCENT_MAX,
      TODAY_SPLIT_PERCENT_DEFAULT,
    ),
    todayCardHeights: normalizeWorkspaceTodayCardHeights(raw.todayCardHeights),
  }
}

export function parseWorkspaceAppearance(value: string | null): WorkspaceAppearanceConfig {
  if (!value) return { ...defaultWorkspaceAppearance, todayCardHeights: {} }

  try {
    const parsed = JSON.parse(value) as Partial<WorkspaceAppearanceConfig>
    return normalizeWorkspaceAppearance(parsed)
  } catch {
    return { ...defaultWorkspaceAppearance, todayCardHeights: {} }
  }
}

export function readWorkspaceAppearance(
  storage: Pick<Storage, "getItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
): WorkspaceAppearanceConfig {
  if (!storage) return { ...defaultWorkspaceAppearance, todayCardHeights: {} }
  try {
    return parseWorkspaceAppearance(storage.getItem(WORKSPACE_APPEARANCE_KEY))
  } catch {
    return { ...defaultWorkspaceAppearance, todayCardHeights: {} }
  }
}

export function saveWorkspaceAppearance(
  config: WorkspaceAppearanceConfig,
  storage: Pick<Storage, "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const normalized = normalizeWorkspaceAppearance(config)
  if (storage) {
    try {
      storage.setItem(WORKSPACE_APPEARANCE_KEY, JSON.stringify(normalized))
    } catch {
      /* Ignore storage write failures in restricted environments. */
    }
  }
  if (eventTarget) {
    try {
      eventTarget.dispatchEvent(new Event(WORKSPACE_APPEARANCE_CHANGE_EVENT))
    } catch {
      /* Ignore event dispatch errors in non-browser runtimes. */
    }
  }
  return normalized
}

export function updateWorkspaceHomeLayout(
  homeLayout: WorkspaceHomeLayout,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  return saveWorkspaceAppearance(
    { ...current, homeLayout: normalizeWorkspaceHomeLayout(homeLayout) },
    storage,
    eventTarget,
  )
}

export function updateWorkspaceSidebarCollapsed(
  sidebarCollapsed: boolean,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  return saveWorkspaceAppearance(
    { ...current, sidebarCollapsed: normalizeWorkspaceBoolean(sidebarCollapsed) },
    storage,
    eventTarget,
  )
}

export function updateWorkspaceSidebarProjectsCollapsed(
  sidebarProjectsCollapsed: boolean,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  return saveWorkspaceAppearance(
    { ...current, sidebarProjectsCollapsed: normalizeWorkspaceBoolean(sidebarProjectsCollapsed) },
    storage,
    eventTarget,
  )
}

export interface WorkspacePaneLayoutPatch {
  sidebarWidth?: number
  rightRailWidthToday?: number
  rightRailWidthAgent?: number
  todayCenterSplitPercent?: number
  todayCardHeights?: WorkspaceTodayCardHeights
}

export function updateWorkspacePaneLayout(
  patch: WorkspacePaneLayoutPatch,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  return saveWorkspaceAppearance(
    {
      ...current,
      ...patch,
      todayCardHeights: patch.todayCardHeights !== undefined
        ? normalizeWorkspaceTodayCardHeights(patch.todayCardHeights)
        : current.todayCardHeights,
    },
    storage,
    eventTarget,
  )
}

export function updateWorkspaceTodayCardHeight(
  cardKey: WorkspaceTodayCardKey,
  heightPx: number | null,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  const nextHeights: WorkspaceTodayCardHeights = { ...current.todayCardHeights }
  if (heightPx === null || !Number.isFinite(heightPx) || heightPx <= 0) {
    delete nextHeights[cardKey]
  } else {
    const { min, max } = TODAY_CARD_HEIGHT_LIMITS[cardKey]
    nextHeights[cardKey] = Math.round(clamp(heightPx, min, max))
  }
  return saveWorkspaceAppearance(
    { ...current, todayCardHeights: nextHeights },
    storage,
    eventTarget,
  )
}

export function resetWorkspacePaneLayout(
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  return saveWorkspaceAppearance(
    {
      ...current,
      sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
      rightRailWidthToday: RIGHT_RAIL_WIDTH_TODAY_DEFAULT,
      rightRailWidthAgent: RIGHT_RAIL_WIDTH_AGENT_DEFAULT,
      todayCenterSplitPercent: TODAY_SPLIT_PERCENT_DEFAULT,
      todayCardHeights: {},
    },
    storage,
    eventTarget,
  )
}

export interface ShellWidthClampInput {
  viewportWidth: number
  requestedLeftWidth: number
  requestedRightWidth: number
  sidebarCollapsed: boolean
  hasRightPane: boolean
  minCenterWidth?: number
  chromeOverhead?: number
}

export interface ShellWidthClampResult {
  leftWidth: number
  rightWidth: number
  centerWidth: number
  chromeOverhead: number
  clamped: boolean
}

/**
 * Deterministically clamps effective left and right pane widths against live viewport width so
 * the center pane keeps >= minCenterWidth (default 420px) and total width never overflows viewportWidth.
 */
export function computeEffectiveShellWidths(input: ShellWidthClampInput): ShellWidthClampResult {
  const minCenter = Math.max(240, Math.round(input.minCenterWidth ?? SHELL_MIN_CENTER_WIDTH))
  const chromeOverhead = Math.max(
    0,
    Math.round(
      input.chromeOverhead
        ?? (SHELL_LEFT_HANDLE_WIDTH + SHELL_OUTER_RIGHT_PADDING + (input.hasRightPane ? SHELL_RIGHT_HANDLE_WIDTH : 0)),
    ),
  )

  const minLeft = input.sidebarCollapsed ? SIDEBAR_WIDTH_COLLAPSED : SIDEBAR_WIDTH_MIN
  const desiredLeft = input.sidebarCollapsed
    ? SIDEBAR_WIDTH_COLLAPSED
    : normalizeClampedInteger(input.requestedLeftWidth, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX, SIDEBAR_WIDTH_DEFAULT)

  const minRight = input.hasRightPane ? RIGHT_RAIL_WIDTH_MIN : 0
  const desiredRight = input.hasRightPane
    ? normalizeClampedInteger(input.requestedRightWidth, RIGHT_RAIL_WIDTH_MIN, RIGHT_RAIL_WIDTH_MAX, RIGHT_RAIL_WIDTH_TODAY_DEFAULT)
    : 0

  const safeViewport = Number.isFinite(input.viewportWidth) && input.viewportWidth > 0
    ? Math.floor(input.viewportWidth)
    : 1440

  const contentBudget = Math.max(0, safeViewport - chromeOverhead)
  const desiredSides = desiredLeft + desiredRight

  if (desiredSides + minCenter <= contentBudget) {
    return {
      leftWidth: desiredLeft,
      rightWidth: desiredRight,
      centerWidth: contentBudget - desiredSides,
      chromeOverhead,
      clamped: false,
    }
  }

  const sidesBudgetForMinCenter = Math.max(0, contentBudget - minCenter)
  const minSides = minLeft + minRight

  if (sidesBudgetForMinCenter >= minSides) {
    const leftExcess = desiredLeft - minLeft
    const rightExcess = desiredRight - minRight
    const totalExcess = leftExcess + rightExcess
    const targetExcess = sidesBudgetForMinCenter - minSides

    if (totalExcess <= 0) {
      const effLeft = minLeft
      const effRight = minRight
      return {
        leftWidth: effLeft,
        rightWidth: effRight,
        centerWidth: contentBudget - effLeft - effRight,
        chromeOverhead,
        clamped: effLeft !== desiredLeft || effRight !== desiredRight,
      }
    }

    const ratio = targetExcess / totalExcess
    const effLeft = Math.round(clamp(minLeft + leftExcess * ratio, minLeft, desiredLeft))
    const effRight = input.hasRightPane
      ? Math.floor(clamp(sidesBudgetForMinCenter - effLeft, minRight, desiredRight))
      : 0
    const centerWidth = Math.max(minCenter, contentBudget - effLeft - effRight)
    return {
      leftWidth: effLeft,
      rightWidth: effRight,
      centerWidth,
      chromeOverhead,
      clamped: effLeft !== desiredLeft || effRight !== desiredRight,
    }
  }

  // Ultra-narrow fallback: first yield center down toward a soft floor, then scale sides proportionally.
  if (contentBudget >= minSides) {
    return {
      leftWidth: minLeft,
      rightWidth: minRight,
      centerWidth: contentBudget - minSides,
      chromeOverhead,
      clamped: true,
    }
  }

  const ratio = minSides > 0 ? contentBudget / minSides : 0
  const effLeft = Math.floor(minLeft * ratio)
  const effRight = input.hasRightPane ? Math.max(0, contentBudget - effLeft) : 0
  return {
    leftWidth: effLeft,
    rightWidth: effRight,
    centerWidth: Math.max(0, contentBudget - effLeft - effRight),
    chromeOverhead,
    clamped: true,
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))
}
