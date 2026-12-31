import { effectiveOrcaSyncToken, orcaConfig, telegramConfig, llmConfig, updateIntegration, testTelegram, testLlm } from "../../application/integrations.js"
import { schedulers, runScheduler, updateScheduler } from "../../application/schedulers.js"
import { listVideos, saveVideo, updateVideo, VideoError } from "../../application/life-videos.js"
import { knowledge, type KnowledgeTools } from "../../application/knowledge/index.js"
import { KnowledgeError, parse, revision } from "../../application/knowledge/input.js"
import { item, remove, removeCategory, writeCategory } from "../../application/knowledge/store.js"
import { markdown, syncKnowledgeArchive } from "../../application/knowledge/archive.js"
import { getWeatherSettings, putWeatherSettings, weatherService } from "../../application/life/weather/index.js"
import {
  applyReminderAction,
  getReminders,
  parseReminderWindowHours,
  ReminderNotFoundError,
  ReminderValidationError,
  updatePreferences as updateReminderPreferences,
} from "../../application/reminders.js"
import { SettingsError } from "../../application/runtime-settings.js"
import { createServer, IncomingMessage, ServerResponse, type Server } from "http"
import { createHash, timingSafeEqual } from "node:crypto"
import { findPackageJSON } from "node:module"
import { readFileSync } from "node:fs"
import { pipeline } from "node:stream/promises"
import { config } from "../../infra/config/index.js"
import { createWorkspaceEvent, PERSONAL_CHAT } from "../../domain/event/types.js"
import { chatReceipt, ChatSyncValidationError, syncChat } from "../../application/chat-sync.js"
import {
  changeChatConversation, ChatConversationError, createChatConversation, listChatConversations,
} from "../../application/chat-conversations.js"
import { openClientRelease, releasePlatform, type ReleasePlatform } from "../../application/client-releases.js"
import { unsafeDisplayText } from "../../application/visible-content.js"
import { getDailyReview, requireDeviceSummary } from "../../application/daily-review.js"
import { authorizeBot } from "../../application/bot-credentials.js"
import * as study from "../../application/study.js"
import { EventIdentityConflictError, isPersonalChat } from "../../domain/event/store.js"
import {
  ChatActionConflictError,
  ChatActionNotFoundError,
  resolveChatAction,
  listChatActions,
} from "../../application/chat-actions.js"
import {
  CONVERSATION_FALLBACK_REPLY,
  countConversationEventsToday,
  getRecentConversationEvents,
  handleConversationEvent,
} from "../../application/conversation.js"
import {
  getMemoryOverview,
  getMemoryProfile,
  getMemoryProposals,
  getMemorySearch,
  getMemorySourceInspection,
  getMemoryStatusStats,
  getMemoryTimelineEvents,
  getMemoryTopics,
  memoryWriters, editMemoryTimeline,
  reviewMemoryProposal,
  MemoryConflictError,
  MemoryValidationError,
  MemoryNotFoundError,
  parseMemoryListState,
  parseMemoryProposalStatus,
} from "../../application/memory.js"
import {
  BackgroundJobConflictError,
  BackgroundJobNotFoundError,
  getBackgroundTaskStats,
  listBackgroundJobs,
  retryBackgroundJob,
  startBackgroundTaskWorker,
  stopBackgroundTaskWorker,
  type BackgroundJobStatus,
} from "../../application/background-tasks.js"
import {
  CalendarConflictError,
  CalendarNotFoundError,
  CalendarValidationError,
  createCalendarEvent,
  createCalendarEvents,
  createCalendarTag,
  deleteCalendarEvent,
  deleteCalendarTag,
  getCalendar,
  listCalendarTags,
  updateCalendarEvent,
  updateCalendarTag,
  type CalendarEventInput,
  type CalendarEventPatch,
  type CalendarDeleteScope,
  type CalendarTone,
} from "../../application/calendar.js"
import { getRuntimeHealthSnapshot, getRuntimeStatusSnapshot, summarizeRuntimeHealth } from "../../application/runtime-health.js"
import * as progress from "../../application/project-progress.js"
import { listFailures, manageFailures, QueueInputError } from "../../application/queue-failures.js"
import * as bridge from "../../application/orca-commands.js"
import { getOrcaSnapshot, orcaTopology } from "../../application/orca-snapshot.js"
import {
  deleteProfileAvatar, getProfileAvatar, saveProfileAvatar, type ProfileAvatar,
} from "../../application/profile-avatar.js"
import {
  AnalysisJobConflictError,
  AnalysisJobNotFoundError,
  AnalysisJobValidationError,
  getAnalysisJobs,
  getAnalysisJobsStatus,
  parseAnalysisJobStatus,
  retryAnalysisJob,
} from "../../application/analysis-jobs.js"
import {
  ConversationExecutionError,
  ConversationJobConflictError,
  ConversationJobNotFoundError,
  ConversationJobValidationError,
  getConversationJobs,
  parseConversationJobStatus,
  retryConversationJob,
} from "../../application/conversation-jobs.js"
import {
  DailySummaryNotFoundError,
  DailySummaryArchiveConflictError,
  DailySummaryArchiveUnavailableError,
  DailySummaryValidationError,
  archiveDailySummary,
  generateDailySummary, resolveDailySummaryDate,
  getDailySummaries,
  getDailySummary,
} from "../../application/daily-summary.js"
import type { ProcessMessageOptions } from "../../ai-runtime/operators/process-message.js"
import { testModelConnection } from "../../application/model-connection.js"
import {
  PersonaSnapshotArchiveConflictError,
  PersonaSnapshotArchiveUnavailableError,
  archivePersonaSnapshot,
} from "../../application/obsidian-snapshot.js"
import {
  TodoConflictError,
  TodoNotFoundError,
  TodoValidationError,
  confirmLifeTodo,
  deferLifeTodo,
  changeTodoStatus,
  createTodo,
  getTodo,
  getTodos,
  getTodosStatus,
  parseTodoStatus,
  assignTodoProject,
} from "../../application/todos.js"
import {
  ProjectConflictError,
  ProjectNotFoundError,
  ProjectValidationError,
  changeProjectDetails,
  changeProjectStatus,
  createProject,
  getProject,
  getProjects,
  getProjectsStatus,
  parseProjectStatus,
} from "../../application/projects.js"
import {
  WorkingStateConflictError,
  WorkingStateNotFoundError,
  WorkingStateValidationError,
  changeWorkingState,
  getWorkingState, workingPage,
  getWorkingStateStatus,
} from "../../application/working-state.js"
import {
  CaptureNotFoundError,
  CaptureValidationError,
  createCapture,
  getCapture,
  getCaptures,
  getCapturesStatus,
  parseCaptureSource,
  parseCaptureType,
} from "../../application/captures.js"
import {
  EventFeedNotFoundError,
  EventFeedValidationError,
  deviceSourceVisible, getEventFeed,
  getEventFeedItem,
  parseEventFeedSource,
} from "../../application/events.js"
import {
  ConversationHistoryNotFoundError,
  ConversationHistoryValidationError,
  getConversationHistory,
  getConversationHistoryItem,
  parseConversationHistorySource,
  parseConversationHistoryStatus,
} from "../../application/conversations.js"
import {
  authenticateMobileDevice, createMobilePairingCode, listMobileDevices, pairMobileDevice,
  renameMobileDevice, revokeMobileDevice, rotateMobileTokens,
  MobileDeviceNotFoundError, MobileDeviceValidationError, type AuthenticatedDevice,
} from "../../application/mobile-sessions.js"

const serverVersion: string = JSON.parse(readFileSync(findPackageJSON(".", import.meta.url)!, "utf8")).version

const CORS_HEADERS = {
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Idempotency-Key",
}

const MAX_OUTLINE_BYTES = 1024 * 1024
const MAX_JSON_BODY_BYTES = 64 * 1024
const MAX_AVATAR_BODY_BYTES = 350 * 1024 // 349,528 Base64 bytes plus the data URL and JSON wrapper

// Apply the additional display boundary only to authenticated workspace
// data. Pair/refresh credentials and binary responses never use this filter.
const deviceData = new WeakSet<ServerResponse>()
function deviceField(key: string, value: unknown) {
  if (key === "archivePath" || key === "relativePath") return undefined
  return typeof value === "string" && unsafeDisplayText(value) ? "[redacted]" : value
}

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", ...CORS_HEADERS })
  res.end(JSON.stringify(data, deviceData.has(res) ? deviceField : undefined))
}

function readBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  const contentLength = Number(req.headers["content-length"])
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    req.resume()
    return Promise.reject(new RequestBodyTooLargeError())
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let settled = false

    req.on("data", (chunk: Buffer) => {
      if (settled) return
      size += chunk.length
      if (size > maxBytes) {
        settled = true
        chunks.length = 0
        reject(new RequestBodyTooLargeError())
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => {
      if (settled) return
      settled = true
      resolve(Buffer.concat(chunks).toString("utf-8"))
    })
    req.on("error", (err) => {
      if (settled) return
      settled = true
      reject(err)
    })
  })
}

async function handleChat(req: IncomingMessage, res: ServerResponse, device?: AuthenticatedDevice) {
  const mobileDeviceId = device?.id
  const parsed = await readJsonObject<{
    text?: string
    page?: string
    conversationId?: unknown
    evaluationRunId?: string
    requestId?: unknown
    ai?: unknown
  }>(req, res)
  if (!parsed) return

  const text = typeof parsed.text === "string" ? parsed.text.trim() : ""
  if (!text) return json(res, 400, { error: "text is required" })
  if (!mobileDeviceId && (parsed.page === "android" || parsed.page === "windows" || "platform" in parsed ||
      "deviceId" in parsed || "mobileDeviceId" in parsed || "metadata" in parsed)) {
    return json(res, 400, { error: "mobile identity requires the mobile chat endpoint" })
  }
  const chatScope = parseChatScope(parsed.conversationId)
  if (!chatScope) return json(res, 400, { error: "invalid conversationId" })
  // Device clients may narrow context, never select a provider or supply credentials.
  const deviceAi = parsed.ai as { memoryEnabled?: unknown; historyLimit?: unknown } | undefined
  const ai = parseChatAiParameters(mobileDeviceId ? {
    memoryEnabled: deviceAi?.memoryEnabled, historyLimit: deviceAi?.historyLimit,
  } : parsed.ai)
  if ("error" in ai) return json(res, 400, { error: ai.error })

  let requestId: string | undefined
  try {
    requestId = resolveIdempotencyKey(req, parsed.requestId)
  } catch (err) {
    if (err instanceof ChatRequestValidationError) return json(res, 400, { error: err.message })
    throw err
  }

  const key = scopedRequestId(requestId, mobileDeviceId)
  // Preserve pre-upgrade event identities for main, devices and legacy workspaces.
  const eventKey = key && chatScope !== PERSONAL_CHAT && isPersonalChat(chatScope) ? `${chatScope}/${key}` : key
  const event = createWorkspaceEvent(
    device ? { text, page: device.platform } : { text, page: parsed.page, evaluationRunId: parsed.evaluationRunId },
    { requestId: eventKey, mobileDeviceId, chatScope, clientRequestId: requestId },
  )

  try {
    const result = await handleConversationEvent(event, {
      ai: ai.value,
      resumeDuplicate: Boolean(requestId),
    })
    json(res, 200, {
      reply: result.companionReply,
      eventId: result.event.id,
      conversationId: chatScope,
      duplicate: result.duplicate,
      conversationJobId: result.job?.id,
      conversationJobStatus: result.job?.status,
      ...chatReceipt(result.job!.id, result.event.id, result.replyEvent!.id, mobileDeviceId),
    })
  } catch (err) {
    if (err instanceof ChatConversationError) throw err
    if (err instanceof EventIdentityConflictError) {
      return json(res, 409, { error: "idempotency key conflict" })
    }
    if (err instanceof ConversationExecutionError) {
      console.error("[web error] conversation processing failed")
      return json(res, 500, {
        reply: CONVERSATION_FALLBACK_REPLY,
        error: "processing failed",
        eventId: err.sourceEventId,
        conversationJobId: err.jobId,
        conversationId: chatScope,
        ...chatReceipt(err.jobId, err.sourceEventId, null, mobileDeviceId),
      })
    }
    console.error("[web error] chat failed")
    return json(res, 500, { reply: CONVERSATION_FALLBACK_REPLY, error: "processing failed" })
  }
}

