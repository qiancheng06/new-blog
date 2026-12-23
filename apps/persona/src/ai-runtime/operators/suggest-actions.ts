import type { CompanionCompletionOptions } from "../../infra/llm/deepseek.js"
import { callChatActions } from "../../infra/llm/deepseek.js"
import { config } from "../../infra/config/index.js"
import { isTodoDueDate } from "../../domain/todo/validation.js"
import { addDays, zonedDateTimeToUtc } from "../../application/daily-summary.js"
import { chatActionsPrompt } from "../prompts/persona.js"

const datePattern = /今天|明天|后天|(?:本|这|下)?(?:周|星期)[一二三四五六日天]|\d{4}-\d{2}-\d{2}/u
const clockPattern = /^(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|晚)?\s*(?:(\d{1,2})(?:点(?:(半|\d{1,2})分?)?|[:：](\d{2})))?/u
const requestPrefix = /^(?:(?:请|麻烦|帮我|给我|替我|顺便|再|也|然后|另外)\s*)*/u
const deadlinePrefix = /^(?:今天|明天|后天|[本这下]?(?:星期|周)[一二三四五六日天])(?:上午|早上|下午|晚上|晚)?(?:\d{1,2}点半?)?前?\s*/u
const todoCommand = /^(?:提醒我|别忘了|(?:加|添加|记|建|创建|新增|新建)(?:一?[个条项])?\s*(?:待办|todo\b)|(?:待办|todo\b)(?=[\s:：，,]|$))[\s:：，,]*/iu
const command = /^(?:请\s*)?(?:帮我|给我|替我)?\s*(安排日程|日程|日历|记住(?:偏好)?|(?:我的?)?偏好|记录(?:一下)?|记一下|安排(?:一下)?|schedule\b|remember\b)[\s:：，,]*/iu

