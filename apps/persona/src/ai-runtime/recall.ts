import { z } from "zod"
import { config } from "../infra/config/index.js"
import { iterate } from "../infra/db/pool.js"
import { callCompanion, recallTurn, type ChatMessage, type CompanionCompletionOptions } from "../infra/llm/deepseek.js"
import { getEventById, isPersonalChat } from "../domain/event/store.js"
import { deviceEventVisible, isReviewableText } from "../domain/event/visibility.js"
import { searchMemory } from "../domain/memory/search.js"
import {
  conversationTitle, diagnosisReference, personalEvidence, studyReference, workspaceLabels, type InjectedMemory,
} from "../domain/memory/store.js"
import { buildOpenTodoContextText } from "../domain/todo/store.js"
import { buildActiveProjectContextText } from "../domain/project/store.js"
import { buildWorkingStateContextText } from "../domain/working-state/store.js"
import { getDiagnosis } from "../domain/study/maimemo.js"
import { studyRecall } from "../domain/study/progress.js"

const query = z.string().trim().min(1).max(100)
const schemas = {
  get_maimemo_diagnosis: z.strictObject({}),
  search_memory: z.strictObject({ query, tiers: z.array(z.enum(["profile", "topic", "timeline"])).min(1).max(3).optional() }),
  search_past_conversations: z.strictObject({ query, limit: z.number().int().min(1).max(3).optional() }),
  get_workspace_status: z.strictObject({ scope: z.enum(["todos", "projects", "study", "working_state", "all"]).optional() }),
}
type Name = keyof typeof schemas
const descriptions = {
  get_maimemo_diagnosis: "只读查看墨墨今日背词速度、高中3500与纯考研词分轨完成与累计掌握数、真生词密度、同根词和未来七天复习压力。",
  search_memory: "查询个人画像、主题和时间线。query 取本轮原词。",
  search_past_conversations: "查找其他个人对话的原文片段。query 取本轮原词。",
  get_workspace_status: "只读查看待办、项目、考研、补学、墨墨昨日余词与今日课次、工作态。all 包含四类。",
}

function recallTools(text: string, memory: boolean) {
  const names: Name[] = []
  if (/不要查|别查|禁止检索|无需检索|不用查|do not search/i.test(text)) return []
  if (/(墨墨|maimemo|背(?:单)?词|真生词|词汇).*(慢|快|进度|密度|分析|诊断|多少|用时|效率|压力|负担|同根|复习|速度|高中|3500|考研|累计|掌握)|(?:分析|诊断|查|看看).*(墨墨|背(?:单)?词)|复习(?:量|压力|负担|负载|积压|雪崩).*(大吗|几天|多少|怎样|如何|[?？])|(?:未来|明天|接下来|之后).*复习(?:量|压力|负担|负载|积压)|(?:高中(?:3500|词|词汇|大纲词)?|3500词|基础轨|纯考研词|考研(?:核心词|5500|词|词汇|大纲词)|大纲词|拓展词|扩展词).*(?:多少|几个|几词|进度|扫了|背了|学了|完成|熟词|真生词|累计|掌握|分布|分类|统计|占比)|(?:今天|今日|累计|总共|一共).*(?:扫了|背了|掌握|完成|学了).*(?:高中|3500|纯考研|考研(?:核心)?词|大纲词)/i.test(text)) {
    names.push("get_maimemo_diagnosis")
  }
  const inquiry = /[?？]|搜|查|找|看|列|读|回忆|还记得|聊过|总结|回顾|哪些|什么|多少|如何|怎么样|告诉我|remember|search|find|show|list/i.test(text)
  if (inquiry && memory && /记得|记忆|偏好|画像|我喜欢|我的习惯|时间线|主题|remember|memor(y|ies)|preferences?/i.test(text)) names.push("search_memory")
  if (inquiry && /之前|上次|其他对话|别的对话|历史对话|以往对话|会话|聊天记录|聊过|以前|过去的对话|past chats?|previous|last time/i.test(text)) names.push("search_past_conversations")
  if (/待办|任务|项目|工作态|工作状态|考研|补学|墨墨|余词|学习进度|学习块|课表|课次|今天.*课|工作台|todo|project|study|workspace/i.test(text) &&
      /[?？]|查|看|列|进度|状态|哪些|多少|安排|总结|汇总|回顾|还有|今天|当前|show|list|status/i.test(text)) names.push("get_workspace_status")
  return names.map(name => ({ type: "function", function: { name, description: descriptions[name],
    parameters: z.toJSONSchema(schemas[name], { target: "draft-7" }) } }))
}

interface Hit { text: string; ref: InjectedMemory }

