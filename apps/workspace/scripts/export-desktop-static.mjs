import { spawnSync } from "node:child_process"
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
} from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

function toCanonicalPath(targetPath) {
  const resolved = resolve(targetPath)
  try {
    return realpathSync.native(resolved)
  } catch {
    return resolved
  }
}

const scriptDir = toCanonicalPath(dirname(fileURLToPath(import.meta.url)))
const workspaceDir = toCanonicalPath(resolve(scriptDir, ".."))
const repoRoot = toCanonicalPath(resolve(workspaceDir, "../.."))
const repoNodeModules = toCanonicalPath(join(repoRoot, "node_modules"))
const nextBin = toCanonicalPath(join(repoNodeModules, "next", "dist", "bin", "next"))

const REQUIRED_OUTPUT_FILES = [
  "index.html",
  join("plan", "index.html"),
  join("calendar", "index.html"),
  join("study", "index.html"),
  join("ai", "index.html"),
  join("ai", "review", "index.html"),
  join("system", "index.html"),
]

function parseOutDir(argv) {
  const baseCwd = toCanonicalPath(process.cwd())
  let outDir = join(workspaceDir, "out")
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === "--out-dir") {
      const nextValue = argv[i + 1]
      if (!nextValue) {
        throw new Error("Missing value for --out-dir")
      }
      outDir = resolve(baseCwd, nextValue)
      i += 1
    } else if (arg.startsWith("--out-dir=")) {
      const value = arg.slice("--out-dir=".length)
      if (!value) {
        throw new Error("Missing value for --out-dir")
      }
      outDir = resolve(baseCwd, value)
    }
  }
  return outDir
}

function createStagingRoot() {
  const parentDir = dirname(repoRoot)
  const prefixes = []
  if (parentDir && parentDir !== repoRoot) {
    prefixes.push(join(parentDir, "persona-workspace-desktop-export-"))
  }
  prefixes.push(join(repoRoot, ".desktop-export-staging-"))

  const failures = []
  for (const prefix of prefixes) {
    try {
      const created = mkdtempSync(prefix)
      return toCanonicalPath(created)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      failures.push(`${prefix}: ${reason}`)
    }
  }
  throw new Error(`Unable to create canonical same-drive staging directory:\n${failures.join("\n")}`)
}

function shouldCopyWorkspaceEntry(srcPath) {
  const rel = relative(workspaceDir, srcPath)
  if (!rel) return true
  const parts = rel.split(/[\\/]/g)
  const top = parts[0]
  if (top === ".next" || top === "out" || top === "node_modules" || top === ".vitepress" || top === "legacy") {
    return false
  }
  if (parts[0] === "app" && parts[1] === "api") {
    return false
  }
  return true
}

function linkDirectory(target, linkPath) {
  const canonicalTarget = toCanonicalPath(target)
  const linkType = process.platform === "win32" ? "junction" : "dir"
  symlinkSync(canonicalTarget, linkPath, linkType)
}

function safeRemoveLink(linkPath) {
  try {
    const stat = lstatSync(linkPath)
    if (!stat.isSymbolicLink()) return
    try {
      unlinkSync(linkPath)
    } catch {
      rmdirSync(linkPath)
    }
  } catch {
    // Ignore cleanup errors for missing/already-unlinked junctions.
  }
}

function verifyStaticOutput(outDir) {
  const missing = []
  for (const relPath of REQUIRED_OUTPUT_FILES) {
    if (!existsSync(join(outDir, relPath))) {
      missing.push(relPath)
    }
  }
  if (missing.length > 0) {
    throw new Error(`Desktop static export is missing required artifacts: ${missing.join(", ")}`)
  }
  if (existsSync(join(outDir, "api"))) {
    throw new Error("Desktop static export must not contain an api/ directory")
  }
}

