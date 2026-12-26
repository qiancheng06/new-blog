import { resolve } from "node:path"

const repoRoot = resolve(import.meta.dirname, "../..")
const isStaticExport = process.env.NEXT_EXPORT === "1"
const workspaceRuntime = isStaticExport
  ? "desktop"
  : process.env.NEXT_PUBLIC_WORKSPACE_RUNTIME === "desktop"
    ? "desktop"
    : "web-portal"
const allowedDevOrigins = (process.env.PERSONA_DEV_ALLOWED_ORIGINS || "127.0.0.1,localhost")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean)
const personaDevProxyTarget = process.env.PERSONA_DEV_PROXY_TARGET?.replace(/\/$/, "")

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: isStaticExport
    ? {
        NEXT_PUBLIC_WORKSPACE_RUNTIME: "desktop",
        NEXT_PUBLIC_DESKTOP_BUNDLE: "1",
      }
    : {
        NEXT_PUBLIC_WORKSPACE_RUNTIME: workspaceRuntime,
      },
  ...(isStaticExport
    ? {
        output: "export",
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : {
        outputFileTracingRoot: repoRoot,
        turbopack: { root: repoRoot },
      }),
  allowedDevOrigins,
  devIndicators: false,
  distDir: ".next",
  reactStrictMode: true,
  typescript: {
    tsconfigPath: "tsconfig.json",
  },
  ...(isStaticExport
    ? {}
    : {
        async rewrites() {
          return personaDevProxyTarget
            ? [{ source: "/persona-api/:path*", destination: `${personaDevProxyTarget}/:path*` }]
            : []
        },
        async headers() {
          return [
            {
              source: "/sw.js",
              headers: [
                { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
                { key: "Content-Type", value: "application/javascript; charset=utf-8" },
                { key: "Service-Worker-Allowed", value: "/" },
              ],
            },
            {
              source: "/manifest.webmanifest",
              headers: [{ key: "Cache-Control", value: "public, max-age=3600" }],
            },
          ]
        },
      }),
}

export default nextConfig
