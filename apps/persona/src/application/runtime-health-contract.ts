import { deepStrictEqual, rejects } from "node:assert/strict"

process.env.LLM_PROVIDER = "mock"
process.env.TELEGRAM_TOKEN = ""
process.env.OBSIDIAN_VAULT_PATH = ""

const { initializeDb, run } = await import("../infra/db/pool.js")
const { config, loadRuntimeConfig } = await import("../infra/config/index.js")
const {
  getRuntimeHealthSnapshot,
  getRuntimeStatusSnapshot,
  setTelegramRuntimeStatus,
  summarizeRuntimeHealth,
} = await import("./runtime-health.js")
type RuntimeHealthComponents = import("./runtime-health.js").RuntimeHealthComponents

initializeDb()

const healthyComponents = components()
const healthy = summarizeRuntimeHealth(healthyComponents)
assert(healthy.status === "ok", "healthy runtime status must be ok")
assert(healthy.ready, "healthy runtime must be ready")

const optionalFailure = summarizeRuntimeHealth(components({
  telegram: { status: "failed" },
  obsidian: { status: "unavailable" },
  analysis: {
    status: "degraded",
    jobs: { pending: 0, running: 0, succeeded: 2, failed: 1 },
  },
  daily_summary: {
    status: "idle",
    targetDate: null,
    lastCompletedDate: "2026-07-17",
    nextRunAt: "2026-07-19T00:05:00.000Z",
    failureCount: 0,
    runs: { pending: 0, running: 0, succeeded: 1, failed: 0 },
  },
  persona_snapshot: {
    status: "idle",
    targetDate: null,
    lastCompletedDate: "2026-07-18",
    nextRunAt: "2026-07-19T00:15:00.000Z",
    failureCount: 0,
    runs: { pending: 0, running: 0, succeeded: 1, failed: 0 },
  },
}))
assert(optionalFailure.status === "degraded", "optional component failure must degrade runtime")
assert(optionalFailure.ready, "optional component failure must not block readiness")

const databaseFailure = summarizeRuntimeHealth(components({ database: { status: "failed" } }))
assert(databaseFailure.status === "not_ready", "database failure must make runtime not ready")
assert(!databaseFailure.ready, "database failure must block readiness")

const llmFailure = summarizeRuntimeHealth(components({
  llm: { status: "misconfigured", provider: "unsupported", mode: "unknown" },
}))
assert(llmFailure.status === "not_ready", "LLM misconfiguration must make runtime not ready")
assert(!llmFailure.ready, "LLM misconfiguration must block readiness")

const schedulerFailure = summarizeRuntimeHealth(components({
  daily_summary: {
    status: "failed",
    targetDate: "2026-07-17",
    lastCompletedDate: null,
    nextRunAt: "2026-07-18T00:20:00.000Z",
    failureCount: 1,
    runs: { pending: 0, running: 0, succeeded: 0, failed: 1 },
  },
}))
assert(schedulerFailure.status === "degraded", "Daily Summary failure must degrade runtime")
assert(schedulerFailure.ready, "Daily Summary failure must not block core readiness")

const snapshotFailure = summarizeRuntimeHealth(components({
  persona_snapshot: {
    status: "failed",
    targetDate: "2026-07-18",
    lastCompletedDate: null,
    nextRunAt: "2026-07-18T00:30:00.000Z",
    failureCount: 1,
    runs: { pending: 0, running: 0, succeeded: 0, failed: 1 },
  },
}))
assert(snapshotFailure.status === "degraded", "Persona Snapshot failure must degrade runtime")
assert(snapshotFailure.ready, "Persona Snapshot failure must not block core readiness")

const conversationFailure = summarizeRuntimeHealth(components({
  conversation: {
    status: "degraded",
    jobs: { pending: 0, running: 0, succeeded: 2, failed: 1 },
  },
}))
assert(conversationFailure.status === "degraded", "Conversation failure must degrade runtime")
assert(conversationFailure.ready, "Conversation failure must not block core readiness")

