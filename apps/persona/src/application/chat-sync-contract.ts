import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { beginConversationJobAttempt, recoverInterruptedConversationJobs } from "../domain/conversation-job/store.js"
import { config } from "../infra/config/index.js"
import { initializeDb, queryOne, run, withTransaction } from "../infra/db/pool.js"
import type { ProviderRecord } from "./sprint-2-contract.js"
import type { syncChat } from "./chat-sync.js"
import type { listChatConversations } from "./chat-conversations.js"

type Page = ReturnType<typeof syncChat>

export async function verifyChatSync(port: number, provider: number, requests: ProviderRecord[]) {
  const api = `http://127.0.0.1:${port}/api/`
  const post = async (path: string, body: unknown, status = 200, token?: string) => {
    const response = await fetch(api + path, {
      method: "POST", headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: JSON.stringify(body),
    })
    assert.equal(response.status, status, path)
    return await response.json() as any
  }
  const read = async (params = "", status = 200) => {
    const response = await fetch(api + "chat/sync?" + params)
    assert.equal(response.status, status, params)
    assert.equal(response.headers.get("cache-control"), "no-store")
    return await response.json() as Page
  }
  const changes = (seq: number) => read("afterSeq=" + seq)
  for (const bad of ["limit=101", "limit=0", "limit=", "limit=1.1", "limit=1&limit=2", "afterSeq=-1",
    "afterSeq=1e3", "afterSeq=9007199254740992", "afterSeq=", "before=", "before=abcd", "before=e30",
    "conversationId=telegram:1", "conversationId=", "offset=1", "deviceId=abc"]) await read(bad, 400)
  await post("chat", { text: "invalid", conversationId: "mobile:" + randomUUID() }, 400)

  // Time ties span three pages. A later insert sorts inside the unvisited
  // range and must arrive through the change stream, not the old snapshot.
  const baseline = (await read()).latestSyncSeq
  const time = "2099-01-01T00:00:00.000Z"
  function seed(id: string, metadata: object = {}, source = "web", type = "message", text = id) {
    run("INSERT INTO events(id, source, type, payload, timestamp, metadata) VALUES(?,?,?,?,?,?)",
      [id, source, type, JSON.stringify({ text }), time, JSON.stringify(metadata)])
    run("INSERT INTO conversation_jobs(id, source_event_id) VALUES(?,?)", ["job-" + id, id])
    return "job-" + id
  }
  const tied = Array.from({ length: 6 }, (_, i) => seed("tie-" + i))
  const first = await read("limit=2&conversationId=personal:main")
  assert(first.hasMoreBefore && first.nextBeforeCursor)
  assert.deepEqual(first.turns.map(t => t.jobId), tied.slice(4))
  await read("before=" + first.nextBeforeCursor + "&afterSeq=0", 400)
  await read("before=" + first.nextBeforeCursor + "!", 400)
  const inserted = seed("tie-2b")
  const second = await read("limit=2&before=" + first.nextBeforeCursor)
  assert(second.nextBeforeCursor)
  const third = await read("limit=2&before=" + second.nextBeforeCursor)
  assert.deepEqual([...third.turns, ...second.turns, ...first.turns].map(t => t.jobId), tied)
  assert.deepEqual((await changes(first.latestSyncSeq)).turns.map(t => t.jobId), [inserted])
  const ids: string[] = []
  let after = baseline
  for (;;) {
    const page = await read("limit=2&afterSeq=" + after)
    for (const turn of page.turns) {
      assert.equal(turn.status, "queued")
      assert(turn.syncSeq > after)
      after = turn.syncSeq
      ids.push(turn.jobId)
    }
    assert.equal(page.nextAfterSeq, after)
    if (!page.hasMoreAfter) {
      assert.equal(page.latestSyncSeq, after)
      break
    }
    assert(after < page.latestSyncSeq)
  }
  assert.deepEqual(ids, [...tied, inserted])

  assert(beginConversationJobAttempt(tied[0]))
  const running = await changes(after)
  assert.deepEqual(running.turns.map(t => [t.jobId, t.status]), [[tied[0], "running"]])
  assert(recoverInterruptedConversationJobs() >= 7)
  const recovered = await changes(running.latestSyncSeq)
  assert.equal(recovered.turns.length, 7)
  assert.equal(new Set(recovered.turns.map(t => t.syncSeq)).size, 7)
  assert(recovered.turns.every(t => t.status === "failed" && t.errorMessage === "processing failed" && !t.replyEventId))
  await post("conversation-jobs/" + tied[0] + "/retry", {})
  const late = await changes(recovered.latestSyncSeq)
  assert.equal(late.turns.length, 1)
  assert.equal(late.turns[0].status, "succeeded")
  assert.equal(late.turns[0].jobId, tied[0])
  assert.match(late.turns[0].replyText!, /tie-0/)
  assert(late.turns[0].syncSeq >= recovered.latestSyncSeq + 3)

  const workspace = "workspace:" + randomUUID()
  const mobile = randomUUID()
  seed("legacy-workspace", { conversation_id: workspace })
  seed("legacy-mobile", { conversation_id: "mobile:" + mobile })
  seed("legacy-plain")
  seed("secret-telegram", {}, "telegram")
  seed("secret-note", {}, "web", "note")
  seed("secret-scope", { conversation_id: "telegram:12" })
  seed("secret-private", { visibility: "private" })
  seed("visible-source")
  for (const source of ["secret-private", "visible-source"]) {
    const reply = randomUUID()
    run(`INSERT INTO events(id, source, type, payload, timestamp, metadata)
      VALUES(?, 'system', 'companion_reply', ?, ?, ?)`,
    [reply, JSON.stringify({ text: "secret-answer", in_reply_to: source }), time,
      source === "visible-source" ? '{"visibility":"private"}' : '{}'])
    run("UPDATE conversation_jobs SET status='succeeded', reply_event_id=? WHERE source_event_id=?", [reply, source])
    run(`INSERT INTO chat_actions(id, source_event_id, reply_event_id, kind, draft_json, expires_at)
      VALUES(?, ?, ?, 'todo', '{"title":"secret-card"}', ?)`, [randomUUID(), source, reply, time])
  }
  const other = randomUUID()
  for (const conversationId of [other, "workspace:" + other, "", null, " personal:main", "telegram:1", "personal:invalid"]) {
    await post("chat", { text: "secret-separate", conversationId }, 400)
  }
  const legacy = await changes(late.latestSyncSeq)
  assert.deepEqual(legacy.turns.map(t => t.userText), ["legacy-workspace", "legacy-mobile", "legacy-plain", "visible-source"])
  assert(legacy.turns.every(t => t.clientRequestId === null && !t.replyText && !t.replyEventId && !t.actions.length))
  assert.equal(legacy.turns[1].origin.deviceId, mobile)
  assert.doesNotMatch(JSON.stringify(legacy), /secret-|metadata|payload/)
  assert.throws(() => withTransaction(() => { seed("uncommitted"); throw Error("rollback") }), /rollback/)
  initializeDb()
  assert.deepEqual(await changes(late.latestSyncSeq), legacy)
  assert.equal(queryOne("SELECT metadata FROM events WHERE id='legacy-plain'").metadata, "{}")

  const web = await post("chat", { text: "desktop-marker", ai: { backgroundAnalysis: false } })
  const pairing = await post("mobile/pairing-code", {}, 201)
  const session = await post("mobile/v1/pair", { code: pairing.code }, 201)
  const saved = { ...config }
  const endpoint = `http://127.0.0.1:${provider}/v1/chat/completions`
  const ai = { endpoint, model: "sync-fixture", backgroundAnalysis: false, memoryEnabled: false }
  const systemPrompt = (text: string) => {
    const record = requests.find(r => !r.body.tools && (r.body.messages as { content: string }[]).at(-1)?.content === text)
    assert(record)
    return (record.body.messages as { content: string }[])[0].content
  }
  try {
    Object.assign(config, { llmProvider: "hermes", hermesApiKey: "local-sync-fixture-001", hermesApiEndpoint: endpoint,
      analysisEndpoint: endpoint })
    const phoneText = "提醒我明天交周报 phone-marker"
    const phone = await post("mobile/v1/chat", { text: phoneText }, 200, session.accessToken)
    const mobilePrompt = systemPrompt(phoneText)
    assert(mobilePrompt.includes(web.reply))
    assert.doesNotMatch(mobilePrompt, /legacy-workspace|legacy-mobile|legacy-plain/)
    assert.doesNotMatch(mobilePrompt, /secret-(private|telegram|scope|answer|card|note|separate)/)
    await post("chat", { text: "web-follow-up", ai })
    assert(systemPrompt("web-follow-up").includes(phone.reply))
    const message = { text: "recover-marker", requestId: randomUUID() }
    const failure = await post("chat", { ...message, ai: { ...ai, endpoint: `http://127.0.0.1:${provider}/failure` } }, 500)
    assert.equal(failure.sourceEventId, failure.eventId)
    assert.equal(failure.jobId, failure.conversationJobId)
    assert.equal(failure.replyEventId, null)
    const failed = await changes(failure.syncSeq - 1)
    assert.equal(failed.turns[0].status, "failed")
    assert.doesNotMatch(JSON.stringify(failed), /private-provider-data|fixture|companion_error/)
    const retry = await post("chat", { ...message, ai })
    assert.equal(retry.jobId, failure.jobId)
    assert.equal(retry.duplicate, true)
    assert.deepEqual((await changes(failure.syncSeq)).turns.map(t => t.replyEventId), [retry.replyEventId])
    await verifyConversations(api, session, requests, endpoint)
  } finally {
    Object.assign(config, saved)
  }

  const draft = { text: "记一下：同步测试", requestId: randomUUID() }
  const pending = await post("chat", draft)
  const action = "chat/actions/" + pending.actions[0].actionId
  await post(action + "/dismiss", {}, 400)
  const body = { requestId: "dismiss-todo" }
  const [a, b] = await Promise.all([post(action + "/dismiss", body), post(action + "/dismiss", body)])
  assert.equal(a.eventId, b.eventId)
  assert.notEqual(a.duplicate, b.duplicate)
  await post(action + "/confirm", { requestId: "never-confirm" }, 409)
  const dismissed = await changes(pending.syncSeq)
  assert.equal(dismissed.turns.length, 1)
  assert.equal(dismissed.turns[0].actions[0].dismissedAt, a.dismissedAt)
  const replay = await post("chat", draft)
  assert.deepEqual(replay.actions, [])
  assert.equal(replay.syncSeq, dismissed.latestSyncSeq)
  assert.deepEqual((await changes(replay.syncSeq)).turns, [])
  assert.equal((await read()).turns.length, 30)
}

