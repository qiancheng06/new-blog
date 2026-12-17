import { createServer, type IncomingMessage, type ServerResponse } from "http"
import { randomUUID } from "crypto"

const contractTag = `codex-hermes-session-${Date.now()}`
const conversationA = randomUUID()
const conversationB = randomUUID()
const conversationC = randomUUID()
const conversationD = randomUUID()
const workspaceConversationIds = [conversationA, conversationB, conversationC, conversationD]
const calls: FakeRequest[] = []
const sourceEventIds: string[] = []
const activeBySession = new Map<string, number>()
const maxActiveBySession = new Map<string, number>()
const failuresToInject = new Set<string>([`${contractTag}-retry`])
const partialResponsesToInject = new Set<string>([`${contractTag}-partial`])
const cachedPartialResponses = new Map<string, { headers: Record<string, string>; body: string }>()
let cleanupContract: (() => void) | undefined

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
  const { getConversationHistory } = await import("./conversations.js")
  const { buildTelegramEvent } = await import("../interface/telegram/events.js")

  initializeDb()
  cleanupContract = () => {
    run("DELETE FROM workspace_history_migrations WHERE migration_key = 'legacy_workspace_history'")
    run(
      `DELETE FROM hermes_conversation_sessions WHERE conversation_id IN (${workspaceConversationIds.map(() => "?").join(", ")})`,
      workspaceConversationIds.map((conversationId) => `workspace:${conversationId}`),
    )
    for (const sourceEventId of sourceEventIds) {
      run("DELETE FROM events WHERE type = 'companion_reply' AND json_extract(payload, '$.in_reply_to') = ?", [sourceEventId])
      run("DELETE FROM events WHERE type = 'conversation_retry_requested' AND json_extract(payload, '$.source_event_id') = ?", [sourceEventId])
      run("DELETE FROM events WHERE id = ?", [sourceEventId])
    }
  }

  const legacyEvent = insertEvent(createWorkspaceEvent({ text: `${contractTag}-legacy-history` }))
  sourceEventIds.push(legacyEvent.id)
  ensureConversationJobForEvent(legacyEvent.id)
  const sessionA = `persona-workspace:${conversationA}`
  const sessionB = `persona-workspace:${conversationB}`
  const sessionC = `persona-workspace:${conversationC}`

  const firstAEvent = createWorkspaceEvent(
    { text: `${contractTag}-first-a` },
    { requestId: `${contractTag}-first-a`, conversationId: conversationA },
  )
  sourceEventIds.push(firstAEvent.id!)
  const firstA = await handleConversationEvent(firstAEvent, { ai: { backgroundAnalysis: false } })
  assert(firstA.companionReply === "hermes-reply-1", "Hermes reply should flow through Persona's Conversation Job")
  assertRequest(0, { sessionId: sessionA, eventId: firstA.event.id, userText: `${contractTag}-first-a` })
  assert(
    stringField(calls[0].messages[0]?.content).includes(`${contractTag}-legacy-history`),
    "first Workspace turn should seed Hermes with legacy Workspace history",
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
  sourceEventIds.push(secondAEvent.id!)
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
  sourceEventIds.push(firstBEvent.id!)
  const firstB = await handleConversationEvent(firstBEvent, { ai: { backgroundAnalysis: false } })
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
  sourceEventIds.push(...concurrentDEvents.map((event) => event.id!))
  const concurrentDResults = await Promise.all(concurrentDEvents.map((event) =>
    handleConversationEvent(event, { ai: { backgroundAnalysis: false } }),
  ))
  assert(maxActiveBySession.get(`persona-workspace:${conversationD}`) === 1, "same-session Hermes calls must execute sequentially")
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
  sourceEventIds.push(retryEvent.id!)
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
  assert(failedCall.sessionId === sessionC && retriedCall.sessionId === sessionC, "retry must keep the same Hermes session")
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
  sourceEventIds.push(partialEvent.id!)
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
    !queryOne("SELECT id FROM events WHERE type = 'companion_reply' AND json_extract(payload, '$.in_reply_to') = ?", [partialEvent.id]),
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
  sourceEventIds.push(deepseekEvent.id!)
  const deepseekTurn = await handleConversationEvent(deepseekEvent, {
    ai: {
      callCompanion: async () => `${contractTag}-deepseek-reply`,
      backgroundAnalysis: false,
    },
  })
  assert(deepseekTurn.companionReply === `${contractTag}-deepseek-reply`, "DeepSeek fallback turn should still use Persona's Conversation Job")

  const resumedHermesEvent = createWorkspaceEvent(
    { text: `${contractTag}-hermes-after-fallback` },
    { requestId: `${contractTag}-hermes-after-fallback`, conversationId: conversationA },
  )
  sourceEventIds.push(resumedHermesEvent.id!)
  const resumedHermes = await handleConversationEvent(resumedHermesEvent, { ai: { backgroundAnalysis: false } })
  const resumedHermesCall = calls.find((call) => call.userText === `${contractTag}-hermes-after-fallback`)
  assert(resumedHermesCall, "Hermes should receive a turn after switching back from DeepSeek")
  assertRequest(calls.indexOf(resumedHermesCall), {
    sessionId: `persona-workspace:${conversationA}-resume-${resumedHermesEvent.id}`,
    eventId: resumedHermesEvent.id!,
    userText: `${contractTag}-hermes-after-fallback`,
  })
  assert(
    stringField(resumedHermesCall.messages[0]?.content).includes(`${contractTag}-deepseek-turn`),
    "returning to Hermes should seed the new session with Persona Events created during fallback",
  )
  assert(
    stringField(resumedHermesCall.messages[0]?.content).includes(`${contractTag}-legacy-history`),
    "returning to Hermes should keep the one-time migrated Workspace history in scope",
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

  assert(concurrentDResults.every((result) => result.job?.status === "succeeded"), "queued same-session turns should both succeed")
  void retrySuccess
  console.log("Hermes conversation contract ok")
} finally {
  if (fakeHermes.listening) await close(fakeHermes)
  cleanupContract?.()
}

async function verifyTelegramHermesContract(): Promise<void> {
  const { buildTelegramEvent } = await import("../interface/telegram/events.js")
  const { handleConversationEvent } = await import("./conversation.js")
  const { ConversationExecutionError } = await import("./conversation-jobs.js")
  const { getHermesConversationSession } = await import("../domain/conversation-job/hermes-session-store.js")
  const { queryOne, run } = await import("../infra/db/pool.js")

  const chatId = -Number(String(Date.now()).slice(-9))
  const conversationId = `telegram:${chatId}`
  const sessionId = `persona-${conversationId}`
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
  sourceEventIds.push(firstEvent.id!)
  const firstCallIndex = calls.length
  const first = await handleConversationEvent(firstEvent, { ai: { backgroundAnalysis: false } })
  assert(first.event.source === "telegram", "Telegram input must remain a Persona Telegram Event")
  assert(first.replyEvent?.type === "companion_reply", "Telegram turn must persist a Persona reply Event")
  assertRequest(firstCallIndex, { sessionId, eventId: first.event.id, userText: firstText })

  const secondEvent = makeEvent(secondText, 71002)
  sourceEventIds.push(secondEvent.id!)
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
  sourceEventIds.push(retryEvent.id!)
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
    !queryOne("SELECT id FROM events WHERE type = 'companion_reply' AND json_extract(payload, '$.in_reply_to') = ?", [retryEvent.id]),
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
    "SELECT COUNT(*) AS count FROM events WHERE type = 'companion_reply' AND json_extract(payload, '$.in_reply_to') = ?",
    [retryEvent.id],
  )
  assert(inputRows?.count === 1 && replyRows?.count === 1, "Telegram retry must leave exactly one input and one reply Event")
  assert(
    getHermesConversationSession(conversationId)?.last_event_id === retryEvent.id,
    "successful Telegram retry must advance the Persona-to-Hermes session mapping",
  )
  run("DELETE FROM hermes_conversation_sessions WHERE conversation_id = ?", [conversationId])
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
    const content = request.userText.endsWith("-retry") ? "hermes-retry-succeeded" : `hermes-reply-${calls.length}`
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content } }] }))
  } finally {
    activeBySession.set(sessionId, Math.max(0, (activeBySession.get(sessionId) ?? 1) - 1))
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
