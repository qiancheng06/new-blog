import { mountWeixin } from "../interface/weixin/index.js"
import { initializeDb } from "../infra/db/pool.js"
import { syncKnowledgeArchive } from "../application/knowledge/archive.js"
import { startApiServer, stopApiServer, type ApiServerOptions } from "../interface/api/server.js"
import { assertRuntimeConfig, config } from "../infra/config/index.js"
import { drainBackgroundTasks } from "../application/background-tasks.js"
import { recoverAnalysisJobsAtStartup } from "../application/analysis-jobs.js"
import { recoverConversationJobsAtStartup } from "../application/conversation-jobs.js"
import { backfillTodoProjections } from "../application/todos.js"
import { backfillProjectProjections } from "../application/projects.js"
import { setTelegramRuntimeStatus } from "../application/runtime-health.js"
import { loadSchedulers, startSchedulers, stopSchedulers } from "../application/schedulers.js"
import { startMaimemoKeepalive, stopMaimemoKeepalive } from "../application/maimemo-keepalive.js"
import { loadIntegrations, setTelegramReconnect, telegramConfig } from "../application/integrations.js"
import type { Server } from "http"

type TelegramModule = typeof import("../interface/telegram/bot.js")

export interface PersonaRuntimeOptions {
  api?: ApiServerOptions
  telegram?: boolean
  dailySummary?: boolean
  obsidianSnapshot?: boolean
}

export interface PersonaRuntime {
  apiServer: Server
  stop: () => Promise<void>
}

export function startPersonaRuntime(options: PersonaRuntimeOptions = {}): PersonaRuntime {
  console.log("persona-os starting...")
  initializeDb()
  const { clearedLlm } = loadIntegrations()
  syncKnowledgeArchive(true)
  loadSchedulers()
  config.dailySummaryEnabled = options.dailySummary ?? config.dailySummaryEnabled
  config.obsidianSnapshotEnabled = options.obsidianSnapshot ?? config.obsidianSnapshotEnabled
  const shouldPoll = () => options.telegram !== false && config.llmProvider !== "mock" &&
    telegramConfig().enabled && telegramConfig().configured
  assertRuntimeConfig(config, {
    requireLlm: config.llmProvider !== "mock" && !clearedLlm,
    allowClearedLlm: clearedLlm,
    requireTelegram: shouldPoll() || options.telegram === true,
  })

  const projectBackfill = backfillProjectProjections()
  if (projectBackfill.created > 0) {
    console.log(`[project migration] restored ${projectBackfill.created} projection(s)`)
  }
  if (projectBackfill.reused > 0) {
    console.log(`[project migration] reused ${projectBackfill.reused} existing projection(s)`)
  }
  if (projectBackfill.skipped > 0) {
    console.warn(`[project migration] skipped ${projectBackfill.skipped} invalid historical Event(s)`)
  }
  const todoBackfill = backfillTodoProjections()
  if (todoBackfill.created > 0) {
    console.log(`[todo migration] restored ${todoBackfill.created} projection(s)`)
  }
  if (todoBackfill.skipped > 0) {
    console.warn(`[todo migration] skipped ${todoBackfill.skipped} invalid historical Event(s)`)
  }
  const recoveredConversationJobs = recoverConversationJobsAtStartup()
  if (recoveredConversationJobs > 0) {
    console.warn(`[conversation recovery] marked ${recoveredConversationJobs} interrupted job(s) as failed`)
  }
  const recoveredAnalysisJobs = recoverAnalysisJobsAtStartup()
  if (recoveredAnalysisJobs > 0) {
    console.warn(`[analysis recovery] marked ${recoveredAnalysisJobs} interrupted job(s) as failed`)
  }
  let stopRuntime: (() => Promise<void>) | undefined
  const apiServer = startApiServer({
    ...options.api,
    onShutdownRequest: () => { void stopRuntime?.() },
  })
  const weixin = mountWeixin()
  startSchedulers()
  startMaimemoKeepalive()
  let telegram: TelegramModule | undefined
  let closing = false
  let transition = Promise.resolve()
  function reconnect() {
    transition = transition.then(async () => {
      await telegram?.stopBot()
      if (closing || !shouldPoll()) {
        setTelegramRuntimeStatus("disabled")
        return
      }
      setTelegramRuntimeStatus("starting")
      telegram = await import("../interface/telegram/bot.js")
      if (!closing && shouldPoll()) {
        void telegram.startBot().catch(() => console.error("[telegram startup error] polling failed"))
      }
    }).catch(() => { setTelegramRuntimeStatus("failed") })
    return transition
  }
  if (options.telegram !== false) setTelegramReconnect(reconnect)
  void reconnect()

  let stopPromise: Promise<void> | null = null
  const stop = (): Promise<void> => {
    if (!stopPromise) {
      closing = true
      weixin?.close()
      setTelegramReconnect()
      stopPromise = stopPersonaRuntime(apiServer, reconnect())
    }
    return stopPromise
  }
  stopRuntime = stop

  return {
    apiServer,
    stop,
  }
}

if (process.env.PERSONA_MAIN_AUTOSTART !== "0") {
  const runtime = startPersonaRuntime()
  let shuttingDown = false

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`persona-os shutting down (${signal})...`)
    try {
      await runtime.stop()
    } catch {
      console.error("[shutdown error] runtime stop failed")
      process.exitCode = 1
    }
  }

  process.once("SIGINT", () => { void shutdown("SIGINT") })
  process.once("SIGTERM", () => { void shutdown("SIGTERM") })
}

async function stopPersonaRuntime(
  apiServer: Server,
  stopTelegram: Promise<void>,
): Promise<void> {
  stopSchedulers()
  stopMaimemoKeepalive()
  const stopResults = await Promise.allSettled([stopApiServer(apiServer), stopTelegram])

  const drainResult = await drainBackgroundTasks()
  if (!drainResult.completed) {
    console.warn(`[shutdown warning] ${drainResult.pending} background task(s) still pending after timeout`)
  }

  const failure = stopResults.find((result): result is PromiseRejectedResult => result.status === "rejected")
  if (failure) throw failure.reason
}
