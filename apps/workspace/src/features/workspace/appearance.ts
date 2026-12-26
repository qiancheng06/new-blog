export type WorkspaceTheme = "light" | "dark" | "system"
export type WorkspaceHomeLayout = "today-center" | "agent-center"
export type WorkspaceTodayCardKey = "todos" | "study" | "calendar"
export type SidebarSectionId = "sessions" | "projects"
export type TodayCardId = "todos" | "study" | "followup" | "calendar" | "summary"

export interface TodayColumnCards {
  left: TodayCardId[]
  right: TodayCardId[]
}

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
  sidebarSessionsCollapsed: boolean
  sidebarProjectsCollapsed: boolean
  sidebarSectionOrder: SidebarSectionId[]
  pinnedSessionIds: string[]
  sessionOrder: string[]
  pinnedProjectIds: string[]
  projectOrder: string[]
  sidebarWidth: number
  rightRailWidthToday: number
  rightRailWidthAgent: number
  todayCenterSplitPercent: number
  todayCardHeights: WorkspaceTodayCardHeights
  todayColumnCards: TodayColumnCards
  collapsedTodayCards: TodayCardId[]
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

export const DEFAULT_SIDEBAR_SECTION_ORDER: readonly SidebarSectionId[] = ["sessions", "projects"]
export const ALL_TODAY_CARD_IDS: readonly TodayCardId[] = ["todos", "study", "followup", "calendar", "summary"]
export const DEFAULT_TODAY_COLUMN_CARDS: Readonly<TodayColumnCards> = {
  left: ["todos", "study", "followup"],
  right: ["calendar", "summary"],
}

export const defaultWorkspaceAppearance: WorkspaceAppearanceConfig = {
  theme: "light",
  accentHue: 260,
  motion: true,
  homeLayout: "today-center",
  sidebarCollapsed: false,
  sidebarSessionsCollapsed: false,
  sidebarProjectsCollapsed: false,
  sidebarSectionOrder: [...DEFAULT_SIDEBAR_SECTION_ORDER],
  pinnedSessionIds: [],
  sessionOrder: [],
  pinnedProjectIds: [],
  projectOrder: [],
  sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
  rightRailWidthToday: RIGHT_RAIL_WIDTH_TODAY_DEFAULT,
  rightRailWidthAgent: RIGHT_RAIL_WIDTH_AGENT_DEFAULT,
  todayCenterSplitPercent: TODAY_SPLIT_PERCENT_DEFAULT,
  todayCardHeights: {},
  todayColumnCards: {
    left: [...DEFAULT_TODAY_COLUMN_CARDS.left],
    right: [...DEFAULT_TODAY_COLUMN_CARDS.right],
  },
  collapsedTodayCards: [],
}

function cloneDefaultAppearance(): WorkspaceAppearanceConfig {
  return {
    ...defaultWorkspaceAppearance,
    sidebarSectionOrder: [...DEFAULT_SIDEBAR_SECTION_ORDER],
    pinnedSessionIds: [],
    sessionOrder: [],
    pinnedProjectIds: [],
    projectOrder: [],
    todayCardHeights: {},
    todayColumnCards: {
      left: [...DEFAULT_TODAY_COLUMN_CARDS.left],
      right: [...DEFAULT_TODAY_COLUMN_CARDS.right],
    },
    collapsedTodayCards: [],
  }
}

export function normalizeSidebarSectionOrder(value: unknown): SidebarSectionId[] {
  const valid: SidebarSectionId[] = []
  if (Array.isArray(value)) {
    for (const item of value) {
      if ((item === "sessions" || item === "projects") && !valid.includes(item)) {
        valid.push(item)
      }
    }
  }
  for (const fallback of DEFAULT_SIDEBAR_SECTION_ORDER) {
    if (!valid.includes(fallback)) valid.push(fallback)
  }
  return valid
}

export function swapSidebarSectionOrder(order: readonly SidebarSectionId[]): SidebarSectionId[] {
  const normalized = normalizeSidebarSectionOrder(order)
  return normalized.length >= 2 ? [normalized[1]!, normalized[0]!] : [...DEFAULT_SIDEBAR_SECTION_ORDER]
}

