import type { CompanionCompletionOptions } from "../../infra/llm/deepseek.js"
import { callChatActions } from "../../infra/llm/deepseek.js"
import { config } from "../../infra/config/index.js"
import { isTodoDueDate } from "../../domain/todo/validation.js"
import { chatActionsPrompt } from "../prompts/persona.js"

export function suggestActions(
  text: string,
  date: string,
  tagId: string,
  connection: CompanionCompletionOptions,
): Promise<unknown> {
  if (config.llmProvider === "mock") {
    return Promise.resolve({ actions: mockActions(text, date, tagId) })
  }
  return callChatActions(chatActionsPrompt(date, config.timeZone, tagId), text, connection)
}

function mockActions(text: string, today: string, tagId: string) {
  const match = /^(?:请|帮我|请帮我)?\s*(加待办|安排日程|记住偏好)[\s:：，,]*(.+)$/u.exec(text.trim())
  if (!match) return []
  const [, command, content] = match
  if (command === "记住偏好") {
    const preference = /^([\w.-]+)\s*[:：=]\s*(.+)$/.exec(content)
    return [{ kind: "memoryProposal", draft: {
      key: preference?.[1] ?? "preference", proposedValue: preference?.[2] ?? content,
    } }]
  }
  const suffix = /\s+@(\d{4}-\d{2}-\d{2})$/.exec(content)
  const title = suffix ? content.slice(0, suffix.index) : content
  if (command === "加待办") {
    return [{ kind: "todo", draft: { title, ...(suffix ? { dueDate: suffix[1] } : {}) } }]
  }

  const prefix = /^(今天|明天|\d{4}-\d{2}-\d{2})\s*/.exec(title)
  const startDate = suffix?.[1] ?? (prefix?.[1] === "明天" ? nextDay(today)
    : !prefix || prefix[1] === "今天" ? today : prefix[1])
  if (!isTodoDueDate(startDate)) return []
  return [{ kind: "calendar", draft: {
    title: title.slice(prefix?.[0].length ?? 0), tagId,
    schedule: { kind: "allDay", startDate, endDate: nextDay(startDate) },
  } }]
}

function nextDay(date: string): string {
  const value = new Date(`${date}T00:00:00.000Z`)
  value.setUTCDate(value.getUTCDate() + 1)
  return value.toISOString().slice(0, 10)
}