const conversationRoute = /^\/chat\/conversations(?:\/([^/]+))?$/

async function handleChatConversations(req: IncomingMessage, res: ServerResponse, url: URL, rawId?: string) {
  if (!rawId && req.method === "GET") return json(res, 200, listChatConversations(url.searchParams))
  if (!rawId && req.method === "POST") {
    const body = await readJsonObject(req, res, true)
    if (body) json(res, 201, { conversation: createChatConversation(body) })
    return
  }
  if (rawId && (req.method === "PATCH" || req.method === "DELETE")) {
    let conversationId: string
    try {
      conversationId = decodeURIComponent(rawId)
    } catch {
      throw new ChatConversationError(400)
    }
    if (req.method === "DELETE") {
      const { archivedAt } = changeChatConversation(conversationId, { archived: true })
      return json(res, 200, { ok: true, conversationId, archivedAt })
    }
    const body = await readJsonObject(req, res)
    if (body) json(res, 200, { conversation: changeChatConversation(conversationId, body) })
    return
  }
  json(res, 404, { error: "not found" })
}

function handleChatSync(url: URL, res: ServerResponse, deviceId?: string) {
  try {
    json(res, 200, syncChat(url.searchParams, deviceId))
  } catch (err) {
    if (err instanceof ChatSyncValidationError) return json(res, 400, { error: "invalid chat sync parameters" })
    throw err
  }
}

async function handleChatAction(req: IncomingMessage, res: ServerResponse, match: RegExpExecArray, deviceId?: string) {
  const body = await readJsonObject(req, res)
  if (!body) return
  try {
    if (Object.keys(body).some(key => key !== "requestId" && !(key === "directApply" && match[2] === "confirm")) ||
        (body.directApply !== undefined && typeof body.directApply !== "boolean") ||
        typeof body.requestId !== "string" || !body.requestId ||
        resolveIdempotencyKey(req, body.requestId) !== body.requestId) {
      return json(res, 400, { error: "invalid action request" })
    }
    const operation = match[2] === "undo" || match[2] === "dismiss" ? match[2] : "confirm"
    json(res, 200, resolveChatAction(operation,
      match[1], scopedRequestId(body.requestId, deviceId)!, deviceId, body.directApply))
  } catch (err) {
    if (err instanceof ChatRequestValidationError) return json(res, 400, { error: err.message })
    if (err instanceof MemoryValidationError || err instanceof MemoryNotFoundError || err instanceof MemoryConflictError) return handleMemoryWriteError(err, res)
    if (err instanceof ChatActionNotFoundError) return json(res, 404, { error: "chat action not found" })
    if (err instanceof ChatActionConflictError) return json(res, 409, { error: "chat action conflict" })
    throw err
  }
}

async function handleAiConnectionTest(req: IncomingMessage, res: ServerResponse, device: boolean) {
  const parsed = await readJsonObject<{ ai?: unknown }>(req, res, device)
  if (!parsed) return
  if (device && (Object.keys(parsed).some(key => key !== "ai") ||
      (parsed.ai !== undefined && (!parsed.ai || typeof parsed.ai !== "object" ||
       Array.isArray(parsed.ai) || Object.keys(parsed.ai).length > 0)))) {
    return json(res, 400, { error: "device probes use the configured model only" })
  }
  const ai = parseChatAiParameters(parsed.ai)
  if ("error" in ai) return json(res, 400, { error: ai.error })

  if (config.llmProvider === "mock" && ai.value.endpoint) {
    return json(res, 409, { error: "custom model connection tests are disabled in mock mode" })
  }

  try {
    const result = await testModelConnection(ai.value)
    json(res, 200, device ? { reply: "OK", latencyMs: result.latencyMs } : result)
  } catch {
    console.error("[ai connection test error] model connection failed")
    json(res, 502, { error: "model connection failed" })
  }
}

function parseChatAiParameters(input: unknown): { value: ProcessMessageOptions } | { error: string } {
  if (input === undefined) return { value: {} }
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "ai must be an object" }

  const value = input as Record<string, unknown>
  const endpoint = parseOptionalString(value.endpoint, "ai.endpoint", 2048)
  if (typeof endpoint === "object") return { error: endpoint.error }
  const model = parseOptionalString(value.model, "ai.model", 200)
  if (typeof model === "object") return { error: model.error }
  const apiKey = parseOptionalString(value.apiKey, "ai.apiKey", 4000)
  if (typeof apiKey === "object") return { error: apiKey.error }
  const connectionError = validateCustomConnection(endpoint, model, apiKey)
  if (connectionError) return { error: connectionError }
  const temperature = parseBoundedNumber(value.temperature, "ai.temperature", 0, 2)
  if (typeof temperature === "string") return { error: temperature }
  const topP = parseBoundedNumber(value.topP, "ai.topP", 0.1, 1)
  if (typeof topP === "string") return { error: topP }
  const maxTokens = parseBoundedNumber(value.maxTokens, "ai.maxTokens", 128, 4096, true)
  if (typeof maxTokens === "string") return { error: maxTokens }
  const historyLimit = parseBoundedNumber(value.historyLimit, "ai.historyLimit", 0, 10, true)
  if (typeof historyLimit === "string") return { error: historyLimit }
  const memoryEnabled = parseOptionalBoolean(value.memoryEnabled, "ai.memoryEnabled")
  if (typeof memoryEnabled === "string") return { error: memoryEnabled }
  const backgroundAnalysis = parseOptionalBoolean(value.backgroundAnalysis, "ai.backgroundAnalysis")
  if (typeof backgroundAnalysis === "string") return { error: backgroundAnalysis }

  if (value.instructions !== undefined && typeof value.instructions !== "string") {
    return { error: "ai.instructions must be a string" }
  }
  const instructions = value.instructions?.trim()
  if (instructions && instructions.length > 1000) return { error: "ai.instructions must be at most 1000 characters" }

  return {
    value: {
      endpoint,
      model,
      apiKey,
      temperature,
      topP,
      maxTokens,
      historyLimit,
      memoryEnabled,
      backgroundAnalysis,
      ...(instructions ? { instructions } : {}),
    },
  }
}

function parseOptionalString(
  input: unknown,
  name: string,
  maxLength: number,
): string | undefined | { error: string } {
  if (input === undefined || input === "") return undefined
  if (typeof input !== "string") return { error: `${name} must be a string` }
  const value = input.trim()
  if (!value) return undefined
  return value.length <= maxLength ? value : { error: `${name} must be at most ${maxLength} characters` }
}

function validateCustomConnection(endpoint?: string, model?: string, apiKey?: string): string | undefined {
  if (!endpoint && !model && !apiKey) return undefined
  if (!endpoint) return "ai.endpoint is required for a custom model connection"
  if (!model) return "ai.model is required for a custom model connection"

  let parsed: URL
  try {
    parsed = new URL(endpoint)
  } catch {
    return "ai.endpoint must be a valid URL"
  }

  const localHttp = parsed.protocol === "http:"
    && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]")
  if (parsed.protocol !== "https:" && !localHttp) {
    return "ai.endpoint must use HTTPS, except for localhost"
  }
  if (parsed.username || parsed.password) return "ai.endpoint must not include credentials"
  if (!localHttp && !apiKey) return "ai.apiKey is required for a remote custom model connection"
  return undefined
}

function parseBoundedNumber(
  input: unknown,
  name: string,
  min: number,
  max: number,
  integer = false,
): number | undefined | string {
  if (input === undefined) return undefined
  if (typeof input !== "number" || !Number.isFinite(input) || input < min || input > max) {
    return `${name} must be a number between ${min} and ${max}`
  }
  if (integer && !Number.isInteger(input)) return `${name} must be an integer`
  return input
}

function parseOptionalBoolean(input: unknown, name: string): boolean | undefined | string {
  if (input === undefined) return undefined
  return typeof input === "boolean" ? input : `${name} must be a boolean`
}

function handleHealth(_req: IncomingMessage, res: ServerResponse) {
  const counters = getSafeHealthCounters()
  json(res, 200, {
    status: "ok",
    uptime: process.uptime(),
    events_today: counters.eventsToday,
    background_tasks: counters.backgroundTasks,
    analysis_jobs: counters.analysisJobs,
  })
}

function handleReady(_req: IncomingMessage, res: ServerResponse) {
  const health = getRuntimeHealthSnapshot()
  json(res, health.ready ? 200 : 503, {
    status: health.ready ? "ready" : "not_ready",
    components: health.components,
  })
}

function handleEvents(url: URL, res: ServerResponse) {
  try {
    json(res, 200, getEventFeed({
      source: parseEventFeedSource(readText(url, "source")),
      type: readText(url, "type"),
      query: readText(url, "q"),
      since: readText(url, "since"),
      before: readText(url, "before"),
      limit: readNumber(url, "limit"),
      offset: readNumber(url, "offset"),
    }))
  } catch (err) {
    handleEventFeedError(err, res)
  }
}

function handleEventById(id: string, res: ServerResponse, device: boolean) {
  try {
    json(res, 200, { event: getEventFeedItem(id, device) })
  } catch (err) {
    handleEventFeedError(err, res)
  }
}

function handleConversations(url: URL, res: ServerResponse) {
  try {
    json(res, 200, getConversationHistory({
      source: parseConversationHistorySource(readText(url, "source")),
      conversationId: readText(url, "conversationId"),
      status: parseConversationHistoryStatus(readText(url, "status")),
      query: readText(url, "q"),
      since: readText(url, "since"),
      before: readText(url, "before"),
      limit: readNumber(url, "limit"),
      offset: readNumber(url, "offset"),
    }))
  } catch (err) {
    handleConversationHistoryError(err, res)
  }
}

function handleConversationHistoryById(id: string, res: ServerResponse) {
  try {
    json(res, 200, { conversation: getConversationHistoryItem(id) })
  } catch (err) {
    handleConversationHistoryError(err, res)
  }
}

function handleStatus(apiListening: boolean, res: ServerResponse, device: boolean, full = !device) {
  const snapshot = getRuntimeStatusSnapshot(apiListening)
  let health = snapshot.health
  let topology
  let eventsToday = 0
  let memory = { topics: 0, profile: 0, timelineEvents: 0, pendingProposals: 0 }
  let todos = { open: 0, waiting: 0, done: 0, cancelled: 0, overdue: 0, dueToday: 0 }
  let projects = { active: 0, paused: 0, done: 0, archived: 0 }
  let captures = { notes: 0, ideas: 0, journals: 0 }
  let workingState: ReturnType<typeof getWorkingStateStatus> = {
    mode: "S1",
    hasCurrentProject: false,
    activeTopicCount: 0,
    currentQuestionCount: 0,
  }
  let recentEvents: ReturnType<typeof getRecentConversationEvents> = []

  if (health.components.database.status === "ok") {
    try {
      eventsToday = countConversationEventsToday()
      memory = getMemoryStatusStats()
      if (full) {
        topology = { maimemo: study.maimemoConfig(), orca: orcaTopology(),
          queues: snapshot.queues, schedulers: schedulers(), telegram: telegramConfig(), llm: llmConfig() }
      }
      todos = getTodosStatus()
      projects = getProjectsStatus()
      captures = getCapturesStatus()
      workingState = getWorkingStateStatus()
      recentEvents = getRecentConversationEvents(5)
    } catch {
      health = summarizeRuntimeHealth({
        ...health.components,
        database: { status: "failed" },
      })
    }
  }
  json(res, 200, {
    status: health.status,
    ready: health.ready,
    components: health.components,
    runtime: snapshot.runtime,
    llm: snapshot.llm,
    telegram: snapshot.telegram,
    schedulers: snapshot.schedulers,
    queues: snapshot.queues,
    uptime: process.uptime(),
    topology, events_today: eventsToday,
    background_tasks: snapshot.background ?? emptyBackgroundStats(),
    analysis_jobs: health.components.analysis.jobs,
    conversation_jobs: health.components.conversation.jobs,
    memory,
    todos,
    projects,
    captures,
    working_state: workingState,
    recent_events: recentEvents.filter(event => !device || deviceSourceVisible(event.id)).map((event) => ({
      id: event.id,
      source: event.source,
      type: event.type,
      timestamp: event.timestamp,
      // Keep the compatibility field without echoing arbitrary input or provider text.
      preview: "",
    })),
  })
}

