import { postPersonaJson } from "../../shared/api/personaApi"
import { notifyRuntimeWorkChanged, type RuntimeTodo } from "../workspace/runtimeWorkApi"
import { shiftLocalDateKey } from "../workspace/dateUtils"

export const lifeTitles = {
  parcel: "取件", meal: "取餐", message: "回复消息", departure: "准备出发", bill: "核对账单", reading: "阅读",
}

export function lifeDay(now = new Date()) {
  // The Shanghai study day starts at 03:00 (19:00 UTC on the previous date).
  return new Date(now.getTime() + 5 * 3_600_000).toISOString().slice(0, 10)
}

// Keep timed tasks on the study day containing their Shanghai wall-clock reminder.
export function lifeDueDate(todo: RuntimeTodo, studyDay: string) {
  return todo.reminder_time && todo.reminder_time < "03:00" ? shiftLocalDateKey(studyDay, 1) : studyDay
}

export async function confirmLifeTodo(input: {
  lifeKind: keyof typeof lifeTitles
  dueDate: string
  requestId: string
}) {
  const { lifeKind, dueDate, requestId } = input
  const result = await postPersonaJson<{ todo: RuntimeTodo; created: boolean }>("/api/todos", { lifeKind, dueDate, requestId })
  notifyRuntimeWorkChanged()
  return result
}

export async function deferLifeTodo(todo: RuntimeTodo, dueDate: string) {
  const result = await postPersonaJson<{ todo: RuntimeTodo }>(`/api/todos/${encodeURIComponent(todo.id)}/defer`,
    { from: todo.due_date, dueDate })
  notifyRuntimeWorkChanged()
  return result.todo
}