export function normalizeStringIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of value) {
    if (typeof entry !== "string") continue
    const trimmed = entry.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

function isTodayCardId(value: unknown): value is TodayCardId {
  return value === "todos" || value === "study" || value === "followup" || value === "calendar" || value === "summary"
}

export function normalizeTodayColumnCards(value: unknown): TodayColumnCards {
  const seen = new Set<TodayCardId>()
  const left: TodayCardId[] = []
  const right: TodayCardId[] = []
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as { left?: unknown; right?: unknown }
    if (Array.isArray(record.left)) {
      for (const item of record.left) {
        if (isTodayCardId(item) && !seen.has(item)) {
          seen.add(item)
          left.push(item)
        }
      }
    }
    if (Array.isArray(record.right)) {
      for (const item of record.right) {
        if (isTodayCardId(item) && !seen.has(item)) {
          seen.add(item)
          right.push(item)
        }
      }
    }
  }
  for (const card of DEFAULT_TODAY_COLUMN_CARDS.left) {
    if (!seen.has(card)) {
      seen.add(card)
      left.push(card)
    }
  }
  for (const card of DEFAULT_TODAY_COLUMN_CARDS.right) {
    if (!seen.has(card)) {
      seen.add(card)
      right.push(card)
    }
  }
  return { left, right }
}

export function normalizeCollapsedTodayCards(value: unknown): TodayCardId[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<TodayCardId>()
  const out: TodayCardId[] = []
  for (const item of value) {
    if (isTodayCardId(item) && !seen.has(item)) {
      seen.add(item)
      out.push(item)
    }
  }
  return out
}

/**
 * Pure deterministic sorter for sidebar sessions & projects:
 * - Pinned items are always placed at the top.
 * - Both pinned zone and normal zone respect `orderedIds` independently.
 * - New or untracked items naturally append at the tail of their zone and are never dropped.
 */
export function sortWithPinAndOrder<T>(
  items: readonly T[],
  getId: (item: T) => string,
  pinnedIds: readonly string[],
  orderedIds: readonly string[],
): T[] {
  const pinnedSet = new Set(pinnedIds)
  const orderIndex = new Map<string, number>()
  orderedIds.forEach((id, idx) => {
    if (!orderIndex.has(id)) orderIndex.set(id, idx)
  })
  const pinnedFallbackIndex = new Map<string, number>()
  pinnedIds.forEach((id, idx) => {
    if (!pinnedFallbackIndex.has(id)) pinnedFallbackIndex.set(id, idx)
  })

  const pinned: Array<{ item: T; originalIndex: number; id: string }> = []
  const normal: Array<{ item: T; originalIndex: number; id: string }> = []

  items.forEach((item, originalIndex) => {
    const id = getId(item)
    if (pinnedSet.has(id)) {
      pinned.push({ item, originalIndex, id })
    } else {
      normal.push({ item, originalIndex, id })
    }
  })

  pinned.sort((a, b) => {
    const ai = orderIndex.get(a.id)
    const bi = orderIndex.get(b.id)
    if (ai !== undefined && bi !== undefined) return ai - bi
    if (ai !== undefined) return -1
    if (bi !== undefined) return 1
    const api = pinnedFallbackIndex.get(a.id) ?? Number.MAX_SAFE_INTEGER
    const bpi = pinnedFallbackIndex.get(b.id) ?? Number.MAX_SAFE_INTEGER
    if (api !== bpi) return api - bpi
    return a.originalIndex - b.originalIndex
  })

  normal.sort((a, b) => {
    const ai = orderIndex.get(a.id)
    const bi = orderIndex.get(b.id)
    if (ai !== undefined && bi !== undefined) return ai - bi
    if (ai !== undefined) return -1
    if (bi !== undefined) return 1
    return a.originalIndex - b.originalIndex
  })

  return [...pinned.map((x) => x.item), ...normal.map((x) => x.item)]
}

/**
 * Reorders `sourceId` to `targetId` strictly within the same pin zone (pinned↔pinned or normal↔normal).
 * Returns the new full order list, or `null` if crossing zones or invalid.
 */
export function reorderSidebarItemIds(
  visibleIds: readonly string[],
  pinnedIds: readonly string[],
  sourceId: string,
  targetId: string,
): string[] | null {
  if (!sourceId || !targetId || sourceId === targetId) return null
  const pinnedSet = new Set(pinnedIds)
  if (pinnedSet.has(sourceId) !== pinnedSet.has(targetId)) return null
  const fromIdx = visibleIds.indexOf(sourceId)
  const toIdx = visibleIds.indexOf(targetId)
  if (fromIdx < 0 || toIdx < 0) return null
  const next = [...visibleIds]
  const [moved] = next.splice(fromIdx, 1)
  next.splice(toIdx, 0, moved!)
  return next
}

/**
 * Moves a Today card within the same column or across left/right columns, guaranteeing
 * every card in `ALL_TODAY_CARD_IDS` appears exactly once.
 */
