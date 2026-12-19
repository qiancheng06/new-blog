import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { beginConversationJobAttempt, recoverInterruptedConversationJobs } from "../domain/conversation-job/store.js"
import { config } from "../infra/config/index.js"
import { initializeDb, queryOne, run, withTransaction } from "../infra/db/pool.js"
import type { ProviderRecord } from "./sprint-2-contract.js"
import type { syncChat } from "./chat-sync.js"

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
  const separate = await post("chat", { text: "secret-separate", conversationId: other, ai: { backgroundAnalysis: false } })
  assert.equal(separate.conversationId, "workspace:" + other)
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
    for (const marker of ["legacy-workspace", "legacy-mobile", "legacy-plain", web.reply]) assert(mobilePrompt.includes(marker))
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
  } finally {
    Object.assign(config, saved)
  }

  const draft = { text: "加待办：同步测试", requestId: randomUUID() }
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
