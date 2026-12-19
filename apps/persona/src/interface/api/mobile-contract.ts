import assert from "node:assert/strict"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { mock } from "node:test"
import { verifyClientReleases } from "./client-releases-contract.js"
import type { TodoRow } from "../../domain/todo/store.js"
import type { ChatAction } from "../../application/chat-actions.js"
import type { syncChat } from "../../application/chat-sync.js"
import type { listChatConversations } from "../../application/chat-conversations.js"

const dataDir = process.env.PERSONA_DATA_DIR
assert(dataDir && !existsSync(join(dataDir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock",
  "Run npm.cmd run contract:mobile to create an isolated test database")
process.env.PERSONA_RELEASES_DIR = join(dataDir, "custom-releases")
const { initializeDb, queryOne, run } = await import("../../infra/db/pool.js")
const { startApiServer, stopApiServer } = await import("./server.js")
const { config } = await import("../../infra/config/index.js")
const { createProject } = await import("../../application/projects.js")

// Existing calendars can predate the reminder column. Initializing twice must preserve their data.
initializeDb()
run("ALTER TABLE chat_actions DROP COLUMN device_id")
run("ALTER TABLE chat_actions DROP COLUMN origin")
run(`INSERT INTO events (id, source, type, payload, timestamp) VALUES
  ('old-input', 'web', 'message', '{}', datetime('now')),
  ('old-reply', 'system', 'companion_reply', '{}', datetime('now'))`)
run(`INSERT INTO chat_actions (id, source_event_id, reply_event_id, kind, draft_json, expires_at)
  VALUES ('old-action', 'old-input', 'old-reply', 'todo', '{}', '2099-01-01T00:00:00Z')`)
run("ALTER TABLE calendar_events DROP COLUMN reminder")
run(`INSERT INTO calendar_events (id, title, tag_id, all_day, start_date, end_date)
     VALUES ('older', 'existing row', 'focus', 1, '2027-01-01', '2027-01-02')`)
initializeDb()
initializeDb()
assert.deepEqual(queryOne("SELECT origin, device_id, status FROM chat_actions WHERE id = 'old-action'"),
  { origin: "web", device_id: null, status: "pending" })
assert.deepEqual(queryOne("SELECT title, reminder FROM calendar_events WHERE id = 'older'"),
  { title: "existing row", reminder: '{"kind":"none"}' })

const server = startApiServer({ port: 0, hostname: "127.0.0.1" })
await once(server, "listening")
const address = server.address()
assert(address && typeof address === "object")
const api = "http://127.0.0.1:" + address.port + "/api/mobile"
type Tokens = { deviceId: string; accessToken: string; refreshToken: string }
type Device = { id: string; name: string; revokedAt: string | null }
type Options = { method?: string; body?: unknown; token?: string; expected?: number; origin?: string }

async function request<T = unknown>(path: string, options: Options = {}): Promise<T> {
  const response = await fetch(path.startsWith("/api/") ? new URL(path, api) : api + path, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(options.token ? { Authorization: "Bearer " + options.token } : {}),
      ...(options.origin ? { Origin: options.origin } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  assert.equal(response.status, options.expected ?? 200, "Unexpected HTTP status for " + path)
  if (!path.startsWith("/api/") || path.startsWith("/api/chat") || options.token) {
    assert.equal(response.headers.get("cache-control"), "no-store")
  }
  return await response.json() as T
}

const pairingCode = () => request<{ code: string }>("/pairing-code", { method: "POST", expected: 201 })
const pair = (code: string, expected = 201) => request<Tokens>("/v1/pair", {
  body: { code, name: "contract device", appVersion: "test" }, expected,
})
const refresh = (refreshToken: string, expected = 200) => request<Tokens>("/v1/token/refresh", {
  body: { refreshToken }, expected,
})

try {
  await request("/pairing-code", { method: "POST", origin: "https://untrusted.example", expected: 403 })
  await request("/v1/calendar", { expected: 401 })
  const expired = await pairingCode()
  const past = new Date(Date.now() - 1000).toISOString()
  run("UPDATE mobile_pairing_codes SET expires_at = ?", [past])
  await pair(expired.code, 401)
  const { code } = await pairingCode()
  const session = await pair(code)
  await pair(code, 401)
  const token = session.accessToken
  await verifyClientReleases(address.port, token)
  await request("/devices", { token, expected: 403 })
  const { devices } = await request<{ devices: Device[] }>("/devices")
  assert.equal(devices.length, 1)
  assert.equal(devices[0].id, session.deviceId)
  assert.doesNotMatch(JSON.stringify(devices), /token|hash/i)
  const devicePath = "/devices/" + session.deviceId
  const renamed = await request<{ device: Device }>(devicePath, { method: "PATCH", body: { name: "renamed" } })
  assert.equal(renamed.device.name, "renamed")

  const calendar = await request<{ tags: { id: string }[] }>("/v1/calendar", { token })
  const tagId = calendar.tags[0].id
  const values = {
    title: "reminder contract", tagId,
    schedule: {
      kind: "timed", startsAt: "2027-01-02T09:00:00+08:00",
      endsAt: "2027-01-02T10:00:00+08:00", timeZone: "Asia/Shanghai",
    },
    reminder: { kind: "before", minutes: 15 },
  }
  type EventResponse = { event: { id: string; version: number; reminder: { kind: string; minutes?: number } } }
  const { event } = await request<EventResponse>("/v1/calendar/events", { token, body: values, expected: 201 })
  assert.deepEqual(event.reminder, values.reminder)
  const eventPath = "/v1/calendar/events/" + event.id
  const updated = await request<EventResponse>(eventPath, {
    token, method: "PATCH", body: { version: event.version, title: "updated" },
  })
  assert.deepEqual(updated.event.reminder, values.reminder)
  await request(eventPath, { token, method: "PATCH", body: { version: event.version, title: "stale" }, expected: 409 })
  await request(eventPath, { token, method: "DELETE", body: { version: updated.event.version } })
  await request("/v1/calendar/events", {
    token, body: { ...values, reminder: { kind: "allDayAt", time: "08:15" } }, expected: 400,
  })
  const allDayReminder = { kind: "allDayAt", time: "08:15" }
  const allDay = await request<EventResponse>("/v1/calendar/events", {
    token, expected: 201,
    body: { ...values, schedule: { kind: "allDay", startDate: "2027-01-03", endDate: "2027-01-04" }, reminder: allDayReminder },
  })
  assert.deepEqual(allDay.event.reminder, allDayReminder)

  assert.deepEqual(await request("/v1/chat/sync", { token }), {
    turns: [], latestSyncSeq: 0, hasMoreBefore: false, nextBeforeCursor: null,
  })
  const chat = { text: "mobile chat", requestId: "mobile-chat-1", conversationId: "telegram:1" }
  const chatScope = (eventId: string) => queryOne<{ scope: string }>(
    "SELECT json_extract(metadata, '$.conversation_id') AS scope FROM events WHERE id = ?", [eventId],
  )?.scope
  const first = await request<{ eventId: string; reply: string }>("/v1/chat", { token, body: chat })
  assert(first.reply)
  assert.equal(chatScope(first.eventId), `mobile:${session.deviceId}`)
  const initial = await request<ReturnType<typeof syncChat>>("/v1/chat/sync?limit=100", { token })
  assert.deepEqual(initial.turns.map(t => t.sourceEventId), [first.eventId])
  assert.equal(initial.turns[0].conversationId, "personal:main")
  assert.equal(initial.nextBeforeCursor, null)
  assert.equal(initial.latestSyncSeq, initial.turns[0].syncSeq)
  const replay = await request<{ eventId: string }>("/v1/chat", { token, body: chat })
  assert.equal(first.eventId, replay.eventId)
  const peer = await pair((await pairingCode()).code)
  await verifyMobileActions(session, peer)
  await verifyMobileTodos(token)
  await verifyMobileSync(session, peer)
  await verifyMobileConversations(session, peer)
  await request("/v1/captures", { token, body: { type: "note", text: "mobile note" }, expected: 201 })
  const bootstrap = await request<{ deviceId: string; captures: { items: { text: string }[] } }>("/v1/bootstrap", { token })
  assert.equal(bootstrap.deviceId, session.deviceId)
  assert.equal(bootstrap.captures.items[0].text, "mobile note")

  run("UPDATE mobile_access_tokens SET expires_at = ?", [past])
  await verifyConversationAuthentication(token)
  await request("/v1/calendar", { token, expected: 401 })
  const refreshed = await refresh(session.refreshToken)
  await refresh(session.refreshToken, 401)
  const rotated = await refresh(refreshed.refreshToken)
  await request("/v1/calendar", { token: refreshed.accessToken, expected: 401 })
  await request("/v1/session/revoke", { method: "POST", token: rotated.accessToken })
  await verifyConversationAuthentication(rotated.accessToken)
  await request("/v1/chat/sync", { token: rotated.accessToken, expected: 401 })
  await request("/v1/chat/actions/unknown/dismiss", { token: rotated.accessToken, body: {}, expected: 401 })
  await request("/v1/releases/latest", { token: rotated.accessToken, expected: 401 })
  await request("/v1/calendar", { token: rotated.accessToken, expected: 401 })
  await refresh(rotated.refreshToken, 401)
  await request(devicePath, { method: "DELETE", expected: 404 })
  const second = await pair((await pairingCode()).code)
  const other = await request<{ eventId: string }>("/v1/chat", { token: second.accessToken, body: chat })
  assert.notEqual(other.eventId, first.eventId)
  assert.equal(chatScope(other.eventId), `mobile:${second.deviceId}`)
  run("UPDATE mobile_refresh_tokens SET expires_at = ? WHERE device_id = ?", [past, second.deviceId])
  await refresh(second.refreshToken, 401)
  await request("/devices/" + second.deviceId, { method: "DELETE" })
  await request("/v1/bootstrap", { token: second.accessToken, expected: 401 })
  console.log("mobile api contract ok")
} finally {
  await stopApiServer(server)
}

type Chat = { reply: string; eventId: string; replyEventId: string; conversationJobId: string; duplicate: boolean; actions: ChatAction[] }
type Confirmation = { eventId: string; kind: string; targetId: string; duplicate: boolean }

async function verifyConversationAuthentication(token?: string) {
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
    const path = "/v1/chat/conversations" + (method === "GET" ? "?limit=bad" : method === "POST" ? "" : "/personal%3Amain")
    await request(path, { method, token, expected: 401, origin: "https://untrusted.example" })
    await request(path, { method, token, expected: 401 })
  }
}

async function verifyMobileConversations(session: Tokens, peer: Tokens) {
  type Page = ReturnType<typeof syncChat>
  type List = ReturnType<typeof listChatConversations>
  type Created = { conversation: List["items"][number] }
  const token = session.accessToken
  const path = "/v1/chat/conversations"
  const web = "/api/chat/conversations"
  const main = "personal:main"
  const list = (query = "") => request<List>(path + query, { token })
  const sync = (id: string, after = 0, credential?: string) => request<Page>(
    (credential ? "/v1" : "/api") + "/chat/sync?conversationId=" + id + "&afterSeq=" + after, { token: credential })
  await verifyConversationAuthentication()
  await verifyConversationAuthentication("bad")
  await request(web, { token, expected: 403 })
  await request(path, { token, origin: "https://untrusted.example", expected: 403 })
  const baseline = await sync(main, 0, token)
  const initial = await list()
  assert.equal(initial.defaultConversationId, main)
  assert.equal(initial.items.length, 1)
  assert.equal(initial.items[0].title, "主对话")
  assert.equal(initial.items[0].turnCount, baseline.turns.length)
  const { conversation: a } = await request<Created>(path, { method: "POST", token, expected: 201 })
  const id = a.conversationId
  assert.match(id, /^personal:[0-9a-f-]{36}$/)
  assert(a.latestSyncSeq > baseline.latestSyncSeq && Date.parse(a.createdAt))
  assert.deepEqual(a, {
    conversationId: id, title: "新对话", titleSource: "default", isDefault: false, turnCount: 0,
    createdAt: a.createdAt, updatedAt: a.createdAt, archivedAt: null, lastMessagePreview: null,
    lastOrigin: null, latestSyncSeq: a.latestSyncSeq,
  })
  assert.deepEqual((await request<List>(web)).items[0], a)
  const { conversation: b } = await request<Created>(web, { body: { title: "  固定标题  " }, expected: 201 })
  assert.equal(b.titleSource, "manual")
  assert.deepEqual((await list("?q=固定")).items, [b])
  assert.equal((await sync(id)).latestSyncSeq, 0)
  const unknown = "personal:00000000-0000-4000-8000-000000000001"
  const jobs = () => queryOne("SELECT count(*) AS n FROM conversation_jobs").n
  const before = jobs()
  for (const query of ["?limit=0", "?limit=101", "?includeArchived=true", "?limit=1&limit=2", "?q=x&q=y"]) {
    await request(path + query, { token, expected: 400 })
  }
  await request(path, { token, body: { title: "😀".repeat(61) }, expected: 400 })
  await request(path + "/" + id, { token, method: "PATCH", body: { title: " ", archived: true }, expected: 400 })
  for (const method of ["PATCH", "DELETE"]) {
    const body = method === "PATCH" ? { title: "should roll back", archived: true } : undefined
    assert.deepEqual(await request(path + "/personal%3Amain", { token, method, body, expected: 400 }),
      { error: "default_conversation_protected" })
    assert.deepEqual(await request(path + "/" + unknown, { token, method, body, expected: 404 }),
      { error: "conversation_not_found" })
  }
  assert.deepEqual(await request("/v1/chat", { token, body: { conversationId: unknown, text: "missing" }, expected: 404 }),
    { error: "conversation_not_found" })
  assert.deepEqual(await request("/v1/chat/sync?conversationId=" + unknown, { token, expected: 404 }),
    { error: "conversation_not_found" })
  assert.equal(jobs(), before)
  const body = { conversationId: id, text: "  提醒我\r\n  明天交周报  ", requestId: "same-key" }
  const send = (conversationId: string) => request<Chat>("/v1/chat", { token, body: { ...body, conversationId } })
  const first = await send(id)
  const other = await send(b.conversationId)
  assert.notEqual(first.eventId, other.eventId)
  assert.deepEqual(await send(id), { ...first, duplicate: true })
  const summaries = await list("?q=" + encodeURIComponent(body.text.trim()))
  assert.deepEqual(summaries.items.map(c => c.title), ["固定标题", "提醒我 明天交周报"])
  assert.deepEqual(summaries.items[1].lastOrigin, { channel: "mobile", label: "Android" })
  assert.equal(summaries.items[1].lastMessagePreview, first.reply)
  assert(!JSON.stringify(summaries).includes(session.deviceId))
  const phone = await sync(id, 0, token)
  assert.equal(phone.turns.length, 1)
  assert.equal(phone.turns[0].sourceEventId, first.eventId)
  assert.equal(phone.turns[0].conversationId, id)
  for (const credential of [token, peer.accessToken, undefined]) {
    const [action] = (await sync(id, 0, credential)).turns[0].actions
    assert.equal(action.actionId, first.actions[0].actionId)
    assert.equal(action.canConfirm, credential === token)
    assert.equal(action.canDismiss, credential === token)
  }
  const otherPage = await sync(b.conversationId)
  const dismiss = "/v1/chat/actions/" + first.actions[0].actionId + "/dismiss"
  const key = { requestId: "dismiss-in-a" }
  await request(dismiss, { token: peer.accessToken, body: key, expected: 404 })
  await request(dismiss, { token, body: key })
  const delta = await sync(id, phone.latestSyncSeq)
  assert.equal(delta.turns[0].actions[0].status, "dismissed")
  assert.deepEqual(await sync(b.conversationId), otherPage)
  assert.deepEqual(await sync(main, 0, token), baseline)
  const encoded = path + "/" + encodeURIComponent(id)
  const { conversation: renamed } = await request<Created>(encoded,
    { token, method: "PATCH", body: { title: "  手机改名  ", archived: true } })
  assert.equal(renamed.title, "手机改名")
  assert(renamed.archivedAt && renamed.latestSyncSeq > delta.latestSyncSeq)
  assert.deepEqual((await list("?q=手机改名")).items, [])
  assert.deepEqual((await request<List>(web + "?q=手机改名&includeArchived=1")).items, [renamed])
  const archived = { ok: true, conversationId: id, archivedAt: renamed.archivedAt }
  assert.deepEqual(await request(encoded, { token, method: "DELETE" }), archived)
  assert.deepEqual(await request(web + "/" + id, { method: "DELETE" }), archived)
  assert.deepEqual(await request("/v1/chat", { token, body: { text: "blocked", conversationId: id }, expected: 409 }),
    { error: "conversation_archived" })
  assert.equal(jobs(), before + 2)
  initializeDb()
  assert.deepEqual((await list("?includeArchived=1&q=手机改名")).items, [renamed])
  assert.equal((await sync(id, 0, token)).latestSyncSeq, delta.latestSyncSeq)
  const { conversation: restored } = await request<Created>(encoded, { token, method: "PATCH", body: { archived: false } })
  assert.equal(restored.archivedAt, null)
  assert(restored.latestSyncSeq > renamed.latestSyncSeq)
  assert.deepEqual((await request<List>(web + "?limit=1")).items, [restored])
}

async function verifyMobileSync(session: Tokens, peer: Tokens) {
  const token = session.accessToken
  const path = "/v1/chat/sync"
  const web = "/api/chat/sync"
  const key = { requestId: "sync-dismiss" }
  const sync = (afterSeq: number, credential?: string) =>
    request<ReturnType<typeof syncChat>>((credential ? path : web) + "?afterSeq=" + afterSeq, { token: credential })
  for (const bad of [undefined, "bad"]) {
    await request(path + "?limit=invalid", { token: bad, expected: 401 })
    await request("/v1/chat/actions/unknown/dismiss", { token: bad, body: {}, expected: 401 })
  }
  await request(path + "?before=bad&afterSeq=0", { token, expected: 400 })
  await request(path + "?conversationId=mobile:" + session.deviceId, { token, expected: 400 })
  await request(web, { token, expected: 403 })
  await request(web, { origin: "https://untrusted.example", expected: 403 })

  const baseline = (await sync(0, token)).latestSyncSeq
  const body = { text: "提醒我明天交周报", requestId: "shared-chat-key" }
  type Receipt = Chat & { jobId: string; conversationId: string; sourceEventId: string; syncSeq: number }
  const desktop = await request<Receipt>("/api/chat", { body: { ...body, conversationId: "personal:main" } })
  assert.deepEqual(await request("/api/chat", { body }), { ...desktop, duplicate: true })
  const phone = await request<Receipt>("/v1/chat", { token, body: { ...body, deviceId: peer.deviceId } })
  assert.deepEqual(await request("/v1/chat", { token, body }), { ...phone, duplicate: true })
  assert.notEqual(phone.jobId, desktop.jobId)
  const a = await sync(baseline, token)
  const b = await sync(baseline, peer.accessToken)
  const c = await sync(baseline)
  assert.deepEqual(a.turns.map(t => t.jobId), [desktop.jobId, phone.jobId])
  assert.deepEqual(a.turns.map(t => t.origin), [
    { channel: "web", label: "Workspace" }, { channel: "mobile", deviceId: session.deviceId, label: "Android" },
  ])
  for (const [i, receipt] of [desktop, phone].entries()) {
    assert.equal(receipt.conversationId, "personal:main")
    assert.equal(receipt.sourceEventId, receipt.eventId)
    assert.equal(receipt.jobId, receipt.conversationJobId)
    for (const page of [a, b, c]) {
      const turn = page.turns[i]
      assert.equal(turn.sourceEventId, receipt.eventId)
      assert.equal(turn.replyEventId, receipt.replyEventId)
      assert.equal(turn.syncSeq, receipt.syncSeq)
      assert.equal(turn.clientRequestId, body.requestId)
      assert.equal(turn.replyText, receipt.reply)
      assert.equal(turn.userText, body.text)
      assert.equal(turn.conversationId, "personal:main")
      assert.equal(turn.status, "succeeded")
      assert.equal(turn.errorMessage, null)
      assert(turn.updatedAt && turn.createdAt)
      const [card] = turn.actions
      assert.deepEqual(card.draft, receipt.actions[0].draft)
      assert.equal(card.actionId, receipt.actions[0].actionId)
      assert.equal(card.status, "pending")
      assert(card.expiresAt)
      assert.equal(card.canConfirm, page === (i ? a : c))
      assert.equal(card.canDismiss, card.canConfirm)
    }
  }
  const desktopAction = "/api/chat/actions/" + desktop.actions[0].actionId
  const phoneAction = "/v1/chat/actions/" + phone.actions[0].actionId
  const dismiss = phoneAction + "/dismiss"
  const denied = async () => {
    for (const op of ["/confirm", "/dismiss"]) {
      await request(phoneAction + op, { token: peer.accessToken, body: key, expected: 404 })
      await request(phoneAction.replace("/v1", "/api") + op, { body: key, expected: 404 })
      await request(desktopAction.replace("/api", "/v1") + op, { token, body: key, expected: 404 })
    }
  }
  await denied()
  await request(dismiss, { token, body: { ...key, deviceId: session.deviceId }, expected: 400 })
  await request(desktopAction + "/dismiss", { origin: "https://untrusted.example", body: key, expected: 403 })
  const count = () => queryOne("SELECT count(*) n FROM todos").n
  const n = count()
  const events = queryOne("SELECT count(*) n FROM events").n
  run("CREATE TEMP TRIGGER fail_sync BEFORE UPDATE ON chat_turn_sync BEGIN SELECT RAISE(ABORT, 'rollback'); END")
  try {
    await request(dismiss, { token, body: key, expected: 500 })
    await request(desktopAction + "/confirm", { body: key, expected: 500 })
    assert.equal(queryOne("SELECT count(*) n FROM events").n, events)
    assert.deepEqual((await sync(baseline, token)), a)
    assert.equal(count(), n)
  } finally {
    run("DROP TRIGGER fail_sync")
  }
  type Dismiss = { actionId: string; eventId: string; dismissedAt: string; status: string; duplicate: boolean }
  const resolved = await request<Dismiss>(dismiss, { token, body: key })
  assert.deepEqual(resolved, { actionId: phone.actions[0].actionId, eventId: resolved.eventId,
    status: "dismissed", dismissedAt: resolved.dismissedAt, duplicate: false })
  assert.equal(queryOne("SELECT type FROM events WHERE id = ?", [resolved.eventId]).type, "chat_action_dismissed")
  const delta = await sync(a.latestSyncSeq)
  assert.equal(delta.turns.length, 1)
  assert(delta.latestSyncSeq > a.latestSyncSeq)
  assert.equal(delta.turns[0].jobId, phone.jobId)
  assert.deepEqual(delta.turns[0].actions[0], {
    ...b.turns[1].actions[0], status: "dismissed", dismissedAt: resolved.dismissedAt,
  })
  for (const data of [key, { requestId: "unused" }]) {
    assert.deepEqual(await request(dismiss, { token, body: data }), { ...resolved, duplicate: true })
  }
  await request(phoneAction + "/confirm", { token, body: key, expected: 409 })
  await denied()
  assert.equal(count(), n)
  assert.deepEqual((await sync(delta.latestSyncSeq, token)).turns, [])
  const confirmed = await request<Confirmation>(desktopAction + "/confirm", { body: key })
  const change = await sync(delta.latestSyncSeq, peer.accessToken)
  const card = change.turns[0].actions[0]
  assert.equal(card.status, "confirmed")
  assert(card.confirmedAt && !card.canConfirm && !card.canDismiss)
  assert.deepEqual(card.result, { kind: "todo", targetId: confirmed.targetId })
  await request(desktopAction + "/dismiss", { body: key, expected: 409 })
  await request(desktopAction + "/confirm", { body: key })
  assert.deepEqual((await sync(change.latestSyncSeq)).turns, [])
  assert.equal(count(), n + 1)
  const pending = await request<Receipt>("/v1/chat", { token, body: { text: body.text } })
  const expiry = pending.actions[0].actionId
  run("UPDATE chat_actions SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", [expiry])
  const expired = await sync(pending.syncSeq, token)
  assert.equal(expired.turns.length, 1)
  assert.equal(expired.turns[0].actions[0].status, "expired")
  assert.equal(expired.turns[0].actions[0].canDismiss, false)
  assert(expired.latestSyncSeq > pending.syncSeq)
  for (const op of ["/confirm", "/dismiss"]) await request("/v1/chat/actions/" + expiry + op,
    { token, body: { requestId: "expired-sync" }, expected: 409 })
  initializeDb()
  assert.deepEqual((await sync(expired.latestSyncSeq, token)).turns, [])
  assert.deepEqual((await sync(baseline)).turns.map(t => t.actions[0].status), ["dismissed", "confirmed", "expired"])
}

async function verifyMobileTodos(token: string) {
  type Write = { eventId: string; todo: TodoRow }
  type Page = { items: TodoRow[]; total: number; limit: number; offset: number }
  const post = (body: unknown, expected = 201) => request<Write>("/v1/todos", { token, body, expected })
  const page = (query: string, expected = 200) => request<Page>("/v1/todos?" + query, { token, expected })
  const patch = (id: string, body: unknown, expected = 200) =>
    request<Write>("/v1/todos/" + id, { token, method: "PATCH", body, expected })
  for (const credential of [undefined, "bad"]) {
    await request("/v1/todos", { token: credential, expected: 401 })
    await request("/v1/todos", { token: credential, body: { title: "denied" }, expected: 401 })
    await request("/v1/todos/x", { token: credential, method: "PATCH", body: {}, expected: 401 })
  }
  const projectId = createProject({ name: "mobile contract" }).project.id
  const title = "报".repeat(500)
  const dueDate = "2027-03-02"
  const created = await post({ title, dueDate, projectId })
  const { id, created_at, updated_at } = created.todo
  assert.deepEqual(created, { eventId: created.eventId, todo: {
    id, title, source_event_id: created.eventId, status: "open", due_date: dueDate, project_id: projectId,
    state_event_id: null, state_reason: "", project_event_id: null, project_reason: "",
    created_at, updated_at, completed_at: null, cancelled_at: null,
  } })
  const web = await request<Write>("/api/todos", { body: { title: "Web", dueDate, projectId }, expected: 201 })
  await post({ title: "no date", projectId })
  await post({ title: "later", dueDate: "2027-03-03", projectId })
  await post({ title: "other", dueDate })
  await post({ title: title + "长" }, 400)
  await post({ title: "bad", dueDate: "2027-02-29" }, 400)
  await page("status=bogus", 400)
  await page("dueBefore=bad", 400)
  const filter = "status=open&projectId=" + projectId + "&dueAfter=" + dueDate + "&dueBefore=" + dueDate + "&limit=1"
  const firstPage = await page(filter)
  const nextPage = await page(filter + "&offset=1")
  assert.deepEqual(firstPage, { limit: 1, total: 2, offset: 0, items: [firstPage.items[0]] })
  assert.deepEqual(nextPage, { limit: 1, total: 2, offset: 1, items: [nextPage.items[0]] })
  assert.deepEqual(new Set([firstPage.items[0].id, nextPage.items[0].id]), new Set([id, web.todo.id]))
  assert.deepEqual(await page(filter + "&offset=2"), { items: [], total: 2, offset: 2, limit: 1 })
  assert.deepEqual(await page(filter), await request("/api/todos?" + filter))
  assert.equal((await page("status=all&limit=999")).limit, 100)
  const n = queryOne("SELECT count(*) n FROM events").n
  for (const body of [{ status: "waiting" }, { status: "waiting", reason: " " },
    { status: "waiting", reason: title + "多" }, { status: "done", reason: title + "多" },
    { projectId: null, reason: title + "多" }, { status: "done", projectId: null, reason: "both" },
    { title: "edit" }, { status: "invalid", reason: "bad" }]) await patch(id, body, 400)
  await patch("missing", { status: "done", reason: "missing" }, 404)
  assert.equal(queryOne("SELECT count(*) n FROM events").n, n)
  const waiting = await patch(id, { status: "waiting", reason: "等回信" })
  assert.deepEqual(waiting, { eventId: waiting.eventId, todo: {
    ...created.todo, status: "waiting", state_event_id: waiting.eventId, state_reason: "等回信", updated_at: waiting.todo.updated_at,
  } })
  assert.deepEqual((await request<Page>("/api/todos?status=waiting")).items, [waiting.todo])
  assert.equal((await page(filter)).total, 1)
  const done = await patch(id, { status: "done", reason: "工作台将行动「" + title + "」调整为已完成" })
  assert.equal(done.todo.state_reason, "工作台将行动调整为已完成")
  assert(done.todo.completed_at)
  await patch(id, { status: "done", reason: "repeat" }, 409)
  const unlinked = await patch(id, { projectId: null, reason: "工作台将行动「" + title + "」关联到未关联项目" })
  assert.equal(unlinked.todo.project_id, null)
  assert.equal(unlinked.todo.project_event_id, unlinked.eventId)
  assert.equal(unlinked.todo.project_reason, "工作台将行动关联到未关联项目")
  await patch(id, { status: "open", reason: "再做一次" })
  assert.equal((await patch(id, { projectId, reason: "归入项目" })).todo.project_id, projectId)
  assert.equal((await patch(id, { status: "cancelled", reason: "不再需要" })).todo.status, "cancelled")
  run(`INSERT INTO events (id, source, type, payload, timestamp, metadata)
    VALUES ('hidden', 'telegram', 'todo', '{"chat_id":987654}', datetime('now'), '{"visibility":"private"}')`)
  run("INSERT INTO todos (id, source_event_id, title) VALUES ('private', 'hidden', 'secret input')")
  assert.equal((await page("status=all")).total, 5)
  await patch("private", { status: "done", reason: "denied" }, 404)
}

async function verifyMobileActions(session: Tokens, peer: Tokens) {
  const token = session.accessToken
  const text = "帮我记录下周一晚上有社团大会"
  const body = { text, requestId: "club", page: "web", deviceId: peer.deviceId, conversationId: peer.deviceId }
  const chat = (credential: string) => request<Chat>("/v1/chat", { token: credential, body })
  const key = { requestId: "confirm-club" }
  const confirm = (id: string, credential: string, expected = 200, data: unknown = key) =>
    request<Confirmation>("/v1/chat/actions/" + id + "/confirm", { token: credential, expected, body: data })
  const webConfirm = (id: string, expected = 200) =>
    request<Confirmation>("/api/chat/actions/" + id + "/confirm", { expected, body: key })
  const count = () => queryOne("SELECT COUNT(*) n FROM calendar_events WHERE title = '社团大会'").n
  const oldZone = config.timeZone
  config.timeZone = "Asia/Shanghai"
  // UTC is still Sunday. The user's local date is Monday 2027-03-01.
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-02-28T16:05:00Z") })
  try {
    await request("/api/chat", { body: { text, page: "android", deviceId: session.deviceId }, expected: 400 })
    await request("/api/chat", { body, token, expected: 403 })
    await request("/api/memory/proposals", { token, expected: 403 })
    await request("/v1/chat", { body, token: "bad", expected: 401 })
    const message = await chat(token)
    const [action] = message.actions
    assert.equal(message.reply, "[mock companion] " + text)
    assert.deepEqual(message.actions, [{
      sourceEventId: message.eventId, actionId: action.actionId, kind: "calendar",
      draft: { title: "社团大会", tagId: "personal", schedule: {
        kind: "timed", startsAt: "2027-03-08T11:00:00.000Z", endsAt: "2027-03-08T13:00:00.000Z", timeZone: "Asia/Shanghai",
      } },
    }])
    assert(!JSON.stringify(message).includes(session.deviceId))
    assert.doesNotMatch(JSON.stringify(message), /metadata|payload|deviceId|critic|memory_patch/)
    assert.deepEqual(queryOne("SELECT origin, device_id FROM chat_actions WHERE id = ?", [action.actionId]),
      { origin: "android", device_id: session.deviceId })
    assert.deepEqual(await chat(token), { ...message, duplicate: true })
    assert(!queryOne("SELECT 1 FROM background_jobs WHERE source_event_id = ?", [message.eventId]))
    const peerChat = await chat(peer.accessToken)
    const web = await request<Chat>("/api/chat", { body: { text, requestId: "club" } })
    assert.equal(new Set([message.eventId, peerChat.eventId, web.eventId]).size, 3)
    const history = await request<{ conversation: { actions?: ChatAction[] } }>("/api/conversations/" + message.conversationJobId)
    assert.equal(history.conversation.actions, undefined)
    await request("/api/conversation-jobs/" + message.conversationJobId + "/retry", { body: {}, expected: 404 })
    await confirm(action.actionId, "bad", 401)
    await confirm(action.actionId, token, 400, { ...key, draft: action.draft })
    await confirm(action.actionId, token, 400, {})
    await confirm("unknown", token, 404)
    await confirm(action.actionId, peer.accessToken, 404)
    await confirm(web.actions[0].actionId, token, 404)
    await webConfirm(action.actionId, 404)
    await request("/api/chat/actions/" + web.actions[0].actionId + "/confirm", { body: key, token, expected: 403 })
    assert.equal(count(), 0)
    const events = queryOne("SELECT count(*) n FROM events").n
    run("CREATE TEMP TRIGGER fail_mobile BEFORE UPDATE ON chat_actions BEGIN SELECT RAISE(ABORT, 'rollback'); END")
    try {
      await confirm(action.actionId, token, 500)
      assert.equal(count(), 0)
      assert.equal(queryOne("SELECT count(*) n FROM events").n, events)
      assert.equal(queryOne("SELECT status FROM chat_actions WHERE id = ?", [action.actionId]).status, "pending")
    } finally {
      run("DROP TRIGGER fail_mobile")
    }
    const results = await Promise.all([confirm(action.actionId, token), confirm(action.actionId, token)])
    const result = results.find(item => !item.duplicate)!
    assert.deepEqual(result, { eventId: result.eventId, kind: "calendar", targetId: result.targetId, duplicate: false })
    const duplicate = { ...result, duplicate: true }
    assert.deepEqual(results.find(item => item.duplicate), duplicate)
    assert.deepEqual(await confirm(action.actionId, token, 200, { requestId: "fresh" }), duplicate)
    assert.deepEqual((await chat(token)).actions, [])
    assert.deepEqual(queryOne("SELECT occurrence_date, start_at, end_at FROM calendar_events WHERE id = ?", [result.targetId]),
      { occurrence_date: "2027-03-08", start_at: "2027-03-08T11:00:00.000Z", end_at: "2027-03-08T13:00:00.000Z" })
    assert.equal(queryOne("SELECT type FROM events WHERE id = ?", [result.eventId]).type, "chat_action_confirmed")
    const denied = await confirm(action.actionId, peer.accessToken, 404)
    assert.deepEqual(denied, { error: "chat action not found" })
    await webConfirm(action.actionId, 404)
    assert.equal(count(), 1)
    assert.equal((await webConfirm(web.actions[0].actionId)).duplicate, false)
    await confirm(web.actions[0].actionId, token, 404)
    assert.equal((await confirm(peerChat.actions[0].actionId, peer.accessToken)).duplicate, false)
    const pending = await request<Chat>("/v1/chat", { token, body: { text: "提醒我明天交周报" } })
    await confirm(pending.actions[0].actionId, token, 409)
    mock.timers.tick(86_400_000)
    await confirm(pending.actions[0].actionId, token, 409, { requestId: "expired" })
    assert.deepEqual(await confirm(action.actionId, token), duplicate)
  } finally {
    mock.timers.reset()
    config.timeZone = oldZone
  }
}
