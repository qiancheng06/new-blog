import { getPersonaJson } from "../../shared/api/personaApi"

export const MEMORY_PROPOSALS_CHANGED_EVENT = "persona-memory-proposals-change"

export function notifyMemoryProposalsChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(MEMORY_PROPOSALS_CHANGED_EVENT))
  }
}

export interface PendingMemoryProposal {
  id: string
  proposal_type: string
  proposal_key: string
  proposed_value: string
  confidence: number
  source_event_id: string
  source_text: string | null
  created_at: string
}

/**
 * Safely normalizes `GET /api/memory/proposals?status=pending` responses so
 * empty, partial, or offline states never break the home follow-up card.
 */
export function normalizePendingProposals(payload: unknown): PendingMemoryProposal[] {
  if (!payload || typeof payload !== "object") return []
  const rawItems = (payload as { items?: unknown }).items
  if (!Array.isArray(rawItems)) return []

  const items: PendingMemoryProposal[] = []
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue
    const row = raw as Record<string, unknown>
    const id = typeof row.id === "string" ? row.id.trim() : ""
    const key = typeof row.proposal_key === "string" ? row.proposal_key.trim() : ""
    const value = typeof row.proposed_value === "string" ? row.proposed_value.trim() : ""
    if (!id || (!key && !value)) continue

    items.push({
      id,
      proposal_type: typeof row.proposal_type === "string" ? row.proposal_type : "profile",
      proposal_key: key || "记忆更新",
      proposed_value: value,
      confidence: typeof row.confidence === "number" && Number.isFinite(row.confidence) ? row.confidence : 0,
      source_event_id: typeof row.source_event_id === "string" ? row.source_event_id : "",
      source_text: typeof row.source_text === "string" ? row.source_text : null,
      created_at: typeof row.created_at === "string" ? row.created_at : "",
    })
  }
  return items
}

export async function listPendingMemoryProposals(limit = 20): Promise<PendingMemoryProposal[]> {
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)))
  const response = await getPersonaJson<unknown>(`/api/memory/proposals?status=pending&limit=${safeLimit}&offset=0`)
  return normalizePendingProposals(response)
}