// An extraction cue is not authorization. Only bind a Todo to the requested
// clause, never to an unrelated calendar or preference in the same turn.
export function requestedTodos(input: string): string[] {
  const normalized = input.normalize("NFKC")
  if (/[“”「」『』‘’"\x60]|(?:^|\s)'|说[,:]|比如|例如|举例|假如|假设|如果|示例|原话|引用/u.test(normalized)) return []
  // A separate instruction after a question must have its own task.
  const text = normalized.slice(normalized.lastIndexOf("?") + 1).trim()
  if (/怎么|如何|是否|能否|可否|为什么|哪些|多少|什么|有没有|是不是|吗|不想|不必|不用|无需|不要|别再|算了|取消|撤销/u.test(text)) return []
  const requests: string[] = []
  const clauses = text.replace(/[。!]+$/, "").split(/(?<=[,。!;])/u)
  for (const [index, clause] of clauses.entries()) {
    const part = clause.trim().replace(/[,。!;]$/, "").replace(requestPrefix, "").replace(deadlinePrefix, "")
    const prefix = todoCommand.exec(part)
    if (!prefix) continue
    const task = part.slice(prefix[0].length).trim() ||
      (clause.endsWith(",") ? clauses[index + 1]?.trim().replace(/[,。!;]$/, "") : "")
    if (!task && index && index === clauses.length - 1 && /^(?:加|记|建)(?:一?[个条项])?待办$/u.test(part)) {
      requests.push(clauses.slice(0, index).join("").replace(/[,。!;]$/, ""))
    } else if (task && !/^(?:list\b|有|还剩|剩下|列表|清单|事项|功能|里|中|是|真|好|太|很|能|可以|需要|已经|已完成|该|的|和|都|多|少|不|了|吧$)|闹钟|设(?:置)?提醒|日程|日历|记住|偏好/iu.test(task)) {
      requests.push(task)
    }
  }
  return requests
}

export function hasActionCue(input: string): boolean {
  if (/不要|不用|无需|别(?:再)?(?:记|提醒|安排)|取消提醒|[吗呢][。！]?\s*$/u.test(input)) return false
  if (/[?？]/u.test(input)) return requestedTodos(input).length > 0
  if (/^(?:日程|日历|待办|安排)(?:真|好|很|太|有点|怎么|是什么|看起来|得)/u.test(input)) return false
  if (/待办|日程|日历|提醒我|记住|偏好|别忘了|\b(?:todo|schedule|remember)\b/i.test(input)) return true
  if (/^(?:请)?(?:(?:帮我|给我|替我)记录|(?:帮我|给我|替我)?(?:记一下|记录一下|安排))/u.test(input)) return true
  const date = datePattern.exec(input)
  const after = date ? input.slice(date.index + date[0].length).trim() : input.trim()
  const time = clockPattern.exec(after)![0]
  if (!date && !time) return false
  const event = after.slice(time.length).trim()
  return Boolean(event) && !/天气|心情|好累|怎么样|感觉|可能|如果|不想|没事|有空|有点/u.test(event) &&
    (command.test(input) || /^(?:有|开|去|参加|见|上课|健身|运动|跑步|买|交|出发|面试|考试|复诊|约|看电影|打球|接人)/u.test(event) ||
      /会议|大会|组会|聚餐|聚会|比赛|演出|复盘|培训|课程|预约/u.test(event))
}

export function suggestActions(
  text: string,
  date: string,
  tagId: string,
  connection: CompanionCompletionOptions,
  signal: AbortSignal,
): Promise<unknown> {
  // "记一下周六" means "记一下 / 周六", while "记录下周一" retains "下周一".
  const when = datePattern.exec(text.trim().replace(command, ""))?.[0]
  const day = when && resolveDate(when, date)
  if (day && !isTodoDueDate(day)) return Promise.resolve({ actions: [] })
  if (config.llmProvider === "mock") {
    return Promise.resolve({ actions: mockActions(text.trim(), date, day, tagId) })
  }
  const reference = when && day ? when + " = " + day : ""
  return callChatActions(chatActionsPrompt(date, config.timeZone, tagId, reference), text, connection, signal)
}

// All arithmetic is on civil dates. Only the final wall-clock time becomes an instant.
function resolveDate(when: string, today: string) {
  if (when.includes("-")) return when
  if (when === "今天") return today
  if (when === "明天" || when === "后天") return addDays(today, when === "明天" ? 1 : 2)
  const weekday = (new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7
  const target = "一二三四五六日天".indexOf(when.at(-1)!)
  const delta = Math.min(target, 6) - weekday
  return addDays(today, when.startsWith("下") ? 7 + delta : /^[本这]/.test(when) ? delta : (7 + delta) % 7)
}

function mockActions(text: string, today: string, day: string | undefined, tagId: string) {
  const match = command.exec(text) ?? todoCommand.exec(text)
  const intent = match?.[0] ?? ""
  const content = text.slice(match?.[0].length ?? 0).replace(/[。！!]+$/, "").trim()
  if (/记住|偏好|remember/i.test(intent)) {
    const preference = /^([\w.-]+)\s*[:：=]\s*(.+)$/.exec(content)
    return [{ kind: "memoryProposal", draft: {
      key: preference?.[1] ?? "preference", proposedValue: preference?.[2] ?? content,
    } }]
  }

  const requested = requestedTodos(text)[0]
  const task = requested ?? content
  const rest = task.replace(/\s+@\d{4}-\d{2}-\d{2}$/, "").replace(datePattern, "").trim().replace(/^我(?=上午|下午|早上|晚上|晚\d)/, "")
  const [, period, hours, minutes, colonMinutes] = clockPattern.exec(rest)!
  const timed = Boolean(period || hours)
  const title = rest.replace(clockPattern, "").replace(/^(?:之?前)?(?:别忘了|提醒我|记得)?\s*(?:有(?:一场|个)?)?/, "").trim()
  if (!title || (!intent && !day && !timed && !requested)) return []
  if (/待办|提醒我|别忘了|todo/i.test(text) || (!timed && !/日程|日历|安排|schedule/i.test(intent) &&
    !/大会|组会|会议|聚餐|聚会|比赛|考试|上课|演出|面试|复诊|预约/.test(title))) {
    return [{ kind: "todo", draft: { title, ...(day ? { dueDate: day } : {}) } }]
  }

  const startDate = day ?? today
  if (!timed) return [{ kind: "calendar", draft: {
    title, tagId, schedule: { kind: "allDay", startDate, endDate: addDays(startDate, 1) },
  } }]
  let hour = hours ? Number(hours) : /晚/.test(period) ? 19 : period === "下午" ? 15 : period === "中午" ? 12 : 9
  if (/下午|晚|中午/.test(period) && hour < 12) hour += 12
  if (period === "凌晨" && hour === 12) hour = 0
  const minute = minutes === "半" ? 30 : Number(minutes ?? colonMinutes ?? 0)
  if (hour > 23 || minute > 59) return []
  const timeZone = config.timeZone
  const startsAt = zonedDateTimeToUtc(startDate, timeZone, hour, minute)
  const duration = !hours && /晚/.test(period) ? 2 : 1
  const endsAt = new Date(Date.parse(startsAt) + duration * 3_600_000).toISOString()
  return [{ kind: "calendar", draft: { title, tagId, schedule: { kind: "timed", startsAt, endsAt, timeZone } } }]
}
