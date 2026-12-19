import { getEventById } from "../event/store.js"
import { deviceEventVisible, deviceSourceVisible, unsafeDisplayText } from "../event/visibility.js"

export function topicVisibility(sourceEventId?: string) {
  if (!sourceEventId || deviceSourceVisible(sourceEventId)) return "user"
  return getEventById(sourceEventId)?.source === "telegram" ? "telegram" : "private"
}

interface Projection {
  id?: string
  visibility?: string
  source_event_id?: string | null
  state_event_id?: string | null
  review_event_id?: string | null
  previous_source_event_id?: string | null
}

export function visibleMemory(row: Projection): boolean {
  if (row.visibility !== undefined && row.visibility !== "user") return false
  if (row.state_event_id && !deviceEventVisible(getEventById(row.state_event_id), 0, row.id)) return false
  if (![row.source_event_id, row.review_event_id, row.previous_source_event_id]
      .every(id => id == null || deviceSourceVisible(id))) return false
  return Object.entries(row).every(([key, value]) => {
    if (typeof value !== "string" || key === "archive_path") return true
    if (["value", "previous_value", "proposed_value"].includes(key)) value = value.replaceAll('\\"', '"')
    return !unsafeDisplayText(value)
  })
}