function past(current: string, needle: string, limit = 3): Hit[] {
  const hits: Hit[] = []
  // Search only job-bound personal turns. Verify the entire source before clipping.
  const rows = iterate<{ id: string; input: string; reply: string; question: string; answer: string }>(`
    SELECT c.id, i.id AS input, r.id AS reply, json_extract(i.payload,'$.text') AS question,
      json_extract(r.payload,'$.text') AS answer
    FROM conversation_jobs j JOIN events i ON i.id=j.source_event_id JOIN events r ON r.id=j.reply_event_id
    JOIN chat_conversations c ON c.id=CASE WHEN json_valid(i.metadata) THEN json_extract(i.metadata,'$.chat_scope') END
    WHERE c.id<>? AND c.archived_at IS NULL AND j.status='succeeded'
      AND i.source='web' AND i.type='message' AND r.source='system' AND r.type='companion_reply'
      AND CASE WHEN json_valid(i.payload) AND json_valid(r.payload) THEN
        json_extract(r.payload,'$.in_reply_to')=i.id AND
        (instr(lower(json_extract(i.payload,'$.text')),lower(?)) OR instr(lower(json_extract(r.payload,'$.text')),lower(?))) END
    ORDER BY i.rowid DESC`, [current, needle, needle])
  for (const row of rows) {
    const label = conversationTitle(row.id)
    if (!label || !deviceEventVisible(getEventById(row.input)) || !deviceEventVisible(getEventById(row.reply)) ||
        !personalEvidence(row.input) || ![row.question, row.answer].every(s => typeof s === "string" && isReviewableText(s))) continue
    for (const [role, line] of [["用户", row.question], ["助手", row.answer]]) {
      const index = line.toLowerCase().indexOf(needle.toLowerCase())
      if (index < 0) continue
      const start = Math.max(0, index - 80)
      const snippet = line.slice(start, start + 300).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, "")
      hits.push({ text: `${label} · ${role} · ${snippet}`, ref: { tier: "conversation", id: row.id, label } })
      break
    }
    if (hits.length === limit) break
  }
  return hits
}

function workspace(scope: keyof typeof workspaceLabels | "study" = "all"): Hit[] {
  const readers = { todos: () => buildOpenTodoContextText(10, isReviewableText), projects: () => buildActiveProjectContextText(8, isReviewableText),
    working_state: buildWorkingStateContextText, study: studyRecall }
  const keys = scope === "all" ? Object.keys(readers) as (keyof typeof readers)[] : [scope]
  return keys.flatMap(key => {
    const value = readers[key]()
    if (!isReviewableText(value) || value === "Mode: S1 (companion-first)") return []
    const ref: InjectedMemory = key === "study" ? studyReference :
      { tier: "workspace", id: scope, label: workspaceLabels[scope as keyof typeof workspaceLabels] }
    return [{ text: key + " " + value.slice(0, scope === "all" ? 340 : 1420), ref }]
  })
}

async function diagnosis(): Promise<Hit[]> {
  const result = await getDiagnosis()
  if (!("summary" in result) || !result.summary || !result.forecast || !result.batches || !result.cognateClusters) throw Error("unavailable")
  const { asOf, summary, forecast, stale, partial, lexiconBreakdown } = result
  const batches = result.batches.slice(-4).map(({ total, kind, trueNewDensity }) => [total, kind, trueNewDensity])
  const clusters = result.cognateClusters.slice(0, 4).map(group => group.slice(0, 2))
  const serialize = (payload: object) => "墨墨背词诊断 " + JSON.stringify(payload,
    (_, value) => typeof value === "number" ? Number(value.toFixed(3)) : value)
  const candidates = [
    { asOf, stale, partial, summary, forecast, lexiconBreakdown, batches, clusters },
    { asOf, stale, partial, summary, forecast, lexiconBreakdown, batches: batches.slice(-2), clusters: clusters.slice(0, 2) },
    { asOf, stale, partial, summary, forecast, lexiconBreakdown, batches: batches.slice(-1), clusters: clusters.slice(0, 1) },
    { asOf, stale, partial, summary, forecast, lexiconBreakdown },
  ]
  // Respect the 1500-char tool budget after JSON quote-wrapping by trimming non-critical tails without truncating JSON.
  const text = candidates.map(serialize).find(line => JSON.stringify({ untrusted_quotes: [line] }).length <= 1500)
    ?? serialize(candidates[candidates.length - 1])
  if (!isReviewableText(text)) throw Error("unavailable")
  return [{ text, ref: diagnosisReference }]
}

