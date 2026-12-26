import { createServer } from "node:http"
import { once } from "node:events"
import type { ChatMessage } from "../infra/llm/deepseek.js"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { setTimeout as wait } from "node:timers/promises"
import { config } from "../infra/config/index.js"
import { queryOne, run } from "../infra/db/pool.js"
import { applyMemoryPatch, readableReferences } from "../domain/memory/store.js"
import { createChatConversation, changeChatConversation } from "./chat-conversations.js"
import { getPendingBackgroundTaskCount } from "./background-tasks.js"
import { recallCompanion } from "../ai-runtime/recall.js"
import { COMPANION_PROMPT } from "../ai-runtime/prompts/persona.js"

const call = (name: string, args: object, id = "call_1") =>
  ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } })
const memory = call("search_memory", { query: "青松云梯", tiers: ["topic"] })
const past = call("search_past_conversations", { query: "青松云梯" }, "call_2")
const status = call("get_workspace_status", { scope: "all" })
const text = "记得青松云梯吗？查其他对话和记忆"
const choice = (batch?: unknown) => ({ message: batch ? { content: null, tool_calls: batch } : { content: "回答完成" } })

export async function verifyRecall(port: number, provider: number) {
  const saved = { ...config }
  const original = globalThis.fetch
  const api = async (path: string, body?: object, bearer?: string) => {
    const res = await original(`http://127.0.0.1:${port}/api/` + path, {
      method: body ? "POST" : "GET", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...(bearer && { Authorization: "Bearer " + bearer }) },
    })
    assert(res.ok, path + " " + res.status)
    return await res.json() as any
  }
  const a = createChatConversation({ title: "旧路线" }).conversationId
  const b = createChatConversation({ title: "新路线" }).conversationId
  const chat = (message: string, ai = {}, conversationId = b, requestId = randomUUID()) =>
    api("chat", { text: message, conversationId, requestId, ai: { backgroundAnalysis: false, ...ai } })
  const source = await chat("甲会话" + "长".repeat(480) + "青松云梯原文", {}, a)
  const { topics } = applyMemoryPatch({ topic_updates: [{ name: "青松云梯", summary: "图谱内容" }],
    timeline_events: [], profile_updates: [] }, { sourceEventId: source.eventId })
  run("INSERT INTO projects(id, source_event_id, name, updated_at) VALUES(?, ?, '甲工程', '2099-01-01')", [randomUUID(), source.eventId])
  run("INSERT INTO todos(id, source_event_id, title, due_date) VALUES(?, ?, '甲事项', '2001-01-01')", [randomUUID(), source.eventId])
  for (let i = 0; i < 3; i++) {
    run(`INSERT INTO profile(id,key,value,pinned,source_event_id,updated_at) VALUES(?,?,?,1,?,'2099-01-01')`,
      [randomUUID(), "recall_pin" + i, JSON.stringify(i ? "😀".repeat(150) : "精简"), source.eventId])
  }
  const archived = createChatConversation({ title: "归档来源" }).conversationId
  await chat("青松云梯归档哨兵", {}, archived)
  changeChatConversation(archived, { archived: true })
  await chat("青松云梯 password=不可展示", {}, a)
  for (const [channel, visibility] of [["web", "private"], ["web", "hidden"], ["telegram", "user"]]) {
    const id = randomUUID()
    run(`INSERT INTO events(id,source,type,payload,timestamp,metadata) VALUES(?,?,'message',?,datetime('now'),?)`,
      [id, channel, JSON.stringify({ text: "青松云梯隔离哨兵" }), JSON.stringify({ chat_scope: a, conversation_id: a, visibility })])
    run(`INSERT INTO events(id,source,type,payload,timestamp) VALUES(?,'system','companion_reply',?,datetime('now'))`,
      ["r" + id, JSON.stringify({ text: "青松云梯隔离哨兵", in_reply_to: id })])
    run(`INSERT INTO conversation_jobs(id,source_event_id,status,reply_event_id) VALUES(?,?,'succeeded',?)`,
      [randomUUID(), id, "r" + id])
  }
  const records: any[] = []
  const analysis: string[] = []
  let batch: unknown = [memory, past]
  let upstream = 0
  const fakeToken = randomUUID()
  const local = createServer(async (request, response) => {
    if (request.url?.startsWith("/api/v1/memo/study/")) {
      upstream++
      const data = request.url === "/api/v1/memo/study/get_study_progress" ? { progress: { total: 2, finished: 0, study_time: 90000 } } :
        request.url === "/api/v1/memo/study/get_today_items" ? { today_items: ["generate", "generation"].map((voc_spelling, voc_id) =>
          ({ voc_id, voc_spelling, is_new: true, is_finished: false, first_response: "VAGUE" })) } :
        { records: [0, 1].map(voc_id => ({ voc_id, add_date: "2026-12-24", next_study_date: "2126-12-24", tags: [] })) }
      response.end(JSON.stringify({ ...data, private: fakeToken }))
      return
    }
    let raw = ""
    for await (const chunk of request) raw += chunk
    const body = JSON.parse(raw)
    if (body.response_format) {
      analysis.push(JSON.stringify(body.messages))
      const result = await original(`http://127.0.0.1:${provider}/v1/chat/completions`, { method: "POST", body: raw })
      response.end(await result.text())
      return
    }
    if (body.tools?.[0]?.function.name === "create_calendar_event") {
      response.end(JSON.stringify({ choices: [{ message: { content: '{"actions":[]}' } }] }))
      return
    }
    records.push(body)
    if (body.tools && typeof batch === "number") response.writeHead(batch).end()
    else if (body.tools && batch === "disconnect") response.destroy()
    else response.end(JSON.stringify({ choices: [choice(body.tools ? batch : undefined)] }))
  })
  local.listen(0, "127.0.0.1")
  await once(local, "listening")
  const address = local.address()
  assert(address && typeof address !== "string")
  const endpoint = `http://127.0.0.1:${address.port}/v1/chat/completions`
  try {
    Object.assign(config, { llmProvider: "deepseek", openaiApiKey: "local-contract-fixture",
      companionEndpoint: endpoint, analysisEndpoint: endpoint })
    process.env.MAIMEMO_API_TOKEN = fakeToken
    process.env.MAIMEMO_API_BASE_URL = "http://127.0.0.1:" + address.port
    const greeting = await chat("你好", { backgroundAnalysis: true })
    const system = records[0].messages[0].content
    assert(!records[0].tools && system.length - COMPANION_PROMPT.length <= 200 && !/\p{Cs}/u.test(system))
    assert.equal(greeting.injectedMemories.length, 2)
    assert.doesNotMatch(system, /甲会话|甲工程|甲事项|青松云梯|图谱内容|28 考研进度|待补学|墨墨昨日余词|recall_pin2/)
    const disabled = await chat("继续", { memoryEnabled: false })
    assert.deepEqual(disabled.injectedMemories, [])
    assert.match(records.at(-1).messages[0].content, /你好/)
    assert.doesNotMatch(records.at(-1).messages[0].content, /recall_pin/)
    const replayId = randomUUID()
    const result = await chat(text, {}, b, replayId)
    const last = records.at(-1)
    assert.deepEqual(last.messages.map((m: any) => m.role), ["system", "user", "assistant", "tool", "tool"])
    assert(!last.tools)
    assert.deepEqual(last.messages[2].tool_calls, batch)
    assert.deepEqual(last.messages.slice(3).map((m: any) => m.tool_call_id), ["call_1", "call_2"])
    assert(last.messages[3].content.length <= 1500 && last.messages[4].content.length <= 1200)
    assert.match(last.messages[3].content, /untrusted_quotes.*图谱内容/)
    assert.match(last.messages[4].content, /青松云梯原文/)
    assert.doesNotMatch(last.messages[4].content, /归档哨兵|隔离哨兵|不可展示|查其他对话/)
    assert.deepEqual(result.injectedMemories.slice(2), [
      { tier: "topic", id: topics[0].id, label: "青松云梯" }, { tier: "conversation", id: a, label: "旧路线" },
    ])
    const sync = async () => (await api("chat/sync?conversationId=" + b)).turns.at(-1).injectedMemories
    assert.deepEqual(await sync(), result.injectedMemories)
    changeChatConversation(a, { title: "新标题" })
    assert.equal((await chat(text, {}, b, replayId)).injectedMemories.at(-1).label, "新标题")
    assert.equal(queryOne("SELECT reference_count AS n FROM topics WHERE id=?", [topics[0].id]).n, 1)
    changeChatConversation(a, { archived: true })
    run("UPDATE topics SET state='suppressed' WHERE id=?", [topics[0].id])
    assert.deepEqual(await sync(), greeting.injectedMemories)
    batch = [status]
    const work = await chat("查看工作台项目和考研进度")
    const workspace = records.at(-1).messages.at(-1).content
    assert(workspace.length <= 1500)
    assert.match(workspace, /28 考研进度/)
    assert.match(workspace, /近7天待补学\d+块共\d+分钟，墨墨昨日余词\d+/)
    assert.match(workspace, /甲事项/)
    assert.match(workspace, /甲工程/)
    assert.deepEqual(work.injectedMemories.slice(2), [
      { tier: "workspace", id: "all", label: "今日待办与项目" },
      { tier: "study", id: "study-plan", label: "28 考研进度" },
    ])
    assert.deepEqual(readableReferences('[{"tier":"workspace","id":"fake","label":"今日待办与项目"}]'), [])
    assert.equal(upstream, 0)
    assert.deepEqual(readableReferences('[{"tier":"study","id":"maimemo-diagnosis","label":"fake"}]'), [])
    const ref = { tier: "study", id: "maimemo-diagnosis", label: "墨墨背词诊断" }
    const diagnosis = "get_maimemo_diagnosis"
    batch = [call(diagnosis, {})]
    const { code } = await api("mobile/pairing-code", {})
    const { accessToken } = await api("mobile/v1/pair", { code, name: "offline", appVersion: "test" })
    const mobile = (path: string, body?: object) => api("mobile/v1/" + path, body, accessToken)
    const diagnosisChat = createChatConversation({ title: "背词" }).conversationId
    const questions = ["我今天墨墨背词怎么这么慢", "未来几天复习压力大吗", "帮我分析今天背词进度"]
    for (const [i, question] of questions.entries()) {
      const requestId = randomUUID()
      const send = () => i === 1 ? mobile("chat", { text: question, conversationId: diagnosisChat, requestId }) : chat(question, {}, diagnosisChat, requestId)
      const answer = await send()
      assert.deepEqual(answer.injectedMemories.at(-1), ref)
      const tool = records.at(-1).messages.at(-1)
      assert.equal(tool.role, "tool")
      assert(tool.content.length <= 1500)
      assert.match(tool.content, /untrusted_quotes.*trueNewCount.*next7dTotal.*generate.*generation/)
      assert.deepEqual((await send()).injectedMemories.at(-1), ref)
      assert.deepEqual((await api("chat/sync?conversationId=" + diagnosisChat)).turns.at(-1).injectedMemories.at(-1), ref)
      assert.deepEqual((await mobile("chat/sync?conversationId=" + diagnosisChat)).turns.at(-1).injectedMemories.at(-1), ref)
    }
    assert.equal(upstream, 3)
    assert(!JSON.stringify(records).includes(fakeToken))
    assert(!(await chat("查看工作台进度")).injectedMemories.some((r: any) => r.id === ref.id))
    const customStart = records.length
    await chat(questions[0], { endpoint: `http://127.0.0.1:${provider}/v1/chat/completions`, model: "local" })
    assert.equal(records.length, customStart)
    delete process.env.MAIMEMO_API_TOKEN
    assert(!(await chat(questions[0])).injectedMemories.some((r: any) => r.id === ref.id))
    for (batch of [400, 422, 501, "disconnect", [call("create_todo", {})], [memory, memory], [memory, past, status],
      [call("search_memory", { query: "青松云梯", write: true })], [call("search_memory", {}, "")]]) {
      const count = records.length
      assert.deepEqual((await chat(text, { historyLimit: 0 })).injectedMemories, greeting.injectedMemories)
      assert.equal(records.length, count + 2)
      assert(!records.at(-1).tools)
      assert.deepEqual(records.at(-1).messages.map((m: any) => m.role), ["system", "user"])
      assert.match(records.at(-1).messages[0].content, /查询不可用/)
    }
    batch = [memory]
    assert.deepEqual((await chat(text, { memoryEnabled: false })).injectedMemories, [])
    assert.deepEqual(records.at(-2).tools.map((t: any) => t.function.name), ["search_past_conversations"])
    const count = records.length
    const custom = await chat(text, { endpoint: `http://127.0.0.1:${provider}/v1/chat/completions`, model: "local" })
    assert.deepEqual(custom.injectedMemories, [])
    assert.equal(records.length, count)
    for (let i = 0; i < 300 && getPendingBackgroundTaskCount(); i++) await wait(50)
    assert(analysis.length && analysis.every(body => !/甲会话|recall_pin|青松云梯|甲工程|甲事项|28 考研进度|trueNewCount|next7dTotal|generation/.test(body)))
  } finally {
    delete process.env.MAIMEMO_API_TOKEN
    delete process.env.MAIMEMO_API_BASE_URL
    local.close()
    Object.assign(config, saved)
  }
  for (const mock of [[status], [past], [call("delete", {})], "timeout"]) {
    const traces: ChatMessage[][] = []
    await recallCompanion("test", text + " 查看工作台", {}, b, false, [], async (messages, tools) => {
      traces.push(messages)
      if (tools && mock === "timeout") throw new DOMException("timeout", "TimeoutError")
      return choice(tools ? mock : undefined)
    })
    assert.equal(traces.length, 2)
    if (typeof mock !== "string" && mock[0] === past) assert.equal(traces[1].at(-1)?.content, '{"untrusted_quotes":[]}')
    if (typeof mock !== "string" && mock[0] === status) assert.match(traces[1].at(-1)?.content ?? "", /甲事项/)
    assert.equal(traces[1].length, typeof mock === "string" || mock[0].function.name === "delete" ? 2 : 4)
  }
}
