export type WorkspaceTheme = "light" | "dark" | "system"
export type WorkspaceHomeLayout = "today-center" | "agent-center"

export interface WorkspaceAppearanceConfig {
  theme: WorkspaceTheme
  accentHue: number
  motion: boolean
  homeLayout: WorkspaceHomeLayout
  sidebarCollapsed: boolean
  sidebarProjectsCollapsed: boolean
}

export const WORKSPACE_APPEARANCE_KEY = "persona-workspace-appearance"
export const WORKSPACE_APPEARANCE_CHANGE_EVENT = "persona-appearance-change"

export const defaultWorkspaceAppearance: WorkspaceAppearanceConfig = {
  theme: "light",
  accentHue: 260,
  motion: true,
  homeLayout: "today-center",
  sidebarCollapsed: false,
  sidebarProjectsCollapsed: false,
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

export function parseWorkspaceAppearance(value: string | null): WorkspaceAppearanceConfig {
  if (!value) return defaultWorkspaceAppearance

  try {
    const parsed = JSON.parse(value) as Partial<WorkspaceAppearanceConfig>
    if (!parsed || typeof parsed !== "object") return defaultWorkspaceAppearance
    return {
      theme: parsed.theme === "dark" || parsed.theme === "system" ? parsed.theme : "light",
      accentHue: clamp(Number(parsed.accentHue) >= 250 ? Number(parsed.accentHue) : defaultWorkspaceAppearance.accentHue, 250, 270),
      motion: parsed.motion !== false,
      homeLayout: normalizeWorkspaceHomeLayout(parsed.homeLayout),
      sidebarCollapsed: normalizeWorkspaceBoolean(parsed.sidebarCollapsed, defaultWorkspaceAppearance.sidebarCollapsed),
      sidebarProjectsCollapsed: normalizeWorkspaceBoolean(
        parsed.sidebarProjectsCollapsed,
        defaultWorkspaceAppearance.sidebarProjectsCollapsed,
      ),
    }
  } catch {
    return defaultWorkspaceAppearance
  }
}

export function readWorkspaceAppearance(
  storage: Pick<Storage, "getItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
): WorkspaceAppearanceConfig {
  if (!storage) return defaultWorkspaceAppearance
  try {
    return parseWorkspaceAppearance(storage.getItem(WORKSPACE_APPEARANCE_KEY))
  } catch {
    return defaultWorkspaceAppearance
  }
}

export function saveWorkspaceAppearance(
  config: WorkspaceAppearanceConfig,
  storage: Pick<Storage, "setItem"> | null = typeof window !== "undefined" ? window.localStorage : null,
  eventTarget: Pick<EventTarget, "dispatchEvent"> | null = typeof window !== "undefined" ? window : null,
): WorkspaceAppearanceConfig {
  const normalized: WorkspaceAppearanceConfig = {
    theme: config.theme === "dark" || config.theme === "system" ? config.theme : "light",
    accentHue: clamp(Number(config.accentHue) >= 250 ? Number(config.accentHue) : defaultWorkspaceAppearance.accentHue, 250, 270),
    motion: config.motion !== false,
    homeLayout: normalizeWorkspaceHomeLayout(config.homeLayout),
    sidebarCollapsed: normalizeWorkspaceBoolean(config.sidebarCollapsed, defaultWorkspaceAppearance.sidebarCollapsed),
    sidebarProjectsCollapsed: normalizeWorkspaceBoolean(
      config.sidebarProjectsCollapsed,
      defaultWorkspaceAppearance.sidebarProjectsCollapsed,
    ),
  }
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))
}
