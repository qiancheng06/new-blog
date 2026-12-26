import { z } from "zod"
import { config } from "../infra/config/index.js"
import { queryOne } from "../infra/db/pool.js"
import { timeField } from "../domain/study/time.js"
import { getDailySummarySchedulerSnapshot, startDailySummaryScheduler } from "./daily-summary-scheduler.js"
import { getPersonaSnapshotSchedulerSnapshot, startPersonaSnapshotScheduler } from "./obsidian-snapshot-scheduler.js"
import { patch, persist, saved, SettingsError, sources } from "./runtime-settings.js"

const schema = z.strictObject({ enabled: z.boolean(), scheduleTime: timeField }).partial()
const tasks = {
  daily_summary: { start: startDailySummaryScheduler, snapshot: getDailySummarySchedulerSnapshot, table: "daily_summary_runs" },
  obsidian_snapshot: { start: startPersonaSnapshotScheduler, snapshot: getPersonaSnapshotSchedulerSnapshot, table: "persona_snapshot_runs" },
}
type Id = keyof typeof tasks
const ids = Object.keys(tasks) as Id[]
const controllers = new Map<Id, ReturnType<typeof startDailySummaryScheduler>>()
const manual = new Set<Id>()

function configure(id: Id, values: z.infer<typeof schema>) {
  if (id === "daily_summary") {
    config.dailySummaryEnabled = values.enabled ?? config.dailySummaryEnabled
    config.dailySummaryTime = values.scheduleTime ?? config.dailySummaryTime
  } else {
    config.obsidianSnapshotEnabled = values.enabled ?? config.obsidianSnapshotEnabled
    config.obsidianSnapshotTime = values.scheduleTime ?? config.obsidianSnapshotTime
  }
}

export function loadSchedulers() {
  for (const id of ids) configure(id, saved(id, schema))
}

function state(id: Id) {
  const { snapshot, table } = tasks[id]
  const { nextRunAt } = snapshot()
  const settings = id === "daily_summary"
    ? { enabled: !!config.dailySummaryEnabled, scheduleTime: config.dailySummaryTime }
    : { enabled: !!config.obsidianSnapshotEnabled, scheduleTime: config.obsidianSnapshotTime }
  const row = queryOne(`SELECT started_at,status,error_code FROM ${table} WHERE started_at IS NOT NULL
    ORDER BY started_at DESC,date DESC LIMIT 1`)
  return { id, ...settings, source: sources(settings, saved(id, schema)),
    lastRunAt: row?.started_at ?? null, lastStatus: row?.status ?? null, lastError: row?.error_code || null, nextRunAt }
}

export const schedulers = () => ids.map(state)

function reset(id: Id, catchUp: boolean) {
  controllers.get(id)?.stop()
  const { enabled, scheduleTime } = state(id)
  controllers.set(id, tasks[id].start({ enabled, localTime: scheduleTime, catchUp }))
}

export function startSchedulers() {
  for (const id of ids) reset(id, true)
}

export function stopSchedulers() {
  for (const controller of controllers.values()) controller.stop()
  controllers.clear()
}

function available(name: string) {
  const id = ids.find(value => value === name)
  if (!id) throw new SettingsError("unknown_scheduler", 404)
  if (manual.has(id) || tasks[id].snapshot().status === "running") throw new SettingsError("scheduler_busy", 409)
  return id
}

export function updateScheduler(name: string, body: unknown) {
  const id = available(name)
  const next = { ...saved(id, schema), ...patch(schema, body) }
  if (id === "obsidian_snapshot" && next.enabled && !config.obsidianVaultPath) throw new SettingsError("vault_required")
  persist(id, next)
  configure(id, next)
  reset(id, false)
  return state(id)
}

export async function runScheduler(name: string) {
  const id = available(name)
  manual.add(id)
  try {
    // Use the same durable attempts, date selection and idempotency as the timer.
    if (!controllers.has(id) || !state(id).enabled) {
      controllers.get(id)?.stop()
      controllers.set(id, tasks[id].start({ enabled: true, catchUp: false }))
    }
    await controllers.get(id)!.runNow()
    const ok = tasks[id].snapshot().status !== "failed"
    if (!state(id).enabled) reset(id, false)
    return { ok, ...state(id) }
  } finally {
    manual.delete(id)
  }
}