function handleCalendar(url: URL, res: ServerResponse): void {
  try {
    json(res, 200, getCalendar({
      from: url.searchParams.get("from") ?? "",
      to: url.searchParams.get("to") ?? "",
    }))
  } catch (err) {
    handleCalendarError(err, res)
  }
}

async function handleCalendarEventCreate(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const parsed = await readJsonObject<Record<string, unknown>>(req, res)
  if (!parsed) return
  try {
    json(res, 201, { event: createCalendarEvent(parsed as unknown as CalendarEventInput) })
  } catch (err) {
    handleCalendarError(err, res)
  }
}

async function handleCalendarEventBulkCreate(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const parsed = await readJsonObject<{ events?: CalendarEventInput[] }>(req, res)
  if (!parsed) return
  try {
    json(res, 201, { events: createCalendarEvents(parsed.events as CalendarEventInput[]) })
  } catch (err) {
    handleCalendarError(err, res)
  }
}

async function handleCalendarEventUpdate(req: IncomingMessage, id: string, res: ServerResponse): Promise<void> {
  const parsed = await readJsonObject<Record<string, unknown>>(req, res)
  if (!parsed) return
  try {
    json(res, 200, { event: updateCalendarEvent(id, parsed as unknown as CalendarEventPatch) })
  } catch (err) {
    handleCalendarError(err, res)
  }
}

async function handleCalendarEventDelete(req: IncomingMessage, id: string, res: ServerResponse): Promise<void> {
  const parsed = await readJsonObject<{ version?: number; scope?: CalendarDeleteScope }>(req, res)
  if (!parsed) return
  try {
    json(res, 200, deleteCalendarEvent(id, parsed.version as number, parsed.scope ?? "single"))
  } catch (err) {
    handleCalendarError(err, res)
  }
}

async function handleCalendarTagCreate(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const parsed = await readJsonObject<{ label?: string; tone?: CalendarTone; sortOrder?: number }>(req, res)
  if (!parsed) return
  try {
    json(res, 201, {
      tag: createCalendarTag({
        label: parsed.label as string,
        tone: parsed.tone as CalendarTone,
        sortOrder: parsed.sortOrder,
      }),
    })
  } catch (err) {
    handleCalendarError(err, res)
  }
}

async function handleCalendarTagUpdate(req: IncomingMessage, id: string, res: ServerResponse): Promise<void> {
  const parsed = await readJsonObject<{
    version?: number
    label?: string
    tone?: CalendarTone
    sortOrder?: number
  }>(req, res)
  if (!parsed) return
  try {
    json(res, 200, {
      tag: updateCalendarTag(id, {
        version: parsed.version as number,
        label: parsed.label,
        tone: parsed.tone,
        sortOrder: parsed.sortOrder,
      }),
    })
  } catch (err) {
    handleCalendarError(err, res)
  }
}

async function handleCalendarTagDelete(req: IncomingMessage, id: string, res: ServerResponse): Promise<void> {
  const parsed = await readJsonObject<{ version?: number; fallbackTagId?: string }>(req, res)
  if (!parsed) return
  try {
    json(res, 200, deleteCalendarTag({
      id,
      version: parsed.version as number,
      fallbackTagId: parsed.fallbackTagId as string,
    }))
  } catch (err) {
    handleCalendarError(err, res)
  }
}

function handleBackgroundJobs(url: URL, res: ServerResponse): void {
  const status = readText(url, "status")
  const normalizedStatus = isBackgroundJobStatus(status) ? status : undefined
  if (status && !normalizedStatus) {
    json(res, 400, { error: "status must be queued, running, succeeded, or failed" })
    return
  }
  json(res, 200, {
    items: listBackgroundJobs({ status: normalizedStatus, limit: readNumber(url, "limit") }),
  })
}

function handleBackgroundJobRetry(id: string, res: ServerResponse): void {
  try {
    json(res, 200, { job: retryBackgroundJob(id) })
  } catch (err) {
    handleBackgroundJobError(err, res)
  }
}

function handleMemoryOverview(url: URL, res: ServerResponse, device: boolean) {
  json(res, 200, getMemoryOverview({
    topicLimit: readNumber(url, "topicLimit"),
    profileLimit: readNumber(url, "profileLimit"),
    timelineLimit: readNumber(url, "timelineLimit"),
  }, device))
}

function handleMemoryTopics(url: URL, res: ServerResponse, device: boolean) {
  json(res, 200, getMemoryTopics({
    limit: readNumber(url, "limit"),
    offset: readNumber(url, "offset"),
    name: readText(url, "name"),
    state: parseMemoryListState(readText(url, "state")),
  }, device))
}

function handleMemoryProfile(url: URL, res: ServerResponse, device: boolean) {
  json(res, 200, getMemoryProfile({
    limit: readNumber(url, "limit"),
    offset: readNumber(url, "offset"),
    key: readText(url, "key"),
    state: parseMemoryListState(readText(url, "state")),
  }, device))
}

function handleMemoryTimeline(url: URL, res: ServerResponse, device: boolean) {
  const type = readText(url, "type")
  json(res, 200, getMemoryTimelineEvents({
    limit: readNumber(url, "limit"),
    offset: readNumber(url, "offset"),
    state: parseMemoryListState(readText(url, "state")),
    type: isTimelineType(type) ? type : undefined,
    date: readText(url, "date"),
    sourceEventId: readText(url, "sourceEventId"),
  }, device))
}

function handleMemorySources(_url: URL, res: ServerResponse) {
  json(res, 200, getMemorySourceInspection())
}

function handleTodos(url: URL, res: ServerResponse) {
  try {
    json(res, 200, getTodos({
      status: parseTodoStatus(readText(url, "status")),
      projectId: readText(url, "projectId"),
      dueBefore: readText(url, "dueBefore"),
      dueAfter: readText(url, "dueAfter"),
      limit: readNumber(url, "limit"),
      offset: readNumber(url, "offset"),
    }))
  } catch (err) {
    handleTodoError(err, res)
  }
}

function handleTodoById(id: string, res: ServerResponse) {
  try {
    json(res, 200, { todo: getTodo(id) })
  } catch (err) {
    handleTodoError(err, res)
  }
}

async function handleTodoCreate(req: IncomingMessage, res: ServerResponse) {
  const parsed = await readJsonObject(req, res)
  if (!parsed) return
  try {
    if ("lifeKind" in parsed) {
      const result = confirmLifeTodo(parsed)
      return json(res, result.created ? 201 : 200, result)
    }
    const result = createTodo({ title: parsed.title ?? "", dueDate: parsed.dueDate, projectId: parsed.projectId })
    json(res, 201, { eventId: result.event.id, todo: result.todo })
  } catch (err) {
    handleTodoError(err, res)
  }
}

function handleProjects(url: URL, res: ServerResponse) {
  try {
    json(res, 200, getProjects({
      status: parseProjectStatus(readText(url, "status")),
      topic: readText(url, "topic"),
      limit: readNumber(url, "limit"),
      offset: readNumber(url, "offset"),
    }))
  } catch (err) {
    handleProjectError(err, res)
  }
}

function handleProjectById(id: string, res: ServerResponse) {
  try {
    json(res, 200, { project: getProject(id) })
  } catch (err) {
    handleProjectError(err, res)
  }
}

async function handleProjectCreate(req: IncomingMessage, res: ServerResponse, android: boolean) {
  const parsed = await readJsonObject<{ name?: unknown; summary?: unknown; topics?: unknown }>(req, res)
  if (!parsed) return
  if ("orcaBinding" in parsed) return android ? json(res, 403, { error: "windows_required" })
    : json(res, 400, { error: "patch_required" })
  try {
    const result = createProject({ name: parsed.name ?? "", summary: parsed.summary, topics: parsed.topics })
    json(res, 201, { eventId: result.event.id, project: result.project })
  } catch (err) {
    handleProjectError(err, res)
  }
}

async function handleProjectChange(req: IncomingMessage, id: string, res: ServerResponse, operation: string,
  actor: AuthenticatedDevice["platform"] | "web") {
  const parsed = await readJsonObject(req, res)
  if (!parsed) return
  if ("orcaBinding" in parsed) {
    if (actor === "android") return json(res, 403, { error: "windows_required" })
    if (operation !== "patch") return json(res, 400, { error: "patch_required" })
    return json(res, 200, bridge.bind(id, parsed, actor))
  }
  if (operation === "patch" && ["allowBotAutoProgress", "progressPercent", "stage"].some(k => k in parsed)) {
    return json(res, 200, progress.patchProgressSettings(id, parsed))
  }
  const details = operation === "details" || (operation === "patch" && !("status" in parsed))
  const keys = details ? ["name", "summary", "topics", "reason"] : operation === "archive" ? ["reason"] : ["status", "reason"]
  if ((operation === "patch" || operation === "archive") && Object.keys(parsed).some(key => !keys.includes(key))) {
    return json(res, 400, { error: "supply reason and one project operation" })
  }
  const { name, summary, topics, reason } = parsed
  try {
    const result = details
      ? changeProjectDetails({ id, name, summary, topics, reason })
      : changeProjectStatus({ id, status: operation === "archive" ? "archived" : parsed.status, reason })
    json(res, 200, {
      eventId: result.event.id,
      project: result.project,
      ...(result.workingStateEvent ? { workingStateEventId: result.workingStateEvent.id } : {}),
    })
  } catch (err) {
    handleProjectError(err, res)
  }
}

function handleWorkingState(res: ServerResponse) {
  try {
    json(res, 200, { workingState: getWorkingState() })
  } catch (err) {
    handleWorkingStateError(err, res)
  }
}

function handleCaptures(url: URL, res: ServerResponse) {
  try {
    json(res, 200, getCaptures({
      type: parseCaptureType(readText(url, "type")),
      source: parseCaptureSource(readText(url, "source")),
      query: readText(url, "q"),
      limit: readNumber(url, "limit"),
      offset: readNumber(url, "offset"),
    }))
  } catch (err) {
    handleCaptureError(err, res)
  }
}

function handleCaptureById(id: string, res: ServerResponse) {
  try {
    json(res, 200, { capture: getCapture(id) })
  } catch (err) {
    handleCaptureError(err, res)
  }
}

async function handleCaptureCreate(req: IncomingMessage, res: ServerResponse, mobileDeviceId?: string) {
  const parsed = await readJsonObject<{
    type?: unknown
    text?: unknown
    requestId?: unknown
  }>(req, res)
  if (!parsed) return

  let requestId: string | undefined
  try {
    requestId = resolveIdempotencyKey(req, parsed.requestId)
  } catch (err) {
    if (err instanceof ChatRequestValidationError) return json(res, 400, { error: err.message })
    throw err
  }

  try {
    const result = await createCapture({
      type: parsed.type,
      text: parsed.text,
      requestId: scopedRequestId(requestId, mobileDeviceId),
    })
    json(res, result.duplicate ? 200 : mobileDeviceId ? 201 : 202, {
      capture: result.capture,
      duplicate: result.duplicate,
    })
  } catch (err) {
    if (err instanceof EventIdentityConflictError) {
      json(res, 409, { error: "idempotency key conflict" })
      return
    }
    handleCaptureError(err, res)
  }
}

