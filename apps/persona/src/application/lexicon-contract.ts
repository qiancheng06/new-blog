import assert from "node:assert/strict"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { once } from "node:events"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { mock } from "node:test"
import { pathToFileURL } from "node:url"
import {
  classifyWord,
  HIGHSCHOOL_3500_SET,
  KAOYAN_5500_SET,
  KAOYAN_CORE_SET,
  LEXICON_STATS,
  WORDLIST_METADATA,
} from "../domain/study/lexicon.js"

const dir = process.env.PERSONA_DATA_DIR
assert(dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-") &&
  !existsSync(join(dir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock", "Use run-contract.mjs")

const vaultDir = join(dir, "empty-vault")
mkdirSync(vaultDir, { recursive: true })
process.env.OBSIDIAN_VAULT_PATH = vaultDir
delete process.env.MAIMEMO_API_TOKEN
process.env.MAIMEMO_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("hex")

// =============================================================================
// 1. Source .txt purity, exact counts, real set difference & anti-drift check
// =============================================================================
const dataDir = join(process.cwd(), "apps", "persona", "src", "domain", "study", "data")
const hsTxtPath = join(dataDir, "highschool-3500.txt")
const kyTxtPath = join(dataDir, "kaoyan-5500.txt")
assert(existsSync(hsTxtPath), "highschool-3500.txt must exist")
assert(existsSync(kyTxtPath), "kaoyan-5500.txt must exist")

function readVerifiedWordlist(filePath: string, label: string) {
  const raw = readFileSync(filePath, "utf8").replace(/\r\n/g, "\n")
  assert(!raw.includes("\r"), `${label} must not contain bare CR`)
  assert(raw.endsWith("\n"), `${label} must end with trailing LF`)
  const lines = raw.slice(0, -1).split("\n")
  const set = new Set<string>()
  for (let i = 0; i < lines.length; i++) {
    const word = lines[i]
    assert(/^[a-z]+(?:-[a-z]+)*$/.test(word), `${label} line ${i + 1} invalid headword: ${JSON.stringify(word)}`)
    assert(!set.has(word), `${label} duplicate headword: ${word}`)
    if (i > 0) assert(lines[i - 1] < word, `${label} not strictly sorted at line ${i + 1}`)
    set.add(word)
  }
  const sha256 = createHash("sha256").update(raw, "utf8").digest("hex")
  return { lines, set, sha256 }
}

const hsFile = readVerifiedWordlist(hsTxtPath, "highschool-3500.txt")
const kyFile = readVerifiedWordlist(kyTxtPath, "kaoyan-5500.txt")

const fileIntersection = kyFile.lines.filter(w => hsFile.set.has(w))
const fileKaoyanCore = kyFile.lines.filter(w => !hsFile.set.has(w))
const fileHighschoolOnly = hsFile.lines.filter(w => !kyFile.set.has(w))

// Thresholds + exact verified counts (independent of implementation)
assert(hsFile.lines.length >= 3000, `highschool count ${hsFile.lines.length} < 3000`)
assert(kyFile.lines.length >= 5000, `kaoyan count ${kyFile.lines.length} < 5000`)
assert(fileKaoyanCore.length >= 1500, `kaoyan - highschool diff ${fileKaoyanCore.length} < 1500`)
assert.equal(hsFile.lines.length, 3674)
assert.equal(kyFile.lines.length, 5523)
assert.equal(fileIntersection.length, 3053)
assert.equal(fileKaoyanCore.length, 2470)
assert.equal(fileHighschoolOnly.length, 621)

// Anti-drift: compiled static TS data MUST match source .txt files identically
assert.equal(WORDLIST_METADATA.highschool3500.sha256, hsFile.sha256)
assert.equal(WORDLIST_METADATA.kaoyan5500.sha256, kyFile.sha256)
assert.equal(HIGHSCHOOL_3500_SET.size, hsFile.set.size)
assert.equal(KAOYAN_5500_SET.size, kyFile.set.size)
assert.equal(KAOYAN_CORE_SET.size, fileKaoyanCore.length)
for (const w of hsFile.lines) assert(HIGHSCHOOL_3500_SET.has(w), `compiled highschool missing ${w}`)
for (const w of kyFile.lines) assert(KAOYAN_5500_SET.has(w), `compiled kaoyan missing ${w}`)
assert.deepEqual(LEXICON_STATS, {
  highschoolTotal: 3674,
  kaoyanTotal: 5523,
  intersectionCount: 3053,
  kaoyanCoreTotal: 2470,
  highschoolOnlyCount: 621,
})

// =============================================================================
// 2. Deterministic classification unit assertions (fixed independent expectations)
// =============================================================================
const expectedClassifications: Array<[string, "highschool_3500" | "kaoyan_core" | "extended", string | null, string]> = [
  // Representative words verified directly against source files (intersection -> highschool_3500)
  ["apple", "highschool_3500", "apple", "exact"],
  ["abandon", "highschool_3500", "abandon", "exact"],
  ["justice", "highschool_3500", "justice", "exact"],
  ["prejudice", "highschool_3500", "prejudice", "exact"],
  ["ubiquitous", "extended", null, "unmatched"],

  // Known pure kaoyan_core diff words
  ["alleviate", "kaoyan_core", "alleviate", "exact"],
  ["generate", "kaoyan_core", "generate", "exact"],
  ["well-known", "kaoyan_core", "well-known", "exact"],

  // Trim & case folding
  ["  Apple  ", "highschool_3500", "apple", "exact"],
  ["\tALLEVIATE\n", "kaoyan_core", "alleviate", "exact"],

  // Exact whole-word match takes precedence over lemmatization / irregular lookup
  ["best", "kaoyan_core", "best", "exact"],
  ["better", "highschool_3500", "better", "exact"],
  ["building", "highschool_3500", "building", "exact"],
  ["meeting", "highschool_3500", "meeting", "exact"],
  ["running", "highschool_3500", "running", "exact"],
  ["generation", "highschool_3500", "generation", "exact"],

  // Plurals (-s / -es / -ies)
  ["apples", "highschool_3500", "apple", "inflection"],
  ["boxes", "highschool_3500", "box", "inflection"],
  ["studies", "highschool_3500", "study", "inflection"],
  ["alleviates", "kaoyan_core", "alleviate", "inflection"],

  // Past tense / participle (-ed / -ied), -ing, -er / -est
  ["abandoned", "highschool_3500", "abandon", "inflection"],
  ["studied", "highschool_3500", "study", "inflection"],
  ["stopped", "highschool_3500", "stop", "inflection"],
  ["alleviated", "kaoyan_core", "alleviate", "inflection"],
  ["alleviating", "kaoyan_core", "alleviate", "inflection"],
  ["dying", "highschool_3500", "die", "inflection"],
  ["faster", "highschool_3500", "fast", "inflection"],
  ["happiest", "highschool_3500", "happy", "inflection"],
  ["biggest", "highschool_3500", "big", "inflection"],

  // Irregular morphology
  ["children", "highschool_3500", "child", "irregular"],
  ["went", "highschool_3500", "go", "irregular"],
  ["mice", "highschool_3500", "mouse", "irregular"],
  ["criteria", "highschool_3500", "criterion", "irregular"],
  ["hypotheses", "kaoyan_core", "hypothesis", "irregular"],

  // Hyphen normalization
  ["co-operate", "kaoyan_core", "cooperate", "hyphen"],
  ["e-mail", "kaoyan_core", "email", "hyphen"],
  ["well known", "kaoyan_core", "well-known", "hyphen"],

  // Common British / American spelling variants
  ["center", "highschool_3500", "centre", "spelling_variant"],
  ["organize", "highschool_3500", "organise", "spelling_variant"],
  ["realize", "highschool_3500", "realise", "spelling_variant"],
  ["organizing", "highschool_3500", "organise", "inflection"],
  ["travelled", "highschool_3500", "travel", "inflection"],
  ["cancelled", "highschool_3500", "cancel", "inflection"],

  // Extended / invalid / anti-over-truncation
  ["serendipity", "extended", null, "unmatched"],
  ["ephemeral", "extended", null, "unmatched"],
  ["quixotic", "extended", null, "unmatched"],
  ["tempest", "extended", null, "unmatched"],
  ["pester", "extended", null, "unmatched"],
  ["divest", "extended", null, "unmatched"],
  ["", "extended", null, "unmatched"],
  ["   ", "extended", null, "unmatched"],
  ["12345", "extended", null, "unmatched"],
]

for (const [input, track, canonical, matchedBy] of expectedClassifications) {
  const actual = classifyWord(input)
  assert.equal(actual.track, track, `classifyWord(${JSON.stringify(input)}).track`)
  assert.equal(actual.canonical, canonical, `classifyWord(${JSON.stringify(input)}).canonical`)
  assert.equal(actual.matchedBy, matchedBy, `classifyWord(${JSON.stringify(input)}).matchedBy`)
}

// =============================================================================
// 3. Compiled artifact isolated load proof (zero .txt, zero apps/persona/src)
// =============================================================================
const compiledLexicon = join(process.cwd(), "dist", "domain", "study", "lexicon.js")
const compiledData = join(process.cwd(), "dist", "domain", "study", "data", "wordlists.generated.js")
if (existsSync(compiledLexicon) && existsSync(compiledData)) {
  const isoDir = mkdtempSync(join(tmpdir(), "persona-lexicon-iso-"))
  try {
    mkdirSync(join(isoDir, "data"), { recursive: true })
    writeFileSync(join(isoDir, "package.json"), JSON.stringify({ type: "module" }), "utf8")
    copyFileSync(compiledLexicon, join(isoDir, "lexicon.js"))
    copyFileSync(compiledData, join(isoDir, "data", "wordlists.generated.js"))
    const prevCwd = process.cwd()
    process.chdir(isoDir)
    try {
      const mod = await import(pathToFileURL(join(isoDir, "lexicon.js")).href)
      assert.deepEqual(mod.LEXICON_STATS, {
        highschoolTotal: 3674,
        kaoyanTotal: 5523,
        intersectionCount: 3053,
        kaoyanCoreTotal: 2470,
        highschoolOnlyCount: 621,
      })
      assert.equal(mod.classifyWord("apple").track, "highschool_3500")
      assert.equal(mod.classifyWord("abandon").track, "highschool_3500")
      assert.equal(mod.classifyWord("justice").track, "highschool_3500")
      assert.equal(mod.classifyWord("prejudice").track, "highschool_3500")
      assert.equal(mod.classifyWord("ubiquitous").track, "extended")
      assert.equal(mod.classifyWord("alleviate").track, "kaoyan_core")
      assert.equal(mod.classifyWord("best").track, "kaoyan_core")
      assert.equal(mod.classifyWord("children").canonical, "child")
      assert.equal(mod.classifyWord("center").canonical, "centre")
      assert.equal(mod.classifyWord("co-operate").canonical, "cooperate")
    } finally {
      process.chdir(prevCwd)
    }
  } finally {
    rmSync(isoDir, { recursive: true, force: true })
  }
}

// =============================================================================
// 4. End-to-end Web + Mobile HTTP, cumulative dedup, account/OIDC isolation & AI
// =============================================================================
type UpstreamItem = {
  voc_id: string
  voc_spelling: string
  is_new: boolean
  is_finished: boolean
  first_response: string
}
type UpstreamRecord = {
  voc_id: string
  add_date: string
  next_study_date: string
  tags: string[]
}
type Scenario = {
  finished: number
  total: number
  studyTimeMs: number
  words: UpstreamItem[]
  records: UpstreamRecord[]
}

let scenario: Scenario = { finished: 0, total: 0, studyTimeMs: 0, words: [], records: [] }
let upstreamCalls = 0
let expectedRefreshToken = ""
let nextRotatedRefreshToken = ""
let nextIssuedAccessToken = ""

const upstream = createServer(async (req, res) => {
  let rawBody = ""
  for await (const chunk of req) rawBody += chunk
  if (req.method === "GET" && req.url === "/oidc/.well-known/openid-configuration") {
    const addr = upstream.address()
    assert(addr && typeof addr !== "string")
    const issuer = `http://127.0.0.1:${addr.port}/oidc`
    res.writeHead(200, { "Content-Type": "application/json" })
    return res.end(JSON.stringify({ issuer, token_endpoint: `${issuer}/oauth/token` }))
  }
  if (req.method !== "POST") return res.writeHead(404).end()
  if (req.url === "/oidc/oauth/token") {
    const form = new URLSearchParams(rawBody)
    if (form.get("refresh_token") !== expectedRefreshToken) {
      return res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "invalid_grant" }))
    }
    expectedRefreshToken = nextRotatedRefreshToken
    res.writeHead(200, { "Content-Type": "application/json" })
    return res.end(JSON.stringify({
      access_token: nextIssuedAccessToken,
      refresh_token: nextRotatedRefreshToken,
      expires_in: 3600,
    }))
  }
  upstreamCalls++
  res.writeHead(200, { "Content-Type": "application/json" })
  if (req.url?.endsWith("/get_study_progress")) {
    return res.end(JSON.stringify({ data: { progress: { finished: scenario.finished, total: scenario.total, study_time: scenario.studyTimeMs } } }))
  }
  if (req.url?.endsWith("/get_today_items")) {
    return res.end(JSON.stringify({ data: { today_items: scenario.words } }))
  }
  if (req.url?.endsWith("/query_study_records")) {
    return res.end(JSON.stringify({ data: { count: scenario.records.length, records: scenario.records } }))
  }
  res.writeHead(404).end()
})

