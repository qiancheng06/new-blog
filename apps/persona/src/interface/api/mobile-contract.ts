import assert from "node:assert/strict"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { join } from "node:path"

const dataDir = process.env.PERSONA_DATA_DIR
assert(dataDir && !existsSync(join(dataDir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock",
  "Run npm.cmd run contract:mobile to create an isolated test database")
const { initializeDb, queryOne, run } = await import("../../infra/db/pool.js")
const { startApiServer, stopApiServer } = await import("./server.js")

// Existing calendars can predate the reminder column. Initializing twice must preserve their data.
initializeDb()
run("ALTER TABLE calendar_events DROP COLUMN reminder")
run(`INSERT INTO calendar_events (id, title, tag_id, all_day, start_date, end_date)
     VALUES ('older', 'existing row', 'focus', 1, '2027-01-01', '2027-01-02')`)
initializeDb()
initializeDb()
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
  const response = await fetch(api + path, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(options.token ? { Authorization: "Bearer " + options.token } : {}),
      ...(options.origin ? { Origin: options.origin } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  assert.equal(response.status, options.expected ?? 200, "Unexpected HTTP status for " + path)
  assert.equal(response.headers.get("cache-control"), "no-store")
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

  const chat = { text: "mobile chat", requestId: "mobile-chat-1", conversationId: "telegram:1" }
  const chatScope = (eventId: string) => queryOne<{ scope: string }>(
    "SELECT json_extract(metadata, '$.conversation_id') AS scope FROM events WHERE id = ?", [eventId],
  )?.scope
  const first = await request<{ eventId: string; reply: string }>("/v1/chat", { token, body: chat })
  assert(first.reply)
  assert.equal(chatScope(first.eventId), `mobile:${session.deviceId}`)
  const replay = await request<{ eventId: string }>("/v1/chat", { token, body: chat })
  assert.equal(first.eventId, replay.eventId)
  await request("/v1/captures", { token, body: { type: "note", text: "mobile note" }, expected: 201 })
  const bootstrap = await request<{ deviceId: string; captures: { items: { text: string }[] } }>("/v1/bootstrap", { token })
  assert.equal(bootstrap.deviceId, session.deviceId)
  assert.equal(bootstrap.captures.items[0].text, "mobile note")

  run("UPDATE mobile_access_tokens SET expires_at = ?", [past])
  await request("/v1/calendar", { token, expected: 401 })
  const refreshed = await refresh(session.refreshToken)
  await refresh(session.refreshToken, 401)
  const rotated = await refresh(refreshed.refreshToken)
  await request("/v1/calendar", { token: refreshed.accessToken, expected: 401 })
  await request("/v1/session/revoke", { method: "POST", token: rotated.accessToken })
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
