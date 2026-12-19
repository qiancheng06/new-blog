/**
 * Normalizes Next.js route pathnames so `trailingSlash: true` static exports
 * (`/plan/`, `/system/`, `/ai/review/`) match identically to Web SSR paths
 * (`/plan`, `/system`, `/ai/review`), while keeping root `/` unchanged.
 */
export function normalizeWorkspacePathname(pathname: string | null | undefined): string {
  if (typeof pathname !== "string") return "/"
  const trimmed = pathname.trim()
  if (!trimmed) return "/"
  const withLeadingSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`
  const withoutTrailing = withLeadingSlash.replace(/\/+$/, "")
  return withoutTrailing || "/"
}
