import { lstatSync, realpathSync } from "fs"
import { isAbsolute, relative, sep } from "path"
import { getAnalysisJobsStatus } from "./analysis-jobs.js"
import { getBackgroundTaskStats } from "./background-tasks.js"
import { getDailySummarySchedulerSnapshot } from "./daily-summary-scheduler.js"
import { getPersonaSnapshotSchedulerSnapshot } from "./obsidian-snapshot-scheduler.js"
import { getConversationJobsStatus } from "./conversation-jobs.js"
import {
  config,
  isSupportedProvider,
  validateRuntimeConfig,
  type RuntimeConfig,
} from "../infra/config/index.js"
import { queryOne } from "../infra/db/pool.js"

export type TelegramRuntimeStatus = "disabled" | "starting" | "running" | "failed" | "stopped"

export interface RuntimeHealthComponents {
  database: { status: "ok" | "failed" }
  llm: {
    status: "ok" | "misconfigured"
    provider: "mock" | "deepseek" | "hermes" | "unsupported"
    mode: "mock" | "real" | "agent" | "unknown"
  }
  telegram: { status: TelegramRuntimeStatus }
  obsidian: { status: "disabled" | "ok" | "unavailable" }
  analysis: {
    status: "ok" | "degraded"
    jobs: { pending: number; running: number; succeeded: number; failed: number }
  }
  conversation: {
    status: "ok" | "degraded"
    jobs: { pending: number; running: number; succeeded: number; failed: number }
  }
  daily_summary: {
    status: "disabled" | "idle" | "running" | "failed" | "stopped"
    targetDate: string | null
    lastCompletedDate: string | null
    nextRunAt: string | null
    failureCount: number
    runs: { pending: number; running: number; succeeded: number; failed: number }
  }
  persona_snapshot: {
    status: "disabled" | "idle" | "running" | "failed" | "stopped"
    targetDate: string | null
    lastCompletedDate: string | null
    nextRunAt: string | null
    failureCount: number
    runs: { pending: number; running: number; succeeded: number; failed: number }
  }
  background_tasks: {
    status: "ok" | "busy"
    pending: number
  }
}

export interface RuntimeHealthSnapshot {
  status: "ok" | "degraded" | "not_ready"
  ready: boolean
  components: RuntimeHealthComponents
}

let telegramRuntimeStatus: TelegramRuntimeStatus = config.telegramToken ? "stopped" : "disabled"

export const getTelegramRuntimeStatus = () => telegramRuntimeStatus

export function setTelegramRuntimeStatus(status: TelegramRuntimeStatus): void {
  telegramRuntimeStatus = status
}

export function getRuntimeHealthSnapshot(): RuntimeHealthSnapshot {
  return readRuntimeHealth().health
}

function readRuntimeHealth() {
  const database = getDatabaseStatus()
  const analysis = tryRead(getAnalysisJobsStatus)
  const conversation = tryRead(getConversationJobsStatus)
  const background = tryRead(getBackgroundTaskStats)
  // Keep legacy numeric counters on the probes. The status read model preserves unknowns.
  const pendingBackgroundTasks = background?.pending ?? 0
  const dailySummary = getDailySummarySchedulerSnapshot()
  const personaSnapshot = getPersonaSnapshotSchedulerSnapshot()
  const health = summarizeRuntimeHealth({
    database: { status: database.status },
    llm: getLlmStatus(config),
    telegram: { status: telegramRuntimeStatus },
    obsidian: getObsidianStatus(config),
    analysis: {
      status: analysis?.failed ? "degraded" : "ok",
      jobs: analysis ?? { pending: 0, running: 0, succeeded: 0, failed: 0 },
    },
    conversation: {
      status: conversation?.failed ? "degraded" : "ok",
      jobs: conversation ?? { pending: 0, running: 0, succeeded: 0, failed: 0 },
    },
    daily_summary: dailySummary,
    persona_snapshot: personaSnapshot,
    background_tasks: {
      status: pendingBackgroundTasks > 0 ? "busy" : "ok",
      pending: pendingBackgroundTasks,
    },
  })
  return { health, sqliteConnected: database.connected, analysis, conversation, background }
}

export function getRuntimeStatusSnapshot(apiListening: boolean) {
  const { health, sqliteConnected, analysis, conversation, background } = readRuntimeHealth()
  const { llm, telegram, daily_summary, persona_snapshot } = health.components
  return {
    health,
    background,
    runtime: {
      apiListening,
      timeZone: tryRead(() => new Intl.DateTimeFormat("en", { timeZone: config.timeZone }).resolvedOptions().timeZone),
      sqliteConnected,
    },
    llm: { provider: llm.provider, model: publicModel(llm.provider), ready: llm.status === "ok" },
    telegram: {
      configured: Boolean(config.telegramToken),
      enabled: telegram.status !== "disabled" && telegram.status !== "stopped",
      status: telegram.status,
      running: telegram.status === "running",
    },
    schedulers: {
      dailySummary: schedulerStatus(config.dailySummaryEnabled, daily_summary.status, "daily_summary_runs"),
      personaSnapshot: schedulerStatus(config.obsidianSnapshotEnabled, persona_snapshot.status, "persona_snapshot_runs"),
    },
    queues: {
      background: { pending: background?.queued ?? null, failed: background?.failed ?? null },
      analysis: { pending: analysis?.pending ?? null, failed: analysis?.failed ?? null },
      conversation: { pending: conversation?.pending ?? null, failed: conversation?.failed ?? null },
    },
  }
}

