import {
  isDesktopBundleBuild,
  isLocalDesktopOrigin,
  type DesktopBundleLocationLike,
} from "../desktop/desktopBridge"

export type WorkspaceRuntimeMode = "desktop" | "web-portal"

export interface ResolveWorkspaceRuntimeInput {
  envRuntime?: string | null
  isDesktopBundleEnv?: boolean
  isLocalDesktopOrigin?: boolean
}

export function normalizeEnvWorkspaceRuntime(
  value?: string | null,
): WorkspaceRuntimeMode | null {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : ""
  if (normalized === "desktop") return "desktop"
  if (normalized === "web-portal") return "web-portal"
  return null
}

/**
 * Pure runtime resolver guaranteeing strict isolation between:
 * - `"desktop"`: full-featured Today workbench (local Tauri desktop bundle, `NEXT_EXPORT=1`,
 *   `tauri.localhost` / `tauri:` origins, or explicit `NEXT_PUBLIC_WORKSPACE_RUNTIME=desktop` override).
 * - `"web-portal"`: default Web SSR minimal download / pairing / rescue portal.
 */
export function resolveWorkspaceRuntimeMode(
  input: ResolveWorkspaceRuntimeInput = {},
): WorkspaceRuntimeMode {
  if (input.isLocalDesktopOrigin) {
    return "desktop"
  }
  if (input.isDesktopBundleEnv) {
    return "desktop"
  }
  if (normalizeEnvWorkspaceRuntime(input.envRuntime) === "desktop") {
    return "desktop"
  }
  return "web-portal"
}

/**
 * Compile-time / SSR-safe runtime mode (never reads `window.location`, preventing hydration mismatch).
 */
export function getBuildWorkspaceRuntimeMode(): WorkspaceRuntimeMode {
  return resolveWorkspaceRuntimeMode({
    envRuntime: process.env.NEXT_PUBLIC_WORKSPACE_RUNTIME,
    isDesktopBundleEnv: isDesktopBundleBuild(),
    isLocalDesktopOrigin: false,
  })
}

/**
 * Client-side runtime mode that additionally inspects `window.location` for local Tauri bundle origins.
 * Call inside `useEffect` or client-only handlers to preserve SSR/client initial render parity.
 */
export function detectClientWorkspaceRuntimeMode(
  locationOverride?: DesktopBundleLocationLike | null,
): WorkspaceRuntimeMode {
  const loc =
    locationOverride !== undefined
      ? locationOverride
      : typeof window !== "undefined"
        ? window.location
        : null
  return resolveWorkspaceRuntimeMode({
    envRuntime: process.env.NEXT_PUBLIC_WORKSPACE_RUNTIME,
    isDesktopBundleEnv: isDesktopBundleBuild(),
    isLocalDesktopOrigin: isLocalDesktopOrigin(loc),
  })
}
