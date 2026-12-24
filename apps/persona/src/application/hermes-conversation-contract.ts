import { createServer, type IncomingMessage, type ServerResponse } from "http"
import { randomUUID } from "crypto"

const contractTag = `codex-hermes-session-${Date.now()}`
const conversationA = randomUUID()
const conversationB = randomUUID()
const conversationC = randomUUID()
const conversationD = randomUUID()
const workspaceConversationIds = [conversationA, conversationB, conversationC, conversationD]
const calls: FakeRequest[] = []
const activeBySession = new Map<string, number>()
const maxActiveBySession = new Map<string, number>()
const failuresToInject = new Set<string>([`${contractTag}-retry`])
const partialResponsesToInject = new Set<string>([`${contractTag}-partial`])
const cachedPartialResponses = new Map<string, { headers: Record<string, string>; body: string }>()

if (!process.env.PERSONA_DATA_DIR || !process.env.DOTENV_CONFIG_PATH) {
  throw new Error("Run npm run contract:hermes-sessions with an isolated Persona database")
}

process.env.LLM_PROVIDER = "hermes"
process.env.HERMES_API_KEY = "hermes-contract-secret-key-0123456789"
process.env.HERMES_MODEL = "contract-model"
process.env.OPENAI_API_KEY = ""
process.env.TELEGRAM_TOKEN = ""

const fakeHermes = createServer((req, res) => {
  void recordRequest(req, res)
})

