import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { buildPrompts } from "../ai-runtime/prompts/prompt-builder.js"
import { insertEvent } from "../domain/event/store.js"
import { createWorkspaceEvent } from "../domain/event/types.js"
import { applyMemoryPatch, searchMemory } from "../domain/memory/index.js"
import { config } from "../infra/config/index.js"
import { queryOne, run } from "../infra/db/pool.js"
import { callAnalysis, parseAnalysisResult } from "../infra/llm/deepseek.js"
import { ANALYSIS_RETRY_SECONDS, getPendingBackgroundTaskCount } from "./background-tasks.js"
import { handleConversationEvent } from "./conversation.js"
import { getCurrentDailySummaryDate } from "./daily-summary.js"
import type { ProviderRecord } from "./sprint-2-contract.js"

function client(port: number, token?: string) {
  const base = "http://127.0.0.1:" + port + "/api" + (token ? "/mobile/v1" : "")
  return async (path: string, body?: object, status = 200) => {
    const result = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    })
    assert.equal(result.status, status, path)
    return await result.json() as any
  }
}

async function waitUntil(check: () => unknown) {
  for (let i = 0; i < 350; i++) {
    if (check()) return
    await delay(50)
  }
  assert.fail("analysis did not settle")
}

// Exercise exactly the same contract with Web origin and device authorization.
export async function verifyMemoryV2(port: number, token?: string) {
  const request = client(port, token)
  const key = "report_style"
  const reason = "人工核对"
  const profilePath = "/memory/profile"
  const topicPath = "/memory/topics"
  const timePath = "/memory/timeline"
  const search = "/memory/search?q="
  await request(profilePath, { key, value: "", confidence: 0.1 }, 400)
  await request(profilePath, { key, value: "abc", confidence: 1.1 }, 400)
  await request(profilePath, { key, value: "password=hidden" }, 400)
  await request(profilePath, { key, value: "a", pinned: 1 }, 400)
  await request(profilePath + "?state=bad", undefined, 400)
  await request(timePath, { date: "2027-02-29", type: "shift", summary: "不存在" }, 400)
  const { profile } = await request(profilePath, { key, value: "结论先行", confidence: 0.95, pinned: true })
  assert.equal(profile.confidence, 0.95)
  assert.equal(profile.pinned, 1)
  assert.equal(profile.memory_tier, "profile")
  const pinned = await request(profilePath + "/pin", { key, pinned: false, reason })
  assert.equal(pinned.profile.pinned, 0)
  assert.equal(queryOne("SELECT type FROM events WHERE id=?", [pinned.eventId]).type, "memory_profile_pin")
  const edited = await request(profilePath + "/corrections", { key, value: "周报先写结论", reason })
  assert.equal(edited.profile.id, profile.id)
  await request(profilePath + "/pin", { key, pinned: true })
  const name = "织云观测"
  const { topic } = await request(topicPath, { name, summary: "猫和论文" })
  const topicEdit = await request(topicPath, { name, summary: "猫与论文 Rust AI" })
  assert.equal(topicEdit.topic.id, topic.id)
  assert.equal(topicEdit.topic.source_event_id, topicEdit.eventId)
  assert.equal((await request(topicPath + "/pin", { id: topic.id, pinned: true })).topic.pinned, 1)
  assert.equal((await request(topicPath + "/pin", { name, pinned: false })).topic.pinned, 0)
  const { timeline } = await request(timePath, { date: "2028-01-09", type: "milestone", summary: "织云观测完成" })
  for (const [path, id, filter, desired] of [
    [profilePath, profile.id, "key=report_style", "suppressed"],
    [topicPath, topic.id, "name=" + name, "archived"],
    [timePath, timeline.id, "date=2028-01-09&type=milestone", "suppressed"],
  ]) {
    const changed = await request(path + "/state", { id, state: desired, reason })
    const page = await request(path + "?" + filter + "&state=" + desired)
    assert.equal(page.total, 1)
    assert.equal(page.items[0].state_event_id, changed.eventId)
    assert.equal((await request(path + "?" + filter)).total, 0)
    assert.deepEqual(await request(path + "?" + filter + "&state=all&offset=1&limit=1"),
      { items: [], total: 1, limit: 1, offset: 1 })
    const query = search + (id === profile.id ? key : name)
    assert((await request(query + "&state=" + desired)).items.some((r: any) => r.entityId === id))
    assert(!(await request(query)).items.some((r: any) => r.entityId === id))
    await request(path + "/state", { id, state: "active", reason })
  }
  const matches = await request(search + name + "&limit=1&offset=1")
  assert.equal(matches.total, 2)
  assert.equal(matches.items.length, 1)
  assert.equal((await request(search + name + "&offset=99")).total, 2)
  assert.deepEqual(await request(search + name + "&limit=1&offset=1"), matches)

  const source = insertEvent(createWorkspaceEvent({ text: "手动设置冲突" }))
  const patch = (id: string, summary: string) => applyMemoryPatch({
    topic_updates: [{ name, summary }],
    timeline_events: [{ date: "2028-01-10", type: "insight", summary }],
    profile_updates: [{ key, value: summary, confidence: 0.2 }],
  }, { sourceEventId: id })
  const visible = patch(source.id, "可见证据")
  const conflict = visible.proposals[0]
  assert.equal(conflict.conflict_reason, "manual")
  assert.equal(conflict.previous_value, edited.profile.value)
  const id = insertEvent({ ...createWorkspaceEvent({ text: "机密证据" }), metadata: { visibility: "private" } }).id
  const derived = insertEvent({ source: "web", type: "memory_proposal_accepted", payload: { source_event_id: id },
    timestamp: new Date().toISOString(), metadata: {} })
  const tg = insertEvent({ ...createWorkspaceEvent({ text: "封闭证据" }), source: "telegram" })
  const other = insertEvent(createWorkspaceEvent({ text: "跨话题原文" }, { chatScope: "personal:" + randomUUID() }))
  const prompt = buildPrompts({ conversationId: "personal:main", recentEvents: [other, tg, derived, source] })
  assert.doesNotMatch(prompt.historyText, /跨话题原文|封闭证据|机密证据/)
  assert.doesNotMatch(prompt.historyText, /手动设置冲突/)
  const telegram = buildPrompts({ conversationId: "telegram:1" })
  assert.deepEqual(telegram.injectedMemories, [])
  assert.doesNotMatch(telegram.companionSystemPrompt, /周报先写结论|织云观测/)
  const projectId = randomUUID()
  run("INSERT INTO projects (id, source_event_id, name) VALUES (?, ?, '私有项目哨兵')", [projectId, tg.id])
  run("INSERT INTO todos (id, source_event_id, title, project_id) VALUES (?, ?, '私有任务哨兵', ?)", [randomUUID(), derived.id, projectId])
  run("UPDATE working_state SET current_project_id=? WHERE id='primary'", [projectId])
  assert.doesNotMatch(buildPrompts().companionSystemPrompt, /私有(项目|任务)哨兵/)
  run("UPDATE working_state SET current_project_id=NULL WHERE id='primary'")
  for (const hiddenId of [tg.id, id, derived.id]) {
    const hidden = patch(hiddenId, "泄漏哨兵")
    const hiddenTopic = hidden.topics[0].id
    assert.notEqual(hiddenTopic, topic.id)
    await request(topicPath + "/pin", { id: hiddenTopic, pinned: true }, 404)
    await request(topicPath + "/state", { id: hiddenTopic, state: "archived", reason }, 404)
    await request(timePath + "/state", { id: hidden.timelineEvents[0].id, state: "archived", reason }, 404)
  }
  assert.equal((await request(search + "泄漏哨兵&state=all")).total, 0)
  const topics = await request(topicPath + "?name=" + name + "&state=all")
  assert.equal(topics.total, 1)
  assert.equal(topics.items[0].message_count, 1)
  assert.equal(topics.items[0].summary, "可见证据")
  const conflictPath = "/memory/proposals/" + conflict.id + "/review"
  await request(conflictPath, { decision: "accept", proposedValue: [""] }, 400)
  await request(conflictPath, { decision: "accept", key: " " }, 400)
  const rejected = await request(conflictPath, { decision: "reject", key: "ignore", proposedValue: "irrelevant" })
  assert.equal(rejected.profile, null)
  assert.equal(rejected.proposal.review_reason, "用户手动确认")
  assert.equal(queryOne("SELECT value FROM profile WHERE id=?", [profile.id]).value, edited.profile.value)

  const chat = (text: string, requestId = randomUUID()) => request("/chat", { text, requestId })
  const confirm = (action: any, fields: object, status = 200) =>
    request("/chat/actions/" + action.actionId + "/confirm", { requestId: randomUUID(), ...fields }, status)
  const turn = await chat("记住偏好：reading_style=喜欢短句")
  const draft = turn.actions[0]
  assert(!queryOne("SELECT 1 FROM background_jobs WHERE source_event_id=?", [turn.eventId]))
  const pending = await confirm(draft, { directApply: false })
  const same = await confirm(draft, { directApply: true })
  assert.deepEqual(same, { ...pending, duplicate: true })
  assert(!queryOne("SELECT 1 FROM profile WHERE key='reading_style'"))
  const daily = (await request("/reviews/daily?limit=100")).pendingProposals.items.find((p: any) => p.id === pending.targetId)
  assert.equal(daily.confidence, 0.5)
  assert.equal(daily.sourceText, "记住偏好：reading_style=喜欢短句")
  const review = "/memory/proposals/" + pending.targetId + "/review"
  const accepted = await request(review, { decision: "accept", key: "reading_pref", proposedValue: ["短句"] })
  assert.equal(accepted.proposal.proposed_value, '"喜欢短句"')
  assert.equal(accepted.profile.key, "reading_pref")
  assert.equal(accepted.profile.value, '["短句"]')
  const audit = JSON.parse(queryOne("SELECT payload FROM events WHERE id=?", [accepted.eventId]).payload)
  assert.deepEqual(audit.applied_value, ["短句"])
  assert.equal(audit.applied_key, "reading_pref")
  await request(review, { decision: "accept" }, 409)
  const direct = (await chat("记住我以后周报习惯先写结论")).actions[0]
  if (token) await client(port)("/chat/actions/" + direct.actionId + "/confirm",
    { requestId: randomUUID(), directApply: true }, 404)
  const applied = await confirm(direct, { directApply: true })
  assert.equal(applied.directApply, true)
  assert.equal(queryOne("SELECT state FROM profile WHERE id=?", [applied.targetId]).state, "active")
  assert.deepEqual(await confirm(direct, { directApply: false }), { ...applied, duplicate: true })
  assert.equal(queryOne("SELECT count(*) AS n FROM events WHERE type='memory_profile_correction' AND json_extract(payload,'$.source_event_id')=?",
    [direct.sourceEventId]).n, 1)
  assert(!queryOne("SELECT 1 FROM memory_proposals WHERE source_event_id=?", [direct.sourceEventId]))
  await confirm((await chat("加待办：交答卷")).actions[0], { directApply: true }, 400)
  await confirm((await chat("记住我好像喜欢短句")).actions[0], { directApply: true }, 409)

  const requestId = randomUUID()
  const count = () => queryOne("SELECT reference_count AS n FROM profile WHERE id=?", [profile.id]).n
  const before = count()
  const final = await chat("解释一下织云观测", requestId)
  assert.deepEqual((await chat("解释一下织云观测", requestId)).injectedMemories, final.injectedMemories)
  const refs = async () => (await request("/chat/sync?limit=5&afterSeq=" + (final.syncSeq - 1))).turns.find((item: any) => item.jobId === final.jobId).injectedMemories
  const injected = await refs()
  assert.deepEqual(injected, final.injectedMemories)
  assert.deepEqual(injected[0], { tier: "profile", id: profile.id, label: key })
  assert(!JSON.stringify(injected).includes("泄漏哨兵"))
  assert.equal(count(), before + 1)
  assert(queryOne("SELECT last_referenced_at FROM profile WHERE id=?", [profile.id]).last_referenced_at)
  await request(profilePath + "/state", { id: profile.id, state: "suppressed", reason })
  assert(!(await refs()).some((item: any) => item.id === profile.id))
  assert.equal(patch(insertEvent(createWorkspaceEvent({ text: "补充" })).id, "覆盖").profile.length, 0)
  assert.equal(queryOne("SELECT state FROM profile WHERE id=?", [profile.id]).state, "suppressed")
  await waitUntil(() => !getPendingBackgroundTaskCount())
}

