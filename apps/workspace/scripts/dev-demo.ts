import { spawn, spawnSync, type ChildProcess } from "child_process"

interface Service {
  name: string
  script: string
  readyUrl: string
  verify?: (response: Response) => Promise<boolean>
}

const services: Service[] = [
  {
    name: "Persona API",
    script: "dev:backend:mock",
    readyUrl: "http://127.0.0.1:3001/ready",
    async verify(response) {
      const { components } = await response.json() as {
        components?: { llm?: { mode?: string }; telegram?: { status?: string } }
      }
      return components?.llm?.mode === "mock" && components.telegram?.status === "disabled"
    },
  },
  {
    name: "Workspace dev server",
    script: "dev",
    readyUrl: "http://127.0.0.1:5173/api/persona/runtime",
    async verify(response) {
      return (await response.json() as { mockDemo?: boolean }).mockDemo === true
    },
  },
  {
    name: "Blog dev server",
    script: "dev:blog",
    readyUrl: "http://127.0.0.1:5175/",
  },
]

const children: ChildProcess[] = []
const npmCli = process.env.npm_execpath
if (!npmCli) throw new Error("Start the demo with npm run dev:mock")

try {
  const missing: Service[] = []
  for (const service of services) {
    if (!await isReady(service)) missing.push(service)
    else console.log(`${service.name} already ready at ${service.readyUrl}`)
  }
  for (const service of missing) {
    console.log(`starting ${service.name}: npm run ${service.script}`)
    const child = spawn(process.execPath, [npmCli, "run", service.script], {
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...process.env,
        PERSONA_DEMO: "mock",
        API_PORT: "3001",
        NEXT_PUBLIC_PERSONA_API_BASE: "http://127.0.0.1:3001",
      },
    })
    children.push(child)
    child.on("exit", (code) => {
      if (code) console.error(`${service.name} exited with code ${code}`)
    })
  }
  for (const service of services) {
    await waitForReady(service)
  }

  console.log("")
  console.log("local demo ready")
  console.log("- Workspace: http://127.0.0.1:5173/")
  console.log("- Blog: http://127.0.0.1:5175/")
  console.log("- Persona API: http://127.0.0.1:3001/api/status")
  console.log("")
  console.log("Press Ctrl+C to stop services started by this command.")
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  shutdown(1)
}

process.on("SIGINT", () => shutdown(0))
process.on("SIGTERM", () => shutdown(0))

if (children.length > 0) {
  await new Promise<void>(() => {
    // Keep the parent process alive while child services run.
  })
}

async function waitForReady(service: Service): Promise<void> {
  const deadline = Date.now() + 45_000

  while (Date.now() < deadline) {
    if (await isReady(service)) return
    await delay(1_000)
  }

  throw new Error(`${service.name} did not become ready at ${service.readyUrl}`)
}

async function isReady(service: Service): Promise<boolean> {
  const response = await fetch(service.readyUrl, {
    signal: AbortSignal.timeout(3_000),
    redirect: "manual",
  }).catch(() => null)
  if (!response) return false
  if (service.verify && (!response.ok || !await service.verify(response).catch(() => false))) {
    throw new Error(`${service.name} at ${service.readyUrl} is not a verified mock demo. Stop it before starting dev:mock.`)
  }
  if (!service.verify) await response.body?.cancel()
  return response.ok
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function shutdown(code: number): never {
  for (const child of children) {
    if (child.killed) continue
    if (process.platform === "win32" && child.pid) {
      spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" })
    } else {
      child.kill()
    }
  }
  process.exit(code)
}