try {
  await listen(fakeHermes)
  const address = fakeHermes.address()
  if (!address || typeof address === "string") throw new Error("fake Hermes server did not bind to a TCP port")
  process.env.HERMES_API_ENDPOINT = `http://127.0.0.1:${address.port}/v1/chat/completions`

  const { initializeDb, queryOne, run } = await import("../infra/db/pool.js")
  const { createWorkspaceEvent } = await import("../domain/event/types.js")
  const { EventIdentityConflictError, getEventsForConversation, insertEvent, insertEventOnce } = await import("../domain/event/store.js")
  const { getHermesConversationSession } = await import("../domain/conversation-job/hermes-session-store.js")
  const { ConversationExecutionError, ensureConversationJobForEvent } = await import("./conversation-jobs.js")
  const { handleConversationEvent } = await import("./conversation.js")
  const { getConversationHistory, ConversationHistoryValidationError } = await import("./conversations.js")

  // Existing installations may have the first version of the ownership table.
  run(`CREATE TABLE workspace_history_migrations (
    migration_key TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)

  initializeDb()
  let invalidScopeRejected = false
  try {
    getConversationHistory({ source: "web", conversationId: "workspace:malformed" })
  } catch (err) {
    invalidScopeRejected = err instanceof ConversationHistoryValidationError
  }
  assert(invalidScopeRejected, "a malformed Workspace ID must not claim old messages")

  const legacyEvent = insertEvent(createWorkspaceEvent({ text: `${contractTag}-legacy-history` }))
  ensureConversationJobForEvent(legacyEvent.id)
  const legacyMobile = insertEvent(createWorkspaceEvent({ text: `${contractTag}-legacy-android`, page: "android" }))
  ensureConversationJobForEvent(legacyMobile.id)
  const privateLegacy = insertEvent({
    ...createWorkspaceEvent({ text: `${contractTag}-private-legacy` }),
    metadata: { visibility: "private" },
  })
  ensureConversationJobForEvent(privateLegacy.id)
  await handleConversationEvent(createWorkspaceEvent({ text: `${contractTag}-no-history` }, { conversationId: conversationA }), {
    ai: { historyLimit: 0, callCompanion: async () => "no history", backgroundAnalysis: false },
  })
  const firstReader = getConversationHistory({ source: "web", conversationId: `workspace:${conversationB}` })
  assert(!firstReader.items.length, "the first Workspace submission must claim legacy history even when its history limit is zero")
  const laterUnscoped = insertEvent(createWorkspaceEvent({ text: `${contractTag}-later-unscoped` }))
  ensureConversationJobForEvent(laterUnscoped.id)
  // Invalid legacy JSON must not break the reply index or turn lookup.
  run(`INSERT INTO events (id, source, type, payload, timestamp, metadata)
       VALUES (?, 'web', 'message', '{}', datetime('now'), '{'),
              (?, 'system', 'companion_reply', '{', datetime('now'), '{}')`, [randomUUID(), randomUUID()])
  initializeDb()

  const firstAEvent = createWorkspaceEvent(
    { text: `${contractTag}-first-a` },
    { requestId: `${contractTag}-first-a`, conversationId: conversationA },
  )
  const firstA = await handleConversationEvent(firstAEvent, { ai: { backgroundAnalysis: false } })
  const sessionA = sessionAt(0)
  assert(!calls[0].messages.some((message) => /legacy-android|private-legacy|later-unscoped/.test(stringField(message.content))),
    "private inputs, legacy Android messages and unscoped messages after the migration must not enter a Workspace prompt")
  assert(firstA.companionReply === "hermes-reply-1", "Hermes reply should flow through Persona's Conversation Job")
  assertRequest(0, { sessionId: sessionA, eventId: firstA.event.id, userText: `${contractTag}-first-a` })
  assert(
    !stringField(calls[0].messages[0]?.content).includes(`${contractTag}-legacy-history`),
    "legacy unscoped history stays UI-only",
  )
  assert(
    getHermesConversationSession(`workspace:${conversationA}`)?.last_event_id === firstA.event.id,
    "successful reply should persist its Persona Event to Hermes session mapping",
  )
  let crossConversationReplayRejected = false
  try {
    insertEventOnce(createWorkspaceEvent(
      { text: `${contractTag}-first-a` },
      { requestId: `${contractTag}-first-a`, conversationId: conversationB },
    ))
  } catch (err) {
    crossConversationReplayRejected = err instanceof EventIdentityConflictError
  }
  assert(crossConversationReplayRejected, "an idempotency key cannot replay the same Event into another Workspace conversation")

  const secondAEvent = createWorkspaceEvent(
    { text: `${contractTag}-second-a` },
    { requestId: `${contractTag}-second-a`, conversationId: conversationA },
  )
  const secondA = await handleConversationEvent(secondAEvent, { ai: { backgroundAnalysis: false } })
  assertRequest(1, { sessionId: sessionA, eventId: secondA.event.id, userText: `${contractTag}-second-a` })
  assert(
    !calls[1].messages.some((message) => stringField(message.content).includes(`${contractTag}-first-a`)),
    "continued Hermes turns should rely on the Hermes transcript instead of resending Persona history",
  )

  const firstBEvent = createWorkspaceEvent(
    { text: `${contractTag}-first-b` },
    { requestId: `${contractTag}-first-b`, conversationId: conversationB },
  )
  const firstB = await handleConversationEvent(firstBEvent, { ai: { backgroundAnalysis: false } })
  const sessionB = sessionAt(2)
  assertRequest(2, { sessionId: sessionB, eventId: firstB.event.id, userText: `${contractTag}-first-b` })
  assert(sessionA !== sessionB, "different Workspace conversations must use different Hermes sessions")
  assert(
    !calls[2].messages.some((message) => stringField(message.content).includes(`${contractTag}-first-a`)),
    "a new Workspace conversation must not receive another conversation's history",
  )
  assert(
    !calls[2].messages.some((message) => stringField(message.content).includes(`${contractTag}-legacy-history`)),
    "legacy Workspace history must be assigned to only one conversation",
  )

  const concurrentDEvents = ["concurrent-d-1", "concurrent-d-2"].map((suffix) =>
    createWorkspaceEvent(
      { text: `${contractTag}-${suffix}` },
      { requestId: `${contractTag}-${suffix}`, conversationId: conversationD },
    ),
  )
  const concurrentDResults = await Promise.all(concurrentDEvents.map((event) =>
    handleConversationEvent(event, { ai: { backgroundAnalysis: false } }),
  ))
  assert(sessionAt(3) === sessionAt(4) && maxActiveBySession.get(sessionAt(3)) === 1, "same-session Hermes calls must execute sequentially")
  const firstConcurrentCall = calls.find((call) => call.userText === `${contractTag}-concurrent-d-1`)
  assert(firstConcurrentCall, "first concurrent Workspace call should reach Hermes")
  assert(
    !firstConcurrentCall.messages.some((message) => stringField(message.content).includes(`${contractTag}-concurrent-d-2`)),
    "the first concurrent turn must not include a later input Event in its bootstrap history",
  )
  const concurrentIdempotencyKeys = calls.slice(3, 5).map((call) => call.idempotencyKey)
  assert(new Set(concurrentIdempotencyKeys).size === 2, "different Events in one session must keep distinct idempotency keys")

  const retryEvent = createWorkspaceEvent(
    { text: `${contractTag}-retry` },
    { requestId: `${contractTag}-retry`, conversationId: conversationC },
  )
  let retryFailure: { jobId: string } | null = null
  try {
    await handleConversationEvent(retryEvent, { ai: { backgroundAnalysis: false } })
  } catch (err) {
    if (!(err instanceof ConversationExecutionError)) throw err
    retryFailure = err
  }
  assert(retryFailure, "the injected Hermes failure should fail the Persona Conversation Job")
  assert(!getHermesConversationSession(`workspace:${conversationC}`), "failed turns must not persist a session mapping")

  const retrySuccess = await handleConversationEvent(retryEvent, {
    resumeDuplicate: true,
    ai: { backgroundAnalysis: false },
  })
  assert(retrySuccess.companionReply === "hermes-retry-succeeded", "failed Hermes turns should recover on retry")
  const failedCall = calls.find((call) => call.userText === `${contractTag}-retry`)
  const retriedCall = [...calls].reverse().find((call) => call.userText === `${contractTag}-retry`)
  assert(failedCall && retriedCall && failedCall !== retriedCall, "retry fixture should reach Hermes twice")
  assert(failedCall.idempotencyKey !== retriedCall.idempotencyKey, "new Persona job attempts must use fresh Hermes idempotency keys")
  assert(failedCall.idempotencyKey?.endsWith("-attempt-1"), "first Persona attempt must use idempotency attempt 1")
  assert(retriedCall.idempotencyKey?.endsWith("-attempt-2"), "retried Persona attempt must use idempotency attempt 2")
  assert(sessionAt(5) === sessionAt(6), "retry must keep the same Hermes session")
  assert(
    getHermesConversationSession(`workspace:${conversationC}`)?.last_event_id === retrySuccess.event.id,
    "successful retry should atomically persist the session mapping",
  )

  const duplicate = await handleConversationEvent(secondAEvent, {
    resumeDuplicate: true,
    ai: { backgroundAnalysis: false },
  })
  assert(duplicate.duplicate, "replayed successful Workspace requests should remain idempotent")
  assert(calls.length === 7, "successful Persona replay must not send a duplicate Hermes request")

  const partialEvent = createWorkspaceEvent(
    { text: `${contractTag}-partial` },
    { requestId: `${contractTag}-partial`, conversationId: conversationC },
  )
  const sessionBeforePartial = getHermesConversationSession(`workspace:${conversationC}`)
  let partialFailure: { jobId: string } | null = null
  try {
    await handleConversationEvent(partialEvent, { ai: { backgroundAnalysis: false } })
  } catch (err) {
    if (!(err instanceof ConversationExecutionError)) throw err
    partialFailure = err
  }
  assert(partialFailure, "HTTP 200 with an incomplete Hermes run must fail the Persona job")
  assert(
    getHermesConversationSession(`workspace:${conversationC}`)?.last_event_id === sessionBeforePartial?.last_event_id,
    "an incomplete Hermes run must not advance the persisted session mapping",
  )
  assert(
    !queryOne("SELECT id FROM events WHERE type = 'companion_reply' AND json_valid(payload) AND json_extract(payload, '$.in_reply_to') = ?", [partialEvent.id]),
    "an incomplete Hermes response must not be persisted as a reply Event",
  )
  const partialRetry = await handleConversationEvent(partialEvent, {
    resumeDuplicate: true,
    ai: { backgroundAnalysis: false },
  })
  const partialCall = calls.find((call) => call.userText === `${contractTag}-partial`)
  const retriedPartialCall = [...calls].reverse().find((call) => call.userText === `${contractTag}-partial`)
  assert(partialCall && retriedPartialCall && partialCall !== retriedPartialCall, "partial fixture should reach Hermes again on retry")
  assert(partialCall.idempotencyKey !== retriedPartialCall.idempotencyKey, "partial retry must bypass Hermes' cached incomplete response")
  assert(partialRetry.companionReply === "hermes-partial-retry-succeeded", "an incomplete Hermes run should remain retryable")

  const deepseekEvent = createWorkspaceEvent(
    { text: `${contractTag}-deepseek-turn` },
    { requestId: `${contractTag}-deepseek-turn`, conversationId: conversationA },
  )
  const deepseekTurn = handleConversationEvent(deepseekEvent, {
    ai: {
      callCompanion: async () => `${contractTag}-deepseek-reply`,
      backgroundAnalysis: false,
    },
  })

  const resumedHermesEvent = createWorkspaceEvent(
    { text: `${contractTag}-hermes-after-fallback` },
    { requestId: `${contractTag}-hermes-after-fallback`, conversationId: conversationA },
  )
  const [fallback, resumedHermes] = await Promise.all([
    deepseekTurn,
    handleConversationEvent(resumedHermesEvent, { ai: { backgroundAnalysis: false } }),
  ])
  assert(fallback.companionReply === `${contractTag}-deepseek-reply`, "DeepSeek fallback turn should still use Persona's Conversation Job")
  const resumedHermesCall = calls.find((call) => call.userText === `${contractTag}-hermes-after-fallback`)
  assert(resumedHermesCall, "Hermes should receive a turn after switching back from DeepSeek")
  const resumedSession = sessionAt(calls.indexOf(resumedHermesCall))
  assert(resumedSession !== sessionA, "a session with missing turns must be rebuilt")
  assertRequest(calls.indexOf(resumedHermesCall), {
    sessionId: resumedSession,
    eventId: resumedHermesEvent.id!,
    userText: `${contractTag}-hermes-after-fallback`,
  })
  assert(
    stringField(resumedHermesCall.messages[0]?.content).includes(`${contractTag}-deepseek-turn`) &&
    stringField(resumedHermesCall.messages[0]?.content).includes(`${contractTag}-deepseek-reply`),
    "returning to Hermes should seed the new session with Persona Events created during fallback",
  )
  assert(
    !stringField(resumedHermesCall.messages[0]?.content).includes(`${contractTag}-legacy-history`),
    "returning to Hermes should exclude unscoped Workspace history",
  )
  assert(
    getHermesConversationSession(`workspace:${conversationA}`)?.last_event_id === resumedHermes.event.id,
    "the rebuilt Hermes session should advance from the new Persona Event",
  )

  const scopedA = getEventsForConversation(`workspace:${conversationA}`)
  assert(scopedA.some((event) => event.id === firstA.event.id), "conversation A history should include its first input Event")
  assert(!scopedA.some((event) => event.id === firstB.event.id), "conversation A history must exclude conversation B Events")
  const historyA = getConversationHistory({ source: "web", conversationId: `workspace:${conversationA}`, limit: 100 })
  const historyB = getConversationHistory({ source: "web", conversationId: `workspace:${conversationB}`, limit: 100 })
  assert(historyA.items.some((item) => item.sourceEventId === firstA.event.id), "Workspace history API should return conversation A")
  assert(historyA.items.some((item) => item.sourceEventId === legacyEvent.id), "legacy Workspace history should remain visible in its migrated conversation")
  assert(!historyA.items.some((item) => item.sourceEventId === legacyMobile.id), "Workspace history must exclude Android records without a device ID")
  assert(!historyA.items.some((item) => item.sourceEventId === laterUnscoped.id), "ownership must stop at the last Event when history was claimed")
  assert(getConversationHistory({ conversationId: `workspace:${conversationA}` }).items.some((item) => item.sourceEventId === legacyEvent.id),
    "a scoped history read with no source filter must retain the same legacy mapping")
  assert(!historyA.items.some((item) => item.sourceEventId === firstB.event.id), "Workspace history API must exclude conversation B")
  assert(historyB.items.some((item) => item.sourceEventId === firstB.event.id), "Workspace history API should return conversation B")
  assert(!historyB.items.some((item) => item.sourceEventId === firstA.event.id), "Workspace history API must exclude conversation A")
  assert(!historyB.items.some((item) => item.sourceEventId === legacyEvent.id), "legacy Workspace history must not leak into other conversations")
  const sessionCount = queryOne<{ count: number }>(
    `SELECT COUNT(*) AS count FROM hermes_conversation_sessions WHERE conversation_id IN (${workspaceConversationIds.map(() => "?").join(", ")})`,
    workspaceConversationIds.map((conversationId) => `workspace:${conversationId}`),
  )?.count
  assert(sessionCount === 4, "only successful Workspace sessions from this contract should be persisted")

  await verifyTelegramHermesContract()
  await verifyMobileHermesContract()
  const shortHistory = createWorkspaceEvent({ text: "short history" }, { conversationId: conversationA })
  let importPrompt = ""
  await handleConversationEvent(shortHistory, {
    ai: {
      historyLimit: 1,
      backgroundAnalysis: false,
      callCompanion: async (system) => {
        importPrompt = system
        return "ok"
      },
    },
  })
  assert(importPrompt.includes(resumedHermes.companionReply!) && !importPrompt.includes(contractTag),
    "historyLimit counts individual messages, including replies")

  assert(concurrentDResults.every((result) => result.job?.status === "succeeded"), "queued same-session turns should both succeed")
  const scope = "personal:main"
  const sendPersonal = (text: string, historyLimit = 10) => handleConversationEvent(
    createWorkspaceEvent({ text }, { chatScope: scope }), { ai: { historyLimit, backgroundAnalysis: false } })
  const seed = await sendPersonal("version-seed")
  const old = "persona-" + "a".repeat(32)
  run("UPDATE hermes_conversation_sessions SET hermes_session_id=? WHERE conversation_id=?", [old, scope])
  const next = calls.length
  await sendPersonal("version-upgrade")
  assert(sessionAt(next) !== old && String(calls[next].messages[0].content).includes(seed.companionReply!),
    "old persisted sessions must rebuild from scoped history")
  await sendPersonal("zero-limit", 0)
  assert(sessionAt(next + 1) !== sessionAt(next) && !String(calls[next + 1].messages[0].content).includes("version-upgrade"),
    "zero history must start a new transcript")
  await verifyProviderBoundary()
  console.log("Hermes conversation contract ok")
} finally {
  if (fakeHermes.listening) await close(fakeHermes)
}

async function verifyProviderBoundary(): Promise<void> {
  const { callAnalysis, callCompanion, callDailySummary } = await import("../infra/llm/deepseek.js")
  const { rejects } = await import("node:assert/strict")
  const endpoint = process.env.HERMES_API_ENDPOINT!
  const start = calls.length
  await callAnalysis("analysis fixture", "fixture-analysis")
  await callDailySummary("summary fixture", { date: "2026-12-17", eventCount: 1, context: "fixture" })
  const serverCalls = calls.slice(start)
  assert(serverCalls.length === 2 && serverCalls.every(request =>
    request.authorization === `Bearer ${process.env.HERMES_API_KEY}` && request.model === "contract-model"
    && !request.sessionId && !request.idempotencyKey), "analysis and summary must not join a chat transcript")

  await callCompanion("fixture", "custom", { endpoint, model: "separate", sessionId: "private", idempotencyKey: "private" })
  await callAnalysis("analysis fixture", "fixture-analysis", undefined, { endpoint, apiKey: "analysis-only", model: "separate" })
  const [chat, analysis] = calls.slice(start + 2)
  assert(!chat.authorization && !chat.sessionId && !chat.idempotencyKey && chat.model === "separate",
    "a custom endpoint must not receive Hermes credentials or conversation headers")
  assert(analysis.authorization === "Bearer analysis-only" && analysis.model === "separate",
    "an independent analysis provider must use its own credentials")
  await rejects(callCompanion("fixture", "fixture-truncated"), /did not complete/)
  await rejects(callCompanion("fixture", "fixture-header-only"), /did not complete/)
  await rejects(callCompanion("fixture", "fixture-blank"), /empty response/)
}

async function verifyTelegramHermesContract(): Promise<void> {
  const { buildTelegramEvent } = await import("../interface/telegram/events.js")
  const { handleConversationEvent } = await import("./conversation.js")
  const { ConversationExecutionError } = await import("./conversation-jobs.js")
  const { getHermesConversationSession } = await import("../domain/conversation-job/hermes-session-store.js")
  const { queryOne } = await import("../infra/db/pool.js")
  const { getConversationHistory } = await import("./conversations.js")

  const chatId = -Number(String(Date.now()).slice(-9))
  const conversationId = `telegram:${chatId}`
  const firstText = `${contractTag}-telegram-first`
  const secondText = `${contractTag}-telegram-second`
  const retryText = `${contractTag}-telegram-retry`
  failuresToInject.add(retryText)

  const makeEvent = (text: string, messageId: number) => buildTelegramEvent({
    chatId,
    userId: 20261008,
    text,
    messageId,
  }).event

  const firstEvent = makeEvent(firstText, 71001)
  const firstCallIndex = calls.length
  const first = await handleConversationEvent(firstEvent, { ai: { backgroundAnalysis: false } })
  const sessionId = sessionAt(firstCallIndex)
  assert(first.event.source === "telegram", "Telegram input must remain a Persona Telegram Event")
  assert(first.replyEvent?.type === "companion_reply", "Telegram turn must persist a Persona reply Event")
  assertRequest(firstCallIndex, { sessionId, eventId: first.event.id, userText: firstText })

  const secondEvent = makeEvent(secondText, 71002)
  const secondCallIndex = calls.length
  const second = await handleConversationEvent(secondEvent, { ai: { backgroundAnalysis: false } })
  assertRequest(secondCallIndex, { sessionId, eventId: second.event.id, userText: secondText })
  assert(
    !calls[secondCallIndex].messages.some((message) => stringField(message.content).includes(firstText)),
    "continued Telegram turns must use the same Hermes transcript without re-sending prior input",
  )

  const duplicateCallCount = calls.length
  const duplicate = await handleConversationEvent(makeEvent(secondText, 71002), { ai: { backgroundAnalysis: false } })
  assert(duplicate.duplicate, "re-delivered Telegram updates must resolve to the original Persona Event")
  assert(calls.length === duplicateCallCount, "duplicate Telegram delivery must not call Hermes again")
  assert(
    getHermesConversationSession(conversationId)?.last_event_id === second.event.id,
    "Telegram Hermes session mapping must retain the latest successful Persona Event",
  )

  const retryEvent = makeEvent(retryText, 71003)
  let retryFailure: { jobId: string } | null = null
  try {
    await handleConversationEvent(retryEvent, { ai: { backgroundAnalysis: false } })
  } catch (err) {
    if (!(err instanceof ConversationExecutionError)) throw err
    retryFailure = err
  }
  assert(retryFailure, "injected Hermes failure must remain a failed Persona Telegram Conversation Job")
  assert(
    getHermesConversationSession(conversationId)?.last_event_id === second.event.id,
    "failed Telegram turns must not advance the successful session mapping",
  )
  assert(
    !queryOne("SELECT id FROM events WHERE type = 'companion_reply' AND json_valid(payload) AND json_extract(payload, '$.in_reply_to') = ?", [retryEvent.id]),
    "failed Telegram turns must not create a reply Event before retry succeeds",
  )

  const failedCall = [...calls].reverse().find((call) => call.userText === retryText)
  const retryCallIndex = calls.length
  const retried = await handleConversationEvent(retryEvent, {
    resumeDuplicate: true,
    ai: { backgroundAnalysis: false },
  })
  const retriedCall = calls[retryCallIndex]
  assert(retried.companionReply === "hermes-retry-succeeded", "failed Telegram turns must recover through the Persona retry path")
  assert(failedCall && retriedCall, "both failed and retried Telegram turns must reach Hermes")
  assert(failedCall.sessionId === sessionId && retriedCall.sessionId === sessionId, "Telegram retry must keep the chat's Hermes session")
  assert(failedCall.idempotencyKey?.endsWith("-attempt-1"), "first Telegram attempt must use attempt 1")
  assert(retriedCall.idempotencyKey?.endsWith("-attempt-2"), "Telegram retry must use a fresh idempotency attempt")
  assert(retried.replyEvent?.id, "successful Telegram retry must append its Persona reply Event")

  const inputRows = queryOne<{ count: number }>("SELECT COUNT(*) AS count FROM events WHERE id = ?", [retryEvent.id])
  const replyRows = queryOne<{ count: number }>(
    "SELECT COUNT(*) AS count FROM events WHERE type = 'companion_reply' AND json_valid(payload) AND json_extract(payload, '$.in_reply_to') = ?",
    [retryEvent.id],
  )
  assert(inputRows?.count === 1 && replyRows?.count === 1, "Telegram retry must leave exactly one input and one reply Event")
  assert(
    getHermesConversationSession(conversationId)?.last_event_id === retryEvent.id,
    "successful Telegram retry must advance the Persona-to-Hermes session mapping",
  )
  const telegramHistory = getConversationHistory({ source: "telegram", conversationId })
  assert(telegramHistory.items.length === 3 && telegramHistory.items.some((item) => item.sourceEventId === retryEvent.id),
    "Telegram history must be scoped using the Telegram chat ID")
}

async function verifyMobileHermesContract(): Promise<void> {
  const { createWorkspaceEvent } = await import("../domain/event/types.js")
  const { handleConversationEvent } = await import("./conversation.js")
  const { executeAnalysisJobForStoredEvent } = await import("./analysis-jobs.js")
  const { drainBackgroundTasks } = await import("./background-tasks.js")
  const { getConversationHistory } = await import("./conversations.js")
  const deviceA = randomUUID()
  const deviceB = randomUUID()
  const send = (mobileDeviceId: string, suffix: string) => handleConversationEvent(
    createWorkspaceEvent({ text: `${contractTag}-${suffix}`, page: "android" }, { mobileDeviceId, conversationId: conversationA }),
    { ai: { backgroundAnalysis: false } },
  )
  const start = calls.length
  const first = await send(deviceA, "phone-a-first")
  await send(deviceB, "phone-b")
  const second = await send(deviceA, "phone-a-second")
  assert(sessionAt(start) === sessionAt(start + 2) && sessionAt(start) !== sessionAt(start + 1),
    "Hermes sessions must follow authenticated mobile device IDs")
  assert(!calls.slice(start).some((request) => stringField(request.messages[0]?.content).includes(contractTag)),
    "mobile prompts must not include another device or Workspace conversation")
  const mobileHistory = getConversationHistory({ conversationId: `mobile:${deviceA}` })
  assert(mobileHistory.items.length === 2 && mobileHistory.items.some((item) => item.sourceEventId === first.event.id),
    "scoped mobile history must contain just the device's turns")

  let replayContext = ""
  executeAnalysisJobForStoredEvent(second.event, {
    callAnalysis: async (_system, _user, history) => {
      replayContext = history ?? ""
      return {
        research: { core_points: [], hidden_assumptions: [], open_questions: [] },
        critic: { confidence: 0, counter_examples: [], evidence_gaps: [] },
        memory_patch: { profile_updates: [], topic_updates: [], timeline_events: [] },
      }
    },
  })
  await drainBackgroundTasks()
  assert(replayContext.includes("phone-a-first") && !/phone-b|phone-a-second|telegram-/.test(replayContext),
    "replayed analysis must respect the input's scope and turn boundary")

  let unscopedPrompt = ""
  const legacy = await handleConversationEvent(createWorkspaceEvent({ text: "older client" }), {
    ai: {
      backgroundAnalysis: false,
      callCompanion: async (system) => {
        unscopedPrompt = system
        return "ok"
      },
    },
  })
  assert(legacy.companionReply === "ok" && !unscopedPrompt.includes(contractTag),
    "requests from older clients must not fall back to global conversation history")
}

function sessionAt(index: number): string {
  const id = calls[index]?.sessionId
  assert(id && /^persona-v2-[0-9a-f]{32}$/.test(id), "session IDs must be opaque and safe as file names")
  return id
}

async function recordRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = JSON.parse(await readBody(req)) as {
    model?: string
    messages?: Array<{ role?: string; content?: unknown }>
  }
  const userText = [...(body.messages ?? [])].reverse().find((message) => message.role === "user")
  const request: FakeRequest = {
    authorization: headerValue(req.headers.authorization),
    idempotencyKey: headerValue(req.headers["idempotency-key"]),
    sessionId: headerValue(req.headers["x-hermes-session-id"]),
    model: body.model,
    messages: body.messages ?? [],
    userText: stringField(userText?.content),
  }
  calls.push(request)
  const sessionId = request.sessionId ?? "missing-session-id"
  const active = (activeBySession.get(sessionId) ?? 0) + 1
  activeBySession.set(sessionId, active)
  maxActiveBySession.set(sessionId, Math.max(maxActiveBySession.get(sessionId) ?? 0, active))

  try {
    await delay(25)
    const idempotencyKey = request.idempotencyKey
    const cachedPartial = idempotencyKey ? cachedPartialResponses.get(idempotencyKey) : undefined
    if (cachedPartial) {
      res.writeHead(200, cachedPartial.headers)
      res.end(cachedPartial.body)
      return
    }
    if (failuresToInject.delete(request.userText)) {
      res.writeHead(503, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: { message: "injected Hermes outage" } }))
      return
    }
    if (partialResponsesToInject.delete(request.userText)) {
      const headers = {
        "Content-Type": "application/json",
        "X-Hermes-Completed": "false",
        "X-Hermes-Partial": "true",
      }
      const body = JSON.stringify({
        choices: [{ message: { role: "assistant", content: "incomplete Hermes text" }, finish_reason: "error" }],
        hermes: { completed: false, partial: true, failed: true },
      })
      if (idempotencyKey) cachedPartialResponses.set(idempotencyKey, { headers, body })
      res.writeHead(200, headers)
      res.end(body)
      return
    }
    if (request.userText.endsWith("-partial")) {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "hermes-partial-retry-succeeded" } }] }))
      return
    }
    if (request.userText === "fixture-header-only") res.setHeader("X-Hermes-Partial", "true")
    if (request.userText === "fixture-truncated") {
      res.end(JSON.stringify({ choices: [{ message: { content: "partial" }, finish_reason: "length" }] }))
      return
    }
    const content = fixtureContent(request) ?? (request.userText.endsWith("-retry") ? "hermes-retry-succeeded" : `hermes-reply-${calls.length}`)
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content } }] }))
  } finally {
    activeBySession.set(sessionId, Math.max(0, (activeBySession.get(sessionId) ?? 1) - 1))
  }
}

function fixtureContent(request: FakeRequest): string | undefined {
  if (request.userText === "fixture-blank") return "   "
  if (request.userText === "fixture-analysis") return JSON.stringify({
    research: { core_points: [], hidden_assumptions: [], open_questions: [] },
    critic: { confidence: 0.9, counter_examples: [], evidence_gaps: [] },
    memory_patch: { profile_updates: [], topic_updates: [], timeline_events: [] },
  })
  if (request.messages[0]?.content === "summary fixture") {
    return JSON.stringify({ summary: "summary", highlights: [], topic_distribution: {} })
  }
}

function assertRequest(
  index: number,
  expected: { sessionId: string; eventId: string; userText: string },
): void {
  const request = calls[index]
  assert(request, `Hermes request ${index + 1} is missing`)
  assert(request.sessionId === expected.sessionId, `Hermes request ${index + 1} session ID mismatch`)
  assert(request.idempotencyKey === `persona-event-${expected.eventId}-attempt-1`, `Hermes request ${index + 1} idempotency key mismatch`)
  assert(request.authorization === `Bearer ${process.env.HERMES_API_KEY}`, `Hermes request ${index + 1} bearer key mismatch`)
  assert(request.model === "contract-model", `Hermes request ${index + 1} model mismatch`)
  assert(request.userText === expected.userText, `Hermes request ${index + 1} user text mismatch`)
}

interface FakeRequest {
  authorization?: string
  idempotencyKey?: string
  sessionId?: string
  model?: string
  messages: Array<{ role?: string; content?: unknown }>
  userText: string
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

function listen(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject)
      resolve()
    })
  })
}

function close(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => err ? reject(err) : resolve())
  })
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
