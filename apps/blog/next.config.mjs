import { resolve } from "node:path"

const repoRoot = resolve(import.meta.dirname, "../..")

/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
}

export default nextConfig