export async function verifyAnalysisV2(port: number, providerPort: number, requests: ProviderRecord[]) {
  const request = client(port)
  const saved = { ...config }
  const endpoint = "http://127.0.0.1:" + providerPort + "/v1/chat/completions"
  const key = "contract-analysis-key"
  const chat = (text: string) => request("/chat", { text, ai: { endpoint, model: "chat-only" } })
  try {
    await waitUntil(() => !getPendingBackgroundTaskCount())
    Object.assign(config, { llmProvider: "deepseek", analysisEndpoint: "http://127.0.0.1:" + providerPort + "/failure",
      analysisModel: "analysis-only", analysisApiKey: key, timeZone: "Pacific/Kiritimati" })
    const start = requests.length
    const note = await request("/captures", { type: "journal", text: "契约日记" }, 202)
    const message = await chat("提醒我明天交周报")
    assert.equal(message.actions[0].autoApplied, true)
    const memory = await chat("记住我以后周报习惯先写结论，提醒我交周报")
    assert.deepEqual(memory.actions.map((a: any) => a.kind).sort(), ["memoryProposal", "todo"])
    assert.equal(memory.actions.find((a: any) => a.kind === "todo").autoApplied, true)
    assert.deepEqual(queryOne("SELECT status, target_id FROM chat_actions WHERE id=?",
      [memory.actions.find((a: any) => a.kind === "memoryProposal").actionId]), { status: "pending", target_id: null })
    assert(!queryOne("SELECT 1 FROM background_jobs WHERE source_event_id=?", [memory.eventId]))
    assert.deepEqual(ANALYSIS_RETRY_SECONDS, [1, 2, 4])
    await waitUntil(() => !getPendingBackgroundTaskCount())
    const failed = await request("/analysis-jobs?status=failed&limit=100")
    const items = [note.capture.id, message.eventId].map(source => failed.items.find((row: any) => row.sourceEventId === source))
    assert(items.every(job => job?.attemptCount === 4 && job.errorCode === "analysis_error"))
    const calls = requests.slice(start).filter(call => call.body.model === "analysis-only")
    assert.equal(calls.length, 8)
    for (const call of calls) {
      assert.equal(call.authorization, "Bearer " + key)
      const messages = call.body.messages as Array<{ role: string; content: string }>
      assert.deepEqual(messages.map(message => message.role), ["system", "user"])
      assert(messages[0].content.includes(getCurrentDailySummaryDate()))
      assert(messages[0].content.includes(config.timeZone))
      assert(!messages[0].content.includes("2026-06-13"))
      assert(messages[1].content.startsWith("{") ? JSON.parse(messages[1].content).userMessage : ["契约日记", "提醒我明天交周报"].includes(messages[1].content))
    }
    config.analysisEndpoint = endpoint
    for (const job of items) {
      const path = "/analysis-jobs/" + job.id + "/retry"
      const retried = await request(path, {}, 202)
      assert.equal(retried.job.retryEventId, retried.retryEventId)
      await request(path, {}, 409)
      await waitUntil(() => queryOne("SELECT 1 FROM timeline_events WHERE source_event_id=?", [job.sourceEventId]))
      await request(path, {}, 409)
      assert.deepEqual(queryOne("SELECT count(*) AS n,type FROM timeline_events WHERE source_event_id=?", [job.sourceEventId]),
        { n: 1, type: "insight" })
    }
  } finally {
    Object.assign(config, saved)
  }
  for (const word of ["倾向", "好像", "不确定"]) {
    const result = await callAnalysis("contract", word + "喜欢紫色")
    assert.equal(result.memory_patch.profile_updates[0].cooling_required, true)
    result.memory_patch.topic_updates[0].summary = " "
    assert.equal(parseAnalysisResult(result).memory_patch.topic_updates[0].summary, undefined)
    const source = insertEvent(createWorkspaceEvent({ text: word + "喜欢紫色" }))
    const cooled = applyMemoryPatch(result.memory_patch, { sourceEventId: source.id })
    assert.equal(cooled.proposals[0]?.status, "pending")
  }

  let count = 0
  const dependencies = { callCompanion: async () => "收到", callAnalysis: async () => {
    count++
    return callAnalysis("contract", "注入分析")
  } }
  for (const text of ["日程：组会", "加待办：交论文", "记住偏好：简短"]) {
    await handleConversationEvent(createWorkspaceEvent({ text }), { dependencies })
  }
  await waitUntil(() => !getPendingBackgroundTaskCount())
  assert.equal(count, 2)
  run("CREATE TEMP TRIGGER fail_saving_card BEFORE INSERT ON chat_actions BEGIN SELECT RAISE(ABORT, 'test'); END")
  try {
    const result = await handleConversationEvent(createWorkspaceEvent({ text: "记住偏好：简短" }), { dependencies })
    assert.equal(result.companionReply, "收到")
    await waitUntil(() => !getPendingBackgroundTaskCount())
    assert.equal(count, 3)
  } finally { run("DROP TRIGGER fail_saving_card") }
}

