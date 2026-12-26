import { assertRuntimeConfig, config } from "../config/index.js"
import { z } from "zod"

export const API_URL = "https://api.deepseek.com/v1/chat/completions"

// The independent analysis connection must never inherit a rotated Companion credential.
const analysisFallback = () => config.analysisFallbackKey ?? config.openaiApiKey

export interface RecallCall {
  id: string
  type: "function"
  function: { name: string; arguments: string }
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: RecallCall[] }
  | { role: "tool"; tool_call_id: string; content: string }

interface ChatCompletionOptions {
  messages: ChatMessage[]
  endpoint?: string
  apiKey?: string
  model?: string
  temperature: number
  topP?: number
  maxTokens: number
  jsonResponse?: boolean
  timeoutMs?: number
  actionSignal?: AbortSignal
  sessionId?: string
  idempotencyKey?: string
}

export interface CompanionCompletionOptions {
  endpoint?: string
  apiKey?: string
  model?: string
  temperature?: number
  topP?: number
  maxTokens?: number
  sessionId?: string
  idempotencyKey?: string
}

export interface AnalysisResult {
  research: {
    core_points: string[]
    hidden_assumptions: string[]
    open_questions: string[]
  }
  critic: {
    confidence: number
    counter_examples: string[]
    evidence_gaps: string[]
  }
  memory_patch: {
    profile_updates: Array<{
      key: string
      value: unknown
      confidence: number
      cooling_required?: boolean
    }>
    topic_updates: Array<{ name: string; summary?: string }>
    timeline_events: Array<{
      date: string
      type: "insight" | "shift" | "milestone"
      summary: string
    }>
  }
}

export interface DailySummaryResult {
  summary: string
  highlights: string[]
  topic_distribution: Record<string, number>
}

export interface DailySummaryRequest {
  date: string
  eventCount: number
  context: string
}

const jsonValueSchema: z.ZodType<unknown> = z.lazy(() => z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.null(),
  z.array(jsonValueSchema),
  z.record(z.string(), jsonValueSchema),
]))

const textArraySchema = z.array(z.string().max(16_000)).max(100)

const analysisResultSchema = z.object({
  research: z.object({
    core_points: textArraySchema,
    hidden_assumptions: textArraySchema,
    open_questions: textArraySchema,
  }),
  critic: z.object({
    confidence: z.number().finite().min(0).max(1),
    counter_examples: textArraySchema,
    evidence_gaps: textArraySchema,
  }),
  memory_patch: z.object({
    profile_updates: z.array(z.object({
      key: z.string().trim().min(1).max(255),
      value: jsonValueSchema,
      confidence: z.number().finite().min(0).max(1),
      cooling_required: z.boolean().optional(),
    })).max(50),
    topic_updates: z.array(z.object({
      name: z.string().trim().min(1).max(255),
      summary: z.preprocess(value => value === null || (typeof value === "string" && !value.trim()) ? undefined : value,
        z.string().trim().min(1).max(4_000).optional()),
    })).max(50),
    timeline_events: z.array(z.object({
      date: z.iso.date(),
      type: z.preprocess(value => typeof value === "string" && !["insight", "shift", "milestone"].includes(value)
        ? "insight" : value, z.enum(["insight", "shift", "milestone"])),
      summary: z.string().trim().min(1).max(4_000),
    })).max(50),
  }),
})

const dailySummaryResultSchema = z.object({
  summary: z.string().trim().min(1).max(16_000),
  highlights: z.array(z.string().trim().min(1).max(4_000)).max(50),
  topic_distribution: z.record(z.string(), z.number().int().nonnegative().max(10_000)),
})

async function post(
  body: string,
  signal: AbortSignal,
  connection: { endpoint?: string; apiKey?: string; sessionId?: string; idempotencyKey?: string } = {},
): Promise<{ status: number; data: string; hermesCompleted?: string; hermesPartial?: string }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  if (connection.apiKey) headers.Authorization = `Bearer ${connection.apiKey}`
  if (connection.sessionId) headers["X-Hermes-Session-Id"] = connection.sessionId
  if (connection.idempotencyKey) headers["Idempotency-Key"] = connection.idempotencyKey

  const response = await fetch(connection.endpoint ?? API_URL, {
    method: "POST",
    headers,
    body,
    signal,
    redirect: "error",
  })

  const data = await response.text()
  return {
    status: response.status,
    data,
    ...(response.headers.get("X-Hermes-Completed") ? { hermesCompleted: response.headers.get("X-Hermes-Completed")! } : {}),
    ...(response.headers.get("X-Hermes-Partial") ? { hermesPartial: response.headers.get("X-Hermes-Partial")! } : {}),
  }
}