export function moveTodayCard(
  columns: TodayColumnCards,
  cardId: TodayCardId,
  targetColumn: "left" | "right",
  targetIndex?: number,
): TodayColumnCards {
  const normalized = normalizeTodayColumnCards(columns)
  const nextLeft = normalized.left.filter((id) => id !== cardId)
  const nextRight = normalized.right.filter((id) => id !== cardId)
  const dest = targetColumn === "left" ? nextLeft : nextRight
  const safeIndex =
    typeof targetIndex === "number" && Number.isFinite(targetIndex)
      ? Math.max(0, Math.min(dest.length, Math.trunc(targetIndex)))
      : dest.length
  dest.splice(safeIndex, 0, cardId)
  return normalizeTodayColumnCards({ left: nextLeft, right: nextRight })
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
    return cloneDefaultAppearance()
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
    sidebarSessionsCollapsed: normalizeWorkspaceBoolean(
      raw.sidebarSessionsCollapsed,
      defaultWorkspaceAppearance.sidebarSessionsCollapsed,
    ),
    sidebarProjectsCollapsed: normalizeWorkspaceBoolean(
      raw.sidebarProjectsCollapsed,
      defaultWorkspaceAppearance.sidebarProjectsCollapsed,
    ),
    sidebarSectionOrder: normalizeSidebarSectionOrder(raw.sidebarSectionOrder),
    pinnedSessionIds: normalizeStringIdList(raw.pinnedSessionIds),
    sessionOrder: normalizeStringIdList(raw.sessionOrder),
    pinnedProjectIds: normalizeStringIdList(raw.pinnedProjectIds),
    projectOrder: normalizeStringIdList(raw.projectOrder),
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
    todayColumnCards: normalizeTodayColumnCards(raw.todayColumnCards),
    collapsedTodayCards: normalizeCollapsedTodayCards(raw.collapsedTodayCards),
  }
}

export function parseWorkspaceAppearance(value: string | null): WorkspaceAppearanceConfig {
  if (!value) return cloneDefaultAppearance()

  try {
    const parsed = JSON.parse(value) as Partial<WorkspaceAppearanceConfig>
    return normalizeWorkspaceAppearance(parsed)
  } catch {
    return cloneDefaultAppearance()
  }
}

export function readWorkspaceAppearance(
  storage: Pick<Storage, "getItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
): WorkspaceAppearanceConfig {
  if (!storage) return cloneDefaultAppearance()
  try {
    return parseWorkspaceAppearance(storage.getItem(WORKSPACE_APPEARANCE_KEY))
  } catch {
    return cloneDefaultAppearance()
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

export function updateWorkspaceSidebarSessionsCollapsed(
  sidebarSessionsCollapsed: boolean,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  return saveWorkspaceAppearance(
    { ...current, sidebarSessionsCollapsed: normalizeWorkspaceBoolean(sidebarSessionsCollapsed) },
    storage,
    eventTarget,
  )
}

export function updateWorkspaceSidebarSectionOrder(
  sidebarSectionOrder: SidebarSectionId[],
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  return saveWorkspaceAppearance(
    { ...current, sidebarSectionOrder: normalizeSidebarSectionOrder(sidebarSectionOrder) },
    storage,
    eventTarget,
  )
}

export function toggleWorkspaceSidebarPin(
  kind: SidebarSectionId,
  itemId: string,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const trimmed = itemId.trim()
  const current = readWorkspaceAppearance(storage)
  if (!trimmed) return current
  const list = kind === "sessions" ? current.pinnedSessionIds : current.pinnedProjectIds
  const nextList = list.includes(trimmed)
    ? list.filter((id) => id !== trimmed)
    : [trimmed, ...list]
  return saveWorkspaceAppearance(
    kind === "sessions"
      ? { ...current, pinnedSessionIds: nextList }
      : { ...current, pinnedProjectIds: nextList },
    storage,
    eventTarget,
  )
}

export function updateWorkspaceSidebarItemOrder(
  kind: SidebarSectionId,
  orderedIds: string[],
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  const normalized = normalizeStringIdList(orderedIds)
  return saveWorkspaceAppearance(
    kind === "sessions"
      ? { ...current, sessionOrder: normalized }
      : { ...current, projectOrder: normalized },
    storage,
    eventTarget,
  )
}

export function updateWorkspaceTodayColumnCards(
  todayColumnCards: TodayColumnCards,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  return saveWorkspaceAppearance(
    { ...current, todayColumnCards: normalizeTodayColumnCards(todayColumnCards) },
    storage,
    eventTarget,
  )
}

export function toggleWorkspaceTodayCardCollapsed(
  cardId: TodayCardId,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const current = readWorkspaceAppearance(storage)
  const exists = current.collapsedTodayCards.includes(cardId)
  const nextCollapsed = exists
    ? current.collapsedTodayCards.filter((id) => id !== cardId)
    : [...current.collapsedTodayCards, cardId]
  return saveWorkspaceAppearance(
    { ...current, collapsedTodayCards: nextCollapsed },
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