async function handleWorkingStateChange(req: IncomingMessage, res: ServerResponse) {
  const parsed = await readJsonObject<{
    pinned?: unknown
    state?: unknown
    currentProjectId?: unknown
    activeTopics?: unknown
    currentQuestions?: unknown
    mode?: unknown
    reason?: unknown
  }>(req, res)
  if (!parsed) return
  try {
    const clear = req.method === "DELETE"
    const allowed = clear ? ["reason"] : ["currentProjectId","activeTopics","currentQuestions","mode","reason","state","pinned"]
    if (Object.keys(parsed).some(k => !allowed.includes(k))) throw new WorkingStateValidationError("invalid working state")
    const result = changeWorkingState(clear ? {
      currentProjectId: null, activeTopics: [], currentQuestions: [], reason: parsed.reason, pinned: false, state: "active",
    } : {
      state: parsed.state, pinned: parsed.pinned, currentProjectId: parsed.currentProjectId,
      activeTopics: parsed.activeTopics,
      currentQuestions: parsed.currentQuestions,
      mode: parsed.mode,
      reason: parsed.reason,
    })
    json(res, 200, { eventId: result.event.id, workingState: result.workingState })
  } catch (err) {
    handleWorkingStateError(err, res)
  }
}

async function handleTodoChange(req: IncomingMessage, id: string, res: ServerResponse, operation: string) {
  const parsed = await readJsonObject(req, res)
  if (!parsed) return
  const patch = req.method === "PATCH"
  if (patch && ((operation === "project" && !("projectId" in parsed)) || ("status" in parsed) === ("projectId" in parsed) ||
    Object.keys(parsed).some(key => !["status", "projectId", "reason"].includes(key)))) {
    return json(res, 400, { error: "supply reason and exactly one of status or projectId" })
  }
  try {
    if (operation === "defer") return json(res, 200, deferLifeTodo(id, parsed))
    const result = operation === "project" || (operation === "patch" && "projectId" in parsed)
      ? assignTodoProject({ id, projectId: parsed.projectId ?? null, reason: parsed.reason })
      : changeTodoStatus({ id, status: parsed.status, reason: parsed.reason })
    json(res, 200, { eventId: result.event.id, todo: result.todo })
  } catch (err) {
    handleTodoError(err, res)
  }
}

function handleMemoryProposals(url: URL, res: ServerResponse, device: boolean) {
  try {
    json(res, 200, getMemoryProposals({
      status: parseMemoryProposalStatus(readText(url, "status")),
      sourceEventId: readText(url, "sourceEventId"),
      limit: readNumber(url, "limit"),
      offset: readNumber(url, "offset"),
    }, device))
  } catch (err) {
    handleMemoryWriteError(err, res)
  }
}

function handleMemorySearch(url: URL, res: ServerResponse) {
  try {
    json(res, 200, getMemorySearch({
      query: readText(url, "q") ?? "",
      offset: readNumber(url, "offset"),
      state: parseMemoryListState(readText(url, "state")),
      limit: readNumber(url, "limit"),
    }))
  } catch (err) {
    handleMemoryWriteError(err, res)
  }
}

async function handleMemoryWrite(req: IncomingMessage, res: ServerResponse, route: keyof typeof memoryWriters) {
  const body = await readJsonObject(req, res)
  if (!body) return
  try {
    const { event, ...projection } = memoryWriters[route](body)
    json(res, 200, { eventId: event.id, ...projection })
  } catch (err) {
    handleMemoryWriteError(err, res)
  }
}

function scopedRequestId(key?: string, deviceId?: string): string | undefined {
  return deviceId && key ? `mobile/${deviceId}/${key}` : key
}

const pairingAttempts = new Map<string, { count: number; resetAt: number }>()

function allowPairingAttempt(address: string): boolean {
  const now = Date.now()
  for (const [key, entry] of pairingAttempts) {
    if (entry.resetAt <= now) pairingAttempts.delete(key)
  }
  const entry = pairingAttempts.get(address) ?? { count: 0, resetAt: now + 5 * 60_000 }
  if (entry.count >= 10) return false
  entry.count++
  pairingAttempts.set(address, entry)
  return true
}

async function handleReleases(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  prefix: "/api/releases" | "/api/mobile/v1/releases",
) {
  const route = url.pathname.slice(prefix.length)
  async function latest(platform: ReleasePlatform) {
    const release = await openClientRelease(platform)
    if (!release) return { available: false, platform }
    try {
      await release.file.close()
    } catch {
      return { available: false, platform }
    }
    return { available: true, ...release.metadata, downloadPath: `${prefix}/${platform}/download` }
  }

  if (route === "/latest" && req.method === "GET") {
    if (prefix === "/api/releases") {
      const [android, windows] = await Promise.all([latest("android"), latest("windows")])
      return json(res, 200, { android, windows })
    }
    const values = url.searchParams.getAll("platform")
    const platform = releasePlatform.safeParse(values[0] ?? "android")
    if (!platform.success || values.length > 1) return json(res, 400, { error: "invalid_platform" })
    return json(res, 200, await latest(platform.data))
  }

  const download = /^\/([^/]+)\/download$/.exec(route)
  if (!download || (req.method !== "GET" && req.method !== "HEAD")) {
    return json(res, 404, { error: "not found" })
  }
  const platform = releasePlatform.safeParse(download[1])
  if (!platform.success) return json(res, 400, { error: "invalid_platform" })
  const release = await openClientRelease(platform.data)
  if (!release) return json(res, 404, { error: "release_not_found" })

  const { file, metadata: { contentType, fileName, sizeBytes, sha256, version } } = release
  try {
    if (res.destroyed) return
    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Content-Length": sizeBytes,
      "ETag": `"${sha256}"`,
      "X-Release-Version": version,
      "X-Release-Sha256": sha256,
    })
    if (req.method === "HEAD" || sizeBytes === 0) {
      res.end()
      return
    }
    // Bound appended data and close a truncated transfer instead of reusing
    // the connection with a short body and an outstanding Content-Length.
    const stream = file.createReadStream({ end: sizeBytes - 1, autoClose: false })
    stream.once("end", () => {
      if (stream.bytesRead !== sizeBytes) res.destroy()
    })
    await pipeline(stream, res)
  } catch {
    // pipeline also rejects on a client disconnect. Never send a second response.
    res.destroy()
  } finally {
    await file.close().catch(() => res.destroy())
  }
}

const configReaders = { maimemo: study.maimemoConfig, orca: orcaConfig, telegram: telegramConfig, llm: llmConfig }
const adminRoute = /^\/(?:integrations\/(?:(?:maimemo|orca|llm|telegram)\/config|(?:maimemo|llm|telegram)\/test|maimemo\/refresh)|system\/(?:queues\/(?:failures|[^/]+\/(?:retry|clear-failed))|schedulers(?:\/[^/]+(?:\/run)?)?))$/
const desktopOrigin = "http://tauri.localhost"

function desktopPath(path: string, method?: string) {
  if (!path.startsWith("/api/mobile/v1/")) return false
  const route = path.slice("/api/mobile/v1".length)
  if (route === "/life/videos") return method === "GET" || method === "OPTIONS"
  return /^\/projects(?:\/[^/]+(?:\/(?:orca(?:\/commands)?|details|state|progress(?:\/[^/]+(?:\/revert)?)?))?)?$/.test(route) ||
    adminRoute.test(route) || /^\/(?:status|pair|token\/refresh|session\/revoke|health|study\/.+)$/.test(route) ||
    /^\/knowledge\/(?:items(?:\/[\da-f-]+(?:\/markdown)?)?|categories(?:\/[\da-f-]+)?|ask)$/.test(route) ||
    route === "/reminders/weather" || route === "/reminders/weather/preferences" ||
    route === "/reminders" || route === "/reminders/preferences" || /^\/reminders\/[^/]+\/action$/.test(route)
}

async function handleManagement(req: IncomingMessage, res: ServerResponse, url: URL, route: string) {
  res.setHeader("Cache-Control", "no-store")
  const [, section, name, action, operation] = route.split("/")
  const method = req.method
  if (section === "integrations") {
    if (action === "config") {
      if (method === "GET") return json(res, 200, configReaders[name as keyof typeof configReaders]())
      if (method === "PUT") {
        const body = await readJsonObject(req, res)
        if (body) json(res, 200, name === "maimemo" ? study.updateMaimemo(body) : await updateIntegration(name, body))
        return
      }
    } else if (method === "POST") {
      const body = await readJsonObject(req, res, true)
      if (!body) return
      if (name === "maimemo" && action === "refresh") {
        return json(res, 200, await study.refreshMaimemo(body))
      }
      if (name !== "maimemo" && Object.keys(body).length) throw new SettingsError()
      return json(res, 200, name === "maimemo" ? await study.testMaimemo(body)
        : name === "telegram" ? await testTelegram() : await testLlm())
    }
  } else if (name === "queues") {
    if (!operation && method === "GET") return json(res, 200, listFailures(url.searchParams))
    if (operation && method === "POST") {
      const body = await readJsonObject(req, res)
      if (body) json(res, 200, await manageFailures(action, operation === "clear-failed", body))
      return
    }
  } else if (name === "schedulers") {
    if (!action && method === "GET") return json(res, 200, { schedulers: schedulers() })
    if (action && !operation && method === "PUT") {
      const body = await readJsonObject(req, res)
      if (body) json(res, 200, updateScheduler(action, body))
      return
    }
    if (operation === "run" && method === "POST") {
      const body = await readJsonObject(req, res, true)
      if (!body) return
      if (Object.keys(body).length) throw new SettingsError()
      return json(res, 200, await runScheduler(action))
    }
  }
  return json(res, 404, { error: "not found" })
}

function mobileVersion(req: IncomingMessage, fallback?: unknown) {
  const values = req.headersDistinct["x-persona-app-version"]
  for (const value of [values?.length === 1 ? values[0] : undefined, fallback]) {
    if (typeof value !== "string" || /\p{Cc}/u.test(value)) continue
    const version = value.trim()
    if (/^[0-9A-Za-z._+-]{1,64}$/.test(version)) return version
  }
}

