import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { mock } from "node:test"
import { HIGHSCHOOL_3500_WORDS_RAW } from "../domain/study/data/wordlists.generated.js"

const dir = process.env.PERSONA_DATA_DIR
assert(dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-") &&
  !existsSync(join(dir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock", "Use run-contract.mjs")

delete process.env.MAIMEMO_API_TOKEN
const apiKey = "vp-" + randomUUID()

type Scenario = {
  finished: number
  total: number
  studyTimeMs: number
  words: Array<{ voc_id: string; voc_spelling: string; is_new: boolean; is_finished: boolean; first_response: string }>
  records: Array<{ voc_id: string; voc_spelling?: string; add_date: string; next_study_date?: string; tags: string[] | string;
    last_study_date?: string; first_study_date?: string; last_response?: string; study_count?: number }>
  recordsError?: boolean
  status?: number
  partialMissingRecord?: boolean
}

let scenario: Scenario = { finished: 0, total: 0, studyTimeMs: 0, words: [], records: [] }
let upstreamCalls = 0
let pause: { request: string; wait: () => Promise<void> } | undefined

function hold(request: string) {
  let start!: () => void, release!: () => void
  const started = new Promise<void>(resolve => { start = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  pause = { request, wait: () => { start(); return gate } }
  return { started, release }
}

const upstream = createServer(async (req, res) => {
  if (req.method !== "POST") return res.writeHead(404).end()
  upstreamCalls++
  for await (const _chunk of req) { /* drain */ }
  const sample = scenario
  if (pause && req.url?.endsWith(pause.request)) {
    const gate = pause
    pause = undefined
    await gate.wait()
  }
  if (sample.status && sample.status !== 200) return res.writeHead(sample.status).end()
  if (sample.recordsError && req.url?.endsWith("/query_study_records")) return res.writeHead(500).end()
  res.writeHead(200, { "Content-Type": "application/json" })
  if (req.url?.endsWith("/get_study_progress")) {
    return res.end(JSON.stringify({ data: { progress: { finished: sample.finished, total: sample.total, study_time: sample.studyTimeMs } } }))
  }
  if (req.url?.endsWith("/get_today_items")) {
    return res.end(JSON.stringify({ data: { today_items: sample.words } }))
  }
  if (req.url?.endsWith("/query_study_records")) {
    const records = sample.partialMissingRecord ? sample.records.slice(0, Math.max(0, sample.records.length - 1)) : sample.records
    return res.end(JSON.stringify({ data: { count: records.length, records } }))
  }
  res.writeHead(404).end()
})

upstream.listen(0, "127.0.0.1")
await once(upstream, "listening")
const upAddr = upstream.address()
assert(upAddr && typeof upAddr !== "string")
process.env.MAIMEMO_API_BASE_URL = `http://127.0.0.1:${upAddr.port}/open`

const { initializeDb, query, queryOne, run } = await import("../infra/db/pool.js")
const { resetMaimemoInMemoryState } = await import("../domain/study/maimemo.js")
const { startApiServer, stopApiServer } = await import("../interface/api/server.js")

initializeDb()
const server = startApiServer({ hostname: "127.0.0.1", port: 0 })
await once(server, "listening")
const apiAddr = server.address()
assert(apiAddr && typeof apiAddr !== "string")
const root = `http://127.0.0.1:${apiAddr.port}/api`
const m = "/mobile/v1"
const tauriOrigin = "http://tauri.localhost"

const ALLOWED_MODES = new Set([
  "normal_dual_track",
  "sunday_review_only",
  "avalanche_protect",
  "goal_completed",
  "unconfigured",
])

function assertValidMode(mode: unknown, context: string) {
  assert(typeof mode === "string" && ALLOWED_MODES.has(mode), `${context}: unexpected mode ${String(mode)}`)
}

async function call(path: string, body?: unknown, expected = 200, method = body !== undefined ? "POST" : "GET", token?: string, origin?: string) {
  const res = await fetch(root + path, {
    method,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(token && { Authorization: "Bearer " + token }),
      ...(origin && { Origin: origin }),
    },
  })
  assert.equal(res.status, expected, `${method} ${path} expected ${expected} got ${res.status}`)
  const data = await res.json() as any
  if (data?.todayPlan?.mode !== undefined) assertValidMode(data.todayPlan.mode, `${method} ${path} todayPlan.mode`)
  if (data?.vocabPlan?.mode !== undefined) assertValidMode(data.vocabPlan.mode, `${method} ${path} vocabPlan.mode`)
  return data
}

async function pair(platform: "windows" | "android") {
  const { code } = await call("/mobile/pairing-code", {}, 201)
  return (await call(m + "/pair", { code, platform, name: platform }, 201)).accessToken as string
}

function makeScenario(opts: {
  asOfDate: string
  newCount: number
  newFinished: number
  reviewCount: number
  reviewFinished: number
  trueNewCount: number
  studyMinutes: number
  dueTomorrow?: number
  partialMissingRecord?: boolean
}): Scenario {
  const words: Scenario["words"] = []
  const records: Scenario["records"] = []
  let idx = 1
  let trueNewRemaining = opts.trueNewCount
  const addDate = opts.asOfDate + "T01:00:00Z"
  const tomorrow = new Date(Date.parse(opts.asOfDate) + 86_400_000).toISOString().slice(0, 10)
  for (let i = 0; i < opts.newCount; i++) {
    const id = String(idx++)
    const isFinished = i < opts.newFinished
    let resp = "STUDY_RESPONSE_UNSPECIFIED"
    if (trueNewRemaining > 0) {
      resp = "VAGUE"
      trueNewRemaining--
    } else if (isFinished) {
      resp = "FAMILIAR"
    }
    words.push({
      voc_id: id,
      voc_spelling: i === 0 ? "exhibit" : i === 1 ? "exhibition" : `word${id}`,
      is_new: true,
      is_finished: isFinished,
      first_response: resp,
    })
    records.push({ voc_id: id, add_date: addDate, next_study_date: tomorrow, tags: [] })
  }
  for (let i = 0; i < opts.reviewCount; i++) {
    const id = String(idx++)
    const isFinished = i < opts.reviewFinished
    let resp = "STUDY_RESPONSE_UNSPECIFIED"
    if (trueNewRemaining > 0) {
      resp = "FORGET"
      trueNewRemaining--
    } else if (isFinished) {
      resp = "FAMILIAR"
    }
    words.push({ voc_id: id, voc_spelling: `rev${id}`, is_new: false, is_finished: isFinished, first_response: resp })
    records.push({ voc_id: id, add_date: addDate, next_study_date: tomorrow, tags: i < 2 ? ["STICKING"] : [] })
  }
  const extraDue = Math.max(0, (opts.dueTomorrow ?? 0) - records.length)
  for (let i = 0; i < extraDue; i++) {
    records.push({ voc_id: "due" + i, add_date: addDate, next_study_date: tomorrow, tags: [] })
  }
  return {
    finished: opts.newFinished + opts.reviewFinished,
    total: opts.newCount + opts.reviewCount,
    studyTimeMs: opts.studyMinutes * 60_000,
    words,
    records,
    partialMissingRecord: opts.partialMissingRecord,
  }
}

try {
  const winToken = await pair("windows")
  const androidToken = await pair("android")
  run("UPDATE mobile_access_tokens SET expires_at='2099-01-01T00:00:00.000Z'")

  // Saturday 2026-12-26 10:00+08:00
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-26T10:00:00+08:00") })

  // 1. Permissions & CORS/Tauri PUT preflight (learning APIs allow W + ALL valid M devices)
  await call(m + "/study/vocab-plan", undefined, 401)
  await call("/study/vocab-plan", undefined, 403, "GET", androidToken)
  await call("/study/vocab-plan", undefined, 403, "GET", undefined, "https://evil.example")
  for (const [path, origin] of [["/study/vocab-plan", "http://127.0.0.1:5173"], [m + "/study/vocab-plan", tauriOrigin]] as const) {
    const pre = await fetch(root + path, {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": "PUT" },
    })
    assert.equal(pre.status, 204)
    assert.match(pre.headers.get("access-control-allow-methods")!, /PUT/)
  }

  // 2. Mode 1: unconfigured (no Maimemo credentials) + defaults
  const unconfWeb = await call("/study/vocab-plan")
  const unconfAndroid = await call(m + "/study/vocab-plan", undefined, 200, "GET", androidToken)
  assert.deepEqual(unconfWeb, unconfAndroid)
  assert.equal(unconfWeb.config.enabled, true)
  assert.equal(unconfWeb.config.phase, "1A_screening_and_start")
  assert.equal(unconfWeb.config.trueNewDailyCap, 90)
  assert.equal(unconfWeb.config.foundationTrackMinutes, 50)
  assert.equal(unconfWeb.config.examTrackNewTarget, 35)
  assert.equal(unconfWeb.config.sundayReviewOnly, true)
  assert.equal(unconfWeb.config.sleepCutoff, "01:00")
  assert.equal(unconfWeb.config.targetMilestoneDate, "2027-03-01")
  assert.equal(unconfWeb.config.targetTotalWords, 4800)
  assert.equal(unconfWeb.todayPlan.mode, "unconfigured")
  assert.equal(unconfWeb.todayPlan.autoCompletion.completed, false)
  assert.equal(upstreamCalls, 0)

  // 3. Strict validation on PUT /study/vocab-plan
  for (const bad of [
    {},
    { unknownField: 1 },
    { phase: "invalid" },
    { trueNewDailyCap: 19 },
    { trueNewDailyCap: 201 },
    { sleepCutoff: "25:00" },
    { targetMilestoneDate: "2027-02-29" },
    { targetTotalWords: 50 },
  ]) {
    await call("/study/vocab-plan", bad, 400, "PUT")
  }

  // 4. Phase switching defaults vs explicit overrides (also allowed via Android M!)
  const customCap = await call(m + "/study/vocab-plan", { trueNewDailyCap: 110 }, 200, "PUT", androidToken)
  assert.equal(customCap.config.trueNewDailyCap, 110)
  assert.equal(customCap.config.examTrackNewTarget, 35)

  // Switch 1A -> 1B without examTrackNewTarget -> switches to 60 while keeping trueNewDailyCap=110!
  const to1B = await call("/study/vocab-plan", { phase: "1B_maintain_and_boost" }, 200, "PUT")
  assert.equal(to1B.config.phase, "1B_maintain_and_boost")
  assert.equal(to1B.config.examTrackNewTarget, 60)
  assert.equal(to1B.config.trueNewDailyCap, 110)

  // Switch 1B -> 1A WITH explicit examTrackNewTarget=42 -> honors explicit 42!
  const to1AExplicit = await call(m + "/study/vocab-plan", { phase: "1A_screening_and_start", examTrackNewTarget: 42 }, 200, "PUT", winToken, tauriOrigin)
  assert.equal(to1AExplicit.config.phase, "1A_screening_and_start")
  assert.equal(to1AExplicit.config.examTrackNewTarget, 42)

  // Switch to custom -> preserves existing values
  const toCustom = await call("/study/vocab-plan", { phase: "custom" }, 200, "PUT")
  assert.equal(toCustom.config.phase, "custom")
  assert.equal(toCustom.config.examTrackNewTarget, 42)

  // Reset to 1A default (examTrackNewTarget=35, trueNewDailyCap=90)
  const reset1A = await call("/study/vocab-plan", { phase: "1A_screening_and_start", trueNewDailyCap: 90 }, 200, "PUT")
  assert.equal(reset1A.config.examTrackNewTarget, 35)
  assert.equal(reset1A.config.trueNewDailyCap, 90)

  // Configure Maimemo static key for deterministic scenarios
  await call("/integrations/maimemo/config", { apiKey }, 200, "PUT")

  // 5. Mode 2: normal_dual_track + real pace vs 1.5 min fallback + 4 tracks + watch riskBanner
  // First test 1.5 min fallback (finished=0, studyMinutes=0, 40 words)
  scenario = makeScenario({ asOfDate: "2026-12-26", newCount: 30, newFinished: 0, reviewCount: 10, reviewFinished: 0, trueNewCount: 0, studyMinutes: 0 })
  const fallbackPlan = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.equal(fallbackPlan.mode, "normal_dual_track")
  assert.equal(fallbackPlan.autoCompletion.estimatedRemainingMinutes, 60, "40 words * 1.5 min fallback = 60")
  assert.equal(fallbackPlan.tracks.length, 4)
  assert.deepEqual(fallbackPlan.tracks.map((t: any) => t.id), ["foundation_3500", "exam_core", "anti_forgetting_review", "cognate_wrapup"])
  assert.equal(fallbackPlan.riskBanner, null)

  // Now test real pace (finished=20, studyMinutes=20 -> 1.0 min/word, remaining=20 -> 20 min) + watch banner (dueTomorrow=160)
  scenario = makeScenario({ asOfDate: "2026-12-26", newCount: 30, newFinished: 15, reviewCount: 10, reviewFinished: 5, trueNewCount: 12, studyMinutes: 20, dueTomorrow: 160 })
  const normalPlan = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.equal(normalPlan.mode, "normal_dual_track")
  assert.equal(normalPlan.autoCompletion.percent, 50)
  assert.equal(normalPlan.autoCompletion.completed, false)
  assert.equal(normalPlan.autoCompletion.studyMinutes, 20)
  assert.equal(normalPlan.autoCompletion.estimatedRemainingMinutes, 20, "real pace 1 min/word * 20 remaining = 20")
  assert.equal(normalPlan.riskBanner.level, "watch")
  assert(normalPlan.riskBanner.reasons.length > 0 && normalPlan.riskBanner.action.length > 0)

  // Verify GET /study/overview makes ZERO upstream requests and includes compact vocabPlan + 15-min auto-checkin!
  const callsBeforeOverview = upstreamCalls
  const overviewSat = await call("/study/overview")
  assert.equal(upstreamCalls, callsBeforeOverview, "overview must never trigger upstream requests")
  assert.equal(overviewSat.vocabPlan.mode, "normal_dual_track")
  assert.equal(overviewSat.vocabPlan.checkedInToday, true, "20 min >= 15 min qualifies as auto-checkin!")
  assert.equal(overviewSat.streakDays, 1, "15+ min Maimemo study counts into streakDays without manual block!")

  // Verify English-1 outline node autoTrackedBy:'maimemo' while non-vocab nodes keep manual 3-step checkboxes!
  const englishSubject = overviewSat.subjects.find((s: any) => s.key === "english1")
  const mathSubject = overviewSat.subjects.find((s: any) => s.key === "math1")
  assert(englishSubject.weightedProgressPercent > 0, "english1 progress automatically advances from Maimemo check-in")
  assert.equal(englishSubject.weekDoneMinutes, 20)
  assert.equal(englishSubject.totalDoneMinutes, 20)

  const engOutline = await call("/study/outline?subjectId=" + englishSubject.id)
  assert.equal(engOutline.nodes[0].title, "词汇双轨（墨墨联动）")
  assert.equal(engOutline.nodes[0].autoTrackedBy, "maimemo")
  assert(engOutline.nodes[0].autoProgress.percent > 0)
  assert.equal(engOutline.nodes[0].lectureDone, false, "must not fabricate manual checkboxes")
  assert.equal(engOutline.nodes[1].title, "语法与长难句")
  assert.equal(engOutline.nodes[1].autoTrackedBy, null)
  assert.equal(engOutline.nodes[2].title, "真题阅读与写作")
  assert.equal(engOutline.nodes[2].autoTrackedBy, null)
  // Non-vocab nodes still use 3-step manual checkboxes
  const patchedGrammar = await call("/study/outline/nodes/" + engOutline.nodes[1].id, { lectureDone: true }, 200, "PATCH")
  assert.equal(patchedGrammar.node.lectureDone, true)
  assert.equal(patchedGrammar.node.autoTrackedBy, null)
  // Other subjects have autoTrackedBy: null
  const mathOutline = await call("/study/outline?subjectId=" + mathSubject.id)
  assert(mathOutline.nodes.every((n: any) => n.autoTrackedBy === null))

  // Deduplication with manual study_block on the SAME study day (2026-12-26)
  await call("/study/blocks", {
    subjectId: englishSubject.id,
    date: "2026-12-26",
    startsAt: "2026-12-26T14:00:00+08:00",
    endsAt: "2026-12-26T15:00:00+08:00",
    status: "done",
  }, 201)
  const dedupOverview = await call("/study/overview")
  assert.equal(dedupOverview.streakDays, 1, "same-day block + Maimemo checkin deduplicate to 1 streak day")
  const engAfterBlock = dedupOverview.subjects.find((s: any) => s.key === "english1")
  assert.equal(engAfterBlock.weekDoneMinutes, 60, "same-day 60m block + 20m Maimemo deduplicates to max(60,20)=60")

  // 6. Mode 3: avalanche_protect (dueTomorrow >= 250) pauses new words
  scenario = makeScenario({ asOfDate: "2026-12-26", newCount: 20, newFinished: 0, reviewCount: 30, reviewFinished: 0, trueNewCount: 5, studyMinutes: 5, dueTomorrow: 260 })
  const avalanchePlan = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.equal(avalanchePlan.mode, "avalanche_protect")
  assert.equal(avalanchePlan.riskBanner.level, "avalanche_risk")
  assert.equal(avalanchePlan.tracks.find((t: any) => t.id === "foundation_3500").status, "paused_by_risk")
  assert.equal(avalanchePlan.tracks.find((t: any) => t.id === "exam_core").status, "paused_by_risk")
  assert.equal(avalanchePlan.tracks.find((t: any) => t.id === "exam_core").recommendedWords, 0)

  // 7. Zero-target, partial, and error data MUST NOT falsely report completed!
  scenario = { finished: 0, total: 0, studyTimeMs: 0, words: [], records: [] }
  const zeroPlan = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.notEqual(zeroPlan.mode, "goal_completed")
  assert.equal(zeroPlan.autoCompletion.completed, false)
  assert.equal(zeroPlan.autoCompletion.percent, 0)

  scenario = makeScenario({ asOfDate: "2026-12-26", newCount: 10, newFinished: 10, reviewCount: 0, reviewFinished: 0, trueNewCount: 5, studyMinutes: 10, partialMissingRecord: true })
  const partialPlan = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.equal(partialPlan.partial, true)
  assert.equal(partialPlan.degraded, true)
  assert.notEqual(partialPlan.mode, "goal_completed")
  assert.equal(partialPlan.autoCompletion.completed, false)
  assert(partialPlan.autoCompletion.percent < 100)

  // 8. Shanghai 03:00 boundary & Mode 4: sunday_review_only!
  // Sunday 2026-12-27 02:59:59+08:00 is STILL Saturday study day (2026-12-26)!
  mock.timers.setTime(Date.parse("2026-12-27T02:59:59+08:00"))
  scenario = makeScenario({ asOfDate: "2026-12-26", newCount: 20, newFinished: 5, reviewCount: 10, reviewFinished: 0, trueNewCount: 4, studyMinutes: 5 })
  const beforeCutoff = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.equal(beforeCutoff.currentStudyDate, "2026-12-26")
  assert.equal(beforeCutoff.dayOfWeek, 6)
  assert.equal(beforeCutoff.mode, "normal_dual_track")

  // Cross 03:00 -> Sunday 2026-12-27!
  mock.timers.setTime(Date.parse("2026-12-27T03:00:00+08:00"))
  scenario = makeScenario({ asOfDate: "2026-12-27", newCount: 10, newFinished: 0, reviewCount: 20, reviewFinished: 5, trueNewCount: 2, studyMinutes: 4 })
  const sundayPlan = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.equal(sundayPlan.currentStudyDate, "2026-12-27")
  assert.equal(sundayPlan.dayOfWeek, 7)
  assert.equal(sundayPlan.mode, "sunday_review_only")
  assert.equal(sundayPlan.tracks.find((t: any) => t.id === "foundation_3500").status, "paused_by_risk")
  assert.equal(sundayPlan.tracks.find((t: any) => t.id === "exam_core").recommendedWords, 0)
  // On Sunday with only 4 min and not completed -> streakDays on Sunday is 0 (Saturday not yet extended to Sunday)
  assert.equal((await call("/study/overview")).streakDays, 0)

  // Mode 5: goal_completed on Sunday (< 15 min, e.g. 10 min, but ALL words finished -> auto-checkin extends streak to 2!)
  scenario = makeScenario({ asOfDate: "2026-12-27", newCount: 0, newFinished: 0, reviewCount: 20, reviewFinished: 20, trueNewCount: 5, studyMinutes: 10 })
  const completedPlan = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.equal(completedPlan.mode, "goal_completed")
  assert.equal(completedPlan.autoCompletion.completed, true)
  assert.equal(completedPlan.autoCompletion.percent, 100)
  assert.equal(completedPlan.autoCompletion.estimatedRemainingMinutes, 0)

  const overviewSun = await call("/study/overview")
  assert.equal(overviewSun.streakDays, 2, "Saturday + Sunday Maimemo goal completion = 2 consecutive days!")
  assert.equal(overviewSun.vocabPlan.checkedInToday, true)
  assert.equal(overviewSun.vocabPlan.checkedInDays, 2)

  // Repeated queries and restart (initializeDb) MUST NOT double-count or overwrite manual history!
  initializeDb()
  const overviewSunAgain = await call("/study/overview")
  assert.equal(overviewSunAgain.streakDays, 2)
  assert.equal(overviewSunAgain.vocabPlan.checkedInDays, 2)
  const engOutlineAfterRestart = await call("/study/outline?subjectId=" + englishSubject.id)
  assert.equal(engOutlineAfterRestart.nodes[1].lectureDone, true, "manual history preserved across restart")
  assert.equal(engOutlineAfterRestart.nodes[0].autoTrackedBy, "maimemo")
  assert.equal(engOutlineAfterRestart.nodes[0].autoProgress.checkedInDays, 2)

  // 9. Disabled behavior (enabled: false): mode stays strictly 'unconfigured' within the 5-enum contract!
  const callsBeforeDisable = upstreamCalls
  const checkinsBeforeDisable = queryOne("SELECT count(*) n FROM study_vocab_daily_checkins").n
  const disabledRes = await call("/study/vocab-plan", { enabled: false }, 200, "PUT")
  assert.equal(disabledRes.config.enabled, false)
  assert.equal(disabledRes.todayPlan.mode, "unconfigured")
  assert.equal(disabledRes.todayPlan.dataStatus, "disabled")
  assert.match(disabledRes.todayPlan.headline, /已主动停用/)
  assert.doesNotMatch(disabledRes.todayPlan.headline, /尚未配置|失效|丢失/)
  assert.deepEqual(disabledRes.todayPlan.tracks, [])
  assert.equal(upstreamCalls, callsBeforeDisable, "disabled vocab plan must not call upstream")

  // GET /study/vocab-plan while disabled returns identical unconfigured mode without touching upstream or authMode
  const disabledGet = await call("/study/vocab-plan?refresh=1")
  assert.deepEqual(disabledGet, disabledRes)
  assert.equal(upstreamCalls, callsBeforeDisable, "GET /study/vocab-plan?refresh=1 while disabled must not call upstream")
  const maimemoCfgWhileDisabled = await call("/integrations/maimemo/config")
  assert.equal(maimemoCfgWhileDisabled.authMode, "static_key", "disabling vocab plan must not alter real authMode")
  assert.equal(maimemoCfgWhileDisabled.configured, true)

  const disabledOverview = await call("/study/overview")
  assert.equal(disabledOverview.vocabPlan.enabled, false)
  assert.equal(disabledOverview.vocabPlan.mode, "unconfigured")
  assert.equal(disabledOverview.vocabPlan.dataStatus, "disabled")
  assert.match(disabledOverview.vocabPlan.headline, /已主动停用/)
  assert.equal(disabledOverview.streakDays, 0, "disabled vocab plan stops Maimemo auto-checkin settlement")
  assert.equal(queryOne("SELECT count(*) n FROM study_vocab_daily_checkins").n, checkinsBeforeDisable, "disabling preserves existing records")

  // Re-enable restores history seamlessly
  await call("/study/vocab-plan", { enabled: true }, 200, "PUT")
  assert.equal((await call("/study/overview")).streakDays, 2)

  // 10. Real production numbers integration (2026-12-27 00:54+08:00 -> study day 2026-12-26)
  // Switch to a fresh account & clear static blocks to verify zero cross-account leakage,
  // loose cap (total=400 vs 77 items), weekSummary consistency, overview/vocab-plan parity across Web & Mobile,
  // process restart persistence, partial parity, legacy fallback, and completion without track reversal.
  const apiKey2 = "vp2-" + randomUUID()
  await call("/integrations/maimemo/config", { apiKey: apiKey2 }, 200, "PUT")
  run("DELETE FROM study_blocks")
  mock.timers.setTime(Date.parse("2026-12-27T00:54:00+08:00"))

  // Account switch isolation: new account has no local snapshot yet -> zero leakage from apiKey1
  const callsBeforeSwitchedOverview = upstreamCalls
  const switchedOverview = await call("/study/overview")
  assert.equal(upstreamCalls, callsBeforeSwitchedOverview, "overview must remain read-only after account switch")
  assert.equal(switchedOverview.vocabPlan.currentStudyDate, "2026-12-26")
  assert.equal(switchedOverview.vocabPlan.dataStatus, "stale")
  assert.equal(switchedOverview.vocabPlan.autoCompletion.finishedWords, 0)
  assert.equal(switchedOverview.vocabPlan.autoCompletion.maimemoTotalWords, 0)
  assert.equal(switchedOverview.weekSummary.doneMinutes, 0)
  assert.equal(switchedOverview.weekSummary.activeTargetMinutes, 420)

  // Real scenario: finished=50, total=400, study_time=3900000 (65m), 77 items (13 new 0 fin + 64 review 50 fin -> 14 review unfinished)
  scenario = {
    ...makeScenario({
      asOfDate: "2026-12-26",
      newCount: 13,
      newFinished: 0,
      reviewCount: 64,
      reviewFinished: 50,
      trueNewCount: 25,
      studyMinutes: 65,
    }),
    total: 400,
    finished: 50,
    studyTimeMs: 3900000,
  }
  const realVocabWeb = await call("/study/vocab-plan?refresh=1")
  const realVocabWin = await call(m + "/study/vocab-plan", undefined, 200, "GET", winToken, tauriOrigin)
  const realVocabAndroid = await call(m + "/study/vocab-plan", undefined, 200, "GET", androidToken)
  assert.equal(realVocabWeb.todayPlan.currentStudyDate, "2026-12-26")
  assert.equal(realVocabWeb.todayPlan.dataStatus, "ok")
  assert.equal(realVocabWeb.todayPlan.partial, false)
  assert.equal(realVocabWeb.todayPlan.degraded, false)
  assert.equal(realVocabWeb.todayPlan.mode, "normal_dual_track")
  assert.equal(realVocabWeb.todayPlan.tracks.reduce((sum: number, t: any) => sum + t.recommendedMinutes, 0), 123)
  assert.deepEqual(realVocabWeb.todayPlan.autoCompletion, {
    percent: 53,
    completed: false,
    finishedWords: 50,
    totalPlannedWords: 154,
    remainingWords: 104,
    maimemoTotalWords: 400,
    maimemoFinishedWords: 50,
    trueNewCount: 25,
    trueNewCap: 90,
    studyMinutes: 65,
    estimatedRemainingMinutes: 58,
  })
  assert.deepEqual(realVocabWin.todayPlan.autoCompletion, realVocabWeb.todayPlan.autoCompletion)
  assert.deepEqual(realVocabAndroid.todayPlan.autoCompletion, realVocabWeb.todayPlan.autoCompletion)

  // Overview on BOTH Web & Mobile (ZERO extra upstream calls) must match vocab-plan autoCompletion identically!
  const callsBeforeRealOverview = upstreamCalls
  const realOverviewWeb = await call("/study/overview")
  const realOverviewMobile = await call(m + "/study/overview", undefined, 200, "GET", androidToken)
  assert.equal(upstreamCalls, callsBeforeRealOverview, "overview must not trigger upstream requests")
  assert.deepEqual(realOverviewWeb.vocabPlan.autoCompletion, realVocabWeb.todayPlan.autoCompletion)
  assert.deepEqual(realOverviewMobile.vocabPlan.autoCompletion, realVocabWeb.todayPlan.autoCompletion)
  assert.equal(realOverviewWeb.vocabPlan.mode, realVocabWeb.todayPlan.mode)
  assert.equal(realOverviewWeb.vocabPlan.dataStatus, "ok")
  assert.equal(realOverviewWeb.vocabPlan.degraded, false)
  assert.equal(realOverviewWeb.weekSummary.doneMinutes, 65, "0 static blocks + 65m english1 MaiMemo => weekSummary.doneMinutes=65")
  assert.equal(
    realOverviewWeb.weekSummary.doneMinutes,
    realOverviewWeb.subjects.reduce((sum: number, s: any) => sum + s.weekDoneMinutes, 0),
  )
  assert.equal(realOverviewWeb.weekSummary.activeTargetMinutes, 420)
  assert.deepEqual(realOverviewMobile.weekSummary, realOverviewWeb.weekSummary)

  // Process restart (in-memory cache cleared, SQLite preserved): overview still matches vocab-plan bit-for-bit with 0 upstream calls!
  resetMaimemoInMemoryState()
  initializeDb()
  const callsAfterRestart = upstreamCalls
  const overviewAfterRestart = await call("/study/overview")
  assert.equal(upstreamCalls, callsAfterRestart)
  assert.deepEqual(overviewAfterRestart.vocabPlan.autoCompletion, realVocabWeb.todayPlan.autoCompletion)
  assert.equal(overviewAfterRestart.vocabPlan.dataStatus, "ok")
  assert.equal(overviewAfterRestart.vocabPlan.degraded, false)

  // Same-day manual block + MaiMemo deduplication & multi-subject / non-active target coverage
  await call("/study/blocks", {
    subjectId: englishSubject.id,
    date: "2026-12-26",
    startsAt: "2026-12-26T10:00:00+08:00",
    endsAt: "2026-12-26T10:30:00+08:00",
    status: "done",
  }, 201)
  const dedup65 = await call("/study/overview")
  assert.equal(dedup65.subjects.find((s: any) => s.key === "english1").weekDoneMinutes, 65)
  assert.equal(dedup65.weekSummary.doneMinutes, 65, "same-day 30m manual + 65m MaiMemo must not double-count")
  await call("/study/blocks", {
    subjectId: mathSubject.id,
    date: "2026-12-26",
    startsAt: "2026-12-26T15:00:00+08:00",
    endsAt: "2026-12-26T15:45:00+08:00",
    status: "done",
  }, 201)
  const multiSubj = await call("/study/overview")
  assert.equal(multiSubj.weekSummary.doneMinutes, 110, "english1(65) + math1(45) = 110")
  assert.equal(multiSubj.weekSummary.activeTargetMinutes, 420, "planned math1 target excluded from activeTargetMinutes")
  await call("/study/subjects/" + mathSubject.id, { activationState: "active" }, 200, "PATCH")
  assert.equal((await call("/study/overview")).weekSummary.activeTargetMinutes, 1320, "english1(420) + math1(900) = 1320")
  await call("/study/subjects/" + mathSubject.id, { activationState: "planned" }, 200, "PATCH")

  // Partial diagnosis parity: overview & vocab-plan must both reflect partial/degraded identically
  scenario = { finished: 50, total: 400, studyTimeMs: 3900000, words: [], records: [] }
  const partialLive = await call("/study/vocab-plan?refresh=1")
  const partialOverview = await call("/study/overview")
  assert.equal(partialLive.todayPlan.dataStatus, "partial")
  assert.equal(partialLive.todayPlan.partial, true)
  assert.equal(partialLive.todayPlan.degraded, true)
  assert.equal(partialLive.todayPlan.autoCompletion.completed, false)
  assert.equal(partialOverview.vocabPlan.dataStatus, "partial")
  assert.equal(partialOverview.vocabPlan.degraded, true)
  assert.deepEqual(partialOverview.vocabPlan.autoCompletion, partialLive.todayPlan.autoCompletion)

  // Healthy account with unstarted new words lacking records + safe duplicate rows still covering all 50 finished words:
  // diagnosis must return status=ok,partial=false and BOTH vocab-plan & overview must remain non-degraded across all 3 clients!
  const unstartedBase = makeScenario({
    asOfDate: "2026-12-26",
    newCount: 13,
    newFinished: 0,
    reviewCount: 64,
    reviewFinished: 50,
    trueNewCount: 25,
    studyMinutes: 65,
  })
  const reviewOnlyRecs = unstartedBase.records.slice(13)
  scenario = {
    finished: 50,
    total: 400,
    studyTimeMs: 3900000,
    words: [...unstartedBase.words, unstartedBase.words[0], unstartedBase.words[13]],
    records: [...reviewOnlyRecs, reviewOnlyRecs[0], reviewOnlyRecs[1]],
  }
  const cleanDiag = await call("/study/maimemo/diagnosis?refresh=1")
  assert.equal(cleanDiag.status, "ok")
  assert.equal(cleanDiag.partial, false)
  assert.equal(cleanDiag.summary.newCount, 13)
  assert.equal(cleanDiag.summary.reviewCount, 64)
  assert.equal(cleanDiag.batches.length, 1)
  assert.equal(cleanDiag.batches[0].total, 64)
  const cleanVocabWeb = await call("/study/vocab-plan")
  const cleanVocabWin = await call(m + "/study/vocab-plan", undefined, 200, "GET", winToken, tauriOrigin)
  const cleanVocabAndroid = await call(m + "/study/vocab-plan", undefined, 200, "GET", androidToken)
  const cleanOverviewWeb = await call("/study/overview")
  const cleanOverviewWin = await call(m + "/study/overview", undefined, 200, "GET", winToken, tauriOrigin)
  const cleanOverviewAndroid = await call(m + "/study/overview", undefined, 200, "GET", androidToken)
  for (const vp of [cleanVocabWeb, cleanVocabWin, cleanVocabAndroid]) {
    assert.equal(vp.todayPlan.dataStatus, "ok")
    assert.equal(vp.todayPlan.partial, false)
    assert.equal(vp.todayPlan.degraded, false)
    assert.deepEqual(vp.todayPlan.autoCompletion, realVocabWeb.todayPlan.autoCompletion)
  }
  for (const ov of [cleanOverviewWeb, cleanOverviewWin, cleanOverviewAndroid]) {
    assert.equal(ov.vocabPlan.dataStatus, "ok")
    assert.equal(ov.vocabPlan.degraded, false)
    assert.deepEqual(ov.vocabPlan.autoCompletion, realVocabWeb.todayPlan.autoCompletion)
  }

  // Duplicate rows that leave fewer than finished unique finished words MUST still degrade both endpoints!
  const dupShortWords = Array.from({ length: 40 }, (_, i) => ({
    voc_id: `ds-${i}`, voc_spelling: `short${i}`, is_new: false, is_finished: true, first_response: "FAMILIAR",
  }))
  scenario = {
    finished: 50,
    total: 400,
    studyTimeMs: 3900000,
    words: [...dupShortWords, ...dupShortWords.slice(0, 10)],
    records: dupShortWords.map(w => ({ voc_id: w.voc_id, add_date: "2026-12-26T01:00:00Z", next_study_date: "2026-12-28", tags: [] })),
  }
  const dupDegradedPlan = await call("/study/vocab-plan?refresh=1")
  const dupDegradedOverview = await call("/study/overview")
  assert.equal(dupDegradedPlan.todayPlan.dataStatus, "partial")
  assert.equal(dupDegradedPlan.todayPlan.partial, true)
  assert.equal(dupDegradedPlan.todayPlan.degraded, true)
  assert.equal(dupDegradedOverview.vocabPlan.dataStatus, "partial")
  assert.equal(dupDegradedOverview.vocabPlan.degraded, true)
  assert.deepEqual(dupDegradedOverview.vocabPlan.autoCompletion, dupDegradedPlan.todayPlan.autoCompletion)

  // Legacy snapshot fallback (only maimemo_daily_snapshots, no study_vocab_plan_snapshots): never blows up to 400 words / 455m
  resetMaimemoInMemoryState()
  run("DELETE FROM study_vocab_plan_snapshots")
  const legacyOverview = await call("/study/overview")
  assert.equal(legacyOverview.vocabPlan.autoCompletion.maimemoTotalWords, 400)
  assert.equal(legacyOverview.vocabPlan.autoCompletion.maimemoFinishedWords, 50)
  assert(legacyOverview.vocabPlan.autoCompletion.totalPlannedWords <= 90, "legacy fallback must not use loose 400 cap")
  assert(legacyOverview.vocabPlan.autoCompletion.estimatedRemainingMinutes <= 70, "legacy fallback must not extrapolate to 455m")

  // Goal completed under loose cap (400) & Sunday completion must not reverse track targets to non-zero!
  scenario = {
    ...makeScenario({ asOfDate: "2026-12-26", newCount: 90, newFinished: 90, reviewCount: 64, reviewFinished: 64, trueNewCount: 40, studyMinutes: 90 }),
    total: 400,
    finished: 154,
    studyTimeMs: 90 * 60_000,
  }
  const doneLoose = await call("/study/vocab-plan?refresh=1")
  assert.equal(doneLoose.todayPlan.mode, "goal_completed")
  assert.equal(doneLoose.todayPlan.autoCompletion.completed, true)
  assert.equal(doneLoose.todayPlan.autoCompletion.percent, 100)
  assert.equal(doneLoose.todayPlan.autoCompletion.totalPlannedWords, 154)
  assert.equal(doneLoose.todayPlan.autoCompletion.remainingWords, 0)
  assert.equal(doneLoose.todayPlan.autoCompletion.estimatedRemainingMinutes, 0)
  assert.deepEqual((await call("/study/overview")).vocabPlan.autoCompletion, doneLoose.todayPlan.autoCompletion)

  // Cross 03:00 rollover to Sunday 2026-12-27 -> yesterday's snapshot must not leak; Sunday completion keeps new tracks at 0!
  mock.timers.setTime(Date.parse("2026-12-27T03:05:00+08:00"))
  const rolledOverview = await call("/study/overview")
  assert.equal(rolledOverview.vocabPlan.currentStudyDate, "2026-12-27")
  assert.equal(rolledOverview.vocabPlan.dataStatus, "stale")
  assert.equal(rolledOverview.vocabPlan.autoCompletion.finishedWords, 0)
  scenario = {
    ...makeScenario({ asOfDate: "2026-12-27", newCount: 10, newFinished: 0, reviewCount: 20, reviewFinished: 20, trueNewCount: 8, studyMinutes: 12 }),
    total: 400,
    finished: 20,
    studyTimeMs: 12 * 60_000,
  }
  const sundayDone = await call("/study/vocab-plan?refresh=1")
  assert.equal(sundayDone.todayPlan.mode, "goal_completed")
  assert.equal(sundayDone.todayPlan.autoCompletion.totalPlannedWords, 20)
  assert.equal(sundayDone.todayPlan.autoCompletion.completed, true)
  assert.equal(sundayDone.todayPlan.tracks.find((t: any) => t.id === "foundation_3500").recommendedWords, 0, "Sunday completed must keep new track at 0")
  assert.equal(sundayDone.todayPlan.tracks.find((t: any) => t.id === "exam_core").recommendedWords, 0, "Sunday completed must keep exam track at 0")
  assert.deepEqual((await call("/study/overview")).vocabPlan.autoCompletion, sundayDone.todayPlan.autoCompletion)

  assert(queryOne("SELECT count(*) n FROM events WHERE type='study_vocab_plan_updated'").n >= 5)
  await verifyVocabSync(winToken)
  console.log("Vocab plan contract passed")
} finally {
  mock.timers.reset()
  upstream.closeAllConnections()
  upstream.close()
  await stopApiServer(server)
}

async function verifyVocabSync(token: string) {
  const configure = (apiKey: string = randomUUID()) => call("/integrations/maimemo/config", { apiKey }, 200, "PUT")
  const plan = async (refresh = true) => (await call(m + "/study/vocab-plan" + (refresh ? "?refresh=1" : ""),
    undefined, 200, "GET", token, tauriOrigin)).todayPlan
  const progress = "/study/maimemo?refresh=1"
  const overview = async (expected?: any) => {
    const before = upstreamCalls
    const { vocabPlan } = await call("/study/overview")
    assert.equal(upstreamCalls, before)
    if (expected) {
      for (const key of ["dataStatus", "degraded", "autoCompletion", "tracks", "lexiconBreakdown"]) {
        assert.deepEqual(vocabPlan[key], expected[key], key)
      }
    }
    return vocabPlan
  }
  mock.timers.setTime(Date.parse("2026-12-28T10:00:00+08:00"))
  const account = randomUUID()
  await configure(account)
  const words = HIGHSCHOOL_3500_WORDS_RAW
    .trim().split(/\s+/).filter(word => word !== "apple").slice(0, 60)
  const queue = ["apple", ...words].map((voc_spelling, i) => ({
    voc_id: String(i), voc_spelling, is_new: true, is_finished: false,
    first_response: i ? "STUDY_RESPONSE_UNSPECIFIED" : "VAGUE",
  }))
  const apple = { voc_id: "0", add_date: "2026-12-28", tags: [] }
  scenario = { finished: 0, total: 400, studyTimeMs: 300000, words: queue, records: [] }
  const first = await plan()
  const hs = first.tracks[0]
  assert.deepEqual([hs.recommendedWords, hs.recommendedMinutes, hs.completedWords, hs.todayTotal, hs.knownCount,
    hs.trueNewCount, hs.cumulativeMastered, hs.lexiconTotal, hs.status, first.autoCompletion.percent],
  [55, 50, 0, 61, 0, 1, 0, 3674, "in_progress", 4])
  assert.match(hs.detail, /仅含已记录/)
  assert.doesNotMatch(hs.detail, /掌握|已扫/)
  await overview(first)

  // A later raw total cannot promote the old queue to a healthy, completed plan.
  mock.timers.tick(1000)
  scenario = { ...scenario, finished: 1, total: 1 }
  assert.equal((await call(progress)).progress.finished, 1)
  const stale = await overview()
  assert.equal(stale.dataStatus, "stale")
  assert.equal(stale.autoCompletion.completed, false)
  assert.equal(stale.checkedInToday, false)
  scenario = { ...scenario, words: [{ ...queue[0], is_finished: true }, ...queue.slice(1)], records: [apple] }
  const recovered = await plan(false)
  assert.equal(recovered.tracks[0].completedWords, 1)
  assert.equal(recovered.tracks[0].todayTotal, 61)
  assert.equal(recovered.tracks[0].cumulativeMastered, 1)
  assert.equal(recovered.autoCompletion.percent, 100)
  assert.equal((await overview(recovered)).checkedInToday, true)

  mock.timers.tick(1000)
  scenario.recordsError = true
  const failed = await plan()
  assert.equal(failed.dataStatus, "error")
  assert.equal(failed.stale && failed.cached, true)
  assert.equal(failed.asOf, recovered.asOf)
  assert.equal(failed.autoCompletion.percent, 99)
  assert.equal((await overview(failed)).checkedInToday, true)
  assert.equal((await plan(false)).dataStatus, "error")
  resetMaimemoInMemoryState()
  await overview(failed)
  scenario.recordsError = false
  assert.equal((await plan(false)).autoCompletion.completed, true)
  mock.timers.tick(90000)
  assert.equal((await overview()).dataStatus, "stale")

  // Last feedback may extend the evidence window. It is never today's first
  // answer, proof of completion, or a reason to create an older check-in.
  const history = (voc_spelling: string, last_response = "FAMILIAR", last_study_date = "2026-12-27T02:59:00+08:00") => ({
    voc_id: voc_spelling, voc_spelling, last_response, last_study_date, add_date: "2026-11-01", study_count: 20, tags: "STICKING",
  })
  scenario = { finished: 0, total: 400, studyTimeMs: 0, words: [], records: [
    history("apples"), { ...history("center"), first_study_date: "2026-12-27" }, history("centre", "FAMILIAR", "2026-12-27T08:00:00+08:00"), history("alleviate", "WELL_FAMILIAR", "2026-12-27T03:00:00+08:00"),
    history("go", "VAGUE"), history("book", "FORGET"), history("home", "CANCEL_WELL_FAMILIAR"),
    history("school", "FAMILIAR", "2026-12-01"), history("food", "FAMILIAR", "2027-01-01T00:00:00Z"),
    { ...history("tree"), study_count: 0 }, { ...history("sea"), last_study_date: undefined },
    { ...history("day"), last_response: undefined }, { ...history("boy"), first_study_date: "2026-12-28" },
  ] }
  const supplemented = await plan()
  assert.equal(supplemented.dataStatus, "ok")
  assert.deepEqual(supplemented.tracks.slice(0, 2).map((t: any) => [t.todayTotal, t.knownCount, t.cumulativeMastered]),
    [[0, 0, 2], [0, 0, 1]])
  const evidence = () => query(`SELECT canonical_word, mastery_state, first_seen_date, last_seen_date
    FROM study_vocab_mastered_words WHERE account=(SELECT account FROM maimemo_config) ORDER BY canonical_word`)
  assert.deepEqual(evidence().map(row => Object.values(row)), [
    ["alleviate", "familiar", "2026-12-27", "2026-12-27"],
    ["apple", "finished", "2026-12-26", "2026-12-28"],
    ["centre", "familiar", "2026-12-26", "2026-12-27"],
  ])
  assert.equal((await overview(await plan())).checkedInDays, 1)
  await configure()
  scenario = { finished: 1, total: 1, studyTimeMs: 0, words: [], records: [] }
  const incomplete = await plan()
  assert.equal(incomplete.dataStatus, "partial")
  assert.equal(incomplete.tracks[0].cumulativeMastered, 0)
  assert.equal((await overview(incomplete)).checkedInToday, false)
  scenario.studyTimeMs = 899999
  assert.equal((await overview(await plan())).checkedInToday, false)
  scenario.studyTimeMs = 900000
  assert.equal((await overview(await plan())).checkedInToday, true)
  const english = (await call("/study/overview")).subjects.find((s: any) => s.key === "english1")
  assert.equal((await call("/study/outline?subjectId=" + english.id)).nodes[0].autoProgress.todayCompleted, false)
  for (const words of [[], [queue[0]]]) {
    scenario = { finished: 0, total: 0, studyTimeMs: 0, words, records: [] }
    const zero = await plan()
    assert.equal(zero.autoCompletion.totalPlannedWords, 0)
    assert.equal(zero.autoCompletion.completed, false)
  }
  assert.equal((await overview()).checkedInToday, true)
  scenario = { ...scenario, total: 1, finished: 1, records: [history("go"), history("home", "FAMILIAR", "2026-12-28T03:00:00+08:00")] }
  const limited = await plan()
  assert.equal(limited.dataStatus, "partial")
  assert.equal(limited.tracks[0].cumulativeMastered, 1)
  await configure(account)
  assert.equal((await overview()).tracks[0].cumulativeMastered, 2)
  scenario = { ...scenario, status: 500 }
  assert.equal((await call(progress)).status, "error")
  assert.equal((await call("/integrations/maimemo/config")).lastStatus, "error")
  scenario = { finished: 0, total: 1, studyTimeMs: 0, words: [], records: [] }
  assert.equal((await plan()).dataStatus, "ok")
  assert.equal((await call("/study/maimemo")).status, "ok")
  assert.equal((await call("/integrations/maimemo/config")).lastStatus, "ok")

  // Hold either side of a concurrent refresh. The request that started first
  // must never overwrite the later sample, even within one millisecond.
  await configure()
  scenario = { finished: 0, total: 1, studyTimeMs: 0, words: [], records: [] }
  const slowTotal = hold("get_study_progress")
  const oldTotal = call(progress)
  await slowTotal.started
  scenario = { finished: 1, total: 1, studyTimeMs: 0, words: [{ ...queue[0], is_finished: true }], records: [apple] }
  const newer = await plan()
  slowTotal.release()
  assert.equal((await oldTotal).progress.finished, 1)
  assert.equal((await call("/study/overview")).maimemo.progress.finished, 1)
  await overview(newer)
  const slowDetails = hold("query_study_records")
  scenario = { ...scenario, records: [apple, history("go")] }
  const oldPlan = call("/study/vocab-plan?refresh=1", undefined, 409)
  await slowDetails.started
  scenario = { ...scenario, total: 2 }
  await call(progress)
  slowDetails.release()
  await oldPlan
  assert.equal((await overview()).dataStatus, "stale")
  assert.equal((await call("/study/overview")).maimemo.progress.total, 2)
  assert.equal((await overview()).tracks[0].cumulativeMastered, 1)

  mock.timers.setTime(Date.parse("2026-12-29T02:59:59.999+08:00"))
  const rollover = hold("get_study_progress")
  const yesterday = call(progress, undefined, 409)
  await rollover.started
  mock.timers.tick(1)
  rollover.release()
  await yesterday
  const morning = (await call("/study/overview?date=2026-12-28")).vocabPlan
  assert.equal(morning.currentStudyDate, "2026-12-29")
  assert.equal(morning.checkedInToday, false)
  assert.equal(morning.tracks[0].todayTotal, 0)
  assert.equal(morning.tracks[0].cumulativeMastered, 1)
  assert.equal((await call("/integrations/maimemo/config")).today, null)

  scenario = { ...scenario, records: [apple, history("go")] }
  const switchAccount = hold("query_study_records")
  const pending = call("/study/vocab-plan?refresh=1", undefined, 409)
  await switchAccount.started
  await configure()
  switchAccount.release()
  await pending
  assert.equal((await overview()).tracks[0].cumulativeMastered, 0)
  scenario.status = 500
  const coldFailure = await plan()
  assert.equal(coldFailure.dataStatus, "error")
  assert.equal(coldFailure.asOf, null)
  await overview(coldFailure)

  // An independent total is not a successful plan sample.
  mock.timers.tick(10_000)
  await configure()
  scenario = { finished: 0, total: 61, studyTimeMs: 300000, words: queue, records: [] }
  assert.equal((await call(progress)).status, "ok")
  scenario.status = 503
  const totalsOnly = await plan()
  assert.equal(totalsOnly.dataStatus, "error")
  assert.equal(totalsOnly.asOf, null)
  assert.equal(totalsOnly.cached, false)
  await overview(totalsOnly)
}