setTelegramRuntimeStatus("starting")
const runtimeSnapshot = getRuntimeHealthSnapshot()
assert(runtimeSnapshot.ready, "mock runtime snapshot must be ready")
assert(runtimeSnapshot.components.database.status === "ok", "runtime database component must be ok")
assert(runtimeSnapshot.components.llm.provider === "mock", "runtime LLM provider must be mock")
assert(runtimeSnapshot.components.llm.mode === "mock", "runtime LLM mode must be mock")
assert(runtimeSnapshot.components.telegram.status === "starting", "Telegram runtime status must be tracked")
assert(runtimeSnapshot.components.obsidian.status === "disabled", "empty Obsidian config must be disabled")
assert(typeof runtimeSnapshot.components.analysis.jobs.failed === "number", "analysis failed count must be numeric")
assert(typeof runtimeSnapshot.components.conversation.jobs.failed === "number", "conversation failed count must be numeric")
assert(runtimeSnapshot.components.daily_summary.status === "disabled", "Daily Summary scheduler must default to disabled in contract")
assert(typeof runtimeSnapshot.components.daily_summary.runs.failed === "number", "Daily Summary failed run count must be numeric")
assert(runtimeSnapshot.components.persona_snapshot.status === "disabled", "Snapshot scheduler must default to disabled")
assert(typeof runtimeSnapshot.components.persona_snapshot.runs.failed === "number", "Snapshot failed run count must be numeric")
assert(typeof runtimeSnapshot.components.background_tasks.pending === "number", "background task count must be numeric")
assert(!JSON.stringify(runtimeSnapshot).includes(process.cwd()), "runtime snapshot must not expose repository paths")

setTelegramRuntimeStatus("disabled")
await verifyProviderAndTelegram()
await verifySchedulers()
run("ALTER TABLE background_jobs RENAME TO unavailable_background_jobs")
try {
  const missing = getRuntimeStatusSnapshot(false)
  assert(!missing.health.ready && missing.runtime.sqliteConnected, "missing schema must block readiness only")
  deepStrictEqual(missing.queues.background, { pending: null, failed: null })
  deepStrictEqual(missing.queues.analysis, { pending: 0, failed: 0 })
  assert(!JSON.stringify(missing).includes("no such table"), "database exceptions must stay private")
} finally {
  run("ALTER TABLE unavailable_background_jobs RENAME TO background_jobs")
}
console.log("runtime health contract ok")

async function verifyProviderAndTelegram() {
  const saved = { ...config }
  const secret = "private-fixture-credential"
  try {
    Object.assign(config, loadRuntimeConfig({
      LLM_PROVIDER: "deepseek", LLM_MODEL: "deepseek-reasoner", OPENAI_API_KEY: secret,
      TELEGRAM_TOKEN: secret, TELEGRAM_ALLOWED_CHAT_IDS: "987654321", PERSONA_TIME_ZONE: "UTC",
    }))
    const { bot, startBot } = await import("../interface/telegram/bot.js")
    // Hold the adapter at initialization without opening any Telegram connection.
    bot.isRunning = () => true
    bot.start = async options => {
      await Promise.resolve()
      await options?.onStart?.({} as typeof bot.botInfo)
      assert(getRuntimeStatusSnapshot(true).telegram.running, "polling start must be reflected")
      throw new Error("fixture polling failure")
    }
    const polling = startBot()
    const starting = getRuntimeStatusSnapshot(false)
    deepStrictEqual(starting.runtime, { apiListening: false, timeZone: "UTC", sqliteConnected: true })
    deepStrictEqual(starting.llm, { provider: "deepseek", model: "deepseek-reasoner", ready: true })
    deepStrictEqual(starting.telegram, { configured: true, enabled: true, status: "starting", running: false })
    await rejects(polling, /fixture polling failure/)
    const failed = getRuntimeStatusSnapshot(true)
    assert(failed.telegram.enabled && !failed.telegram.running && failed.health.status === "degraded", "failed polling")
    for (const model of [secret, "sk-private-key", "model-987654321", "/private/models/file", "https://private.invalid"]) {
      config.llmModel = model
      assert(getRuntimeStatusSnapshot(true).llm.model === null, "unsafe model identifier was disclosed")
    }
    config.timeZone = secret
    config.llmProvider = secret
    const invalid = getRuntimeStatusSnapshot(true)
    deepStrictEqual(invalid.llm, { provider: "unsupported", model: null, ready: false })
    assert(invalid.runtime.timeZone === null, "invalid time zone must not be echoed")
    const serialized = JSON.stringify([starting, failed, invalid])
    assert(!serialized.includes(secret) && !serialized.includes("987654321"), "config values must remain private")
  } finally {
    Object.assign(config, saved)
    setTelegramRuntimeStatus("disabled")
  }
}