async function handleKnowledge(req: IncomingMessage, res: ServerResponse, url: URL, route: string,
  token: string, deviceId: string, tools?: KnowledgeTools) {
  const guard = () => {
    if (authenticateMobileDevice(token, false)?.id !== deviceId) throw new KnowledgeError(401)
  }
  const api = knowledge(guard, tools)
  const method = req.method
  const params = url.searchParams
  const path = /^\/knowledge\/items\/([^/]+)(\/markdown)?$/.exec(route)
  const category = /^\/knowledge\/categories\/([^/]+)$/.exec(route)
  if (method === "GET") {
    if (route === "/knowledge/items") return json(res, 200, await api.list(params))
    if (path) {
      const card = item(path[1])
      if (!path[2]) return json(res, 200, { item: card })
      const text = markdown(card)
      res.writeHead(200, {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${card.id}.md"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      })
      return res.end(text)
    }
  }
  if (method === "DELETE" && (category || (path && !path[2]))) {
    if (category) removeCategory(category[1])
    else {
      const value = params.get("revision")
      if (!value || !/^[1-9]\d*$/.test(value) || params.getAll("revision").length !== 1) throw new KnowledgeError()
      remove(path![1], parse(revision, Number(value)))
    }
    syncKnowledgeArchive()
    res.writeHead(204)
    return res.end()
  }
  if (method === "POST" || method === "PATCH") {
    const body = await readJsonObject(req, res, false, 512 * 1024)
    if (!body) return
    guard()
    if (JSON.stringify(body).includes(token)) throw new KnowledgeError()
    if (method === "POST" && route === "/knowledge/items") {
      const result = await api.create(body)
      return json(res, result.created ? 201 : 200, result)
    }
    if (method === "PATCH" && path && !path[2]) return json(res, 200, await api.update(path[1], body))
    if (method === "POST" && route === "/knowledge/ask") return json(res, 200, await api.ask(body))
    if ((method === "POST" && route === "/knowledge/categories") || (method === "PATCH" && category)) {
      const group = writeCategory(body, category?.[1])
      syncKnowledgeArchive()
      return json(res, 200, { category: group })
    }
  }
  return json(res, 404, { error: "not found" })
}

async function handleMobileRequest(req: IncomingMessage, res: ServerResponse, url: URL, apiListening: boolean, tools?: KnowledgeTools) {
  res.setHeader("Cache-Control", "no-store")
  const path = url.pathname
  const method = req.method
  const v1 = path.startsWith("/api/mobile/v1/")
  const route = path.slice("/api/mobile/v1".length)
  const forbiddenOrigin = req.headers.origin === desktopOrigin ? !desktopPath(path, method)
    : req.headers.origin !== undefined && !config.allowedOrigins.includes(req.headers.origin)
  if (forbiddenOrigin && (!v1 || (method === "POST" && (route === "/pair" || route === "/token/refresh")))) {
    return json(res, 403, { error: "origin not allowed" })
  }
  try {
    // Management shares the protected Workspace boundary. A device token is not a web session.
    if (!v1) {
      if (req.headersDistinct.authorization) return json(res, 403, { error: "workspace access required" })
      if (path === "/api/mobile/pairing-code" && method === "POST") {
        return json(res, 201, createMobilePairingCode())
      }
      if (path === "/api/mobile/devices" && method === "GET") {
        return json(res, 200, { devices: listMobileDevices() })
      }
      const device = /^\/api\/mobile\/devices\/([^/]+)$/.exec(path)
      if (device && method === "PATCH") {
        const input = await readJsonObject(req, res)
        if (input) json(res, 200, { device: renameMobileDevice(device[1], input.name) })
        return
      }
      if (device && method === "DELETE") return json(res, 200, revokeMobileDevice(device[1]))
      return json(res, 404, { error: "not found" })
    }

    if (route === "/pair" && method === "POST") {
      if (!allowPairingAttempt(req.socket.remoteAddress ?? "unknown")) {
        return json(res, 429, { error: "too many pairing attempts" })
      }
      const input = await readJsonObject(req, res)
      if (!input) return
      const issued = pairMobileDevice({ ...input, appVersion: mobileVersion(req, input.appVersion) })
      if (!issued) return json(res, 401, { error: "pairing code is invalid or expired" })
      return json(res, 201, issued)
    }
    if (route === "/token/refresh" && method === "POST") {
      const input = await readJsonObject(req, res)
      if (!input) return
      const issued = rotateMobileTokens(input.refreshToken, mobileVersion(req, input.appVersion))
      if (!issued) return json(res, 401, { error: "refresh token is invalid or expired" })
      return json(res, 200, issued)
    }
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "")?.[1]
    // Daily reviews and study previews assert zero SQLite changes, including heartbeats.
    const management = adminRoute.test(route)
    const recordActivity = !forbiddenOrigin && route !== "/reviews/daily" && !route.startsWith("/study/") &&
      (management ? "windows" : true)
    const device = token && req.headersDistinct.authorization?.length === 1 &&
      authenticateMobileDevice(token, recordActivity, mobileVersion(req))
    if (!device) return json(res, 401, { error: "valid mobile bearer token is required" })
    const deviceId = device.id
    if (forbiddenOrigin) return json(res, 403, { error: "origin not allowed" })
    if (management) {
      if (device.platform !== "windows") return json(res, 403, { error: "windows_required" })
      return await handleManagement(req, res, url, route)
    }
    if (route === "/status" && method === "GET") {
      deviceData.add(res)
      return handleStatus(apiListening, res, true, device.platform === "windows")
    }
    const conversations = conversationRoute.exec(route)
    if (conversations) return await handleChatConversations(req, res, url, conversations[1])
    if (route.startsWith("/releases/")) return await handleReleases(req, res, url, "/api/mobile/v1/releases")
    if (route === "/session/revoke" && method === "POST") return json(res, 200, revokeMobileDevice(deviceId))
    if (route === "/chat" && method === "POST") return await handleChat(req, res, device)
    if (route === "/chat/sync" && method === "GET") return handleChatSync(url, res, deviceId)
    const action = /^\/chat\/actions\/([^/]+)\/(confirm|dismiss|undo)$/.exec(route)
    if (action && method === "POST") return await handleChatAction(req, res, action, deviceId)
    if (route === "/health" && method === "GET") return json(res, 200, { ok: true, timeZone: config.timeZone, serverVersion })
    if (route === "/profile/avatar" && (method === "GET" || method === "PUT" || method === "DELETE")) {
      return await handleProfileAvatar(req, res, url)
    }
    deviceData.add(res)
    if (route.startsWith("/knowledge/")) return await handleKnowledge(req, res, url, route, token, deviceId, tools)
    if (route === "/life/videos") {
      if (method === "GET") return json(res, 200, { items: listVideos() })
      if (method === "POST") {
        const body = await readJsonObject(req, res)
        if (!body) return
        const result = saveVideo(body)
        return json(res, result.created ? 201 : 200, result)
      }
    }
    const video = /^\/life\/videos\/([^/]+)$/.exec(route)
    if (video && method === "PATCH") {
      const body = await readJsonObject(req, res)
      if (body) return json(res, 200, { item: updateVideo(video[1], body) })
      return
    }
    if (route === "/reviews/daily" && method === "GET") return handleDailyReview(url, res, true)
    if (route === "/calendar/tags" && method === "GET") return json(res, 200, { tags: listCalendarTags() })
    if (route === "/captures" && method === "GET") return handleCaptures(url, res)
    if (route === "/captures" && method === "POST") return await handleCaptureCreate(req, res, deviceId)
    if ((route === "/bootstrap" || route === "/calendar") && method === "GET") {
      const today = Date.now()
      const calendar = getCalendar({
        from: url.searchParams.get("from") ?? new Date(today - 30 * 86_400_000).toISOString().slice(0, 10),
        to: url.searchParams.get("to") ?? new Date(today + 90 * 86_400_000).toISOString().slice(0, 10),
      })
      return json(res, 200, route === "/bootstrap" ? { deviceId, calendar, captures: getCaptures() } : calendar)
    }
    return await handleSharedRoutes(req, res, url, route, apiListening, device.platform)
  } catch (err) {
    if (err instanceof KnowledgeError || err instanceof VideoError) return json(res, err.status, { error: err.message })
    if (err instanceof MobileDeviceValidationError) return json(res, 400, { error: err.message })
    if (err instanceof MobileDeviceNotFoundError) return json(res, 404, { error: err.message })
    if (err instanceof CalendarValidationError) return handleCalendarError(err, res)
    throw err
  }
}

async function handleOrcaSnapshot(req: IncomingMessage, res: ServerResponse, machine?: URL) {
  res.setHeader("Cache-Control", "no-store")
  const origin = req.headers.origin
  if (!machine && req.method === "GET") {
    if (origin !== undefined && !config.allowedOrigins.includes(origin)) {
      return json(res, 403, { error: "origin not allowed" })
    }
    return json(res, 200, getOrcaSnapshot())
  }

  // Scripts may arrive through a gateway. Only the sync bearer authenticates a write.
  if (origin !== undefined) return json(res, 403, { error: "origin not allowed" })
  const currentOrca = orcaConfig()
  const activeToken = effectiveOrcaSyncToken()
  if (!currentOrca.enabled || !currentOrca.configured || !activeToken) return json(res, 503, { error: "orca_sync_disabled" })

  // Node exposes raw HTTP header bytes as Latin-1. Compare the original bytes.
  const bearer = /^Bearer (.+)$/i.exec(req.headers.authorization ?? "")?.[1]
  const supplied = Buffer.from(bearer ?? "", "latin1")
  const expected = Buffer.from(activeToken, "utf8")
  if (req.headersDistinct.authorization?.length !== 1 ||
      supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return json(res, 401, { error: "unauthorized" })
  }

  const lease = req.headers["x-orca-lease"]
  const credential = typeof lease === "string" ? lease : ""
  if (machine && req.method === "GET") {
    const params = machine.searchParams
    if (params.size === 1 && params.has("check")) return json(res, 200, bridge.leased(params.get("check")!, credential))
    return json(res, 200, bridge.claim(params))
  }
  const input = await readJsonObject(req, res)
  if (!input) return
  const latestOrca = orcaConfig()
  if (!latestOrca.enabled || !latestOrca.configured || effectiveOrcaSyncToken() !== expected.toString("utf8")) return json(res, 401, { error: "unauthorized" })
  if (machine) return json(res, 200, bridge.leased(machine.pathname.split("/")[4], credential, input))
  const result = bridge.sync(input)
  if (!result) return json(res, 400, { error: "invalid_orca_snapshot" })
  return json(res, 200, result)
}

async function handleProfileAvatar(req: IncomingMessage, res: ServerResponse, url: URL) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS" })
    res.end()
    return
  }

  let avatar: ProfileAvatar | null
  if (req.method === "PUT") {
    const invalid = { error: "invalid_avatar_image" }
    if (req.headersDistinct["content-type"]?.length !== 1 || readMediaType(req) !== "application/json") {
      return json(res, 400, invalid)
    }
    let input: unknown
    try {
      input = JSON.parse(await readBody(req, MAX_AVATAR_BODY_BYTES))
    } catch (err) {
      if (err instanceof RequestBodyTooLargeError || err instanceof SyntaxError) return json(res, 400, invalid)
      throw err
    }
    avatar = saveProfileAvatar(input)
    if (!avatar) return json(res, 400, invalid)
  } else if (req.method === "DELETE") {
    deleteProfileAvatar()
    avatar = null
  } else if (req.method === "GET") {
    avatar = getProfileAvatar()
    if (url.searchParams.get("raw") === "1") {
      if (!avatar) return json(res, 404, { error: "not found" })
      res.writeHead(200, {
        "Content-Type": avatar.contentType,
        "Content-Length": avatar.bytes.length,
        "Cache-Control": "no-cache",
        "ETag": `"${createHash("sha256").update(avatar.bytes).digest("hex")}"`,
        "Access-Control-Expose-Headers": "ETag",
        "X-Content-Type-Options": "nosniff",
      })
      res.end(avatar.bytes)
      return
    }
  } else {
    return json(res, 404, { error: "not found" })
  }

  return json(res, 200, {
    hasAvatar: avatar !== null,
    contentType: avatar?.contentType ?? null,
    updatedAt: avatar?.updatedAt ?? null,
    dataUrl: avatar ? `data:${avatar.contentType};base64,${avatar.bytes.toString("base64")}` : null,
  })
}