async function verifyConversations(
  base: string, session: { accessToken: string; deviceId: string }, records: ProviderRecord[], endpoint: string,
) {
  type List = ReturnType<typeof listChatConversations>
  type Result = { conversation: List["items"][number] }
  type Receipt = { jobId: string; syncSeq: number; reply: string; duplicate: boolean; conversationId: string }
  const main = "personal:main"
  const path = "chat/conversations"
  async function http<T = unknown>(
    route: string, method = "GET", body?: unknown, status = 200, headers: Record<string, string> = {},
  ) {
    const response = await fetch(base + route, {
      method, body: JSON.stringify(body), headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(route.startsWith("mobile/") && { Authorization: "Bearer " + session.accessToken }), ...headers,
      },
    })
    assert.equal(response.status, status, route)
    assert.equal(response.headers.get("cache-control"), "no-store")
    return await response.json() as T
  }
  const list = async (q = "", extra = "") => (await http<List>(path + "?q=" + encodeURIComponent(q) + extra)).items
  const create = async (body?: unknown) => (await http<Result>(path, "POST", body, 201)).conversation
  const patch = async (id: string, body: unknown) => (await http<Result>(path + "/" + id, "PATCH", body)).conversation
  const page = (id: string, params = "", status = 200) =>
    http<Page>("chat/sync?conversationId=" + encodeURIComponent(id) + params, "GET", undefined, status)
  const providerRequest = (text: string) => {
    const record = [...records].reverse().find(r =>
      !r.body.tools && (r.body.messages as { content: string }[]).at(-1)?.content === text)
    assert(record)
    return { prompt: (record.body.messages as { content: string }[])[0].content, session: record.session }
  }
  const ai = { endpoint, model: "multi-fixture", backgroundAnalysis: false, memoryEnabled: false }
  const hermes = { backgroundAnalysis: false }
  const send = (conversationId: string, text: string, requestId: string, options: object = ai, status = 200) =>
    http<Receipt>("chat", "POST", { conversationId, text, requestId, ai: options }, status)
  const phone = (conversationId: string, text: string) =>
    http<Receipt>("mobile/v1/chat", "POST", { conversationId, text, requestId: "phone-shared" })

  for (const [route, method] of [[path, "GET"], [path, "POST"], [path + "/" + main, "PATCH"], [path + "/" + main, "DELETE"]]) {
    await http(route, method, undefined, 403, { Origin: "https://untrusted.example" })
    await http(route, method, undefined, 403, { Authorization: "Bearer " + session.accessToken })
  }
  for (const params of ["limit=", "limit=0", "limit=101", "limit=2.5", "limit=1&limit=2", "q=a&q=b",
    "includeArchived=", "includeArchived=2", "includeArchived=0&includeArchived=1", "unknown=1"]) {
    await http(path + "?" + params, "GET", undefined, 400)
  }
  for (const body of [{ title: false }, { title: "x".repeat(61) }, { archived: false }, [], null]) {
    await http(path, "POST", body, 400)
  }
  const [original] = await list("", "&includeArchived=0&limit=100")
  assert(original.isDefault && original.title === "主对话" && original.titleSource === "default")
  for (const q of ["legacy-workspace", "legacy-mobile", "legacy-plain"]) assert.deepEqual(await list(q), [original])
  for (const q of ["secret-private", "secret-answer", "secret-card", "secret-telegram", "secret-note",
    "secret-scope", "secret-separate", "private-provider-data", session.deviceId]) assert.deepEqual(await list(q), [])
  const protectedMain = { error: "default_conversation_protected" }
  assert.deepEqual(await http(path + "/personal%3Amain", "PATCH", { title: "rollback", archived: true }, 400), protectedMain)
  assert.deepEqual(await http(path + "/" + main, "DELETE", undefined, 400), protectedMain)
  assert.deepEqual(await list("   "), [original])
  const renamed = await patch(main, { title: " 我的主对话 " })
  assert.equal(renamed.title, "我的主对话")
  assert.equal(renamed.titleSource, "manual")
  const mainPage = await page(main)
  assert(renamed.latestSyncSeq > mainPage.latestSyncSeq)
  const missing = "personal:" + randomUUID()
  const missingError = { error: "conversation_not_found" }
  assert.deepEqual(await page(missing, "", 404), missingError)
  assert.deepEqual(await send(missing, "unknown", "missing", ai, 404), missingError)
  assert.deepEqual(await http(path + "/" + missing, "PATCH", { title: "test" }, 404), missingError)
  assert.deepEqual(await http(path + "/" + missing, "DELETE", undefined, 404), missingError)

  const empty = await create()
  const a = empty.conversationId
  const manual = "😀".repeat(60)
  const b = (await create({ title: " " + manual + " " })).conversationId
  assert.equal((await create({ title: " \r\n " })).titleSource, "default")
  assert.deepEqual((await http<List>("mobile/v1/" + path + "?q=" + encodeURIComponent(manual))).items.map(c => c.conversationId), [b])
  for (const body of [{}, { title: "" }, { title: null }, { archived: 1 }, { title: manual + "x", archived: true },
    { title: "valid", archived: "false" }, { title: "valid", bad: 1 }]) {
    await http(path + "/" + a, "PATCH", body, 400)
  }
  // Even a valid chat_scope cannot make hidden inputs or derived replies visible.
  for (const [source, type, visibility] of [
    ["web", "message", "private"], ["telegram", "message", "user"], ["web", "note", "user"],
  ]) {
    const id = randomUUID()
    const metadata = JSON.stringify({ chat_scope: a, conversation_id: a, visibility })
    run("INSERT INTO events(id,source,type,payload,timestamp,metadata) VALUES(?,?,?,?,datetime('now'),?)",
      [id, source, type, JSON.stringify({ text: "forbidden-multi-" + source + type }), metadata])
    run("INSERT INTO events(id,source,type,payload,timestamp) VALUES(?,'system','companion_reply',?,datetime('now'))",
      ["r" + id, JSON.stringify({ text: "forbidden-multi-derived", in_reply_to: id })])
    run("INSERT INTO conversation_jobs(id,source_event_id,status,reply_event_id) VALUES(?,?,'succeeded',?)",
      ["j" + id, id, "r" + id])
    if (type === "message") {
      run("INSERT INTO profile(id,key,value,source_event_id,updated_at) VALUES(?,?,?,?,'2099-01-01')",
        [randomUUID(), "fixture-" + source, JSON.stringify("forbidden-multi-profile"), id])
      run("INSERT INTO timeline_events(id,date,type,summary,source_event_id) VALUES(?,'2099-01-01','insight',?,?)",
        [randomUUID(), "forbidden-multi-timeline", id])
    }
  }
  run("INSERT INTO profile(id,key,value,source_event_id,updated_at) VALUES(?,?,?,?,'2099-01-01')",
    [randomUUID(), "fixture-common", JSON.stringify("allowed-global-memory"), "legacy-plain"])
  assert.deepEqual((await list()).find(c => c.conversationId === a), empty)
  assert.deepEqual(await list("forbidden-multi"), [])
  assert.equal((await page(a)).latestSyncSeq, 0)
  const aText = "路线  \r\n \n " + "😀".repeat(22) + " alpha-first"
  const first = await send(a, "  " + aText + "  ", "shared")
  assert.equal(first.conversationId, a)
  const [auto] = await list("ALPHA-FIRST")
  assert.equal(auto.title, "路线 " + "😀".repeat(21))
  assert.equal(auto.titleSource, "auto")
  assert.equal(auto.turnCount, 1)
  assert.equal(auto.latestSyncSeq, first.syncSeq)
  assert.deepEqual(auto.lastOrigin, { channel: "web", label: "Workspace" })
  assert.deepEqual(await send(a, aText, "shared"), { ...first, duplicate: true })
  await send(a, "changed", "shared", ai, 409)
  assert.deepEqual(await list("alpha-first"), [auto])

  const aPhone = "提醒我明天交周报 alpha-phone"
  const cross = await phone(a, aPhone)
  const bText = "bravo-first"
  const second = await send(b, bText, "shared", hermes)
  assert.notEqual(second.jobId, first.jobId)
  const bPhone = "提醒我明天交周报 bravo-phone"
  await phone(b, bPhone)
  const legacy = await fetch(base + "conversations?conversationId=mobile:" + session.deviceId)
  assert.equal(legacy.status, 200)
  const oldHistory = await legacy.text()
  assert.match(oldHistory, /phone-marker/)
  assert.doesNotMatch(oldHistory, /alpha-phone|bravo-phone/)
  await send(a, "alpha-resume", "resume", hermes)
  await send(a, "alpha-rebuild", "custom")
  const aProvider = providerRequest(aPhone)
  const bProvider = providerRequest(bText)
  assert(aProvider.prompt.includes(first.reply))
  assert.doesNotMatch(aProvider.prompt + bProvider.prompt, /allowed-global-memory/)
  assert.doesNotMatch(aProvider.prompt, /forbidden-multi|secret-private|secret-telegram/)
  assert(!aProvider.prompt.includes(session.deviceId))
  assert.doesNotMatch(bProvider.prompt, /alpha-first|alpha-phone|forbidden-multi/)
  assert(aProvider.session && bProvider.session && aProvider.session !== bProvider.session)
  assert.equal(providerRequest(bPhone).session, bProvider.session)
  assert.equal(providerRequest("alpha-resume").session, aProvider.session)
  const rebuilt = providerRequest("alpha-rebuild").prompt
  assert(rebuilt.includes(cross.reply))
  assert.doesNotMatch(rebuilt, /bravo-|forbidden-multi/)
  const [hit] = await list("CUSTOM provider reply: 路线")
  assert.equal(hit.turnCount, 4)
  assert.equal(hit.title, auto.title)
  assert(!hit.lastMessagePreview?.includes("路线"))
  assert.deepEqual(await list("alpha-first"), [hit])
  const [fixed] = await list("bravo-first")
  assert.equal(fixed.title, manual)
  assert.equal(fixed.titleSource, "manual")
  assert.deepEqual(fixed.lastOrigin, { channel: "mobile", label: "Android" })
  assert(!JSON.stringify(fixed).includes(session.deviceId))
  assert.deepEqual(await page(main), mainPage)
  const snapshot = await page(a, "&limit=1")
  assert(snapshot.hasMoreBefore && snapshot.nextBeforeCursor)
  const before = "&before=" + snapshot.nextBeforeCursor
  const history = await page(a, before)
  assert.equal(history.turns.length, 3)
  assert(history.turns.every(t => t.conversationId === a))
  const delta = await page(a, "&afterSeq=0&limit=1")
  assert(delta.hasMoreAfter && delta.nextAfterSeq === first.syncSeq)
  const next = await page(a, "&afterSeq=" + delta.nextAfterSeq)
  assert.equal(next.turns.length, 3)
  assert(next.turns.every(t => t.conversationId === a))
  assert.equal(next.nextAfterSeq, snapshot.latestSyncSeq)
  const fail = await send(b, "bravo-retry", "resume", { ...ai, endpoint: new URL("/failure", endpoint).href }, 500)
  await page(b, before, 400)
  assert.equal((await page(b, "&afterSeq=" + fixed.latestSyncSeq)).turns[0].status, "failed")
  await patch(b, { archived: true })
  assert.deepEqual(await http("conversation-jobs/" + fail.jobId + "/retry", "POST", {}, 409),
    { error: "conversation_archived" })
  await patch(b, { archived: false })
  const retry = await send(b, "bravo-retry", "resume")
  assert(retry.duplicate && retry.jobId === fail.jobId && retry.syncSeq > fail.syncSeq)
  assert.doesNotMatch(providerRequest("bravo-retry").prompt, /alpha-|forbidden-multi/)
  assert.deepEqual(await page(a, "&limit=1"), snapshot)
  const edited = await patch(encodeURIComponent(a), { title: " 已重命名 " })
  assert.equal(edited.title, "已重命名")
  assert.equal(edited.titleSource, "manual")
  assert.deepEqual(await list("", "&limit=1"), [edited])
  const deletion = await http(path + "/" + a, "DELETE")
  const [archived] = await list("alpha-first", "&includeArchived=1")
  assert(archived.archivedAt && archived.latestSyncSeq > edited.latestSyncSeq)
  assert.deepEqual(deletion, { ok: true, conversationId: a, archivedAt: archived.archivedAt })
  assert.deepEqual(await list("alpha-first"), [])
  assert.deepEqual(await http(path + "/" + encodeURIComponent(a), "DELETE"), deletion)
  assert.deepEqual(await send(a, "archived", "archive", ai, 409), { error: "conversation_archived" })
  initializeDb()
  assert.deepEqual(await list("alpha-first", "&includeArchived=1"), [archived])
  assert.deepEqual(await page(a, before), history)
  assert.deepEqual(await page(a, "&afterSeq=" + snapshot.latestSyncSeq), {
    turns: [], latestSyncSeq: snapshot.latestSyncSeq, hasMoreAfter: false, nextAfterSeq: snapshot.latestSyncSeq,
  })
  const restored = await patch(a, { archived: false })
  assert.equal(restored.archivedAt, null)
  assert(restored.latestSyncSeq > archived.latestSyncSeq)
  await send(a, "alpha-after-restore", "archive")
  assert.equal((await list("alpha-after-restore"))[0].title, edited.title)
  assert.deepEqual(await page(main), mainPage)
}
