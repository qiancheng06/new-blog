import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

const root = process.cwd()
const read = (path: string) => readFileSync(join(root, path), "utf8")
const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message)
}

const requiredFiles = [
  "Dockerfile",
  ".dockerignore",
  "deploy/nas/compose.yaml",
  "deploy/nas/compose.existing-tunnel.yaml",
  "deploy/nas/Caddyfile",
  "deploy/nas/.env.example",
  "deploy/nas/backup-sqlite.mjs",
  "deploy/nas/README.md",
  "deploy/nas/hermes-agent/Dockerfile",
  "deploy/nas/hermes-agent/persona-hardening.sh",
  "deploy/vm/deploy-release.sh",
  "deploy/orca-sync.mjs",
  "deploy/orca-sync.test.mjs",
  ".github/workflows/ci.yml",
  ".github/workflows/android.yml",
  "apps/workspace/app/manifest.ts",
  "apps/workspace/public/sw.js",
  "apps/workspace/public/icons/persona-192.png",
  "apps/workspace/public/icons/persona-512.png",
  "apps/workspace/public/icons/persona-maskable-512.png",
  "apps/workspace/public/icons/apple-touch-icon.png",
]

for (const file of requiredFiles) assert(existsSync(join(root, file)), `Missing deployment file: ${file}`)

const compose = read("deploy/nas/compose.yaml")
const existingTunnelCompose = read("deploy/nas/compose.existing-tunnel.yaml")
for (const service of ["persona-api", "workspace", "gateway", "cloudflared", "backup"]) {
  assert(compose.includes(`  ${service}:`), `Compose service missing: ${service}`)
}
assert(!/^\s+ports:/m.test(compose), "NAS services must not publish host ports")
assert(compose.includes("PERSONA_ALLOWED_ORIGINS"), "Compose must inject the exact allowed origin")
assert(compose.includes("/app/data"), "Persona SQLite directory must be a mounted data path")
assert(compose.includes("PERSONA_DATA_DIR: /app/data"), "Persona must use the mounted SQLite directory")
assert(compose.includes("condition: service_healthy"), "Dependent services must wait for health checks")
const hermesDockerfile = read("deploy/nas/hermes-agent/Dockerfile")
const pinnedHermes = "nousresearch/hermes-agent:v0.21.6@sha256:55e192fba0cd4fde61142abbff5adeacff40efdb482ccd0ff877924bd274f909"
for (const source of [compose, hermesDockerfile, read("deploy/nas/.env.example")]) {
  assert(source.includes(pinnedHermes), "Compose, image and sample environment must pin the same Hermes digest")
}
const serviceBlock = (name: string) => compose.split(`\n  ${name}:`)[1]?.split(/\n  \S/)[0] ?? ""
const hermesService = serviceBlock("hermes-agent")
const personaService = serviceBlock("persona-api")
assert(hermesService.includes('profiles: ["hermes"]'), "Hermes must remain an opt-in Compose service")
assert(hermesService.includes("pull_policy: never"), "VM CD must skip pulling the locally built Hermes image")
assert(hermesService.includes("networks: [inference]"), "Hermes must only join the inference network")
assert(personaService.includes("networks: [default, inference]"), "Persona must reach Hermes and the gateway")
assert(hermesService.includes("API_SERVER_KEY: ${HERMES_API_KEY:-}") && personaService.includes("HERMES_API_KEY: ${HERMES_API_KEY:-}"), "Persona and Hermes must share the API key")
for (const name of ["workspace", "gateway", "cloudflared", "backup"]) {
  assert(!/HERMES_API_KEY|inference/.test(serviceBlock(name)), `${name} must have no Hermes credentials or network access`)
}
assert(!/TELEGRAM|PERSONA_HERMES_GATEWAY/i.test(hermesService), "Hermes backend must not receive Telegram credentials or bridge settings")
assert(!compose.includes("TELEGRAM_INGRESS_MODE"), "Compose must not expose the unsafe Hermes Gateway ingress mode")
assert(!compose.includes("PERSONA_HERMES_GATEWAY_KEY"), "Compose must not configure the fail-open Telegram bridge")
assert(existingTunnelCompose.includes("PERSONA_GATEWAY_PORT"), "Existing Tunnel mode must publish the configured gateway port")
assert(existingTunnelCompose.includes('profiles: ["dedicated-tunnel"]'), "Existing Tunnel mode must disable the VM cloudflared connector")