async function handler(req: IncomingMessage, res: ServerResponse, apiListening: boolean, onShutdownRequest?: () => void,
  tools?: KnowledgeTools) {
  applyCorsHeaders(req, res)

  try {
    const requestUrl = new URL(req.url || "/", "http://localhost")
    if ((req.method === "POST" || req.method === "OPTIONS") &&
        /^\/api\/mobile\/(?:v1\/)?auth\/refresh$/.test(requestUrl.pathname)) {
      requestUrl.pathname = "/api/mobile/v1/token/refresh"
    }
    const url = requestUrl.pathname
    if (url.startsWith("/api/orca/commands/")) {
      res.setHeader("Cache-Control", "no-store")
      if (req.headers.origin !== undefined) return json(res, 403, { error: "origin not allowed" })
      if ((url === "/api/orca/commands/pending" && req.method === "GET") ||
          (/^\/api\/orca\/commands\/[^/]+\/ack$/.test(url) && req.method === "POST")) {
        return await handleOrcaSnapshot(req, res, requestUrl)
      }
      return json(res, 404, { error: "not found" })
    }
    const desktop = req.headers.origin === desktopOrigin
    if (desktop && !url.startsWith("/api/mobile/v1/")) {
      if (url === "/api/reminders" || url.startsWith("/api/reminders/")) res.setHeader("Cache-Control", "no-store")
      return json(res, 403, { error: "origin not allowed" })
    }
    if (desktopPath(url, req.method) && (desktop || !req.headers.origin || config.allowedOrigins.includes(req.headers.origin))) {
      if (desktop) res.setHeader("Access-Control-Allow-Origin", desktopOrigin)
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Idempotency-Key, X-Persona-App-Version")
      res.setHeader("Vary", "Origin")
    }
    const avatar = url === "/api/profile/avatar"
    if (req.headersDistinct.authorization && url.startsWith("/api/") && adminRoute.test(url.slice(4))) {
      return json(res, 403, { error: "workspace access required" })
    }
    const planner = /^\/api\/(bot\/)?study\/subjects\/([^/]+)\/outline$/.exec(url)
    if (req.method === "OPTIONS" && !avatar) {
      const origin = req.headers.origin
      if (desktop ? !desktopPath(url, req.method) : origin && !config.allowedOrigins.includes(origin)) {
        return json(res, 403, { error: "origin not allowed" })
      }
      const suffix = url.replace(/^\/api(?:\/mobile\/v1)?/, "")
      if ((planner && !planner[1]) || url === "/api/study/timetable" || suffix === "/study/vocab-plan" ||
          (adminRoute.test(suffix) && /(?:\/config|\/schedulers\/[^/]+)$/.test(suffix))) {
        res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS")
      } else if (desktop && /^\/study\/subjects\/[^/]+\/outline$/.test(suffix)) {
        res.setHeader("Access-Control-Allow-Methods", "PUT, OPTIONS")
      } else if (url === "/api/mobile/v1/reminders/weather/preferences") {
        res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS")
      } else if (suffix === "/reminders/preferences") {
        res.setHeader("Access-Control-Allow-Methods", "PUT, OPTIONS")
      } else if (suffix === "/reminders" || url === "/api/mobile/v1/reminders/weather" ||
          (desktop && suffix === "/life/videos")) {
        res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS")
      } else if (/^\/reminders\/[^/]+\/action$/.test(suffix)) {
        res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS")
      }
      res.writeHead(204)
      res.end()
      return
    }

    if (url.startsWith("/api/mobile/")) return await handleMobileRequest(req, res, requestUrl, apiListening, tools)
    const bot = /^\/api\/(bot\/)?projects\/([^/]+)\/progress$/.exec(url)
    const botRoute = req.method === "PUT" ? planner : req.method === "POST" ? bot : null
    if (botRoute && (botRoute[1] || req.headersDistinct.authorization)) {
      res.setHeader("Cache-Control", "no-store")
      const supplied = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "")?.[1]
      const identity = req.headers.origin === undefined && req.headersDistinct.authorization?.length === 1
        ? authorizeBot(supplied, planner ? "study" : "project") : null
      if (!identity) return json(res, 403, { error: "bot_forbidden" })
      const body = await readJsonObject(req, res, false, planner ? MAX_OUTLINE_BYTES : MAX_JSON_BODY_BYTES)
      if (!body) return
      if (planner) return json(res, 200, study.putOutline(botRoute[2], body, identity.name))
      return json(res, 201, progress.writeProgress(botRoute[2], body, identity))
    }
    // A device credential never grants Workspace access. Snapshot uploads have their own bearer.
    if (req.headersDistinct.authorization && url.startsWith("/api/") && !(url === "/api/orca/snapshot" && req.method === "POST")) {
      res.setHeader("Cache-Control", "no-store")
      return json(res, 403, { error: "workspace access required" })
    }
    if (/^\/api\/(?:status|system\/(?:queues|schedulers)|integrations|(?:conversation|analysis|background)-jobs|projects|working-state|memory)(?:\/|$)/.test(url)) {
      res.setHeader("Cache-Control", "no-store")
      if (req.headers.origin !== undefined && !config.allowedOrigins.includes(req.headers.origin)) {
        return json(res, 403, { error: "origin not allowed" })
      }
    }
    if (url.startsWith("/api/") && adminRoute.test(url.slice(4))) {
      return await handleManagement(req, res, requestUrl, url.slice(4))
    }
    const action = /^\/api\/chat\/actions\/([^/]+)\/(confirm|dismiss|undo)$/.exec(url)
    const chatSync = url === "/api/chat/sync" && req.method === "GET"
    const conversations = url.startsWith("/api/") && conversationRoute.exec(url.slice("/api".length))
    const dailyReview = url === "/api/reviews/daily" && req.method === "GET"
    const releases = url.startsWith("/api/releases/")
    if (avatar || releases || dailyReview || chatSync || conversations || ((url === "/api/chat" || action) && req.method === "POST")) {
      res.setHeader("Cache-Control", "no-store")
      if (req.headers.origin !== undefined && !config.allowedOrigins.includes(req.headers.origin)) {
        return json(res, 403, { error: "origin not allowed" })
      }
      if (avatar) return await handleProfileAvatar(req, res, requestUrl)
      if (releases) return await handleReleases(req, res, requestUrl, "/api/releases")
      if (dailyReview) return handleDailyReview(requestUrl, res, false)
      if (chatSync) return handleChatSync(requestUrl, res)
      if (conversations) return await handleChatConversations(req, res, requestUrl, conversations[1])
      return action ? await handleChatAction(req, res, action) : await handleChat(req, res)
    }
    if (url === "/health" && req.method === "GET") {
      return handleHealth(req, res)
    }
    if (url === "/api/runtime/shutdown" && req.method === "POST") {
      return handleRuntimeShutdown(req, res, onShutdownRequest)
    }
    if (url === "/ready" && req.method === "GET") {
      return handleReady(req, res)
    }
    if (url === "/api/events" && req.method === "GET") {
      return handleEvents(requestUrl, res)
    }
    if (url === "/api/conversations" && req.method === "GET") {
      return handleConversations(requestUrl, res)
    }
    const conversationHistoryMatch = /^\/api\/conversations\/([^/]+)$/.exec(url)
    if (conversationHistoryMatch && req.method === "GET") {
      return handleConversationHistoryById(conversationHistoryMatch[1], res)
    }
    if (url === "/api/orca/snapshot" && req.method === "POST") {
      return await handleOrcaSnapshot(req, res)
    }
    if (url === "/api/calendar" && req.method === "GET") {
      return handleCalendar(requestUrl, res)
    }
    if (url === "/api/background-jobs" && req.method === "GET") {
      return handleBackgroundJobs(requestUrl, res)
    }
    const retryJobMatch = /^\/api\/background-jobs\/([^/]+)\/retry$/.exec(url)
    if (retryJobMatch && req.method === "POST") {
      return handleBackgroundJobRetry(decodeURIComponent(retryJobMatch[1]), res)
    }
    if (url === "/api/captures" && req.method === "GET") {
      return handleCaptures(requestUrl, res)
    }
    if (url === "/api/captures" && req.method === "POST") {
      return await handleCaptureCreate(req, res)
    }
    const captureMatch = /^\/api\/captures\/([^/]+)$/.exec(url)
    if (captureMatch && req.method === "GET") {
      return handleCaptureById(captureMatch[1], res)
    }
    if (url === "/api/analysis-jobs" && req.method === "GET") {
      return handleAnalysisJobs(requestUrl, res)
    }
    if (url === "/api/conversation-jobs" && req.method === "GET") {
      return handleConversationJobs(requestUrl, res)
    }
    const conversationJobRetryMatch = /^\/api\/conversation-jobs\/([^/]+)\/retry$/.exec(url)
    if (conversationJobRetryMatch && req.method === "POST") {
      return await handleConversationJobRetry(req, conversationJobRetryMatch[1], res)
    }
    const analysisJobRetryMatch = /^\/api\/analysis-jobs\/([^/]+)\/retry$/.exec(url)
    if (analysisJobRetryMatch && req.method === "POST") {
      return await handleAnalysisJobRetry(req, analysisJobRetryMatch[1], res)
    }
    if (url === "/api/archives/obsidian/snapshot" && req.method === "POST") {
      return await handlePersonaSnapshotArchive(req, res)
    }
    if (url.startsWith("/api/")) {
      return await handleSharedRoutes(req, res, requestUrl, url.slice("/api".length), apiListening, "web")
    }
    json(res, 404, { error: "not found" })
  } catch (err) {
    if (err instanceof progress.ProgressError) return json(res, err.status, { error: err.message })
    if (err instanceof SettingsError) {
      return json(res, err.status, err.detail ? { error: err.message, message: err.detail } : { error: err.message })
    }
    if (err instanceof QueueInputError) return json(res, 400, { error: "invalid_queue_request" })
    if (err instanceof study.StudyError) {
      return json(res, err.status, { error: err.message, conflicts: err.conflicts })
    }
    if (err instanceof ChatConversationError) {
      res.setHeader("Cache-Control", "no-store")
      return json(res, err.status, { error: err.message })
    }
    if (err instanceof ReminderValidationError) {
      res.setHeader("Cache-Control", "no-store")
      return json(res, 400, { error: err.message })
    }
    if (err instanceof ReminderNotFoundError) {
      res.setHeader("Cache-Control", "no-store")
      return json(res, 404, { error: err.message })
    }
    console.error("[api error] request failed")
    json(res, 500, { error: "internal error" })
  }
}