upstream.listen(0, "127.0.0.1")
await once(upstream, "listening")
const upAddr = upstream.address()
assert(upAddr && typeof upAddr !== "string")
process.env.MAIMEMO_API_BASE_URL = `http://127.0.0.1:${upAddr.port}/open`
process.env.MAIMEMO_OIDC_ISSUER = `http://127.0.0.1:${upAddr.port}/oidc`

const { initializeDb, query, run } = await import("../infra/db/pool.js")
const { resetMaimemoInMemoryState } = await import("../domain/study/maimemo.js")
const { startApiServer, stopApiServer } = await import("../interface/api/server.js")
const { recallCompanion } = await import("../ai-runtime/recall.js")
const { createChatConversation } = await import("../application/chat-conversations.js")
const { config } = await import("../infra/config/index.js")

initializeDb()
const server = startApiServer({ hostname: "127.0.0.1", port: 0 })
await once(server, "listening")
const apiAddr = server.address()
assert(apiAddr && typeof apiAddr !== "string")
const root = `http://127.0.0.1:${apiAddr.port}/api`
const m = "/mobile/v1"
const tauriOrigin = "http://tauri.localhost"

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
  return res.json() as Promise<any>
}

async function pair(platform: "windows" | "android") {
  const { code } = await call("/mobile/pairing-code", {}, 201)
  return (await call(m + "/pair", { code, platform, name: platform }, 201)).accessToken as string
}