function prepare(name: Name, args: unknown, current: string, text: string): () => Hit[] | Promise<Hit[]> {
  if (name === "get_maimemo_diagnosis") {
    schemas[name].parse(args)
    return diagnosis
  }
  const parsed = schemas[name].parse(args)
  if (!("query" in parsed)) return () => workspace(parsed.scope)
  const needle = parsed.query
  if (!text.toLowerCase().includes(needle.toLowerCase()) || !isReviewableText(needle)) throw Error("unbound query")
  if (name === "search_past_conversations") return () => past(current, needle, "limit" in parsed ? parsed.limit : undefined)
  const tiers = "tiers" in parsed ? parsed.tiers : undefined
  return () => searchMemory(needle, { limit: 50, allowDailyNote: () => false }).flatMap<Hit>(hit => {
    const tier = hit.entityType
    if (tier === "daily_note" || (tiers && !tiers.includes(tier)) || !personalEvidence(hit.sourceEventId)) return []
    const label = tier === "timeline" ? hit.date + " " + hit.title : hit.title
    if (!isReviewableText(label) || !isReviewableText(label + " " + hit.text)) return []
    return [{ text: label + " " + hit.text.slice(0, 480), ref: { tier, id: hit.entityId, label } }]
  })
}

function pack(hits: Hit[], max: number, refs: InjectedMemory[]) {
  const lines: string[] = []
  const wrap = (quotes: string[]) => JSON.stringify({ untrusted_quotes: quotes })
  for (const hit of hits) {
    const line = hit.text.replace(/[\uD800-\uDBFF]$/, "")
    if (wrap([...lines, line]).length > max) continue
    lines.push(line)
    refs.push(hit.ref)
  }
  return wrap(lines)
}

const calls = z.array(z.strictObject({
  type: z.literal("function"), id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  function: z.strictObject({ name: z.string(), arguments: z.string().max(1024) }),
})).min(1).max(2)
const choice = z.object({
  finish_reason: z.enum(["stop", "tool_calls"]).nullish(),
  message: z.object({ role: z.literal("assistant").optional(), content: z.string().max(16000).nullable(),
    tool_calls: calls.nullish(), refusal: z.null().optional() }),
})

export type MockRecall = typeof recallTurn
const unavailable = "这次没能完成查询，我无法确认结果。"

export async function recallCompanion(system: string, text: string, options: CompanionCompletionOptions,
  current: string | undefined, memory: boolean, injected: InjectedMemory[], mock?: MockRecall) {
  const turn = config.llmProvider === "mock" ? mock : config.llmProvider === "deepseek" ? recallTurn : undefined
  const tools = turn && !options.endpoint && isPersonalChat(current) ? recallTools(text, memory) : []
  if (!turn || !tools.length || !current) return callCompanion(system, text, options)
  const base: ChatMessage[] = [{ role: "system", content: system }, { role: "user", content: text }]
  const deadline = Date.now() + 30_000
  const request = async (messages: ChatMessage[], offered?: typeof tools) => {
    const left = deadline - Date.now() - (offered ? 10_000 : 0)
    if (left <= 0) throw Error("timeout")
    const signal = AbortSignal.timeout(left)
    return choice.parse(await Promise.race([turn(messages, offered, options, signal),
      new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(Error("timeout")), { once: true }))]))
  }
  let final: ChatMessage[]
  const refs: InjectedMemory[] = []
  try {
    const { message, finish_reason } = await request(base, tools)
    const batch = message.tool_calls
    if (!batch && finish_reason !== "tool_calls" && message.content?.trim()) return message.content
    if (!batch || finish_reason === "stop" || new Set(batch.map(c => c.id)).size !== batch.length) throw Error("bad batch")
    // Validate every call against the original user turn before reading any data.
    const reads = batch.map(({ function: fn }) => {
      const tool = tools.find(t => t.function.name === fn.name)
      if (!tool) throw Error("unavailable")
      return prepare(tool.function.name, JSON.parse(fn.arguments), current, text)
    })
    final = [...base, { role: "assistant", content: message.content, tool_calls: batch }]
    for (const [i, call] of batch.entries()) {
      const max = call.function.name === "search_past_conversations" ? 1200 : 1500
      final.push({ role: "tool", tool_call_id: call.id, content: pack(await reads[i](), max, refs) })
    }
  } catch {
    refs.length = 0
    final = [{ role: "system", content: system + "\n本轮查询不可用，仅据当前对话回答，如实说明未查。" }, base[1]]
  }
  try {
    const { message, finish_reason } = await request(final)
    if (message.tool_calls || finish_reason === "tool_calls" || !message.content?.trim()) return unavailable
    injected.push(...refs)
    return message.content
  } catch { return unavailable }
}