// Explicit shared allowlist. Both callers have already enforced their own
// credential and origin boundary. No fallback to the Web dispatcher.
async function handleSharedRoutes(
  req: IncomingMessage, res: ServerResponse, url: URL, route: string, apiListening: boolean,
  actor: AuthenticatedDevice["platform"] | "web",
) {
  const device = actor !== "web"
  const method = req.method
  const orcaPath = /^\/projects\/([^/]+)\/orca(\/commands)?$/.exec(route)
  if (orcaPath) {
    const [, id, commands] = orcaPath
    if (method === "GET") return json(res, 200, commands ? bridge.history(id, url.searchParams) : bridge.overview(id))
    if (commands && method === "POST") {
      const input = await readJsonObject(req, res)
      if (input) return json(res, 201, bridge.enqueue(id, input, actor))
      return
    }
  }
  const progressPath = /^\/projects\/([^/]+)\/progress(?:\/([^/]+)(\/revert)?)?$/.exec(route)
  if (progressPath) {
    const [, id, entryId, revert] = progressPath
    if (!entryId && method === "GET") return json(res, 200, progress.listProgress(id, url.searchParams))
    if ((!entryId || revert) ? method === "POST" : method === "PATCH") {
      const body = await readJsonObject(req, res, !!revert)
      if (body) return entryId ? json(res, 200, progress.changeProgress(id, entryId, body, !!revert))
        : json(res, 201, progress.writeProgress(id, body))
      return
    }
  }
  if (route === "/reminders" || route.startsWith("/reminders/")) {
    res.setHeader("Cache-Control", "no-store")
    if (!device && req.headers.origin !== undefined && !config.allowedOrigins.includes(req.headers.origin)) {
      return json(res, 403, { error: "origin not allowed" })
    }
    if (device && route === "/reminders/weather" && method === "GET") {
      return json(res, 200, await weatherService.summary())
    }
    if (device && route === "/reminders/weather/preferences") {
      if (method === "GET") return json(res, 200, getWeatherSettings())
      if (method === "PUT") {
        const body = await readJsonObject(req, res)
        if (body) return json(res, 200, putWeatherSettings(body))
        return
      }
    }
    if (route === "/reminders" && method === "GET") {
      const windowHours = parseReminderWindowHours(url.searchParams)
      const adjust = device ? await weatherService.prepareReminders() : undefined
      return json(res, 200, getReminders({ windowHours, adjust }))
    }
    if (route === "/reminders/preferences" && method === "PUT") {
      const body = await readJsonObject(req, res)
      if (body) return json(res, 200, updateReminderPreferences({ input: body }))
      return
    }
    const reminderAction = /^\/reminders\/([^/]+)\/action$/.exec(route)
    if (reminderAction && method === "POST") {
      let reminderKey: string
      try {
        reminderKey = decodeURIComponent(reminderAction[1])
      } catch {
        return json(res, 400, { error: "invalid_reminder_key" })
      }
      if (!reminderKey.trim()) return json(res, 400, { error: "invalid_reminder_key" })
      const body = await readJsonObject(req, res)
      if (body) {
        const adjust = device && /^(calendar|timetable):/.test(reminderKey)
          ? await weatherService.prepareReminders() : undefined
        return json(res, 200, applyReminderAction({ reminderKey, input: body, adjust }))
      }
      return
    }
    return json(res, 404, { error: "not found" })
  }
  if (route.startsWith("/study/")) {
    res.setHeader("Cache-Control", "no-store")
    if (!device && req.headers.origin !== undefined && !config.allowedOrigins.includes(req.headers.origin)) {
      return json(res, 403, { error: "origin not allowed" })
    }
    const params = Object.fromEntries(url.searchParams)
    if (method === "GET") {
      if (route === "/study/outline") return json(res, 200, study.getOutline(params))
      if (route === "/study/maimemo/diagnosis") return json(res, 200, await study.getDiagnosis(params.refresh === "1"))
      if (route === "/study/maimemo") return json(res, 200, await study.getMaimemo(params.refresh === "1"))
      if (route === "/study/vocab-plan") return json(res, 200, await study.getStudyVocabPlan(params.refresh === "1"))
      if (route === "/study/overview") return json(res, 200, {
        ...study.getStudyOverview(params), maimemo: study.cachedMaimemo(),
      })
      if (route === "/study/blocks") return json(res, 200, study.getStudyBlocks(params))
      if (route === "/study/timetable") return json(res, 200, study.getTimetable())
    }
    const block = /^\/study\/blocks\/([^/]+)$/.exec(route)
    const subject = /^\/study\/subjects\/([^/]+)$/.exec(route)
    const node = /^\/study\/outline\/nodes\/([^/]+)$/.exec(route)
    const outline = /^\/study\/subjects\/([^/]+)\/outline$/.exec(route)
    if (method === "GET" && block) return json(res, 200, study.getStudyBlock(block[1]))
    if (method === "DELETE" && node) return json(res, 200, study.deleteOutlineNode(node[1]))
    if (method === "PUT" && outline) {
      const body = await readJsonObject(req, res, false, MAX_OUTLINE_BYTES)
      if (body) json(res, 200, study.putOutline(outline[1], body))
      return
    }
    if (method === "DELETE" && block) return json(res, 200, study.deleteStudyBlock(block[1]))
    if (device && ((method === "PUT" && route === "/study/timetable") ||
        (method === "POST" && route === "/study/timetable/overrides"))) {
      return json(res, 403, { error: "workspace access required" })
    }
    if (method === "POST" || method === "PATCH" || method === "PUT") {
      const input = await readJsonObject(req, res)
      if (!input) return
      if (method === "PATCH") {
        if (node) return json(res, 200, study.updateOutlineNode(node[1], input))
        if (route === "/study/plan") return json(res, 200, { plan: study.patchStudyPlan(input) })
        if (subject) return json(res, 200, { subject: study.writeStudySubject(input, subject[1]) })
        if (block) return json(res, 200, { block: study.writeStudyBlock(input, block[1]) })
      }
      if (method === "POST") {
        if (route === "/study/outline/nodes") return json(res, 201, study.createOutlineNode(input))
        if (route === "/study/subjects") return json(res, 201, { subject: study.writeStudySubject(input) })
        if (route === "/study/blocks") return json(res, 201, { block: study.writeStudyBlock(input) })
        const carry = /^\/study\/blocks\/([^/]+)\/carryover$/.exec(route)
        if (carry) return json(res, 200, study.carryStudyBlock(carry[1], input))
        if (route === "/study/carryover/reschedule") return json(res, 200, study.carryStudyBatch(input))
        if (route === "/study/schedule/generate") return json(res, 200, study.generateStudySchedule(input))
        if (!device && route === "/study/timetable/overrides") return json(res, 201, { override: study.postOverride(input) })
      }
      if (method === "PUT" && route === "/study/vocab-plan") return json(res, 200, await study.putStudyVocabPlan(input))
      if (!device && method === "PUT" && route === "/study/timetable") return json(res, 200, study.putTimetable(input))
    }
    return json(res, 404, { error: "not found" })
  }
  if (method === "GET") {
    if (["/memory/working-state", "/memory/topics", "/memory/profile", "/memory/timeline", "/memory/search"].includes(route) &&
        url.searchParams.has("state") && !parseMemoryListState(url.searchParams.get("state")!)) {
      return json(res, 400, { error: "invalid memory state" })
    }
    switch (route) {
      case "/status": return handleStatus(apiListening, res, device)
      case "/orca/snapshot": return handleOrcaSnapshot(req, res)
      case "/working-state": return handleWorkingState(res)
      case "/projects": return handleProjects(url, res)
      case "/todos": return handleTodos(url, res)
      case "/daily-summaries": return handleDailySummaries(url, res, device)
      case "/memory/search": return handleMemorySearch(url, res)
      case "/memory/overview": return json(res, 200, { counts: {
        ...getMemoryStatusStats(), workingState: workingPage().total,
      } })
      case "/memory/working-state": return json(res, 200, workingPage(readText(url, "state"),
        normalizePageLimit(readNumber(url, "limit")), normalizePageOffset(readNumber(url, "offset"))))
      case "/memory": return handleMemoryOverview(url, res, device)
      case "/memory/sources": return handleMemorySources(url, res)
      case "/memory/topics": return handleMemoryTopics(url, res, device)
      case "/memory/profile": return handleMemoryProfile(url, res, device)
      case "/memory/timeline": return handleMemoryTimeline(url, res, device)
      case "/memory/proposals": return handleMemoryProposals(url, res, device)
    }
    const item = /^\/(events|projects|todos)\/([^/]+)$/.exec(route)
    if (item?.[1] === "events") return handleEventById(item[2], res, device)
    if (item?.[1] === "projects") return handleProjectById(item[2], res)
    if (item?.[1] === "todos") return handleTodoById(item[2], res)
    const summary = /^\/daily-summaries\/(\d{4}-\d{2}-\d{2})$/.exec(route)
    if (summary) return handleDailySummaryByDate(summary[1], res, device)
  }
  if (method === "POST") {
    if (Object.hasOwn(memoryWriters, route)) return handleMemoryWrite(req, res, route as keyof typeof memoryWriters)
    switch (route) {
      case "/ai/test": return handleAiConnectionTest(req, res, device)
      case "/memory/working-state":
      case "/working-state": return handleWorkingStateChange(req, res)
      case "/projects": return handleProjectCreate(req, res, actor === "android")
      case "/todos": return handleTodoCreate(req, res)
      case "/calendar/events": return handleCalendarEventCreate(req, res)
      case "/calendar/events/bulk": return handleCalendarEventBulkCreate(req, res)
      case "/calendar/tags": return handleCalendarTagCreate(req, res)
      case "/daily-summaries": return handleDailySummaryGeneration(req, res, device)
    }
    if (device && route === "/daily-summaries/generate") return handleDailySummaryGeneration(req, res, device)
    const project = /^\/projects\/([^/]+)\/(details|state)$/.exec(route)
    if (project) return handleProjectChange(req, project[1], res, project[2], actor)
    const todo = /^\/todos\/([^/]+)\/(state|project|defer)$/.exec(route)
    if (todo) return handleTodoChange(req, todo[1], res, todo[2])
    const review = /^\/memory\/proposals\/([^/]+)\/(review|approve|reject)$/.exec(route)
    if (review && (device || review[2] === "review")) {
      return handleMemoryProposalReview(req, review[1], res, device, review[2])
    }
    const archive = /^\/daily-summaries\/(\d{4}-\d{2}-\d{2})\/archive$/.exec(route)
    if (archive) return handleDailySummaryArchive(req, archive[1], res, device)
  }
  if (method === "PATCH" || method === "DELETE") {
    if (route === "/memory/working-state") return handleWorkingStateChange(req, res)
    const timeline = /^\/memory\/timeline\/([^/]+)$/.exec(route)
    if (timeline && method === "PATCH") {
      const body = await readJsonObject(req, res)
      if (!body) return
      try { return json(res, 200, editMemoryTimeline(timeline[1], body)) }
      catch (err) { return handleMemoryWriteError(err, res) }
    }
    const calendar = /^\/calendar\/(events|tags)\/([^/]+)$/.exec(route)
    if (calendar) {
      let id: string
      try {
        id = decodeURIComponent(calendar[2])
      } catch {
        return json(res, 400, { error: "invalid calendar id" })
      }
      if (calendar[1] === "events") return method === "PATCH"
        ? handleCalendarEventUpdate(req, id, res) : handleCalendarEventDelete(req, id, res)
      return method === "PATCH" ? handleCalendarTagUpdate(req, id, res) : handleCalendarTagDelete(req, id, res)
    }
    const project = (device || method === "PATCH") && /^\/projects\/([^/]+)$/.exec(route)
    if (project) return handleProjectChange(req, project[1], res, method === "DELETE" ? "archive" : "patch", actor)
    const todo = device && method === "PATCH" && /^\/todos\/([^/]+)(?:\/(project))?$/.exec(route)
    if (todo) return handleTodoChange(req, todo[1], res, todo[2] ?? "patch")
  }
  json(res, 404, { error: "not found" })
}

