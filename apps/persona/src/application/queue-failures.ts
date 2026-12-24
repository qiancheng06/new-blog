import { z } from "zod"
import { insertEvent } from "../domain/event/store.js"
import { query, run, withImmediateTransaction } from "../infra/db/pool.js"
import { retryAnalysisJob } from "./analysis-jobs.js"
import { retryBackgroundJob } from "./background-tasks.js"
import { manualRetryAllowed, retryConversationJob } from "./conversation-jobs.js"

const names = ["background", "analysis", "conversation"] as const
type Queue = typeof names[number]
type Failure = {
  id: string; queue: Queue; kind: string; attempts: number; createdAt: string; updatedAt: string
  errorMessage: string; source: string; generation: string | null
}
export class QueueInputError extends Error {}

function failures(queues: readonly Queue[], limit: number, id?: string) {
  const union = queues.map(queue => `SELECT id,'${queue}' AS queue,
    '${queue === "background" ? "memory_analysis" : queue}' AS kind,
    ${queue === "background" ? "attempts" : "attempt_count"} AS attempts,
    created_at AS createdAt,updated_at AS updatedAt,source_event_id AS source,retry_event_id AS generation,
    ${queue === "background" ? "'analysis_error'" : "error_code"} AS errorMessage
    FROM ${queue}_jobs WHERE status='failed' AND cleared_event_id IS NULL`).join(" UNION ALL ")
  return query<Failure>(`SELECT * FROM (${union}) ${id ? "WHERE id=?" : ""}
    ORDER BY updatedAt DESC,queue,id LIMIT ?`, id ? [id, limit] : [limit])
}

export function listFailures(params: URLSearchParams) {
  const parsed = z.strictObject({ queue: z.enum(["all", ...names]).default("all"),
    limit: z.coerce.number().int().min(1).max(100).default(30) }).safeParse(Object.fromEntries(params))
  if (!parsed.success) throw new QueueInputError()
  const { queue, limit } = parsed.data
  const items = failures(queue === "all" ? names : [queue], limit).map(({ source, generation, ...row }) => ({
    ...row, errorMessage: row.errorMessage || "failed",
    retryable: row.queue !== "conversation" || manualRetryAllowed(source),
  }))
  return { items, limit }
}

export async function manageFailures(name: string, clear: boolean, body: unknown) {
  const input = z.union([z.strictObject({ jobId: z.string().trim().min(1).max(255) }),
    z.strictObject({ all: z.literal(true) })]).safeParse(body)
  const parsed = z.enum(names).safeParse(name)
  if (!input.success || !parsed.success) throw new QueueInputError()
  const queue = parsed.data
  const id = "jobId" in input.data ? input.data.jobId : undefined
  const rows = failures([queue], -1, id)
  const reasons = { not_failed: id && !rows.length ? 1 : 0, restricted: 0, execution_failed: 0 }
  let succeeded = 0
  for (const row of rows) {
    try {
      // A previous conversation retry may have yielded, failed again or been cleared.
      const current = failures([queue], 1, row.id)[0]
      if (!current || current.generation !== row.generation) {
        reasons.not_failed++
        continue
      }
      if (clear) {
        withImmediateTransaction(() => {
          const event = insertEvent({ source: "web", type: "queue_failure_cleared",
            timestamp: new Date().toISOString(), payload: { queue, jobId: row.id }, metadata: { visibility: "private" } })
          if (!run(`UPDATE ${queue}_jobs SET cleared_event_id=? WHERE id=? AND status='failed'
            AND cleared_event_id IS NULL AND retry_event_id IS ?`, [event.id, row.id, row.generation]).changes) {
            throw new Error("changed")
          }
        })
      } else if (queue === "conversation") {
        if (!manualRetryAllowed(row.source)) { reasons.restricted++; continue }
        await retryConversationJob(row.id)
      } else if (queue === "analysis") retryAnalysisJob(row.id)
      else retryBackgroundJob(row.id)
      succeeded++
    } catch {
      reasons.execution_failed++
    }
  }
  return { queue, succeeded, skipped: reasons.not_failed + reasons.restricted, failed: reasons.execution_failed, reasons }
}