const caddy = read("deploy/nas/Caddyfile")
assert(/^\s*:80\s*\{/m.test(caddy), "Gateway Caddyfile must listen on domain-agnostic :80")
assert(caddy.includes("handle_path /persona-api/*"), "Gateway must strip the Persona API prefix")
assert(caddy.includes("reverse_proxy persona-api:3001"), "Gateway Persona upstream is missing")
assert(caddy.includes("reverse_proxy workspace:5173"), "Gateway Workspace upstream is missing")
assert(!/hermes-agent|:8642/.test(caddy), "Caddy must not expose the Hermes API")

const dockerfile = read("Dockerfile")
assert(dockerfile.includes("FROM node:22-bookworm-slim"), "NAS image must use Node.js 22 on glibc Linux")
assert(dockerfile.includes("NEXT_PUBLIC_PERSONA_API_BASE=/persona-api"), "Workspace image must use the same-origin API prefix")
assert(dockerfile.includes("npm run build:backend") && dockerfile.includes("npm run build"), "NAS image must build both applications")

const hermesHardening = read("deploy/nas/hermes-agent/persona-hardening.sh")
assert(hermesDockerfile.includes("ENV S6_BEHAVIOUR_IF_STAGE2_FAILS=2"), "s6 must abort startup if Hermes hardening fails")
assert(hermesDockerfile.includes("persona-hardening.sh /etc/cont-init.d/"), "The image must install Hermes startup restrictions")
assert(hermesHardening.includes("memory.memory_enabled false") && hermesHardening.includes("memory.user_profile_enabled false"), "Hermes must not maintain its own memory or profile")
assert(hermesHardening.includes("agent.disabled_toolsets '[memory]'"), "Hermes must disable memory tools")
assert(hermesHardening.includes("auxiliary.title_generation.enabled false"), "Hermes must not send Persona messages to an auxiliary title model")
assert(hermesHardening.includes("platforms.telegram.enabled false"), "Hermes backend must explicitly disable the Telegram platform")
assert(hermesHardening.includes("platform_toolsets.telegram '[]'"), "Hermes backend must remove Telegram platform tools")
assert(hermesHardening.includes("platform_toolsets.api_server '[no_mcp]'"), "Hermes API Server must not expose MCP tools")

const dockerignore = read(".dockerignore")
for (const protectedPath of [".env", "**/.env", "**/.env.*", "data", "apps/workspace/public/data"]) {
  assert(dockerignore.split(/\r?\n/).includes(protectedPath), `Docker context must exclude ${protectedPath}`)
}

const workflow = read(".github/workflows/ci.yml")
const verifyJob = workflow.split("\n  verify:")[1]?.split("\n  nas-image:")[0] ?? ""
const imageJob = workflow.split("\n  nas-image:")[1]?.split("\n  deploy-vm:")[0] ?? ""
const deployJob = workflow.split("\n  deploy-vm:")[1]?.split("\n  deploy-clients:")[0] ?? ""
const releaseCheck = imageJob.indexOf("git merge-base --is-ancestor HEAD refs/remotes/origin/master")
assert(verifyJob.includes("npm run verify:ci"), "CI verify job must run npm run verify:ci")
assert(workflow.includes("actions/checkout@v7") && !workflow.includes("actions/checkout@v4"), "ci.yml must use Node 24 actions/checkout@v7")
assert(verifyJob.includes("actions/setup-node@v7") && !workflow.includes("actions/setup-node@v4"), "ci.yml must use Node 24 actions/setup-node@v7")
assert(imageJob.includes("docker/setup-buildx-action@v4") && !workflow.includes("docker/setup-buildx-action@v3"), "ci.yml must use docker/setup-buildx-action@v4")
assert(imageJob.includes("docker/login-action@v4") && deployJob.includes("docker/login-action@v4") && !workflow.includes("docker/login-action@v3"), "ci.yml must use docker/login-action@v4")
assert(imageJob.includes("docker/metadata-action@v6") && !workflow.includes("docker/metadata-action@v5"), "ci.yml must use docker/metadata-action@v6")
assert(imageJob.includes("docker/build-push-action@v7") && !workflow.includes("docker/build-push-action@v6"), "ci.yml must use docker/build-push-action@v7")
assert(
  imageJob.includes("docker compose --env-file deploy/nas/.env.example -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml config --quiet"),
  "ci.yml nas-image must validate standard Compose with config --quiet",
)
assert(
  imageJob.includes("docker compose --env-file deploy/nas/.env.example -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml --profile hermes config --quiet"),
  "ci.yml nas-image must validate --profile hermes Compose with config --quiet",
)
assert(imageJob.includes("fetch-depth: 0") && imageJob.includes("if: startsWith(github.ref, 'refs/tags/')"), "Release verification needs tag history")
assert(releaseCheck >= 0 && releaseCheck < imageJob.indexOf("docker/build-push-action"), "Only commits from master may publish release images")
assert(deployJob.includes("if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')") &&
  deployJob.includes("needs: [nas-image, build-android-release, build-windows-release]"), "Joint deployment requires verified image and both builds")
const clientsJob = workflow.split("\n  deploy-clients:")[1]?.split("\n  build-android-release:")[0] ?? ""
assert(imageJob.includes("if: github.event_name != 'workflow_dispatch'"), "Manual releases must skip image builds")
assert(clientsJob.includes("github.ref == 'refs/heads/master'") && clientsJob.includes("needs.verify.result == 'success'") &&
  clientsJob.includes("--clients-only") && !clientsJob.includes("docker/"), "Client-only deployment requires verified master")
for (const platform of ["android", "windows"]) {
  const build = workflow.split("\n  build-" + platform + "-release:")[1]?.split("\n  build-")[0] ?? ""
  assert(build.includes("needs.nas-image.result == 'success'") && build.includes("github.ref == 'refs/heads/master'") &&
    build.includes("inputs.operation == 'publish' && inputs." + platform + "_version != ''") &&
    clientsJob.includes("needs.build-" + platform + "-release.result == 'success'") &&
    clientsJob.includes("if: inputs.operation == 'publish' && inputs." + platform + "_version != ''"),
    "Only selected, verified client builds may reach production: " + platform)
}
for (const job of [clientsJob, deployJob]) {
  assert(job.includes("environment: production") && job.includes("group: persona-production"), "Production approval and serialization required")
}

const androidWorkflow = read(".github/workflows/android.yml")
assert(androidWorkflow.includes('paths: ["apps/android/**"]'), "Android workflow must stay scoped to apps/android/**")
assert(!/deploy-vm|deploy-release\.sh/.test(androidWorkflow), "Android workflow must not trigger server CD")
for (const action of [
  "actions/checkout@v7",
  "actions/setup-java@v6",
  "android-actions/setup-android@v4",
  "gradle/actions/setup-gradle@v6",
  "actions/upload-artifact@v7",
]) {
  assert(androidWorkflow.includes(action), `android.yml must use Node 24 action ${action}`)
}

const deployScript = read("deploy/vm/deploy-release.sh")
assert(!deployScript.includes("\r"), "deploy-release.sh must use LF line endings")
for (const marker of [
  "set -euo pipefail",
  "^v[0-9]+\\.[0-9]+\\.[0-9]+$",
  "flock -n 9",
  'backup_label="pre-${release_tag}"',
  "up -d --no-build --wait",
  "prev_image=",
  "ROLLBACK INSTRUCTIONS",
  '"$llm_provider" == "hermes"',
  "hermes-agent",
  "/health",
  "/api/status",
  "/api/reviews/daily",
  "/api/orca/snapshot",
  "/calendar",
  "/system",
  "http://127.0.0.1/healthz",
  "Installed package versions (P0-04)",
]) {
  assert(deployScript.includes(marker), `deploy-release.sh missing required safeguard: ${marker}`)
}

const verifyScript = read("apps/persona/scripts/verify-local.ts")
assert(/script:\s*"test:orca-sync"/.test(verifyScript) && !/script:\s*"test:orca-sync"[^}]*localOnly:\s*true/.test(verifyScript), "verify:ci must run test:orca-sync")

const serviceWorker = read("apps/workspace/public/sw.js")
assert(serviceWorker.includes('url.pathname.startsWith("/persona-api/")'), "Service Worker must keep Persona API network-only")
assert(serviceWorker.includes('url.pathname.startsWith("/api/")'), "Service Worker must keep Next API routes network-only")
assert(serviceWorker.includes('caches.match("/offline")'), "Service Worker offline navigation fallback is missing")

const manifest = read("apps/workspace/app/manifest.ts")
assert(manifest.includes('start_url: "/"'), "Installed Persona PWA must open the Workspace overview")
assert(manifest.includes('purpose: "maskable"'), "PWA maskable icon is missing")

for (const layout of ["(workspace)", "(modules)", "(ai)"]) {
  assert(read(`apps/workspace/app/${layout}/layout.tsx`).includes("<PwaRegister"), `PWA registration missing from ${layout}`)
}

const backup = read("deploy/nas/backup-sqlite.mjs")
assert(backup.includes("await db.backup"), "SQLite backups must use the consistent backup API")

console.log("deployment contract ok")