async function readJsonObject<T extends Record<string, unknown>>(
  req: IncomingMessage,
  res: ServerResponse,
  allowEmpty = false,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<T | null> {
  if (!allowEmpty && readMediaType(req) !== "application/json") {
    json(res, 415, { error: "content-type must be application/json" })
    return null
  }

  let body: string
  try {
    body = await readBody(req, maxBytes)
  } catch (err) {
    if (err instanceof RequestBodyTooLargeError) {
      json(res, 413, { error: "request body too large" })
      return null
    }
    throw err
  }

  if (allowEmpty && !body.length) return {} as T
  if (allowEmpty && readMediaType(req) !== "application/json") {
    json(res, 415, { error: "content-type must be application/json" })
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(body) as unknown
  } catch {
    json(res, 400, { error: "invalid json" })
    return null
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    json(res, 400, { error: "json object required" })
    return null
  }

  return parsed as T
}

function readMediaType(req: IncomingMessage): string {
  const contentType = req.headers["content-type"]
  const value = Array.isArray(contentType) ? contentType[0] : contentType
  return value?.split(";", 1)[0].trim().toLowerCase() ?? ""
}

class RequestBodyTooLargeError extends Error {}
class ChatRequestValidationError extends Error {}

function parseChatScope(input: unknown): string | undefined {
  if (input === undefined) return PERSONAL_CHAT
  return isPersonalChat(input) ? input.toLowerCase() : undefined
}

function handleMemoryWriteError(err: unknown, res: ServerResponse): void {
  if (err instanceof MemoryValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof MemoryNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  if (err instanceof MemoryConflictError) {
    json(res, 409, { error: err.message })
    return
  }
  throw err
}

function handleTodoError(err: unknown, res: ServerResponse): void {
  if (err instanceof TodoValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof TodoNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  if (err instanceof TodoConflictError) {
    json(res, 409, { error: err.message })
    return
  }
  throw err
}

function handleProjectError(err: unknown, res: ServerResponse): void {
  if (err instanceof ProjectValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof ProjectNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  if (err instanceof ProjectConflictError) {
    json(res, 409, { error: err.message })
    return
  }
  throw err
}

function handleWorkingStateError(err: unknown, res: ServerResponse): void {
  if (err instanceof WorkingStateValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof WorkingStateNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  if (err instanceof WorkingStateConflictError) {
    json(res, 409, { error: err.message })
    return
  }
  throw err
}

function handleCaptureError(err: unknown, res: ServerResponse): void {
  if (err instanceof CaptureValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof CaptureNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  throw err
}

function handleEventFeedError(err: unknown, res: ServerResponse): void {
  if (err instanceof EventFeedValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof EventFeedNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  throw err
}

function handleConversationHistoryError(err: unknown, res: ServerResponse): void {
  if (err instanceof ConversationHistoryValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof ConversationHistoryNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  throw err
}

function handleAnalysisJobError(err: unknown, res: ServerResponse): void {
  if (err instanceof AnalysisJobValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof AnalysisJobNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  if (err instanceof AnalysisJobConflictError) {
    json(res, 409, { error: err.message })
    return
  }
  throw err
}

function handleConversationJobError(err: unknown, res: ServerResponse): void {
  if (err instanceof ConversationJobValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof ConversationJobNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  if (err instanceof ConversationJobConflictError) {
    json(res, 409, { error: err.message })
    return
  }
  if (err instanceof ConversationExecutionError) {
    json(res, 500, {
      error: err.message,
      eventId: err.sourceEventId,
      conversationJobId: err.jobId,
    })
    return
  }
  throw err
}

function handleDailySummaryError(err: unknown, res: ServerResponse): void {
  if (err instanceof DailySummaryValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof DailySummaryNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  if (err instanceof DailySummaryArchiveConflictError) {
    json(res, 409, { error: err.message })
    return
  }
  if (err instanceof DailySummaryArchiveUnavailableError) {
    json(res, 503, { error: err.message })
    return
  }
  throw err
}

function handleCalendarError(err: unknown, res: ServerResponse): void {
  if (err instanceof CalendarValidationError) {
    json(res, 400, { error: err.message })
    return
  }
  if (err instanceof CalendarNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  if (err instanceof CalendarConflictError) {
    json(res, 409, { error: err.message })
    return
  }
  throw err
}

function handleBackgroundJobError(err: unknown, res: ServerResponse): void {
  if (err instanceof BackgroundJobNotFoundError) {
    json(res, 404, { error: err.message })
    return
  }
  if (err instanceof BackgroundJobConflictError) {
    json(res, 409, { error: err.message })
    return
  }
  throw err
}

function readNumber(url: URL, key: string): number | undefined {
  const value = url.searchParams.get(key)
  if (value === null || value.trim() === "") return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function readText(url: URL, key: string): string | undefined {
  const value = url.searchParams.get(key)?.trim()
  return value ? value : undefined
}

function isTimelineType(value: string | undefined): value is "insight" | "shift" | "milestone" {
  return value === "insight" || value === "shift" || value === "milestone"
}

function isBackgroundJobStatus(value: string | undefined): value is BackgroundJobStatus {
  return value === "queued" || value === "running" || value === "succeeded" || value === "failed"
}

function applyCorsHeaders(req: IncomingMessage, res: ServerResponse): void {
  for (const [name, value] of Object.entries(CORS_HEADERS)) {
    res.setHeader(name, value)
  }

  const origin = req.headers.origin
  if (origin && origin !== desktopOrigin && config.allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin)
    res.setHeader("Vary", "Origin")
  }
}

function handleDailyReview(url: URL, res: ServerResponse, device: boolean) {
  try {
    json(res, 200, getDailyReview({
      date: url.searchParams.get("date") ?? undefined,
      limit: readNumber(url, "limit"),
      captureOffset: readNumber(url, "captureOffset"),
      proposalOffset: readNumber(url, "proposalOffset"),
      lifeDate: url.searchParams.get("lifeDate") ?? undefined,
    }, device))
  } catch (err) {
    handleDailySummaryError(err, res)
  }
}

async function handleDailySummaryGeneration(req: IncomingMessage, res: ServerResponse, device: boolean) {
  const parsed = await readJsonObject<{ date?: string }>(req, res)
  if (!parsed) return

  try {
    const date = resolveDailySummaryDate(parsed.date)
    if (device) requireDeviceSummary(date, true)
    const result = await generateDailySummary({ date })
    if (device) requireDeviceSummary(date)
    json(res, 200, result)
  } catch (err) {
    handleDailySummaryError(err, res)
  }
}

function handleDailySummaries(url: URL, res: ServerResponse, device: boolean) {
  json(res, 200, {
    items: getDailySummaries({
      limit: readNumber(url, "limit"),
      offset: readNumber(url, "offset"),
    }).filter(note => !device || getDailyReview({ date: note.date }, true).dailySummary !== null),
  })
}

function handleDailySummaryByDate(date: string, res: ServerResponse, device: boolean) {
  try {
    if (device) requireDeviceSummary(date)
    json(res, 200, { note: getDailySummary(date) })
  } catch (err) {
    handleDailySummaryError(err, res)
  }
}

function resolveIdempotencyKey(req: IncomingMessage, bodyValue: unknown): string | undefined {
  const headerValue = req.headers["idempotency-key"]
  if (Array.isArray(headerValue)) throw new ChatRequestValidationError("idempotency key is invalid")
  if (bodyValue !== undefined && typeof bodyValue !== "string") {
    throw new ChatRequestValidationError("requestId must be a string")
  }
  const headerKey = headerValue?.trim() || ""
  const bodyKey = typeof bodyValue === "string" ? bodyValue.trim() : ""
  if (headerKey && bodyKey && headerKey !== bodyKey) {
    throw new ChatRequestValidationError("requestId does not match Idempotency-Key")
  }
  const key = headerKey || bodyKey
  if (!key) return undefined
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(key)) {
    throw new ChatRequestValidationError("idempotency key is invalid")
  }
  return key
}

function emptyBackgroundStats(): ReturnType<typeof getBackgroundTaskStats> {
  return { queued: 0, running: 0, failed: 0, succeeded: 0, inMemory: 0, pending: 0 }
}

function getSafeHealthCounters(): {
  eventsToday: number
  analysisJobs: { pending: number; running: number; succeeded: number; failed: number }
  backgroundTasks: ReturnType<typeof getBackgroundTaskStats>
} {
  try {
    return {
      eventsToday: countConversationEventsToday(),
      analysisJobs: getAnalysisJobsStatus(),
      backgroundTasks: getBackgroundTaskStats(),
    }
  } catch {
    return {
      eventsToday: 0,
      analysisJobs: { pending: 0, running: 0, succeeded: 0, failed: 0 },
      backgroundTasks: emptyBackgroundStats(),
    }
  }
}

async function handleMemoryProposalReview(
  req: IncomingMessage, id: string, res: ServerResponse, device: boolean, operation: string,
) {
  const parsed = await readJsonObject<{ decision?: string; reason?: string; proposedValue?: unknown; key?: string }>(req, res)
  if (!parsed) return

  const decision = operation === "review" ? parsed.decision : operation === "approve" ? "accept" : "reject"
  if ((decision !== "accept" && decision !== "reject") ||
      (parsed.decision !== undefined && parsed.decision !== decision)) {
    return json(res, 400, { error: "proposal decision is invalid" })
  }
  try {
    const result = reviewMemoryProposal({ id, decision, reason: parsed.reason, proposedValue: parsed.proposedValue, key: parsed.key }, device)
    json(res, 200, {
      eventId: result.event.id,
      proposal: result.proposal,
      profile: result.profile,
    })
  } catch (err) {
    handleMemoryWriteError(err, res)
  }
}

function handleAnalysisJobs(url: URL, res: ServerResponse) {
  try {
    const limit = readNumber(url, "limit")
    const offset = readNumber(url, "offset")
    json(res, 200, {
      items: getAnalysisJobs({
        status: parseAnalysisJobStatus(readText(url, "status")),
        limit,
        offset,
      }),
      limit: normalizePageLimit(limit),
      offset: normalizePageOffset(offset),
    })
  } catch (err) {
    handleAnalysisJobError(err, res)
  }
}

function handleConversationJobs(url: URL, res: ServerResponse) {
  try {
    const limit = readNumber(url, "limit")
    const offset = readNumber(url, "offset")
    json(res, 200, {
      items: getConversationJobs({
        status: parseConversationJobStatus(readText(url, "status")),
        limit,
        offset,
      }),
      limit: normalizePageLimit(limit),
      offset: normalizePageOffset(offset),
    })
  } catch (err) {
    handleConversationJobError(err, res)
  }
}

async function handleConversationJobRetry(req: IncomingMessage, id: string, res: ServerResponse) {
  const parsed = await readJsonObject<Record<string, never>>(req, res)
  if (!parsed) return
  try {
    const result = await retryConversationJob(id)
    json(res, 200, {
      job: result.job,
      retryEventId: result.retryEventId,
      reply: result.companionReply,
      eventId: result.job.sourceEventId,
      replyEventId: result.replyEvent.id,
      actions: listChatActions(result.replyEvent.id),
    })
  } catch (err) {
    handleConversationJobError(err, res)
  }
}

async function handleAnalysisJobRetry(req: IncomingMessage, id: string, res: ServerResponse) {
  const parsed = await readJsonObject<Record<string, never>>(req, res)
  if (!parsed) return
  try {
    json(res, 202, retryAnalysisJob(id))
  } catch (err) {
    handleAnalysisJobError(err, res)
  }
}

async function handleDailySummaryArchive(req: IncomingMessage, date: string, res: ServerResponse, device: boolean) {
  const parsed = await readJsonObject<Record<string, never>>(req, res)
  if (!parsed) return

  try {
    if (device) requireDeviceSummary(date)
    json(res, 200, archiveDailySummary(date))
  } catch (err) {
    handleDailySummaryError(err, res)
  }
}

async function handlePersonaSnapshotArchive(req: IncomingMessage, res: ServerResponse) {
  const parsed = await readJsonObject<Record<string, never>>(req, res)
  if (!parsed) return

  try {
    json(res, 200, archivePersonaSnapshot())
  } catch (err) {
    if (err instanceof PersonaSnapshotArchiveConflictError) {
      json(res, 409, { error: err.message })
      return
    }
    if (err instanceof PersonaSnapshotArchiveUnavailableError) {
      json(res, 503, { error: err.message })
      return
    }
    throw err
  }
}

function normalizePageLimit(value: number | undefined): number {
  if (value === undefined) return 20
  if (!Number.isFinite(value)) return 1
  return Math.min(100, Math.max(1, Math.floor(value)))
}

function normalizePageOffset(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0
  return Math.max(0, Math.floor(value))
}

export interface ApiServerOptions {
  port?: number
  hostname?: string
  onShutdownRequest?: () => void
  knowledgeTools?: KnowledgeTools
}

export function createApiServer(options: Pick<ApiServerOptions, "onShutdownRequest" | "knowledgeTools"> = {}): Server {
  const server: Server = createServer((req, res) =>
    handler(req, res, server.listening, options.onShutdownRequest, options.knowledgeTools))
  return server
}

export function startApiServer(options: ApiServerOptions = {}): Server {
  const server = createApiServer(options)
  const port = options.port ?? config.apiPort
  const hostname = options.hostname ?? config.apiHost

  startBackgroundTaskWorker()
  server.listen(port, hostname, () => {
    console.log(`api server listening on http://${hostname}:${port}`)
  })

  return server
}

export function stopApiServer(server: Server): Promise<void> {
  stopBackgroundTaskWorker()
  return new Promise((resolve, reject) => {
    server.close((err) => {
      if (err) reject(err)
      else resolve()
    })
  })
}

function handleRuntimeShutdown(req: IncomingMessage, res: ServerResponse, onShutdownRequest?: () => void): void {
  if (!isLoopbackAddress(req.socket.remoteAddress)) {
    json(res, 403, { error: "local access only" })
    return
  }
  if (!onShutdownRequest) {
    json(res, 409, { error: "runtime shutdown is unavailable" })
    return
  }

  json(res, 202, { stopping: true })
  setImmediate(onShutdownRequest)
}

function isLoopbackAddress(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1"
}