// Only the server-owned Companion connection may receive read-only results.
export async function recallTurn(messages: ChatMessage[], tools: unknown[] | undefined,
  options: CompanionCompletionOptions, signal: AbortSignal): Promise<unknown> {
  if (config.llmProvider !== "deepseek" || options.endpoint) throw new Error("untrusted recall connection")
  assertRuntimeConfig(config, { requireLlm: true })
  const { status, data } = await post(JSON.stringify({
    model: options.model ?? config.llmModel, messages,
    temperature: options.temperature ?? 0.8, top_p: options.topP, max_tokens: options.maxTokens ?? 1000,
    ...(tools ? { tools, tool_choice: "auto" } : {}),
  }), signal, { endpoint: config.companionEndpoint || API_URL, apiKey: config.openaiApiKey })
  if (status !== 200) throw new Error(`LLM provider API ${status}`)
  return JSON.parse(data)?.choices?.[0]
}

// Independent one-way action draft extraction. Never dispatch these calls.
const draftKinds = {
  create_calendar_event: "calendar",
  create_todo: "todo",
  propose_memory: "memoryProposal",
} as const

function objectSchema(properties: Record<string, unknown>, required = Object.keys(properties)) {
  return { type: "object", properties, required, additionalProperties: false }
}

const day = { type: "string", format: "date" }
const instant = { type: "string", format: "date-time" }
const draftTools = [
  {
    name: "create_calendar_event", description: "仅建议日程，等待用户确认。全天结束日期不含当天。",
    parameters: objectSchema({
      title: { type: "string", maxLength: 80 }, tagId: { type: "string", maxLength: 64 },
      schedule: { oneOf: [
        objectSchema({ kind: { type: "string", enum: ["allDay"] }, startDate: day, endDate: day }),
        objectSchema({ kind: { type: "string", enum: ["timed"] }, startsAt: instant, endsAt: instant, timeZone: { type: "string" } }),
      ] },
    }),
  },
  {
    name: "create_todo", description: "仅建议待办，截止日期和项目仅在用户指定时提供。",
    parameters: objectSchema({
      title: { type: "string", maxLength: 500 }, dueDate: day, projectId: { type: "string", format: "uuid" },
    }, ["title"]),
  },
  {
    name: "propose_memory", description: "提炼用户明确要求记住的稳定偏好，等待用户确认。",
    parameters: objectSchema({
      key: { type: "string", maxLength: 64 }, proposedValue: { type: "string", maxLength: 500 },
    }),
  },
].map(fn => ({ type: "function", function: fn }))

const toolCall = z.object({
  type: z.literal("function"),
  function: z.object({ name: z.enum(Object.keys(draftKinds) as (keyof typeof draftKinds)[]), arguments: z.string() }),
})

function readDraftCalls(calls: unknown) {
  if (!Array.isArray(calls)) throw new Error("invalid tool calls")
  return calls.flatMap(call => {
    const parsed = toolCall.safeParse(call)
    if (!parsed.success) return []
    const fn = parsed.data.function
    try {
      return [{ kind: draftKinds[fn.name], draft: JSON.parse(fn.arguments) as unknown }]
    } catch {
      return []
    }
  })
}