export function publicModel(provider: string): string | null {
  if (provider === "mock") return "mock"
  if (provider === "unsupported") return null
  const model = provider === "hermes" ? config.hermesModel : config.llmModel
  // A model setting is free-form. Publish only short identifiers, never URLs,
  // file paths, credentials or Telegram identities pasted into that field.
  if (!/^[a-z][a-z0-9_.-]{0,63}$/i.test(model) || /^(sk-|bearer|token|api[_-]?key)/i.test(model)) return null
  const privateValues = [
    config.openaiApiKey, config.hermesApiKey, config.analysisApiKey, config.analysisFallbackKey, config.telegramToken, config.orcaSyncToken,
    ...config.telegramAllowedChatIds.map(String),
  ]
  return privateValues.some(value => value && model.includes(value)) ? null : model
}

function schedulerStatus(
  configuredEnabled: boolean | null,
  status: RuntimeHealthComponents["daily_summary"]["status"],
  table: "daily_summary_runs" | "persona_snapshot_runs",
) {
  // updated_at can change without an attempt (e.g. startup reconfiguration).
  const lastRun = tryRead(() => queryOne<{ date: string; status: "running" | "succeeded" | "failed" }>(
    `SELECT date, status FROM ${table}
     WHERE started_at IS NOT NULL AND status IN ('running', 'succeeded', 'failed')
     ORDER BY started_at DESC, date DESC LIMIT 1`,
  ))
  return {
    configuredEnabled,
    enabled: status !== "disabled" && status !== "stopped",
    status,
    lastRun: lastRun && /^\d{4}-\d{2}-\d{2}$/.test(lastRun.date) ? lastRun : null,
  }
}

export function summarizeRuntimeHealth(components: RuntimeHealthComponents): RuntimeHealthSnapshot {
  const ready = components.database.status === "ok" && components.llm.status === "ok"
  if (!ready) return { status: "not_ready", ready, components }

  const degraded = (
    components.telegram.status === "failed" ||
    components.telegram.status === "stopped" ||
    components.obsidian.status === "unavailable" ||
    components.analysis.status === "degraded" ||
    components.conversation.status === "degraded" ||
    components.daily_summary.status === "failed" ||
    components.daily_summary.status === "stopped" ||
    components.persona_snapshot.status === "failed" ||
    components.persona_snapshot.status === "stopped"
  )
  return { status: degraded ? "degraded" : "ok", ready, components }
}

function getDatabaseStatus(): RuntimeHealthComponents["database"] & { connected: boolean } {
  try {
    const row = queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count
       FROM sqlite_master
       WHERE type = 'table'
         AND name IN (
           'events', 'profile', 'topics', 'timeline_events', 'daily_notes',
           'analysis_jobs', 'conversation_jobs', 'daily_summary_runs', 'persona_snapshot_runs', 'memory_proposals',
           'memory_search', 'projects', 'working_state', 'todos',
           'calendar_tags', 'calendar_events', 'background_jobs'
         )`,
    )
    return { status: Number(row?.count) === 17 ? "ok" : "failed", connected: row !== null }
  } catch {
    return { status: "failed", connected: false }
  }
}

function getLlmStatus(runtimeConfig: RuntimeConfig): RuntimeHealthComponents["llm"] {
  const provider = isSupportedProvider(runtimeConfig.llmProvider) ? runtimeConfig.llmProvider : "unsupported"
  const mode = provider === "mock" ? "mock" : provider === "deepseek" ? "real" : provider === "hermes" ? "agent" : "unknown"
  const errors = validateRuntimeConfig(runtimeConfig, { requireLlm: provider === "deepseek" || provider === "hermes" })
  const misconfigured = errors.some((error) => (
    error.startsWith("LLM_PROVIDER") || error.startsWith("OPENAI_API_KEY") || error.startsWith("HERMES_")
  ))
  return {
    status: misconfigured ? "misconfigured" : "ok",
    provider,
    mode,
  }
}

function getObsidianStatus(runtimeConfig: RuntimeConfig): RuntimeHealthComponents["obsidian"] {
  if (!runtimeConfig.obsidianVaultPath) return { status: "disabled" }

  try {
    const vaultRoot = realpathSync(runtimeConfig.obsidianVaultPath)
    if (!lstatSync(vaultRoot).isDirectory()) return { status: "unavailable" }
    const projectRoot = realpathSync(process.cwd())
    const fromProject = relative(projectRoot, vaultRoot)
    const insideProject = fromProject === "" || (
      fromProject !== ".." &&
      !fromProject.startsWith(`..${sep}`) &&
      !isAbsolute(fromProject)
    )
    return { status: insideProject ? "unavailable" : "ok" }
  } catch {
    return { status: "unavailable" }
  }
}

function tryRead<T>(read: () => T): T | null {
  try {
    return read()
  } catch {
    return null
  }
}