function main() {
  if (!existsSync(repoNodeModules) || !existsSync(nextBin)) {
    throw new Error(`Cannot locate Next.js CLI at ${nextBin}. Run npm install at repository root first.`)
  }

  const targetOutDir = parseOutDir(process.argv.slice(2))
  const stagingRoot = createStagingRoot()
  const stagingWorkspace = join(stagingRoot, "apps", "workspace")
  const stagingRootNodeModules = join(stagingRoot, "node_modules")
  const stagingWorkspaceNodeModules = join(stagingWorkspace, "node_modules")

  try {
    mkdirSync(join(stagingRoot, "apps"), { recursive: true })

    // Copy root tsconfig.json and package.json so workspace tsconfig extends & ESM settings resolve identically.
    const rootTsconfig = join(repoRoot, "tsconfig.json")
    const rootPackageJson = join(repoRoot, "package.json")
    if (existsSync(rootTsconfig)) {
      cpSync(rootTsconfig, join(stagingRoot, "tsconfig.json"))
    }
    if (existsSync(rootPackageJson)) {
      cpSync(rootPackageJson, join(stagingRoot, "package.json"))
    }

    // Copy workspace sources excluding app/api, .next, out, node_modules, .vitepress, legacy.
    cpSync(workspaceDir, stagingWorkspace, {
      recursive: true,
      filter: shouldCopyWorkspaceEntry,
    })

    // Link canonical monorepo node_modules using Windows junction (no admin needed) / POSIX symlink.
    linkDirectory(repoNodeModules, stagingRootNodeModules)
    if (!existsSync(stagingWorkspaceNodeModules)) {
      linkDirectory(repoNodeModules, stagingWorkspaceNodeModules)
    }

    const env = {
      ...process.env,
      NEXT_EXPORT: "1",
      NEXT_PUBLIC_WORKSPACE_RUNTIME: "desktop",
      NEXT_PUBLIC_DESKTOP_BUNDLE: "1",
      NEXT_PUBLIC_PERSONA_RUNTIME_MODE: "external",
      NEXT_TELEMETRY_DISABLED: "1",
    }

    const buildArgs = [nextBin, "build", "--webpack", stagingWorkspace]
    console.log(
      `[export:desktop] Building static desktop bundle in ${stagingWorkspace} (node_modules -> ${repoNodeModules})...`,
    )
    const result = spawnSync(process.execPath, buildArgs, {
      cwd: stagingRoot,
      env,
      stdio: "inherit",
    })

    if (result.error) {
      const errDetails = {
        message: result.error.message,
        code: result.error.code,
        errno: result.error.errno,
        syscall: result.error.syscall,
        path: result.error.path,
        command: process.execPath,
        args: buildArgs,
        cwd: stagingRoot,
        repoNodeModules,
      }
      throw new Error(`Failed to spawn next build: ${JSON.stringify(errDetails, null, 2)}`, {
        cause: result.error,
      })
    }
    if (result.status !== 0 || result.signal) {
      throw new Error(
        `next build failed (status=${result.status}, signal=${result.signal ?? "none"}, cwd=${stagingRoot}, workspace=${stagingWorkspace}, nextBin=${nextBin}, nodeModules=${repoNodeModules})`,
      )
    }

    const stagedOutDir = join(stagingWorkspace, "out")
    if (!existsSync(stagedOutDir)) {
      throw new Error(`Expected static export output at ${stagedOutDir}, but directory does not exist`)
    }

    verifyStaticOutput(stagedOutDir)

    rmSync(targetOutDir, { recursive: true, force: true })
    mkdirSync(dirname(targetOutDir), { recursive: true })
    cpSync(stagedOutDir, targetOutDir, { recursive: true })

    verifyStaticOutput(targetOutDir)
    console.log(`[export:desktop] Verified desktop static bundle -> ${targetOutDir}`)
  } finally {
    safeRemoveLink(stagingWorkspaceNodeModules)
    safeRemoveLink(stagingRootNodeModules)
    rmSync(stagingRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

try {
  main()
} catch (error) {
  console.error("[export:desktop] Failed:", error instanceof Error ? error.stack || error.message : error)
  process.exit(1)
}