async function createChatCompletion(options: ChatCompletionOptions): Promise<string> {
  if (!options.endpoint) assertRuntimeConfig(config, { requireLlm: true })

  const usesHermes = !options.endpoint && config.llmProvider === "hermes"
  const endpoint = options.endpoint ?? (usesHermes ? config.hermesApiEndpoint :
    options.actionSignal || options.jsonResponse ? API_URL : config.companionEndpoint || API_URL)
  const apiKey = options.endpoint
    ? options.apiKey
    : usesHermes
      ? config.hermesApiKey
      : options.jsonResponse || options.actionSignal ? options.apiKey || analysisFallback() : config.openaiApiKey
  if (!options.endpoint && !apiKey) throw new Error("LLM credentials unavailable")
  const model = options.model ?? (usesHermes ? config.hermesModel : config.llmModel)

  const body = JSON.stringify({
    model,
    messages: options.messages,
    temperature: options.temperature,
    ...(options.topP === undefined ? {} : { top_p: options.topP }),
    max_tokens: options.maxTokens,
    ...(options.jsonResponse ? { response_format: { type: "json_object" } } : {}),
    ...(options.actionSignal ? { tools: draftTools, tool_choice: "auto" } : {}),
  })

  let status: number
  let data: string
  let hermesCompleted: string | undefined
  let hermesPartial: string | undefined
  try {
    const signal = options.actionSignal ?? AbortSignal.timeout(options.timeoutMs ?? (usesHermes ? 120000 : 20000))
    const result = await post(body, signal, {
      endpoint,
      apiKey,
      ...(usesHermes && options.sessionId ? { sessionId: options.sessionId } : {}),
      ...(usesHermes && options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
    })
    status = result.status
    data = result.data
    hermesCompleted = result.hermesCompleted
    hermesPartial = result.hermesPartial
  } catch {
    throw new Error("LLM provider request failed")
  }

  if (status !== 200) throw new Error(`LLM provider API ${status}`)

  let parsed: {
    choices?: Array<{ message?: { content?: string; tool_calls?: unknown; refusal?: unknown }; finish_reason?: string | null }>
    hermes?: { completed?: boolean; partial?: boolean; failed?: boolean }
  }
  try {
    parsed = JSON.parse(data) as typeof parsed
  } catch {
    throw new Error("LLM provider returned non-JSON response")
  }
  const choice = parsed?.choices?.[0]
  if ((usesHermes || options.actionSignal) && (
    hermesCompleted?.toLowerCase() === "false"
    || hermesPartial?.toLowerCase() === "true"
    || parsed?.hermes?.completed === false
    || parsed?.hermes?.partial === true
    || parsed?.hermes?.failed === true
    || (choice?.finish_reason != null && choice.finish_reason !== "stop" &&
      !(options.actionSignal && choice.finish_reason === "tool_calls"))
  )) {
    throw new Error("Hermes Agent run did not complete; the Persona job can be retried.")
  }
  if (options.actionSignal) {
    if (choice?.message?.refusal) throw new Error("action extraction refused")
    if (choice?.message?.tool_calls != null || choice?.finish_reason === "tool_calls") {
      return JSON.stringify({ actions: readDraftCalls(choice?.message?.tool_calls) })
    }
  }
  const content = choice?.message?.content
  if (typeof content !== "string" || !content.trim()) throw new Error("LLM returned empty response")

  return content
}

export async function callCompanion(
  systemPrompt: string,
  userMessage: string,
  options: CompanionCompletionOptions = {},
): Promise<string> {
  if (config.llmProvider === "mock") {
    return `[mock companion] ${userMessage}`
  }

  return createChatCompletion({
    endpoint: options.endpoint,
    apiKey: options.apiKey,
    model: options.model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ],
    temperature: options.temperature ?? 0.8,
    topP: options.topP,
    maxTokens: options.maxTokens ?? 1000,
    timeoutMs: 30_000,
    sessionId: options.sessionId,
    idempotencyKey: options.idempotencyKey,
  })
}

// Stateless structured extraction. Never include a Companion session, history,
// Memory context or server credentials in a user-selected connection.
export async function callChatActions(
  systemPrompt: string,
  userMessage: string,
  connection: Pick<CompanionCompletionOptions, "endpoint" | "apiKey" | "model">,
  signal: AbortSignal,
): Promise<unknown> {
  if (config.llmProvider === "mock") return { actions: [] }
  const content = await createChatCompletion({
    endpoint: connection.endpoint || config.analysisEndpoint || undefined,
    apiKey: connection.endpoint ? connection.apiKey : config.analysisApiKey || analysisFallback() || undefined,
    model: connection.endpoint ? connection.model : config.analysisModel,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ],
    temperature: 0,
    maxTokens: 800,
    actionSignal: signal,
  })
  return JSON.parse(content.trim().replace(/^```(?:json)?([\s\S]*)```$/i, "$1"))
}