async function verifySchedulers() {
  const { startDailySummaryScheduler } = await import("./daily-summary-scheduler.js")
  const { startPersonaSnapshotScheduler } = await import("./obsidian-snapshot-scheduler.js")
  const now = () => new Date("2026-08-12T02:00:00.000Z")
  const daily = startDailySummaryScheduler({ enabled: true, now, archive: false })
  const snapshot = startPersonaSnapshotScheduler({
    enabled: true, now,
    archiveSnapshot: async () => { throw new Error("private-snapshot-failure") },
  })
  try {
    const running = getRuntimeStatusSnapshot(true)
    assert(running.schedulers.dailySummary.enabled && running.schedulers.personaSnapshot.enabled, "schedulers did not start")
    assert(running.schedulers.personaSnapshot.lastRun?.status === "running", "in-flight automatic run missing")
    await Promise.all([daily.runNow(), snapshot.runNow()])
    const result = getRuntimeStatusSnapshot(true)
    deepStrictEqual(result.schedulers.dailySummary.lastRun, { date: "2026-08-11", status: "succeeded" })
    deepStrictEqual(result.schedulers.personaSnapshot.lastRun, { date: "2026-08-12", status: "failed" })
    assert(result.health.ready && result.health.status === "degraded", "optional failure must not block readiness")
    assert(!JSON.stringify(result).includes("private-snapshot-failure"), "snapshot error leaked")
  } finally {
    daily.stop()
    snapshot.stop()
  }
  const stopped = getRuntimeStatusSnapshot(true).schedulers
  assert(!stopped.dailySummary.enabled && stopped.dailySummary.status === "stopped", "daily stop must be observed")
  assert(stopped.personaSnapshot.lastRun?.status === "failed", "stopping must not erase durable run state")
}

function components(overrides: Partial<RuntimeHealthComponents> = {}): RuntimeHealthComponents {
  return {
    database: { status: "ok" },
    llm: { status: "ok", provider: "mock", mode: "mock" },
    telegram: { status: "disabled" },
    obsidian: { status: "disabled" },
    analysis: {
      status: "ok",
      jobs: { pending: 0, running: 0, succeeded: 0, failed: 0 },
    },
    conversation: {
      status: "ok",
      jobs: { pending: 0, running: 0, succeeded: 0, failed: 0 },
    },
    daily_summary: {
      status: "disabled",
      targetDate: null,
      lastCompletedDate: null,
      nextRunAt: null,
      failureCount: 0,
      runs: { pending: 0, running: 0, succeeded: 0, failed: 0 },
    },
    persona_snapshot: {
      status: "disabled",
      targetDate: null,
      lastCompletedDate: null,
      nextRunAt: null,
      failureCount: 0,
      runs: { pending: 0, running: 0, succeeded: 0, failed: 0 },
    },
    background_tasks: { status: "ok", pending: 0 },
    ...overrides,
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export {}
