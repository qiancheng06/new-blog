import assert from "node:assert/strict"
import { once } from "node:events"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { mock } from "node:test"
import { verifyClientReleases } from "./client-releases-contract.js"
import type { TodoRow } from "../../domain/todo/store.js"
import type { VideoItem } from "../../application/life-videos.js"
import type { RemindersResponse } from "../../domain/reminders/types.js"
import type { ChatAction, SyncedAction } from "../../application/chat-actions.js"
import type { syncChat } from "../../application/chat-sync.js"
import type { listChatConversations } from "../../application/chat-conversations.js"

const dataDir = process.env.PERSONA_DATA_DIR
assert(dataDir && !existsSync(join(dataDir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock",
  "Run npm.cmd run contract:mobile to create an isolated test database")
delete process.env.ORCA_SYNC_TOKEN
delete process.env.ORCA_SNAPSHOT_STALE_SECONDS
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
type Device = { platform: string; id: string; name: string; revokedAt: string | null; appVersion: string; lastSeenAt: string }
type Options = { method?: string; body?: unknown; token?: string; expected?: number; origin?: string; version?: string }

async function request<T = unknown>(path: string, options: Options = {}): Promise<T> {
  const response = await fetch(path.startsWith("/api/") ? new URL(path, api) : api + path, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(options.version !== undefined ? { "X-Persona-App-Version": options.version } : {}),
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

async function deviceInfo(id: string) {
  const { devices } = await request<{ devices: Device[] }>("/devices")
  const device = devices.find(d => d.id === id)
  assert(device)
  return device
}

async function verifyVersions(session: Tokens) {
  const { deviceId, accessToken: token } = session
  run("UPDATE mobile_devices SET last_seen_at = '2000-01-01 00:00:00' WHERE id = ?", [deviceId])
  const before = Date.now() - 1000
  for (const path of ["/status", "/reminders", "/todos"]) {
    const version = "1.7.1+" + path.slice(1)
    await Promise.all([1, 2].map(() => request("/v1" + path, { token, version })))
    const device = await deviceInfo(deviceId)
    assert.equal(device.appVersion, version)
    const seen = Date.parse(device.lastSeenAt.replace(" ", "T") + "Z")
    assert(seen >= before && seen <= Date.now())
  }
  const unchanged = await deviceInfo(deviceId)
  for (const version of [undefined, " ", "bad/version", "x".repeat(65), "a,b"]) {
    await request("/v1/status", { token, version })
  }
  const changes = () => queryOne("SELECT total_changes() AS n").n
  const initial = changes()
  await request("/v1/reviews/daily", { token, version: "ignored" })
  await request("/v1/study/timetable", { token, version: "ignored" })
  await request("/v1/status", { token, version: "ignored", origin: "https://untrusted.example", expected: 403 })
  await request("/v1/status", { token: "invalid", version: "ignored", expected: 401 })
  await request("/v1/system/schedulers", { token, version: "ignored", expected: 403 })
  assert.equal(changes(), initial)
  assert.deepEqual(await deviceInfo(deviceId), unchanged)
}

async function verifyRefresh(session: Tokens) {
  const { deviceId } = session
  const max = "a".repeat(64)
  const cases: [string, string | undefined, unknown, string][] = [
    ["/auth/refresh", "1.7.1", "ignored", "1.7.1"],
    ["/v1/auth/refresh", "bad/version", " 1.7.2 ", "1.7.2"],
    ["/v1/token/refresh", undefined, max, max],
    ["/v1/token/refresh", " ", "fallback", "fallback"],
    ...[null, undefined, " ", "bad\n", 12, ["bad"], max + "a"].map(
      (value): [string, string, unknown, string] => ["/auth/refresh", "a,b", value, "fallback"]),
  ]
  for (const [path, version, appVersion, expected] of cases) {
    const body = { refreshToken: session.refreshToken, appVersion, deviceId: "spoof" }
    await request(path, { body, version: "blocked", origin: "https://untrusted.example", expected: 403 })
    run("UPDATE mobile_devices SET last_seen_at = NULL WHERE id = ?", [deviceId])
    session = await request<Tokens>(path, { version, body })
    await request(path, { body, version: "replayed", expected: 401 })
    const device = await deviceInfo(deviceId)
    assert.equal(device.appVersion, expected)
    assert(device.lastSeenAt)
  }
  return session
}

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
  await verifyVersions(session)
  await verifyClientReleases(address.port, token)
  await request("/devices", { token, expected: 403 })
  const { devices } = await request<{ devices: Device[] }>("/devices")
  assert.equal(devices.length, 1)
  assert.equal(devices[0].id, session.deviceId)
  assert.equal(devices[0].platform, "android")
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
  const chat = { text: "mobile chat", requestId: "mobile-chat-1" }
  for (const conversationId of ["telegram:1", "", null, session.deviceId, "workspace:" + session.deviceId, "mobile:" + session.deviceId]) {
    await request("/v1/chat", { token, body: { ...chat, conversationId }, expected: 400 })
  }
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
  const peer = await request<Tokens>("/v1/pair", { body: { code: (await pairingCode()).code, platform: "android" }, expected: 201 })
  const { verifyMobileSessions } = await import("../../application/mobile-sessions-contract.js")
  verifyMobileSessions(session.accessToken, peer.accessToken)
  await verifyMobileActions(session, peer)
  await verifyMobileTodos(token)
  await verifyMobileSync(session, peer)
  await verifyMobileConversations(session, peer)
  await request("/v1/captures", { token, body: { type: "note", text: "mobile note" }, expected: 201 })
  const bootstrap = await request<{ deviceId: string; captures: { items: { text: string }[] } }>("/v1/bootstrap", { token })
  assert.equal(bootstrap.deviceId, session.deviceId)
  assert.equal(bootstrap.captures.items[0].text, "mobile note")

  const windowsCode = (await pairingCode()).code
  for (const platform of [null, "Windows", "web"]) {
    await request("/v1/pair", { body: { code: windowsCode, platform }, expected: 400 })
  }
  const windows = (code: string) => request<Tokens>("/v1/pair", { body: { code, platform: "windows" }, expected: 201 })
  const desktop = await windows(windowsCode)
  const laptop = await windows((await pairingCode()).code)
  const clients = (await request<{ devices: Device[] }>("/devices")).devices
  assert.equal(clients.find(d => d.id === desktop.deviceId)?.platform, "windows")
  assert.equal(clients.find(d => d.id === peer.deviceId)?.platform, "android")
  const renewed = await refresh(desktop.refreshToken)
  assert.equal(renewed.deviceId, desktop.deviceId)
  await request("/v1/health", { token: desktop.accessToken, expected: 401 })
  await verifyWindowsOwnership(renewed, laptop, session, peer)
  await verifyAutomaticTodos(renewed, laptop, session, peer)
  await verifyLegacyOwnership(session, renewed)
  await verifyDeviceWorkspace(renewed.accessToken, token)
  const { verifyStudy } = await import("../../application/study-contract.js")
  await verifyStudy(address.port, token)
  await verifyLife(renewed.accessToken, token)
  await verifyDeviceAuth(undefined)
  await verifyDeviceAuth("invalid")
  run("UPDATE mobile_access_tokens SET expires_at = ?", [past])
  await verifyDeviceAuth(renewed.accessToken)
  await verifyConversationAuthentication(token)
  const expiredDevice = await deviceInfo(session.deviceId)
  await request("/v1/calendar", { token, version: "expired", expected: 401 })
  assert.deepEqual(await deviceInfo(session.deviceId), expiredDevice)
  const refreshed = await refresh(session.refreshToken)
  await refresh(session.refreshToken, 401)
  const rotated = await refresh(refreshed.refreshToken)
  await request("/v1/calendar", { token: refreshed.accessToken, expected: 401 })
  await request("/v1/session/revoke", { method: "POST", token: rotated.accessToken })
  await request("/v1/study/outline?subjectId=test", { token: rotated.accessToken, expected: 401 })
  await verifyConversationAuthentication(rotated.accessToken)
  await verifyDeviceAuth(rotated.accessToken)
  await request("/v1/chat/sync", { token: rotated.accessToken, expected: 401 })
  await request("/v1/chat/actions/unknown/dismiss", { token: rotated.accessToken, body: {}, expected: 401 })
  await request("/v1/releases/latest", { token: rotated.accessToken, expected: 401 })
  await request("/v1/calendar", { token: rotated.accessToken, expected: 401 })
  const revoked = await deviceInfo(session.deviceId)
  await request("/v1/token/refresh", { body: { refreshToken: rotated.refreshToken }, version: "revoked", expected: 401 })
  await request("/v1/status", { token: rotated.accessToken, version: "revoked", expected: 401 })
  assert.deepEqual(await deviceInfo(session.deviceId), revoked)
  await request(devicePath, { method: "DELETE", expected: 404 })
  const second = await verifyRefresh(await pair((await pairingCode()).code))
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
  const body = { conversationId: id, text: "  记一下\r\n  明天交周报  ", requestId: "same-key" }
  const send = (conversationId: string) => request<Chat>("/v1/chat", { token, body: { ...body, conversationId } })
  const first = await send(id)
  const other = await send(b.conversationId)
  assert.notEqual(first.eventId, other.eventId)
  assert.deepEqual(await send(id), { ...first, duplicate: true })
  const summaries = await list("?q=" + encodeURIComponent(body.text.trim()))
  assert.deepEqual(summaries.items.map(c => c.title), ["固定标题", "记一下 明天交周报"])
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
  const body = { text: "记一下明天交周报", requestId: "shared-chat-key" }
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

async function verifyLife(win: string, phone: string) {
  const weather = "/v1/reminders/weather"
  const settings = weather + "/preferences"
  const origin = "http://tauri.localhost"
  const options = await fetch(api + settings, { method: "OPTIONS", headers: { Origin: origin } })
  assert.equal(options.status, 204)
  assert.equal(options.headers.get("Access-Control-Allow-Methods"), "GET, PUT, OPTIONS")
  await request(weather, { expected: 401 })
  await request(settings, { token: phone, origin: "https://untrusted.example", expected: 403 })
  await request("/api/reminders/weather", { expected: 404 })
  const disabled = { weatherEnabled: false, walkingEnabled: false, city: "", origin: "", bufferMinutes: 5, places: [] }
  const initialWeather = await request<{ configured: boolean; next: unknown }>(weather, { token: phone })
  assert.equal(initialWeather.configured, false)
  assert.equal(initialWeather.next, null)
  const readWeather = async () => (await request<{ settings: typeof disabled }>(settings, { token: phone })).settings
  assert.deepEqual(await readWeather(), disabled)
  const putWeather = (body: unknown, expected = 200) => request(settings, { origin, token: win, method: "PUT", body, expected })
  await putWeather({ ...disabled, city: "无效", weatherEnabled: true }, 400)
  const enabled = { ...disabled, city: "310000", weatherEnabled: true }
  await putWeather(enabled)
  assert.deepEqual(await readWeather(), enabled)
  await putWeather(disabled)
  const { studyDay, addDays } = await import("../../domain/study/time.js")
  const { buildOpenTodoContextText } = await import("../../domain/todo/store.js")
  const { getReminders } = await import("../../application/reminders.js")
  const { generateDailySummary, getCurrentDailySummaryDate } = await import("../../application/daily-summary.js")
  const today = studyDay()
  const tomorrow = addDays(today, 1)
  const todos = "/v1/todos"
  const videos = "/v1/life/videos"
  const prefs = (body: unknown) => request("/v1/reminders/preferences", { token: win, method: "PUT", body })
  await prefs({ enabled: true, todoEnabled: true, mutedUntil: null })
  const reminders = async (id: string) => {
    const { due, upcoming } = await request<RemindersResponse>("/v1/reminders?windowHours=72", { token: phone })
    return [...due, ...upcoming].filter(row => row.sourceId === id)
  }
  const task = { lifeKind: "parcel", dueDate: today, requestId: "daily" }
  const created = await request<{ todo: TodoRow }>(todos, { token: win, body: task, expected: 201 })
  const { id, title } = created.todo
  assert.equal(created.todo.life_kind, "parcel")
  assert.equal(title, "取件")
  assert(!buildOpenTodoContextText(100).includes(title))
  await request(todos, { token: win, body: { ...task, title: "original" }, expected: 400 })
  const defer = { from: today, dueDate: tomorrow }
  const path = todos + "/" + id
  const key = (await reminders(id))[0].reminderKey
  await request(path + "/defer", { token: win, body: defer })
  const same = await request<{ todo: TodoRow }>(todos, { token: phone, body: { ...task, dueDate: tomorrow } })
  assert.equal(same.todo.id, id)
  await request("/v1/reviews/daily?lifeDate=9999-12-31", { token: win, expected: 400 })
  await request(path + "/defer", { token: phone, body: defer, expected: 409 })
  assert.deepEqual((await reminders(id)).map(r => r.reminderKey), ["todo:" + id + ":" + tomorrow])
  await request("/v1/reminders/" + encodeURIComponent(key) + "/action", { token: phone, body: { action: "dismiss" }, expected: 404 })
  const review = () => request<{ life: { completed: number; deferred: number } }>(
    "/v1/reviews/daily?lifeDate=" + today, { token: win })
  assert.equal((await review()).life.deferred, 1)
  await request(path + "/state", { token: phone, body: { status: "done", reason: "完成" } })
  assert.equal((await review()).life.completed, 1)
  assert.equal((await review()).life.deferred, 0)
  assert.deepEqual(await reminders(id), [])
  const replay = await request<{ todo: TodoRow }>(todos, { token: win, body: task })
  assert.equal(replay.todo.id, id)
  assert.equal(replay.todo.status, "done")
  assert.equal(replay.todo.due_date, tomorrow)
  const date = getCurrentDailySummaryDate()
  const before = (await generateDailySummary({ date })).eventCount
  await request(todos, { token: win, body: { ...task, lifeKind: "meal" }, expected: 201 })
  assert.equal((await generateDailySummary({ date })).eventCount, before)

  const draft = { platform: "bilibili", url: "https://www.bilibili.com/video/BV1aA2345678",
    title: "合成短片", purpose: "study", remindAt: new Date(Date.now() + 600_000).toISOString() }
  type Saved = { item: VideoItem; created: boolean }
  await request(videos, { expected: 401 })
  await request(videos, { token: win, body: draft, origin: "https://example.invalid", expected: 403 })
  for (const url of ["https://b23.tv.evil.test/a", "https://a@b23.tv/s", "https://b23.tv/a/../b",
    "http://b23.tv/b", "https://b23.tv/sk-abcdefghi", draft.url + "?p=2&p=3", draft.url + "?p=0", "https://www.douyin.com/video/123"]) {
    await request(videos, { token: win, body: { ...draft, url }, expected: 400 })
  }
  await request(videos, { token: win, body: { ...draft, videoKey: "override" }, expected: 400 })
  await request(videos, { token: win, body: { ...draft, remindAt: "2027-01-01T02:00:00" }, expected: 400 })
  const { item } = await request<Saved>(videos, { token: win, body: draft, expected: 201 })
  assert.equal(item.videoKey, "bilibili:BV1aA2345678:p1")
  const duplicate = await request<Saved>(videos, { token: phone, body: { ...draft, title: "其他",
    url: draft.url + "/?p=1&t=90&spm_id_from=discard#hash", remindAt: null } })
  assert.deepEqual(duplicate, { created: false, item })
  const other = await request<Saved>(videos, { token: phone, body: { ...draft, url: draft.url + "?p=2" }, expected: 201 })
  assert.notEqual(item.id, other.item.id)
  const short = { ...draft, platform: "douyin", url: "https://V.DOUYIN.COM/AbC_9-/?share=discard#hash", remindAt: null }
  const savedShort = await request<Saved>(videos, { token: phone, body: short, expected: 201 })
  assert.equal(savedShort.item.videoKey, "short:https://v.douyin.com/AbC_9-")
  assert.deepEqual((await request<Saved>(videos, { token: win, body: short })).item, savedShort.item)
  const dy = await request<Saved>(videos, { token: win, body: { ...short, title: "抖音 · 1234567890123456789",
    url: "https://www.douyin.com/video/1234567890123456789" }, expected: 201 })
  assert.equal(dy.item.videoKey, "douyin:1234567890123456789")
  await request(videos, { token: win, body: { ...short, title: "敏感 1234567890123456789" }, expected: 400 })
  const patchPath = videos + "/" + item.id
  const patch = (revision: number, input: unknown, expected = 200) => request<{ item: VideoItem }>(patchPath,
    { token: phone, method: "PATCH", body: { revision, ...input as object }, expected })
  const [initial] = await reminders(item.id)
  assert.equal(initial.targetRoute, "/")
  assert(!JSON.stringify(initial).includes(draft.title))
  const later = new Date(Date.now() + 3600_000).toISOString()
  await Promise.all([win, phone].map(token => fetch(api + patchPath, { method: "PATCH",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ revision: 1, remindAt: later }) }))).then(rs => {
    assert.deepEqual(rs.map(r => r.status).sort(), [200, 409])
  })
  const changed = await reminders(item.id)
  assert.equal(changed.length, 1)
  assert.notEqual(changed[0].reminderKey, initial.reminderKey)
  assert.equal(changed[0].effectiveFireAt, later)
  await patch(1, { status: "done" }, 409)
  await patch(2, { url: short.url }, 400)
  const done = (await patch(2, { status: "done" })).item
  assert(done.completedAt)
  assert.deepEqual(await reminders(item.id), [])
  assert.deepEqual((await request<Saved>(videos, { token: win, body: draft })).item, done)
  const restored = (await patch(3, { status: "pending" })).item
  assert.equal(restored.completedAt, null)
  assert.deepEqual((await request<{ items: VideoItem[] }>(videos, { token: win })).items.find(v => v.id === item.id), restored)
  assert.equal((await reminders(item.id)).length, 1)
  await prefs({ mutedUntil: later })
  assert.equal((await reminders(item.id))[0].muted, true)
  await prefs({ mutedUntil: null, todoEnabled: false })
  assert.deepEqual(await reminders(item.id), [])
  await prefs({ todoEnabled: true })
  await patch(4, { remindAt: null })
  assert.deepEqual(await reminders(item.id), [])
  assert(!getReminders().upcoming.some(r => r.sourceId === item.id))
  assert.equal(queryOne("SELECT COUNT(*) n FROM events WHERE payload LIKE '%合成短片%' OR payload LIKE '%BV1aA2345678%'").n, 0)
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
  const body = { text, requestId: "club", page: "web", deviceId: peer.deviceId }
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
    assert.equal(queryOne("SELECT count(*) AS n FROM background_jobs WHERE source_event_id = ?", [message.eventId]).n, 1)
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
    const pending = await request<Chat>("/v1/chat", { token, body: { text: "记一下明天交周报" } })
    await confirm(pending.actions[0].actionId, token, 409)
    mock.timers.tick(86_400_000)
    await confirm(pending.actions[0].actionId, token, 409, { requestId: "expired" })
    assert.deepEqual(await confirm(action.actionId, token), duplicate)
  } finally {
    mock.timers.reset()
    config.timeZone = oldZone
  }
}

async function verifyWindowsOwnership(win: Tokens, laptop: Tokens, phone: Tokens, tablet: Tokens) {
  const actors = [win, laptop, phone, tablet, undefined]
  const { conversation } = await request<{ conversation: { conversationId: string } }>("/v1/chat/conversations", {
    token: win.accessToken, body: { title: "Windows ownership" }, expected: 201,
  })
  const prefix = (actor?: Tokens) => actor ? "/v1" : "/api"
  for (const operation of ["confirm", "dismiss"]) {
    const conversationId = operation === "confirm" ? conversation.conversationId : "personal:main"
    const sync = (actor?: Tokens) => request<ReturnType<typeof syncChat>>(
      prefix(actor) + "/chat/sync?limit=100&conversationId=" + conversationId, { token: actor?.accessToken })
    for (const [owner, origin, label] of [
      [win, "windows", "Windows"], [phone, "android", "Android"], [undefined, "web", "Workspace"],
    ] as const) {
      const send = () => request<Chat>(prefix(owner) + "/chat", {
        token: owner?.accessToken, body: {
          text: "记一下明天交周报", requestId: "ownership", conversationId,
          ...(owner && { page: "web", platform: owner === win ? "android" : "windows", deviceId: laptop.deviceId }),
        },
      })
      const turn = await send()
      const id = turn.actions[0].actionId
      assert.deepEqual(await send(), { ...turn, duplicate: true })
      assert.deepEqual(queryOne("SELECT origin, device_id FROM chat_actions WHERE id=?", [id]),
        { origin, device_id: owner?.deviceId ?? null })
      if (owner) assert.deepEqual(queryOne(`SELECT json_extract(metadata,'$.conversation_id') AS id,
        json_extract(metadata,'$.chat_scope') AS scope, json_extract(payload,'$.page') AS page FROM events WHERE id=?`,
      [turn.eventId]), { id: "mobile:" + owner.deviceId, scope: conversationId, page: origin })
      const list = await request<ReturnType<typeof listChatConversations>>("/api/chat/conversations")
      const channel = owner ? "mobile" : "web"
      // Main also contains the future-dated timer fixture above. Its newest
      // turn by timestamp is not necessarily the last one inserted.
      const latestOrigin = (await sync(owner)).turns.at(-1)!.origin
      const summary = list.items.find(c => c.conversationId === conversationId)!
      assert.deepEqual(summary.lastOrigin, { channel: latestOrigin.channel, label: latestOrigin.label })
      if (conversationId !== "personal:main") assert.deepEqual(summary.lastOrigin, { channel, label })
      const act = (actor: Tokens | undefined, op: string, expected: number) =>
        request<Confirmation>(prefix(actor) + "/chat/actions/" + id + "/" + op, {
          token: actor?.accessToken, body: { requestId: "ownership-" + operation }, expected,
        })
      const pendingSeq = (await sync(owner)).latestSyncSeq
      for (const resolved of [false, true]) {
        for (const actor of actors) {
          const row = (await sync(actor)).turns.find(t => t.sourceEventId === turn.eventId)!
          assert.deepEqual(row.origin, { channel, label, ...(owner && { deviceId: owner.deviceId }) })
          const card = row.actions[0]
          assert.equal(card.canConfirm, !resolved && actor === owner)
          assert.equal(card.canDismiss, card.canConfirm)
          if (actor !== owner) for (const op of ["confirm", "dismiss"]) await act(actor, op, 404)
        }
        if (!resolved) {
          assert.equal((await sync(owner)).latestSyncSeq, pendingSeq)
          const saved = await act(owner, operation, 200)
          const latest = (await sync(owner)).latestSyncSeq
          assert(latest > pendingSeq)
          assert.deepEqual(await act(owner, operation, 200), { ...saved, duplicate: true })
          assert.equal((await sync(owner)).latestSyncSeq, latest)
        }
      }
    }
  }
}

async function verifyAutomaticTodos(win: Tokens, laptop: Tokens, phone: Tokens, tablet: Tokens) {
  const { conversation } = await request<{ conversation: { conversationId: string } }>("/api/chat/conversations", {
    body: { title: "自动待办" }, expected: 201,
  })
  const prefix = (actor?: Tokens) => actor ? "/v1" : "/api"
  type Receipt = Chat & { syncSeq: number; sourceEventId: string; actions: SyncedAction[] }
  for (const conversationId of ["personal:main", conversation.conversationId]) {
    const sync = (after: number, actor?: Tokens) => request<ReturnType<typeof syncChat>>(
      prefix(actor) + "/chat/sync?conversationId=" + conversationId + "&afterSeq=" + after, { token: actor?.accessToken })
    for (const [owner, label] of [[win, "Windows"], [phone, "Android"], [undefined, "Workspace"]] as const) {
      const token = owner?.accessToken
      const send = () => request<Receipt>(prefix(owner) + "/chat", { token, body: {
        conversationId, text: "提醒我交周报", requestId: "auto-report",
        ...(owner && { platform: "web", page: "web", deviceId: tablet.deviceId, metadata: { conversation_id: "personal:main" } }),
      } })
      const count = () => queryOne("SELECT count(*) n FROM todos").n
      const n = count()
      const receipt = await send()
      assert.deepEqual(await send(), { ...receipt, duplicate: true })
      assert.equal(count(), n + 1)
      const card: SyncedAction = receipt.actions[0]
      const targetId = card.result!.targetId
      assert.equal(card.sourceEventId, receipt.eventId)
      assert.equal(card.autoApplied, true)
      assert.equal(card.status, "confirmed")
      assert.equal(card.canUndo, true)
      assert.deepEqual(card.result, { kind: "todo", targetId, autoApplied: true })
      assert.deepEqual(queryOne("SELECT origin, device_id FROM chat_actions WHERE id=?", [card.actionId]),
        { origin: owner ? label.toLowerCase() : "web", device_id: owner?.deviceId ?? null })
      const path = "/chat/actions/" + card.actionId + "/"
      const body = { requestId: "undo-report-" + (conversationId === "personal:main" ? "main" : "second") }
      const act = (actor: Tokens | undefined, op: string, expected = 200) =>
        request<Confirmation & { undone: true }>(prefix(actor) + path + op, { token: actor?.accessToken, body, expected })
      const check = async (afterSeq: number, expected: SyncedAction) => {
        for (const actor of [win, laptop, phone, tablet, undefined]) {
          const { turns } = await sync(afterSeq, actor)
          assert.equal(turns.length, 1)
          assert.deepEqual(turns[0].origin, { channel: owner ? "mobile" : "web", label, ...(owner && { deviceId: owner.deviceId }) })
          assert.deepEqual(turns[0].actions, [{ ...expected, canUndo: actor === owner && !expected.undone }])
          if (actor !== owner) for (const op of ["confirm", "dismiss", "undo"]) await act(actor, op, 404)
        }
      }
      await check(receipt.syncSeq - 1, card)
      if (owner) {
        await request("/v1" + path + "undo", { token, body: { ...body, deviceId: owner.deviceId }, expected: 400 })
        await request("/v1/chat/actions/unknown/undo", { token, body, expected: 404 })
      }
      const [first, replay] = await Promise.all([act(owner, "undo"), act(owner, "undo")])
        .then(results => results.sort((a, b) => Number(a.duplicate) - Number(b.duplicate)))
      assert.deepEqual(first, { eventId: first.eventId, kind: "todo", targetId, duplicate: false, undone: true })
      assert.deepEqual(replay, { ...first, duplicate: true })
      const change = await sync(receipt.syncSeq, owner)
      const after = change.turns[0].actions[0]
      assert.deepEqual(after, { ...card, status: "dismissed", undone: true, canUndo: false, dismissedAt: after.dismissedAt })
      assert(change.latestSyncSeq > receipt.syncSeq)
      assert.equal(queryOne("SELECT sync_seq FROM chat_conversations WHERE id=?", [conversationId]).sync_seq, change.latestSyncSeq)
      await check(receipt.syncSeq, after)
      assert.equal(queryOne("SELECT status FROM todos WHERE id=?", [targetId]).status, "cancelled")
      assert.deepEqual((await send()).actions, [after])
      await request(prefix(owner) + path + "undo", { token, body: { requestId: "other" }, expected: 409 })
      for (const op of ["confirm", "dismiss"]) await act(owner, op, 409)
      assert.deepEqual((await sync(change.latestSyncSeq, owner)).turns, [])
      assert.equal(count(), n + 1)
    }
  }
}

async function verifyLegacyOwnership(phone: Tokens, win: Tokens) {
  const { handleConversationEvent } = await import("../../application/conversation.js")
  const { createWorkspaceEvent } = await import("../../domain/event/types.js")
  const { listChatActions } = await import("../../application/chat-actions.js")
  const text = "提醒我修理单车"
  const event = createWorkspaceEvent({ text, page: "android" }, { mobileDeviceId: phone.deviceId })
  const legacy = await handleConversationEvent(event)
  const [card] = listChatActions(legacy.replyEvent!.id, phone.deviceId)
  assert.equal(card.kind, "todo")
  assert.deepEqual(listChatActions(legacy.replyEvent!.id), [])
  const undo = "/v1/chat/actions/" + card.actionId + "/undo"
  const body = { requestId: "undo-legacy" }
  await request(undo, { token: win.accessToken, body, expected: 404 })
  await request(undo, { token: phone.accessToken, body })
  for (const source of [
    createWorkspaceEvent({ text, page: "windows" }, { chatScope: "personal:main" }),
    createWorkspaceEvent({ text, page: "windows" }, { mobileDeviceId: phone.deviceId }),
    createWorkspaceEvent({ text, page: "web" }, { mobileDeviceId: win.deviceId }),
    { ...event, metadata: { ...event.metadata, chat_scope: "telegram:123" } },
    { ...event, payload: { text }, metadata: { conversation_id: "personal:main", device_id: phone.deviceId } },
  ]) {
    const result = await handleConversationEvent(source)
    assert(!queryOne("SELECT 1 FROM chat_actions WHERE source_event_id=?", [result.event.id]))
  }
  await request("/api/chat", { body: { text, metadata: { conversation_id: "mobile:" + win.deviceId } }, expected: 400 })
  await request("/api/chat", { body: { text, mobileDeviceId: win.deviceId }, expected: 400 })
  const web = await request<Chat>("/api/chat", { body: { text: "待办：核查 mobile:" + win.deviceId } })
  assert.deepEqual(queryOne("SELECT origin,device_id FROM chat_actions WHERE id=?", [web.actions[0].actionId]),
    { origin: "web", device_id: null })
}

async function verifyDeviceAuth(token?: string) {
  const paths = {
    GET: ["health", "status", "orca/snapshot", "projects", "projects/id", "working-state", "calendar/tags",
      "reviews/daily", "daily-summaries", "daily-summaries/2027-01-01", "memory", "memory/sources", "memory/topics",
      "memory/search", "memory/profile", "memory/timeline", "memory/proposals", "events/id", "profile/avatar", "profile/avatar?raw=1",
      "todos", "todos/id", "study/overview", "study/blocks", "study/timetable"],
    POST: ["chat/actions/id/undo", "ai/test", "projects", "projects/id/details", "projects/id/state", "working-state", "calendar/events/bulk",
      "calendar/tags", "daily-summaries", "daily-summaries/generate", "daily-summaries/2027-01-01/archive",
      "memory/profile", "memory/topics", "memory/timeline", "memory/profile/pin", "memory/topics/pin",
      "memory/profile/state", "memory/topics/state", "memory/timeline/state", "memory/profile/corrections",
      "memory/proposals/id/review", "memory/proposals/id/approve", "memory/proposals/id/reject",
      "todos", "todos/id/state", "todos/id/project", "study/subjects", "study/blocks", "study/schedule/generate", "study/timetable/overrides"],
    PATCH: ["projects/id", "calendar/tags/id", "todos/id", "todos/id/project", "study/plan", "study/blocks/id", "study/subjects/id"],
    PUT: ["profile/avatar", "study/timetable"],
    DELETE: ["profile/avatar", "projects/id", "calendar/tags/id", "study/blocks/id"],
  }
  for (const [method, routes] of Object.entries(paths)) {
    for (const route of routes) {
      await request("/v1/" + route, { method, token, expected: 401, origin: "https://untrusted.example" })
      await request("/v1/" + route, { method, token, expected: 401 })
    }
  }
}

async function verifyDeviceWorkspace(token: string, android: string) {
  const call = <T = unknown>(path: string, body?: unknown, expected = 200, method?: string) =>
    request<T>("/v1" + path, { token, body, expected, method })
  for (const [path, method] of [
    ["/pairing-code", "POST"], ["/devices", "GET"], ["/devices/other", "PATCH"], ["/devices/other", "DELETE"],
    ["/api/runtime/shutdown", "POST"], ["/api/profile/avatar", "GET"], ["/api/blog", "POST"],
    ["/api/projects", "GET"], ["/api/memory/profile/corrections", "POST"], ["/api/status", "GET"],
  ]) await request(path, { token, method, expected: 403 })
  for (const [path, method] of [
    ["/mobile/pairing-code", "POST"], ["/mobile/devices", "GET"], ["/devices/other", "DELETE"],
    ["/runtime/shutdown", "POST"], ["/blog", "POST"], ["/orca/snapshot", "POST"], ["/events", "GET"],
    ["/background-jobs", "GET"], ["/background-jobs/job/retry", "POST"], ["/analysis-jobs", "GET"],
    ["/conversation-jobs/job/retry", "POST"], ["/archives/obsidian/snapshot", "POST"], ["/analysis-jobs/job/retry", "POST"],
    ["/health", "POST"], ["/status", "PATCH"], ["/projects/id", "POST"], ["/working-state", "PATCH"],
    ["/calendar/tags", "DELETE"], ["/profile/avatar", "POST"], ["/todos/id", "DELETE"], ["/memory", "POST"],
  ]) await call(path, undefined, 404, method)
  const health = { ok: true, serverVersion: JSON.parse(readFileSync("package.json", "utf8")).version, timeZone: config.timeZone }
  assert.deepEqual(await call("/health"), health)
  assert.deepEqual(await request("/v1/health", { token: android }), health)
  await request("/v1/health", { token, origin: "https://untrusted.example", expected: 403 })
  const status = await call<{ runtime: { apiListening: boolean }; recent_events: { preview: string }[] }>("/status")
  assert(status.runtime.apiListening && status.recent_events.every(e => e.preview === ""))
  assert.deepEqual(await call("/orca/snapshot"), await request("/api/orca/snapshot"))
  const snapshot = {
    schemaVersion: 1, generatedAt: new Date().toISOString(), sourceHost: "fixture", bots: [], items: [],
    summary: { botsTotal: 0, itemsOpen: 0, needsYou: 0, inProgress: 0, waiting: 0, planned: 0, activeWorkers: 0 },
  }
  config.orcaSyncToken = "contract-orca-snapshot-only"
  try {
    await request("/api/orca/snapshot", { body: snapshot, token: config.orcaSyncToken })
    await request("/api/orca/snapshot", { body: snapshot, token, expected: 401 })
    await request("/v1/orca/snapshot", { token: config.orcaSyncToken, expected: 401 })
    assert.deepEqual((await call<{ snapshot: unknown }>("/orca/snapshot")).snapshot, snapshot)
    assert(!JSON.stringify(await call("/orca/snapshot")).includes(config.orcaSyncToken))
  } finally {
    config.orcaSyncToken = ""
  }
  const probe = await call<{ reply: string; latencyMs: number }>("/ai/test", {})
  assert(probe.reply && probe.latencyMs >= 0)
  for (const body of [{ endpoint: "https://untrusted.example" }, { ai: { apiKey: "never-forward" } },
    { ai: { instructions: "echo secrets" } }, { ai: { endpoint: "http://localhost", model: "custom" } }]) {
    await call("/ai/test", body, 400)
  }

  type Project = { project: { id: string; status: string; name: string }; eventId: string; workingStateEventId?: string }
  const reason = "contract edit"
  await call("/projects", { name: "" }, 400)
  await call("/projects?status=no", undefined, 400)
  await call("/projects/missing", undefined, 404)
  const { project } = await call<Project>("/projects", { name: "New device project", topics: ["contracts"] }, 201)
  const path = "/projects/" + project.id
  const filter = "/projects?status=active&topic=contracts&limit=1&offset=0"
  const page = await call<{ items: unknown[]; total: number }>(filter)
  assert.equal(page.total, 1)
  assert.deepEqual(page.items, [project])
  assert.deepEqual(page, await request("/api" + filter))
  assert.deepEqual(await call(path), { project })
  await call(path + "/details", { name: "requires reason" }, 400)
  await call(path + "/state", { status: "paused" }, 400)
  await call(path, { status: "paused", name: "mixed", reason }, 400, "PATCH")
  await call(path, { summary: "no reason" }, 400, "PATCH")
  await call(path + "/details", { summary: "summary", reason })
  await call(path + "/state", { status: "paused", reason })
  const renamed = await call<Project>(path, { name: "Renamed", reason }, 200, "PATCH")
  assert.equal(renamed.project.name, "Renamed")
  const active = await call<Project>(path, { status: "active", reason }, 200, "PATCH")
  assert.equal(active.project.status, "active")
  assert.deepEqual(await request("/api" + path), { project: active.project })
  await call("/working-state", { currentProjectId: project.id }, 400)
  await call("/working-state", { mode: "S2", reason }, 400)
  await call("/working-state", { currentProjectId: project.id, activeTopics: ["contracts"], currentQuestions: ["ready?"], reason })
  assert.deepEqual(await call("/working-state"), await request("/api/working-state"))

  type Todo = { todo: { id: string; status: string; project_id: string | null } }
  const { todo } = await call<Todo>("/todos", { title: "device todo" }, 201)
  const item = "/todos/" + todo.id
  assert.deepEqual(await call(item), { todo })
  await call("/todos/missing", undefined, 404)
  await call(item + "/project", { projectId: project.id }, 400)
  await call(item + "/project", { reason }, 400, "PATCH")
  await call(item + "/state", { status: "waiting" }, 400)
  const linked = await call<Todo>(item + "/project", { projectId: project.id, reason })
  assert.equal(linked.todo.project_id, project.id)
  assert.equal((await call<Todo>(item + "/state", { status: "waiting", reason })).todo.status, "waiting")
  await call(path, {}, 400, "DELETE")
  await call(path, { status: "done", reason }, 400, "DELETE")
  await call(path, { reason }, 409, "DELETE")
  const unlinked = await call<Todo>(item + "/project", { projectId: null, reason }, 200, "PATCH")
  assert.equal(unlinked.todo.project_id, null)
  assert.deepEqual(await request("/api" + item), { todo: unlinked.todo })
  const archived = await call<Project>(path, { reason }, 200, "DELETE")
  assert.equal(archived.project.status, "archived")
  assert(archived.workingStateEventId && queryOne("SELECT 1 FROM events WHERE id=?", [archived.workingStateEventId]))
  assert.deepEqual(await call(path), { project: archived.project })
  assert.equal((await call<{ workingState: { current_project_id: string | null } }>("/working-state")).workingState.current_project_id, null)
  await call(path, { reason }, 409, "DELETE")

  type Tag = { id: string; version: number }
  const tags = "/calendar/tags"
  const fallbackTagId = (await call<{ tags: Tag[] }>(tags)).tags[0].id
  await call(tags, { label: "tag", tone: "invalid" }, 400)
  const { tag } = await call<{ tag: Tag }>(tags, { label: "Device tag", tone: "blue" }, 201)
  const tagPath = tags + "/" + tag.id
  const bulk = "/calendar/events/bulk"
  const event = { tagId: tag.id, title: "Series", schedule: { kind: "allDay", startDate: "2027-04-03", endDate: "2027-04-04" } }
  for (const invalid of [null, { ...event, title: "" }, { ...event, notes: 42 }]) {
    await call(bulk, { events: [event, invalid] }, 400)
  }
  assert(!queryOne("SELECT 1 FROM calendar_events WHERE tag_id=?", [tag.id]))
  const created = await call<{ events: { seriesId: string }[] }>(bulk, { events: [event, { ...event, title: "Next" }] }, 201)
  assert(created.events[0].seriesId && created.events[0].seriesId === created.events[1].seriesId)
  await call(tagPath, { label: "Changed" }, 400, "PATCH")
  const { tag: changed } = await call<{ tag: Tag }>(tagPath, { version: tag.version, label: "Changed" }, 200, "PATCH")
  await call(tagPath, { version: tag.version, tone: "gray" }, 409, "PATCH")
  await call(tagPath, { version: tag.version, fallbackTagId }, 409, "DELETE")
  await call(tagPath, { version: changed.version }, 400, "DELETE")
  await call(tagPath, { version: changed.version, fallbackTagId: tag.id }, 400, "DELETE")
  const removed = await call<{ movedEventCount: number }>(tagPath, { version: changed.version, fallbackTagId }, 200, "DELETE")
  assert.equal(removed.movedEventCount, 2)
  await verifyDeviceAvatar(token)
  await verifyDeviceMemory(token)
  const { verifyMemoryV2 } = await import("../../application/memory-v2-contract.js")
  await verifyMemoryV2(Number(new URL(api).port), token)
}

async function verifyDeviceAvatar(token: string) {
  const path = "/v1/profile/avatar"
  const web = "/api/profile/avatar"
  await request(path + "?raw=1", { token, expected: 404 })
  for (const [type, header] of [["png", "89504e470d0a1a0a"], ["jpeg", "ffd8ff"], ["webp", "524946460400000057454250"]]) {
    const bytes = Buffer.from(header, "hex")
    const dataUrl = "data:image/" + type + ";base64," + bytes.toString("base64")
    const avatar = await request(path, { token, method: "PUT", body: { dataUrl } })
    assert.deepEqual(avatar, await request(web))
    assert.deepEqual(await request(path, { token }), avatar)
    const raw = await fetch(api + path + "?raw=1", { headers: { Authorization: "Bearer " + token } })
    assert.equal(raw.headers.get("content-type"), "image/" + type)
    assert.equal(raw.headers.get("x-content-type-options"), "nosniff")
    assert.deepEqual(Buffer.from(await raw.arrayBuffer()), bytes)
    const invalid = "data:image/" + type + ";base64," + bytes.subarray(0, -1).toString("base64")
    await request(path, { token, method: "PUT", body: { dataUrl: invalid }, expected: 400 })
  }
  const image = Buffer.alloc(256 * 1024 + 1)
  image.set([255, 216, 255])
  const body = { dataUrl: "data:image/jpeg;base64," + image.subarray(0, -1).toString("base64") }
  const saved = await request(path, { token, method: "PUT", body })
  await request(path, { token, method: "PUT", body: { dataUrl: "data:image/jpeg;base64," + image.toString("base64") }, expected: 400 })
  const tooLarge = await fetch(api + path, { method: "PUT", headers: {
    Authorization: "Bearer " + token, "Content-Type": "application/json",
  }, body: JSON.stringify(body).padEnd(350 * 1024 + 1) })
  assert.equal(tooLarge.status, 400)
  await request("/v1/projects", { token, body, expected: 413 })
  assert.deepEqual(await request(web), saved)
  await request(path, { token, method: "DELETE", origin: "https://untrusted.example", expected: 403 })
  await request(path, { token, method: "DELETE" })
  assert.deepEqual(await request(path, { token }), await request(web))
  await request(path + "?raw=1", { token, expected: 404 })
}

async function verifyDeviceMemory(token: string) {
  const get = <T = unknown>(path: string, expected = 200) => request<T>("/v1" + path, { token, expected })
  const post = <T = unknown>(path: string, body: unknown, expected = 200) => request<T>("/v1" + path, { token, body, expected })
  const date = "2027-05-05"
  const hiddenDay = "2027-05-06"
  const notes = "/daily-summaries"
  const proposals = "/memory/proposals"
  const hidden = "never-on-device"
  const add = (id: string, source: string, type: string, payload: object, metadata: object = {}, day = hiddenDay) =>
    run("INSERT INTO events(id,source,type,payload,metadata,timestamp) VALUES (?,?,?,?,?,?)",
      [id, source, type, JSON.stringify(payload), JSON.stringify(metadata), day + "T04:00:00.000Z"])
  add("public", "web", "message", { text: "study plan", other: hidden }, { other: hidden }, date)
  add("private-note", "web", "note", { text: hidden }, { visibility: "private" })
  add("hidden-reply", "system", "companion_reply", { text: hidden, in_reply_to: "private-note" })
  add("hidden-review", "web", "memory_proposal_reviewed", { source_event_id: "private-note" })
  add("restricted", "web", "message", { text: hidden }, { chat_scope: "workspace:00000000-0000-4000-8000-000000000001" })
  add("tg", "telegram", "message", { text: hidden, chat_id: 5678 })
  add("secret", "web", "message", { text: "api_key=" + hidden })
  add("local", "web", "message", { text: "C:/Users/" + hidden })
  add("internal", "system", "tick", { text: hidden })
  const visible = await get<{ event: { preview: string } }>("/events/public")
  assert.equal(visible.event.preview, "study plan")
  assert(!JSON.stringify(visible).includes(hidden))
  for (const id of ["private-note", "hidden-reply", "hidden-review", "restricted", "tg", "secret", "local", "internal", "missing"]) {
    await get("/events/" + id, 404)
  }
  for (const id of ["private-note", "tg", "public", "hidden-review"]) {
    const value = id === "public" ? "visible-value" : hidden
    run("INSERT INTO profile(id,key,value,source_event_id) VALUES (?,?,?,?)", [id, "key-" + id, JSON.stringify(value), id])
    run("INSERT INTO timeline_events(id,date,type,summary,source_event_id) VALUES (?,?,'insight',?,?)",
      [id, id === "public" ? date : hiddenDay, value, id])
    run(`INSERT INTO memory_proposals(id,source_event_id,proposal_type,proposal_key,proposed_value,confidence)
      VALUES (?,?,'profile',?,?,0.8)`, [id, id, "preference-" + id, JSON.stringify(value)])
  }
  run("INSERT INTO topics(id,name,summary) VALUES ('public','visible-topic','visible-value'),('secret','test','password=never-on-device')")
  run("INSERT INTO projects(id,source_event_id,name) VALUES ('private-project','private-note',?)", [hidden])
  await get("/projects/private-project", 404)
  await post("/projects/private-project/state", { status: "paused", reason: "try" }, 404)
  for (const path of ["/status", "/memory", "/memory/sources", "/memory/topics", "/memory/profile?state=all",
    "/memory/timeline", proposals + "?status=pending", "/reviews/daily?date=" + hiddenDay, "/projects", "/captures", "/bootstrap"]) {
    const json = JSON.stringify(await get(path))
    assert(!json.includes(hidden), "hidden data in " + path)
    if (path.startsWith("/memory") && path !== "/memory/sources") assert(json.includes("visible-value"), path)
  }
  assert.deepEqual(await get("/memory/sources"), await request("/api/memory/sources"))
  await get(proposals + "?status=bad", 400)
  const reason = "human review"
  for (const alias of ["review", "approve", "reject"]) {
    const id = "review-" + alias
    run(`INSERT INTO memory_proposals(id,source_event_id,proposal_type,proposal_key,proposed_value,confidence)
      VALUES (?,'public','profile',?,'"value"',0.9)`, [id, id])
    const path = proposals + "/" + id + "/" + alias
    const decision = alias === "reject" ? "reject" : "accept"
    await post(path, { decision, reason: " " }, 400)
    await post(path, { decision, reason: 12 }, 400)
    await post(path, { decision: alias === "review" ? "invalid" : decision === "accept" ? "reject" : "accept", reason }, 400)
    await post(proposals + "/private-note/" + alias, { decision, reason }, 404)
    const body = alias === "review" ? { decision, reason } : { reason }
    const result = await post<{ eventId: string; profile: unknown; proposal: { status: string } }>(path, body)
    assert.equal(result.proposal.status, decision === "accept" ? "accepted" : "rejected")
    assert.equal(Boolean(result.profile), decision === "accept")
    assert(queryOne("SELECT 1 FROM memory_proposals WHERE id=? AND review_event_id=? AND review_reason=?", [id, result.eventId, reason]))
    await post(path, body, 409)
  }
  assert(queryOne("SELECT 1 FROM profile WHERE id='public'"), "review must preserve other profile rows")
  assert(queryOne("SELECT 1 FROM memory_proposals WHERE id='private-note' AND status='pending'"))
  assert.equal(queryOne("SELECT payload FROM events WHERE id='public'").payload, JSON.stringify({ text: "study plan", other: hidden }))

  await get("/reviews/daily?date=2027-02-29", 400)
  await get(notes + "/2027-02-29", 400)
  await get(notes + "/" + date, 404)
  for (const path of [notes, notes + "/generate"]) {
    await post(path, { date: 2 }, 400)
    await post(path, { date: hiddenDay }, 404)
    const generated = await post<{ note: { date: string; summary: string } }>(path, { date })
    assert.equal(generated.note.date, date)
    assert.match(generated.note.summary, /study plan/)
    assert(!("archivePath" in generated.note))
    assert.deepEqual(await get(notes + "/" + date), { note: generated.note })
  }
  const review = await get<{ dailySummary: { date: string } }>("/reviews/daily?limit=2&date=" + date)
  assert.equal(review.dailySummary.date, date)
  await request("/api/daily-summaries", { body: { date: hiddenDay } })
  await get(notes + "/" + hiddenDay, 404)
  await post(notes + "/" + hiddenDay + "/archive", {}, 404)
  const archive = notes + "/" + date + "/archive"
  await post(archive, {}, 503)
  assert(dataDir)
  const vault = join(dataDir, "isolated-vault")
  mkdirSync(vault)
  config.obsidianVaultPath = vault
  try {
    const result = await post<{ status: string; archiveEventId: string }>(archive, {})
    assert.equal(result.status, "created")
    assert(queryOne("SELECT 1 FROM events WHERE id=? AND type='daily_note_exported'", [result.archiveEventId]))
    const page = await get<{ items: { date: string }[] }>(notes + "?limit=5&offset=0")
    assert.deepEqual(page.items.map(note => note.date), [date])
    for (const response of [result, page, await get(notes + "/" + date)]) {
      assert.doesNotMatch(JSON.stringify(response), /archivePath|relativePath|isolated-vault|never-on-device/)
    }
  } finally {
    config.obsidianVaultPath = ""
  }
}