function makeRecords(words: UpstreamItem[], addDate: string, nextDate: string): UpstreamRecord[] {
  return words.map(w => ({ voc_id: w.voc_id, add_date: addDate, next_study_date: nextDate, tags: [] }))
}

try {
  const winToken = await pair("windows")
  const androidToken = await pair("android")
  run("UPDATE mobile_access_tokens SET expires_at='2099-01-01T00:00:00.000Z'")

  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-26T10:00:00+08:00") })

  const apiKey1 = "lex1-" + randomUUID()
  await call("/integrations/maimemo/config", { apiKey: apiKey1 }, 200, "PUT")

  // Scenario A: Mixed tracks (3 highschool, 2 kaoyanCore, 2 extended)
  const mixedWords: UpstreamItem[] = [
    { voc_id: "1", voc_spelling: "apple", is_new: true, is_finished: true, first_response: "WELL_FAMILIAR" },
    { voc_id: "2", voc_spelling: "abandon", is_new: true, is_finished: false, first_response: "FAMILIAR" },
    { voc_id: "3", voc_spelling: "justice", is_new: true, is_finished: false, first_response: "VAGUE" },
    { voc_id: "4", voc_spelling: "alleviate", is_new: true, is_finished: true, first_response: "FORGET" },
    { voc_id: "5", voc_spelling: "co-operate", is_new: true, is_finished: false, first_response: "STUDY_RESPONSE_UNSPECIFIED" },
    { voc_id: "6", voc_spelling: "ubiquitous", is_new: false, is_finished: true, first_response: "FAMILIAR" },
    { voc_id: "7", voc_spelling: "serendipity", is_new: false, is_finished: false, first_response: "VAGUE" },
  ]
  scenario = {
    finished: 3,
    total: 50,
    studyTimeMs: 18 * 60_000,
    words: mixedWords,
    records: makeRecords(mixedWords, "2026-12-26T01:00:00Z", "2026-12-28"),
  }

  const expectedMixedBreakdown = {
    highschool3500: {
      lexiconTotal: 3674,
      todayTotal: 3,
      todayFinished: 1,
      todayKnown: 2,
      todayTrueNew: 1,
      cumulativeMastered: 2,
    },
    kaoyanCore: {
      lexiconTotal: 2470,
      todayTotal: 2,
      todayFinished: 1,
      todayKnown: 0,
      todayTrueNew: 1,
      cumulativeMastered: 1,
    },
    extended: {
      todayTotal: 2,
      todayFinished: 1,
    },
  }

  const diagWeb = await call("/study/maimemo/diagnosis?refresh=1")
  const diagWin = await call(m + "/study/maimemo/diagnosis", undefined, 200, "GET", winToken, tauriOrigin)
  const diagAndroid = await call(m + "/study/maimemo/diagnosis", undefined, 200, "GET", androidToken)
  assert.deepEqual(diagWeb.lexiconBreakdown, expectedMixedBreakdown)
  assert.deepEqual(diagWin.lexiconBreakdown, expectedMixedBreakdown)
  assert.deepEqual(diagAndroid.lexiconBreakdown, expectedMixedBreakdown)

  const vpWeb = await call("/study/vocab-plan")
  const vpWin = await call(m + "/study/vocab-plan", undefined, 200, "GET", winToken, tauriOrigin)
  const vpAndroid = await call(m + "/study/vocab-plan", undefined, 200, "GET", androidToken)
  const callsBeforeOverview = upstreamCalls
  const ovWeb = await call("/study/overview")
  const ovWin = await call(m + "/study/overview", undefined, 200, "GET", winToken, tauriOrigin)
  const ovAndroid = await call(m + "/study/overview", undefined, 200, "GET", androidToken)
  assert.equal(upstreamCalls, callsBeforeOverview, "overview must make ZERO upstream calls")

  for (const vp of [vpWeb, vpWin, vpAndroid]) {
    assert.deepEqual(vp.todayPlan.lexiconBreakdown, expectedMixedBreakdown)
  }
  for (const ov of [ovWeb, ovWin, ovAndroid]) {
    assert.deepEqual(ov.vocabPlan.lexiconBreakdown, expectedMixedBreakdown)
    assert.deepEqual(ov.vocabPlan.tracks, vpWeb.todayPlan.tracks)
  }

  const hsTrack = vpWeb.todayPlan.tracks.find((t: any) => t.id === "foundation_3500")
  const kyTrack = vpWeb.todayPlan.tracks.find((t: any) => t.id === "exam_core")
  assert.equal(hsTrack.status, "in_progress")
  assert.equal(hsTrack.completedWords, 1)
  assert.equal(hsTrack.knownCount, 2)
  assert.equal(hsTrack.trueNewCount, 1)
  assert.equal(hsTrack.cumulativeMastered, 2)
  assert.equal(hsTrack.lexiconTotal, 3674)
  assert.match(hsTrack.detail, /1\/3.*熟词 2.*真生词 1.*2\/3674/)
  assert.equal(kyTrack.status, "in_progress")
  assert.equal(kyTrack.completedWords, 1)
  assert.equal(kyTrack.knownCount, 0)
  assert.equal(kyTrack.trueNewCount, 1)
  assert.equal(kyTrack.cumulativeMastered, 1)
  assert.equal(kyTrack.lexiconTotal, 2470)
  assert.match(kyTrack.detail, /1\/2.*熟词 0.*真生词 1.*1\/2470/)

  // Verify SQLite stores ONLY canonical syllabus headwords (NO extended words!)
  const storedMastered = query<{ track: string; canonical_word: string; mastery_state: string }>(
    "SELECT track, canonical_word, mastery_state FROM study_vocab_mastered_words ORDER BY track, canonical_word",
  )
  assert.deepEqual(storedMastered, [
    { track: "highschool_3500", canonical_word: "abandon", mastery_state: "familiar" },
    { track: "highschool_3500", canonical_word: "apple", mastery_state: "finished" },
    { track: "kaoyan_core", canonical_word: "alleviate", mastery_state: "finished" },
  ])

  // Scenario B: Refresh / replay with inflected & variant forms of ALREADY mastered words -> NO double-counting!
  mock.timers.tick(5_000)
  const replayWords: UpstreamItem[] = [
    { voc_id: "11", voc_spelling: "apples", is_new: false, is_finished: true, first_response: "WELL_FAMILIAR" },
    { voc_id: "12", voc_spelling: "abandoned", is_new: false, is_finished: true, first_response: "FAMILIAR" },
    { voc_id: "13", voc_spelling: "alleviated", is_new: false, is_finished: true, first_response: "FAMILIAR" },
  ]
  scenario = {
    finished: 3,
    total: 50,
    studyTimeMs: 20 * 60_000,
    words: replayWords,
    records: makeRecords(replayWords, "2026-12-26T01:00:00Z", "2026-12-28"),
  }
  const replayDiag = await call("/study/maimemo/diagnosis?refresh=1")
  assert.equal(replayDiag.lexiconBreakdown.highschool3500.cumulativeMastered, 2, "inflected replay must not double-count highschool")
  assert.equal(replayDiag.lexiconBreakdown.kaoyanCore.cumulativeMastered, 1, "inflected replay must not double-count kaoyanCore")
  // abandon upgraded from familiar -> finished
  assert.equal(
    query<{ mastery_state: string }>("SELECT mastery_state FROM study_vocab_mastered_words WHERE canonical_word='abandon'")[0].mastery_state,
    "finished",
  )

  // Scenario C: Track isolation — ONLY highschool + extended words -> exam_core MUST remain pending with 0 counts!
  mock.timers.tick(5_000)
  const onlyHsExtWords: UpstreamItem[] = [
    { voc_id: "21", voc_spelling: "apple", is_new: true, is_finished: true, first_response: "WELL_FAMILIAR" },
    { voc_id: "22", voc_spelling: "center", is_new: true, is_finished: true, first_response: "FAMILIAR" },
    { voc_id: "23", voc_spelling: "ubiquitous", is_new: true, is_finished: true, first_response: "FAMILIAR" },
  ]
  scenario = {
    finished: 3,
    total: 50,
    studyTimeMs: 22 * 60_000,
    words: onlyHsExtWords,
    records: makeRecords(onlyHsExtWords, "2026-12-26T01:00:00Z", "2026-12-28"),
  }
  const hsOnlyPlan = (await call("/study/vocab-plan?refresh=1")).todayPlan
  const hsOnlyFoundation = hsOnlyPlan.tracks.find((t: any) => t.id === "foundation_3500")
  const hsOnlyExam = hsOnlyPlan.tracks.find((t: any) => t.id === "exam_core")
  assert.equal(hsOnlyFoundation.status, "auto_done")
  assert.equal(hsOnlyFoundation.completedWords, 2)
  assert.equal(hsOnlyFoundation.knownCount, 2)
  assert.equal(hsOnlyFoundation.cumulativeMastered, 3, "center -> centre added 1 new highschool word")
  assert.equal(hsOnlyExam.status, "pending", "exam_core must NOT be marked in_progress/auto_done from highschool/extended words")
  assert.equal(hsOnlyExam.completedWords, 0)
  assert.equal(hsOnlyExam.knownCount, 0)
  assert.equal(hsOnlyExam.trueNewCount, 0)

  // Scenario D: ONLY extended words finished -> BOTH foundation_3500 and exam_core MUST remain pending!
  mock.timers.tick(5_000)
  const onlyExtWords: UpstreamItem[] = [
    { voc_id: "31", voc_spelling: "ubiquitous", is_new: true, is_finished: true, first_response: "WELL_FAMILIAR" },
    { voc_id: "32", voc_spelling: "ephemeral", is_new: true, is_finished: true, first_response: "FAMILIAR" },
  ]
  scenario = {
    finished: 2,
    total: 50,
    studyTimeMs: 24 * 60_000,
    words: onlyExtWords,
    records: makeRecords(onlyExtWords, "2026-12-26T01:00:00Z", "2026-12-28"),
  }
  const extOnlyPlan = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.equal(extOnlyPlan.lexiconBreakdown.extended.todayTotal, 2)
  assert.equal(extOnlyPlan.lexiconBreakdown.extended.todayFinished, 2)
  assert.equal(extOnlyPlan.tracks.find((t: any) => t.id === "foundation_3500").status, "pending")
  assert.equal(extOnlyPlan.tracks.find((t: any) => t.id === "exam_core").status, "pending")

  // Scenario E: Cross-day rollover (Shanghai 03:00 -> Monday 2026-12-28) & Process restart persistence!
  mock.timers.setTime(Date.parse("2026-12-28T03:05:00+08:00"))
  const callsBeforeRolloverOverview = upstreamCalls
  const rolledOverview = await call("/study/overview")
  assert.equal(upstreamCalls, callsBeforeRolloverOverview)
  assert.equal(rolledOverview.vocabPlan.currentStudyDate, "2026-12-28")
  assert.equal(rolledOverview.vocabPlan.lexiconBreakdown.highschool3500.todayTotal, 0)
  assert.equal(rolledOverview.vocabPlan.lexiconBreakdown.highschool3500.cumulativeMastered, 3)
  assert.equal(rolledOverview.vocabPlan.lexiconBreakdown.kaoyanCore.cumulativeMastered, 1)

  const mondayWords: UpstreamItem[] = [
    { voc_id: "41", voc_spelling: "apple", is_new: false, is_finished: true, first_response: "WELL_FAMILIAR" }, // duplicate across days
    { voc_id: "42", voc_spelling: "prejudice", is_new: true, is_finished: true, first_response: "FAMILIAR" },  // +1 highschool
    { voc_id: "43", voc_spelling: "generate", is_new: true, is_finished: false, first_response: "FAMILIAR" },  // +1 kaoyanCore
  ]
  scenario = {
    finished: 2,
    total: 50,
    studyTimeMs: 16 * 60_000,
    words: mondayWords,
    records: makeRecords(mondayWords, "2026-12-28T01:00:00Z", "2026-12-29"),
  }
  const mondayPlan = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.equal(mondayPlan.lexiconBreakdown.highschool3500.cumulativeMastered, 4)
  assert.equal(mondayPlan.lexiconBreakdown.kaoyanCore.cumulativeMastered, 2)

  // Process restart (clear memory cache, re-run initializeDb): overview still matches bit-for-bit with 0 upstream calls!
  resetMaimemoInMemoryState()
  initializeDb()
  const callsAfterRestart = upstreamCalls
  const restartedOverview = await call("/study/overview")
  assert.equal(upstreamCalls, callsAfterRestart)
  assert.deepEqual(restartedOverview.vocabPlan.lexiconBreakdown, mondayPlan.lexiconBreakdown)
  assert.deepEqual(restartedOverview.vocabPlan.tracks, mondayPlan.tracks)

  // Scenario F: Companion get_maimemo_diagnosis Chinese triggers, exact lexiconBreakdown parity with HTTP,
  // budget <= 1500 with rich batches/clusters, study ref, and endpoint isolation
  const savedProvider = config.llmProvider
  let capturedToolJson = ""
  let capturedRichToolJson = ""
  try {
    config.llmProvider = "mock"
    const chatId = createChatConversation({ title: "词表分轨测试" }).conversationId
    const mondayDiagHttp = await call("/study/maimemo/diagnosis")
    assert.deepEqual(mondayDiagHttp.lexiconBreakdown, mondayPlan.lexiconBreakdown)

    const chinesePrompts = [
      "今天扫了多少高中词？",
      "纯考研词累计掌握了几个？",
      "今天背的单词里高中3500和纯考研词分别完成多少？",
    ]
    for (const prompt of chinesePrompts) {
      const injected: any[] = []
      const seenTools: string[][] = []
      let toolOutput = ""
      await recallCompanion("system", prompt, {}, chatId, true, injected, async (messages, tools) => {
        if (tools) {
          seenTools.push(tools.map((t: any) => t.function.name))
          return {
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              content: null,
              tool_calls: [{ type: "function", id: "call_1", function: { name: "get_maimemo_diagnosis", arguments: "{}" } }],
            },
          }
        }
        toolOutput = String(messages.at(-1)?.content ?? "")
        return { finish_reason: "stop", message: { role: "assistant", content: "已根据分轨统计回答。" } }
      })
      assert(seenTools[0]?.includes("get_maimemo_diagnosis"), `prompt should offer get_maimemo_diagnosis: ${prompt}`)
      assert(toolOutput.length > 0 && toolOutput.length <= 1500, `tool output budget exceeded: ${toolOutput.length}`)
      const wrapped = JSON.parse(toolOutput) as { untrusted_quotes: string[] }
      assert.equal(wrapped.untrusted_quotes.length, 1)
      const quote = wrapped.untrusted_quotes[0]
      assert(quote.startsWith("墨墨背词诊断 "), "tool quote must keep diagnosis prefix")
      const parsedTool = JSON.parse(quote.slice("墨墨背词诊断 ".length))
      assert.equal(parsedTool.lexicon, undefined, "must not emit abbreviated lexicon key")
      assert.equal(parsedTool.lexiconBreakdown?.hs3500, undefined, "must not emit abbreviated hs3500 subkey")
      assert.deepEqual(parsedTool.lexiconBreakdown, mondayDiagHttp.lexiconBreakdown)
      assert.deepEqual(injected, [{ tier: "study", id: "maimemo-diagnosis", label: "墨墨背词诊断" }])
      if (!capturedToolJson) capturedToolJson = quote.slice("墨墨背词诊断 ".length)
    }

    // Rich diagnosis content (multiple batches + 4 cognate clusters + summary + forecast + lexiconBreakdown):
    // must stay valid non-truncated JSON within the 1500-char tool budget and keep exact lexiconBreakdown parity.
    mock.timers.tick(5_000)
    const richWords: UpstreamItem[] = [
      { voc_id: "r1", voc_spelling: "generate", is_new: true, is_finished: false, first_response: "VAGUE" },
      { voc_id: "r2", voc_spelling: "generation", is_new: true, is_finished: false, first_response: "FORGET" },
      { voc_id: "r3", voc_spelling: "exhibit", is_new: true, is_finished: false, first_response: "VAGUE" },
      { voc_id: "r4", voc_spelling: "exhibition", is_new: true, is_finished: false, first_response: "FORGET" },
      { voc_id: "r5", voc_spelling: "identify", is_new: true, is_finished: false, first_response: "VAGUE" },
      { voc_id: "r6", voc_spelling: "identification", is_new: true, is_finished: false, first_response: "FORGET" },
      { voc_id: "r7", voc_spelling: "justify", is_new: true, is_finished: false, first_response: "VAGUE" },
      { voc_id: "r8", voc_spelling: "justice", is_new: true, is_finished: false, first_response: "FORGET" },
      { voc_id: "r9", voc_spelling: "apple", is_new: false, is_finished: true, first_response: "WELL_FAMILIAR" },
      { voc_id: "r10", voc_spelling: "alleviate", is_new: false, is_finished: true, first_response: "FAMILIAR" },
      { voc_id: "r11", voc_spelling: "ubiquitous", is_new: false, is_finished: true, first_response: "FAMILIAR" },
    ]
    const richRecords: UpstreamRecord[] = richWords.map((w, idx) => ({
      voc_id: w.voc_id,
      add_date: `2026-12-28T0${(idx % 4) + 1}:00:00Z`,
      next_study_date: "2026-12-29",
      tags: idx < 2 ? ["STICKING"] : [],
    }))
    scenario = {
      finished: 3,
      total: 100,
      studyTimeMs: 25 * 60_000,
      words: richWords,
      records: richRecords,
    }
    const richDiagHttp = await call("/study/maimemo/diagnosis?refresh=1")
    assert.equal(richDiagHttp.batches.length, 4)
    assert.equal(richDiagHttp.cognateClusters.length, 4)
    const richInjected: any[] = []
    let richToolOutput = ""
    await recallCompanion("system", "今天扫了多少高中词和纯考研词，顺便看下同根词和复习压力", {}, chatId, true, richInjected, async (messages, tools) => {
      if (tools) {
        return {
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: null,
            tool_calls: [{ type: "function", id: "call_rich", function: { name: "get_maimemo_diagnosis", arguments: "{}" } }],
          },
        }
      }
      richToolOutput = String(messages.at(-1)?.content ?? "")
      return { finish_reason: "stop", message: { role: "assistant", content: "已结合完整诊断回答。" } }
    })
    assert(richToolOutput.length > 0 && richToolOutput.length <= 1500, `rich tool output budget exceeded: ${richToolOutput.length}`)
    const richWrapped = JSON.parse(richToolOutput) as { untrusted_quotes: string[] }
    assert.equal(richWrapped.untrusted_quotes.length, 1)
    const richQuote = richWrapped.untrusted_quotes[0]
    const richParsed = JSON.parse(richQuote.slice("墨墨背词诊断 ".length))
    assert.equal(richParsed.lexicon, undefined)
    assert.deepEqual(richParsed.lexiconBreakdown, richDiagHttp.lexiconBreakdown)
    assert.deepEqual(richParsed.summary, {
      ...richDiagHttp.summary,
      knownRate: Number(richDiagHttp.summary.knownRate.toFixed(3)),
      trueNewDensity: Number(richDiagHttp.summary.trueNewDensity.toFixed(3)),
    })
    assert.deepEqual(richParsed.forecast, richDiagHttp.forecast)
    assert(Array.isArray(richParsed.batches) && richParsed.batches.length >= 1)
    assert(Array.isArray(richParsed.clusters) && richParsed.clusters.length >= 1)
    assert.deepEqual(richInjected, [{ tier: "study", id: "maimemo-diagnosis", label: "墨墨背词诊断" }])
    capturedRichToolJson = JSON.stringify({ wrappedLength: richToolOutput.length, payload: richParsed })

    // Ordinary chat, opt-out ("不要查"), and untrusted custom endpoint MUST NOT trigger get_maimemo_diagnosis
    for (const [prompt, opts] of [
      ["你好，今天天气不错", {}],
      ["不要查今天扫了多少高中词", {}],
      ["今天扫了多少高中词？", { endpoint: "http://127.0.0.1:9999/v1/chat/completions", model: "custom" }],
    ] as const) {
      let calledMock = false
      const injected: any[] = []
      await recallCompanion("system", prompt, { ...opts }, chatId, true, injected, async () => {
        calledMock = true
        return { finish_reason: "stop", message: { role: "assistant", content: "ok" } }
      })
      assert.equal(calledMock, false, `must not invoke recall tool for ${prompt} (${JSON.stringify(opts)})`)
      assert.deepEqual(injected, [])
    }
  } finally {
    config.llmProvider = savedProvider
  }

  // Scenario G: Account isolation (switching static key -> 0) & OIDC same-account token rotation preserves cumulativeMastered!
  const apiKey2 = "lex2-" + randomUUID()
  await call("/integrations/maimemo/config", { apiKey: apiKey2 }, 200, "PUT")
  const switchedOverview = await call("/study/overview")
  assert.equal(switchedOverview.vocabPlan.lexiconBreakdown.highschool3500.cumulativeMastered, 0, "new account must be isolated")
  assert.equal(switchedOverview.vocabPlan.lexiconBreakdown.kaoyanCore.cumulativeMastered, 0, "new account must be isolated")

  // OIDC account #1
  const oidcRt1 = "oidc-rt-1-" + randomUUID()
  const oidcRt1Rotated = "oidc-rt-1-rot-" + randomUUID()
  const oidcAt1 = "oidc-at-1-" + randomUUID()
  const oidcAt1Rotated = "oidc-at-1-rot-" + randomUUID()
  expectedRefreshToken = oidcRt1
  nextRotatedRefreshToken = oidcRt1Rotated
  nextIssuedAccessToken = oidcAt1Rotated
  await call("/integrations/maimemo/config", {
    refreshToken: oidcRt1,
    accessToken: oidcAt1,
    accessTokenExpiresAt: "2026-12-28T10:00:00.000Z",
  }, 200, "PUT")

  const oidcWords: UpstreamItem[] = [
    { voc_id: "51", voc_spelling: "apple", is_new: true, is_finished: true, first_response: "WELL_FAMILIAR" },
    { voc_id: "52", voc_spelling: "alleviate", is_new: true, is_finished: true, first_response: "FAMILIAR" },
  ]
  scenario = {
    finished: 2,
    total: 50,
    studyTimeMs: 15 * 60_000,
    words: oidcWords,
    records: makeRecords(oidcWords, "2026-12-28T01:00:00Z", "2026-12-29"),
  }
  const oidcBeforeRot = (await call("/study/vocab-plan?refresh=1")).todayPlan
  assert.equal(oidcBeforeRot.lexiconBreakdown.highschool3500.cumulativeMastered, 1)
  assert.equal(oidcBeforeRot.lexiconBreakdown.kaoyanCore.cumulativeMastered, 1)

  // Rotate OIDC refresh_token in-place on the SAME account -> cumulativeMastered MUST be preserved!
  const refreshed = await call("/integrations/maimemo/refresh", {})
  assert.equal(refreshed.ok, true)
  const oidcAfterRot = await call("/study/overview")
  assert.equal(oidcAfterRot.vocabPlan.lexiconBreakdown.highschool3500.cumulativeMastered, 1, "OIDC rotation must preserve highschool cumulative")
  assert.equal(oidcAfterRot.vocabPlan.lexiconBreakdown.kaoyanCore.cumulativeMastered, 1, "OIDC rotation must preserve kaoyanCore cumulative")

  // Switch to OIDC account #2 -> isolated (0 / 0)
  const oidcRt2 = "oidc-rt-2-" + randomUUID()
  await call("/integrations/maimemo/config", {
    refreshToken: oidcRt2,
    accessToken: "oidc-at-2-" + randomUUID(),
    accessTokenExpiresAt: "2026-12-28T10:00:00.000Z",
  }, 200, "PUT")
  const oidcAccount2 = await call("/study/overview")
  assert.equal(oidcAccount2.vocabPlan.lexiconBreakdown.highschool3500.cumulativeMastered, 0)
  assert.equal(oidcAccount2.vocabPlan.lexiconBreakdown.kaoyanCore.cumulativeMastered, 0)

  console.log("Lexicon contract passed", JSON.stringify({
    stats: LEXICON_STATS,
    sampleMixedBreakdown: expectedMixedBreakdown,
    sampleToolJson: JSON.parse(capturedToolJson),
    sampleRichToolJson: JSON.parse(capturedRichToolJson),
  }))
} finally {
  mock.timers.reset()
  upstream.closeAllConnections()
  upstream.close()
  await stopApiServer(server)
}
