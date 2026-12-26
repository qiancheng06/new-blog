import { z } from "zod"
import { queryOne, run, withImmediateTransaction } from "../infra/db/pool.js"
import { insertEvent } from "../domain/event/store.js"

export class SettingsError extends Error {
  constructor(message = "invalid_config", readonly status = 400, readonly detail?: string) { super(message) }
}

export function saved<T extends z.ZodType>(scope: string, schema: T): z.infer<T> {
  const row = queryOne<{ overrides: string }>("SELECT overrides FROM runtime_settings WHERE scope=?", [scope])
  return schema.parse(row ? JSON.parse(row.overrides) : {})
}

export function persist(scope: string, overrides: object) {
  withImmediateTransaction(() => {
    insertEvent({ source: "web", type: "runtime_settings_updated", timestamp: new Date().toISOString(),
      payload: { scope }, metadata: { visibility: "private" } })
    run(`INSERT INTO runtime_settings VALUES (?,?) ON CONFLICT(scope) DO UPDATE SET overrides=excluded.overrides`,
      [scope, JSON.stringify(overrides)])
  })
}

export function patch<T extends z.ZodType<object>>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input)
  if (!result.success || !Object.keys(result.data).length) throw new SettingsError()
  return result.data
}

export function sources(defaults: object, overrides: object) {
  return Object.fromEntries(Object.keys(defaults).map(k => [k, Object.hasOwn(overrides, k) ? "db" : "env"]))
}