export function verifyMemoryPolicy() {
  const write = (key: string, value: unknown, confidence: number) => applyMemoryPatch({
    profile_updates: [{ key, value, confidence }], topic_updates: [], timeline_events: [],
  }, { sourceEventId: insertEvent(createWorkspaceEvent({ text: key }, { chatScope: "personal:main" })).id })
  assert.equal(write("uncertain", "低置信", 0.29).profile.length, 0)
  write("interests", ["绘画", "绘画"], 0.6)
  assert.deepEqual(JSON.parse(write("interests", ["绘画", "阅读"], 0.7).profile[0].value), ["绘画", "阅读"])
  write("goals", "研究", 0.95)
  assert.equal(write("goals", "运动", 0.99).proposals[0].conflict_reason, "high_confidence")
  const pinned = write("core", "核心画像", 0.4).profile[0]
  run("UPDATE profile SET pinned=1 WHERE id=?", [pinned.id])
  assert.equal(write("core", "冲突", 0.9).proposals[0].conflict_reason, "pinned")
  const source = insertEvent(createWorkspaceEvent({ text: "检索契约" }))
  const { topics } = applyMemoryPatch({ profile_updates: [], timeline_events: [], topic_updates: [
    { name: "星河图谱", summary: "猫和论文 Rust AI" }, { name: "工作聚焦", summary: "当前主题" },
  ] }, { sourceEventId: source.id })
  for (const query of ["请问猫", "帮我分析一下论文", "为什么 Rust", "明天 AI", "猫", "论文",
    "请问今天能不能帮我分析一下" + "大规模计算机系统在复杂多变的环境里是否依然可以顺利运行" +
      "还有哪些可以变得更稳定的地方特别需要留意最后再看看星河图谱"]) {
    assert(searchMemory(query).some(item => item.entityId === topics[0].id), query)
  }
  run("UPDATE working_state SET active_topics='[\"工作聚焦\"]' WHERE id='primary'")
  const noMemory = buildPrompts({ memoryContextMaxChars: 0 })
  assert.deepEqual(noMemory.injectedMemories, [])
  const full = buildPrompts({ conversationId: "personal:main" })
  assert(full.injectedMemories.some(item => item.id === pinned.id))
  assert(full.injectedMemories.every(item => item.tier === "profile"))
  const small = buildPrompts({ conversationId: "personal:main", memoryContextMaxChars: 380 })
  assert(small.companionSystemPrompt.length - noMemory.companionSystemPrompt.length <= 380)
  assert(small.memoryText.includes("核心画像"))
  assert(!small.memoryText.includes("星河图谱"))
  assert(!small.injectedMemories.some(item => item.id === topics[0].id))
}