export async function callAnalysis(
  systemPrompt: string,
  userMessage: string,
  history?: string,
  connection: Pick<CompanionCompletionOptions, "endpoint" | "apiKey" | "model"> = {},
): Promise<AnalysisResult> {
  if (config.llmProvider === "mock") {
    return createMockAnalysisResult(userMessage, history)
  }

  const historyText = history?.trim()
  const content = await createChatCompletion({
    endpoint: connection.endpoint ?? (config.analysisEndpoint || undefined),
    apiKey: connection.endpoint ? connection.apiKey : config.analysisApiKey || analysisFallback() || undefined,
    model: connection.model ?? config.analysisModel,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: historyText ? JSON.stringify({ history: historyText, userMessage }) : userMessage },
    ],
    temperature: 0.3,
    maxTokens: 2000,
    jsonResponse: true,
  })

  let parsed: unknown
  try {
    parsed = JSON.parse(content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1")) as unknown
  } catch {
    throw new Error("LLM analysis response was not valid JSON")
  }
  return parseAnalysisResult(parsed)
}

export async function callDailySummary(
  systemPrompt: string,
  request: DailySummaryRequest,
): Promise<DailySummaryResult> {
  if (config.llmProvider === "mock") {
    return createMockDailySummaryResult(request)
  }

  const content = await createChatCompletion({
    messages: [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: [
          `Daily Note date: ${request.date}`,
          `Summarizable event count: ${request.eventCount}`,
          "<daily_context>",
          request.context,
          "</daily_context>",
        ].join("\n"),
      },
    ],
    temperature: 0.2,
    maxTokens: 1600,
    jsonResponse: true,
  })

  let parsed: unknown
  try {
    parsed = JSON.parse(content) as unknown
  } catch {
    throw new Error("LLM daily summary response was not valid JSON")
  }
  return parseDailySummaryResult(parsed)
}

export function parseAnalysisResult(input: unknown): AnalysisResult {
  const result = analysisResultSchema.safeParse(input)
  if (result.success) return result.data as AnalysisResult

  const paths = [...new Set(result.error.issues.map((issue) => issue.path.join(".") || "root"))]
  throw new Error(`LLM analysis response failed schema validation at: ${paths.slice(0, 8).join(", ")}`)
}

export function parseDailySummaryResult(input: unknown): DailySummaryResult {
  const result = dailySummaryResultSchema.safeParse(input)
  if (result.success) return result.data

  const paths = [...new Set(result.error.issues.map((issue) => issue.path.join(".") || "root"))]
  throw new Error(`LLM daily summary response failed schema validation at: ${paths.slice(0, 8).join(", ")}`)
}

function createMockAnalysisResult(userMessage: string, history?: string): AnalysisResult {
  const trimmed = userMessage.trim()
  const topicName = trimmed.split(/\s+/).slice(0, 4).join(" ") || "mock-topic"

  return {
    research: {
      core_points: trimmed ? [trimmed] : [],
      hidden_assumptions: history?.trim() ? ["recent conversation context available"] : [],
      open_questions: [],
    },
    critic: {
      confidence: 0.5,
      counter_examples: [],
      evidence_gaps: [],
    },
    memory_patch: {
      profile_updates: [
        {
          key: "last_mock_message",
          value: trimmed,
          confidence: 0.5,
          cooling_required: /倾向|好像|不确定|可能|似乎|也许|心情|情绪/.test(trimmed),
        },
      ],
      topic_updates: [
        {
          name: topicName,
          summary: "Generated by mock LLM provider for smoke testing.",
        },
      ],
      timeline_events: [
        {
          date: new Intl.DateTimeFormat("sv-SE", { timeZone: config.timeZone }).format(new Date()),
          type: "insight",
          summary: `Mock analysis observed: ${trimmed.slice(0, 80)}`,
        },
      ],
    },
  }
}

function createMockDailySummaryResult(request: DailySummaryRequest): DailySummaryResult {
  const userLines = request.context
    .split(/\r?\n/)
    .filter((line) => line.includes(" User "))
    .map((line) => line.replace(/^\[[^\]]+\]\s+User\s+\([^)]*\):\s*/, "").trim())
    .filter(Boolean)

  const highlights = userLines.slice(-3)
  const detail = highlights.at(-1) ?? "No user activity recorded."

  return {
    summary: `[mock daily summary ${request.date}] ${request.eventCount} events. ${detail}`,
    highlights,
    topic_distribution: request.eventCount > 0 ? { conversation: request.eventCount } : {},
  }
}
